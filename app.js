const C = window.CONFIG;
let LESSONS = [], ALL_LESSONS = [];
// Courses: COURSE is the one the student is looking at. Before the courses SQL is run
// (hasCourses = false) there is just the one course, described by config.js.
let COURSES = [], COURSE = null, MYCOURSES = new Map(), hasCourses = false;
// Read this before the client consumes the URL: a password-reset link lands here with type=recovery.
let recovering = /[#&]type=recovery/.test(location.hash);
const sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
const authRedirect = location.origin + location.pathname;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = d => d ? new Date(d).toLocaleString([], {dateStyle:'medium', timeStyle:'short'}) : '-';
let user = null, profile = null, progress = new Set(), viewAs = 'trainer', enrolled = false;
try { viewAs = sessionStorage.getItem('viewAs') || 'trainer'; } catch (e) {}

async function boot() {
  if (C.SUPABASE_URL.startsWith('PASTE')) { $('app').innerHTML = '<main><div class="card"><h2>Setup needed</h2><p>Open <b>config.js</b> and paste your Supabase URL and anon key.</p></div></main>'; return; }
  const { data } = await sb.auth.getSession();
  user = data.session?.user || null;
  sb.auth.onAuthStateChange((ev, s) => {
    if (ev === 'PASSWORD_RECOVERY') { recovering = true; user = s?.user || null; return newPasswordView(); }
    const u = s?.user || null; if ((u?.id) !== (user?.id)) { user = u; start(); }
  });
  start();
}
// Lessons are shown in the trainer's chosen order. Drafts (published = false) reach only
// the trainer, and only the editor shows them.
function setLessons(ls) {
  ALL_LESSONS = [...ls].sort((a, b) => (a.position ?? a.id) - (b.position ?? b.id) || a.id - b.id);
  LESSONS = ALL_LESSONS.filter(l => l.published !== false);
}
const lessonNo = l => LESSONS.indexOf(l) + 1;
// Quiz pass mark for the certificate: 80% (8 out of 10).
const passed = a => !!a && a.total > 0 && a.score * 10 >= a.total * 8;
const bestAttempt = rows => (rows || []).filter(a => a.total > 0).sort((x, y) => y.score / y.total - x.score / x.total)[0] || null;
const legacyCourse = () => ({ id: 1, title: C.SESSION_NAME || C.COURSE_NAME, subtitle: 'Business problem first. Dashboard second.', description: '',
  price_label: C.PRICE_LABEL, regular_price_label: C.REGULAR_PRICE_LABEL, offer_note: C.OFFER_NOTE, upi_amount: C.UPI_AMOUNT, published: true });
// Adds the current course to a query or a new row, once courses exist in the database.
const withCourse = q => hasCourses ? q.eq('course_id', COURSE.id) : q;
const courseRow = row => hasCourses ? { ...row, course_id: COURSE.id } : row;
const courseArg = (args = {}) => hasCourses ? { ...args, p_course: COURSE.id } : args;
// Storage folder for the current course's files: course 1 keeps the original top-level folders.
const coursePrefix = () => !hasCourses || COURSE.id === 1 ? '' : `courses/${COURSE.id}/`;
const isTrainerView = () => profile && profile.role === 'trainer' && viewAs !== 'student';
const visibleCourses = () => profile?.role === 'trainer' ? COURSES : COURSES.filter(c => c.published || MYCOURSES.has(c.id));
function setCourse(id) {
  COURSE = COURSES.find(c => c.id === id) || null;
  if (COURSE) try { localStorage.setItem('course', String(COURSE.id)); } catch (e) {}
}
const isVerify = () => /^#\/verify(\/|$)/.test(location.hash);
async function start() {
  // The public About section in index.html is for visitors and search engines; hide it once signed in.
  if ($('about')) $('about').hidden = !!user && !isVerify();
  if ($('projects')) $('projects').hidden = !!user && !isVerify();
  if ($('trainer')) $('trainer').hidden = !!user && !isVerify();
  if ($('workshops')) $('workshops').hidden = !!user && !isVerify();
  if ($('voices')) $('voices').hidden = !!user && !isVerify();
  if (user && $('pubfoot')) $('pubfoot').remove();
  if (isVerify()) return verifyView(decodeURIComponent(location.hash.split('/')[2] || ''));
  // #/join (the "Join PL-300" buttons) means the promoted course: a signed-in student goes to
  // it, a visitor gets the sign-up form and lands on it after signing in.
  const promoted = C.FEATURED_COURSE && +C.FEATURED_COURSE.ID;
  if (promoted && location.hash === '#/join') {
    if (user) history.replaceState(null, '', '#/course/' + promoted);
    else try { localStorage.setItem('course', String(promoted)); } catch (e) {}
  }
  // A signed-out visitor who opens #/course/2 gets that course once they sign in, even when
  // the email confirmation link brings them back without the address.
  { const m = location.hash.match(/^#\/course\/(\d+)/); if (!user && m) try { localStorage.setItem('course', m[1]); } catch (e) {} }
  if (!user) { profile = null; if (location.hash === '#/join') { authView('up'); return $('signin').scrollIntoView(); } authView(); if (/^#\/course\/\d+/.test(location.hash)) $('signin').scrollIntoView(); return; }
  if (recovering) return newPasswordView();
  const { data: p } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  profile = p || { full_name: user.email, role: 'student', email: user.email };
  const cs = await sb.from('courses').select('*').order('position').order('id');
  hasCourses = !cs.error;
  COURSES = hasCourses ? (cs.data || []) : [legacyCourse()];
  const { data: en } = await sb.from('enrolments').select('*').eq('user_id', user.id);
  MYCOURSES = new Map((en || []).map(e => [e.course_id ?? 1, e]));
  // #/course/2 or #/course/2/lesson/9 switches course, then shows the rest of the address.
  const m = location.hash.match(/^#\/course\/(\d+)(\/.*)?$/);
  if (m) { setCourse(+m[1]); history.replaceState(null, '', '#' + (m[2] || '/home')); }
  if (!COURSE || !COURSES.some(c => c.id === COURSE.id)) {
    let saved = 0; try { saved = +localStorage.getItem('course'); } catch (e) {}
    const vis = visibleCourses();
    setCourse((vis.find(c => c.id === saved) || vis.find(c => MYCOURSES.has(c.id)) || vis.find(c => c.id === promoted) || vis[0] || COURSES[0] || {}).id);
  }
  if (!COURSE) { COURSES = [legacyCourse()]; hasCourses = false; COURSE = COURSES[0]; }
  enrolled = MYCOURSES.has(COURSE.id) || profile.role === 'trainer';
  if (location.hash === '#/courses') return coursesView();
  if (!enrolled) return enrolView();
  DECK = DECK && DECK.course === COURSE.id ? DECK : null;
  const { data: ls, error: le } = await withCourse(sb.from('lessons').select('*')).order('id');
  if (le) { $('app').innerHTML = `<main><div class="card">Could not load lessons. ${esc(le.message)}</div></main>`; return; }
  setLessons(ls || []);
  const { data: lp } = await sb.from('lesson_progress').select('lesson_id');
  progress = new Set((lp || []).map(r => r.lesson_id));
  route();
}
window.addEventListener('hashchange', () => {
  if (isVerify()) return verifyView(decodeURIComponent(location.hash.split('/')[2] || ''));
  if (user && profile && enrolled && $('nav-home') && !/^#\/(courses|course\/|join$)/.test(location.hash)) return route();
  start();
});

function shell(active, body) {
  document.documentElement.classList.remove('deck-lock');
  const isT = profile.role === 'trainer', trainer = isT && viewAs !== 'student';
  $('app').innerHTML = `<header>${logo()}
  <nav>${visibleCourses().length > 1 ? `<a href="#/courses" class="${active==='courses'?'on':''}" title="Switch course">Courses</a>` : ''}<a id="nav-home" href="#/home" class="${active==='home'?'on':''}">Lessons</a><a href="#/slides" class="${active==='slides'?'on':''}">Slides</a><a href="#/quiz" class="${active==='quiz'?'on':''}">Quiz</a><a href="#/homework" class="${active==='homework'?'on':''}">Homework</a><a href="#/certificate" class="${active==='cert'?'on':''}">Certificate</a>${trainer?`<a href="#/trainer" class="${active==='trainer'?'on':''}">Trainer</a><a href="#/editor" class="${active==='editor'?'on':''}">Editor</a>`:''}</nav>
  <div class="who"><a href="#/notifications" class="bell${active==='notes'?' on':''}" id="bell" aria-label="Notifications" title="Notifications">&#128276;<span id="bellc" hidden></span></a> ${esc(profile.full_name || profile.email)}${isT ? '<select id="va" style="padding:4px 8px;border-radius:10px;background:#082b2c;color:#fff;border:2px solid #4BE3B8;font-family:inherit"><option value="trainer"' + (trainer ? ' selected' : '') + '>Trainer view</option><option value="student"' + (trainer ? '' : ' selected') + '>Student view</option></select>' : ''} &nbsp;<button class="sec" style="padding:5px 14px;font-size:13px" id="out">Sign out</button></div></header><main>${body}</main>${footer()}`;
  $('out').onclick = async () => { await sb.auth.signOut(); };
  refreshBell();
  if ($('va')) $('va').onchange = e => {
    viewAs = e.target.value; try { sessionStorage.setItem('viewAs', viewAs); } catch (x) {}
    const target = viewAs === 'student' ? '#/home' : '#/trainer';
    if (location.hash === target) route(); else location.hash = target;
  };
}
const logo = () => `<a class="logo" href="#/home" aria-label="Jayvani BI Academy home"><img src="img/icon.png" alt="" width="34" height="34"><b>Jayvani <span>BI</span> Academy</b></a>`;
const SITE_NAME = () => (COURSE && COURSE.title) || C.SESSION_NAME || C.COURSE_NAME;
const cf = k => COURSE ? (COURSE[k] ?? '') : '';
function trainerBadge() {
  return `<div class="trainer">${C.TRAINER_PHOTO ? `<img src="${esc(C.TRAINER_PHOTO)}" alt="${esc(C.TRAINER)}" width="56" height="56">` : ''}<div><b>${esc(C.TRAINER)}</b><br><small>Power Platform Solution Architect &amp; Trainer<br>Your trainer</small></div></div>`;
}
function trainerLinks(cls = 'btn sec') {
  return [C.LINKEDIN_URL && `<a class="${cls}" target="_blank" rel="noopener" href="${esc(C.LINKEDIN_URL)}">Connect on LinkedIn</a>`,
          C.YOUTUBE_URL && `<a class="${cls}" target="_blank" rel="noopener" href="${esc(C.YOUTUBE_URL)}">Subscribe on YouTube</a>`,
          C.INSTAGRAM_URL && `<a class="${cls}" target="_blank" rel="noopener" href="${esc(C.INSTAGRAM_URL)}">Follow on Instagram</a>`].filter(Boolean).join(' ');
}
function footer() {
  const policies = `<nav class="policy-links" aria-label="Policies"><a href="terms.html">Terms</a> <a href="privacy.html">Privacy</a> <a href="refund.html">Refunds</a> <a href="shipping.html">Delivery</a> <a href="contact.html">Contact us</a></nav>`;
  const social = C.LINKEDIN_URL || C.YOUTUBE_URL || C.INSTAGRAM_URL ? `<span>Follow ${esc(C.TRAINER)} for Power BI tips, and share your feedback:</span>
  ${C.LINKEDIN_URL ? `<a target="_blank" rel="noopener" href="${esc(C.LINKEDIN_URL)}">LinkedIn</a>` : ''}
  ${C.YOUTUBE_URL ? `<a target="_blank" rel="noopener" href="${esc(C.YOUTUBE_URL)}">YouTube</a>` : ''}
  ${C.INSTAGRAM_URL ? `<a target="_blank" rel="noopener" href="${esc(C.INSTAGRAM_URL)}">Instagram</a>` : ''}` : '';
  return `<footer class="foot">${social}${policies}</footer>`;
}
/* ---------- currency: rupees in India, US dollars elsewhere ---------- */
// A guess from the device's time zone (then its language), which the visitor can override
// with the "Pay in" switch. It only picks which price to show and ask for: the amount is
// always set on the server from the course row.
function visitorCurrency() {
  try { const s = localStorage.getItem('currency'); if (s === 'INR' || s === 'USD') return s; } catch (e) {}
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  if (/^Asia\/(Kolkata|Calcutta)$/.test(tz)) return 'INR';
  // An Indian language or an English-India setting also means India, whatever the clock says.
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language || ''];
  if (langs.some(l => /-IN$|^(hi|bn|te|mr|ta|ur|gu|kn|ml|or|pa|as)\b/i.test(l))) return 'INR';
  // Privacy browsers and some PCs report UTC or no zone at all: that says nothing about the
  // country, so keep the home price. Only a real time zone outside India means US$.
  return !tz || /^(UTC|GMT|Etc\/.*)$/i.test(tz) ? 'INR' : 'USD';
}
const usdOk = v => /^\d+(\.\d{2})?$/.test(String(v || '')) && +v >= 1;
const usdLabel = v => 'US$' + (+v % 1 ? (+v).toFixed(2) : String(+v));
// True when this visitor should see and pay the course's US$ price.
const inUsd = (c = COURSE) => !!c && usdOk(c.price_usd) && visitorCurrency() === 'USD';
function priceTag(usd = inUsd()) {
  const now = usd ? usdLabel(cf('price_usd')) : cf('price_label');
  const old = usd ? (usdOk(cf('regular_price_usd')) ? usdLabel(cf('regular_price_usd')) : '') : cf('regular_price_label');
  return `<p style="font-size:22px;margin:0 0 4px"><b>${esc(now)}</b>${old ? ` <span class="later" style="font-size:15px">later ${esc(old)}</span>` : ''}${cf('offer_note') ? ` <span class="tag" style="background:var(--yel);color:var(--navy)">${esc(cf('offer_note'))}</span>` : ''}</p>`;
}
// "Pay in ₹ / US$" switch, shown only when the course has a US$ price.
function currencySwitch(show = usdOk(cf('price_usd'))) {
  if (!show) return '';
  const cur = visitorCurrency(), b = (k, t) => `<button class="${cur === k ? '' : 'sec'} cur-pick" data-cur="${k}" style="padding:4px 12px;font-size:13px">${t}</button>`;
  return `<p class="sub" style="font-size:13px;margin:0 0 10px">Pay in: ${b('INR', '₹ Indian rupees')} ${b('USD', 'US$ (outside India)')}</p>`;
}
function route() {
  const h = location.hash.replace('#/', '') || 'home';
  const [page, arg] = h.split('/');
  if (page === 'courses') return coursesView();
  if (page === 'course') return start();
  if (page === 'lesson') return lessonView(+arg);
  if (page === 'quiz') return quizView();
  if (page === 'homework') return homeworkView();
  if (page === 'certificate') return certView();
  if (page === 'slides') return slidesView(+arg || 1);
  if (page === 'notifications') return notificationsView();
  if (page === 'trainer' && profile.role === 'trainer' && viewAs !== 'student') return trainerView().then(trainerSubs).then(emailSettingsCard).then(growthTrainerCard).then(acquisitionCard);
  if (page === 'editor' && profile.role === 'trainer' && viewAs !== 'student') return editorRoute(arg, h.split('/')[2]);
  return homeView();
}

/* ---------- auth ---------- */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
// The public home promotes one course (config.js FEATURED_COURSE). Visitors cannot read the
// courses table before they sign in, so its name and prices come from config.js. Course links
// remember the course, so signing in or confirming the email opens it.
// The course named above the sign-in form: the free demo only when the visitor asked for it.
function signInCourse() {
  let id = ''; try { id = localStorage.getItem('course') || ''; } catch (e) {}
  return (id !== '1' && C.FEATURED_COURSE && C.FEATURED_COURSE.TITLE) || C.SESSION_NAME || C.COURSE_NAME;
}
// "I am a" choice on the sign-up form: tells the trainer which audience each student comes from.
function segmentField() {
  const seg = storedSegment(), o = (v, t) => `<option value="${v}"${seg === v ? ' selected' : ''}>${t}</option>`;
  return `<label for="sg">I am a</label><select id="sg" required class="mini-select" style="width:100%;padding:12px 14px;font-size:16px;margin:6px 0 12px">
  <option value="">Choose one</option>${o('student', 'College student')}${o('graduate', 'Recent graduate or job seeker')}${o('professional', 'Working professional')}</select>`;
}
/* ---------- public home: header, hero and plan cards (studio look) ---------- */
function pubHeader() {
  return `<header class="pub-top">${logo()}<nav aria-label="Sections"><a href="#plans" data-go="plans">Plans</a><a href="#projects" data-go="projects">Projects</a><a href="#trainer" data-go="trainer">Trainer</a><a href="#workshops" data-go="workshops">Workshops</a><a href="#voices" data-go="voices">Reviews</a><a href="#about" data-go="about">FAQ</a></nav>
  <div class="pub-acts"><a href="#signin" data-go="signin" data-mode="in" class="pub-in">Sign in</a><a class="btn" href="#/join">Join PL-300</a></div></header>`;
}
function heroHtml() {
  const f = C.FEATURED_COURSE || {}, both = [f.PRICE_LABEL, f.PRICE_LABEL_INTL].filter(Boolean).join(' or ');
  return `<section class="hero" aria-labelledby="hero-h"><div class="hero-copy">
  <span class="eyebrow">Power BI &middot; Microsoft Power Platform &middot; Online</span>
  <h1 id="hero-h">Learn Power BI<br>the <s>button</s><br><span class="nw"><em>business-first</em> way</span></h1>
  <p class="lead">Start from the business problem, then build the dashboard that answers it. Short lessons, real projects and homework reviewed by ${esc(C.TRAINER)}, for learners in India and around the world.</p>
  <div class="hero-ctas"><a class="btn" href="#/join">Join PL-300${both ? ` &middot; ${esc(both)}` : ''}</a><a class="btn ghost" href="#plans" data-go="plans">See what you get</a></div>
  <ul class="hero-proof"><li><b>10 years</b>with a Microsoft Solutions Partner</li><li><b>25+ clients</b>US, UK, Japan, UAE, India</li><li><b>Verified</b>certificate with a QR code</li></ul>
  </div><div class="hero-art" aria-hidden="true"><div class="hero-glow"></div>
  <div class="hero-screen"><img src="projects/img/retail.jpg" alt="" width="960" height="540"></div>
  <span class="hero-chip c1">Net sales +15.9%</span><span class="hero-chip c2">Business question first</span>
  <img class="hero-pres" src="img/nayan-studio.webp" alt="" width="602" height="335"></div></section>`;
}
// Plan cards. Prices come from config.js (keep them in step with the course settings);
// both prices are always shown, so visitors in and outside India see what they pay.
function plansHtml() {
  const f = C.FEATURED_COURSE;
  const price = (inr, usd, oldInr, oldUsd) => `<div class="plan-price"><div><b>${esc(inr)}</b><span>in India</span></div><div><b>${esc(usd)}</b><span>outside India</span></div></div>${oldInr ? `<p class="plan-later">Price later: ${esc(oldInr)} or ${esc(oldUsd)}</p>` : ''}`;
  const li = a => `<ul>${a.map(x => `<li>${x}</li>`).join('')}</ul>`;
  const cards = [
    `<article class="plan"><span class="plan-tag">Free</span><h3>Starter guides</h3><p class="plan-for">See how the business-first method works before you join.</p>
     <div class="plan-price"><div><b>Free</b><span>everywhere</span></div></div>
     ${li(['Power BI fresher kit (PDF)', 'Business departments 101 (PDF)', 'Report automation checklist (PDF)', 'Free lessons on YouTube'])}
     <a class="btn ghost" href="students/">Get the free guides</a></article>`,
    f && f.TITLE && `<article class="plan best"><span class="plan-tag">${esc(f.NOTE || 'New')}</span><h3>${esc(f.TITLE)}</h3><p class="plan-for">The full Microsoft PL-300 path, taught the business-first way on real-looking company data.</p>
     ${price(f.PRICE_LABEL, f.PRICE_LABEL_INTL, f.REGULAR_PRICE_LABEL, f.REGULAR_PRICE_LABEL_INTL)}
     ${li(['Modules 0 and 1 available now, one new module a week', 'Retail and manufacturing practice datasets', 'Homework feedback and 2 timed mock exams', 'Lifetime access to every module', 'Microsoft exam fee is paid separately'])}
     <a class="btn" href="#/join" data-course="${+f.ID}">Join the founding batch</a></article>`].filter(Boolean);
  return `<section id="plans" class="plans" aria-labelledby="plans-h"><span class="eyebrow">Plans</span><h2 id="plans-h">Pick where you start</h2>
  <p class="plans-sub">One-time payment, no subscription. Pay in ₹ by UPI, card or netbanking in India, or in US$ by Visa or Mastercard from anywhere else.</p>
  <div class="plan-grid">${cards.join('')}</div></section>`;
}
// On the public home the footer goes below the static sections, at the very end of the page.
function pubFooter() {
  let f = $('pubfoot');
  if (!f) { f = document.createElement('div'); f.id = 'pubfoot'; ($('about') || $('app')).after(f); }
  f.innerHTML = footer();
}
function bindPublic() {
  document.querySelectorAll('[data-go]').forEach(a => a.onclick = e => {
    const t = $(a.dataset.go); if (!t) return;
    e.preventDefault();
    // "Sign in" from the header swaps a sign-up or reset form back to the sign-in form.
    if (a.dataset.mode && ($('em2') || !$('pw'))) authView(a.dataset.mode);
    $(a.dataset.go).scrollIntoView({ behavior: 'smooth' });
  });
  // A second "Join" click keeps the same address, so no hashchange: open the form here.
  document.querySelectorAll('a[href="#/join"]').forEach(a => a.addEventListener('click', e => {
    if (location.hash !== '#/join') return;
    e.preventDefault(); if (!$('em2')) authView('up'); $('signin').scrollIntoView({ behavior: 'smooth' });
  }));
  document.querySelectorAll('[data-course]').forEach(a => a.addEventListener('click', () => {
    try { localStorage.setItem('course', a.dataset.course); } catch (e) {}
  }));
}
function authView(mode = 'in', note = '', prefill = '', noteOk = true) {
  const up = mode === 'up', reset = mode === 'reset';
  $('app').innerHTML = `${pubHeader()}${heroHtml()}${plansHtml()}<main id="signin"><div class="auth card"><span class="eyebrow">${up ? 'New student' : reset ? 'Password help' : 'Welcome back'}</span><h2>${up ? 'Create your account' : reset ? 'Reset your password' : 'Sign in'}</h2><p class="sub" style="margin-bottom:6px">${esc(signInCourse())}</p>${trainerBadge()}
  <form id="f">${up?'<label>Full name</label><input id="nm" required autocomplete="name">' + segmentField():''}
  <label>Email</label><input id="em" type="email" required autocomplete="email">
  ${up?'<label>Confirm email</label><input id="em2" type="email" required autocomplete="off">':''}
  ${reset?'':`<label>Password (min 8 characters)</label><input id="pw" type="password" minlength="${up?8:6}" required autocomplete="${up?'new-password':'current-password'}">`}
  ${up?'<p class="sub" style="font-size:13px">We will email you a confirmation link. You must click it before you can sign in, so please double-check your email address.</p>':''}
  <div class="err ${note && noteOk?'ok':''}" id="err">${esc(note)}</div><button type="submit">${up?'Create account':reset?'Email me a reset link':'Sign in'}</button>
  <div id="extra"></div>
  <p><a href="#" id="sw">${up||reset?'I already have an account':'New student? Create an account'}</a>${mode==='in'?' &middot; <a href="#" id="fg">Forgot password?</a>':''}</p>
  <p class="sub" style="font-size:13px;margin:0"><a href="#/verify">Verify a certificate</a></p></form></div></main>`;
  if (prefill) $('em').value = prefill;
  pubFooter();
  bindPublic();
  $('sw').onclick = e => { e.preventDefault(); authView(up || reset ? 'in' : 'up'); $('signin').scrollIntoView(); };
  if ($('fg')) $('fg').onclick = e => { e.preventDefault(); authView('reset'); $('signin').scrollIntoView(); };
  $('f').onsubmit = async e => {
    e.preventDefault();
    const er = $('err'), email = $('em').value.trim().toLowerCase();
    er.className = 'err';
    if (!EMAIL_RE.test(email)) { er.textContent = 'Please enter a valid email address.'; return; }
    if (up && email !== $('em2').value.trim().toLowerCase()) { er.textContent = 'The two email addresses do not match.'; return; }
    if (up && !$('sg').value) { er.textContent = 'Please choose what describes you best.'; return; }
    er.textContent = 'Please wait...';
    $('extra').innerHTML = '';
    if (reset) {
      const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: authRedirect });
      if (r.error) { if (!mailProblem(r.error, email, 'reset')) er.textContent = r.error.message; return; }
      er.className = 'err ok'; er.textContent = 'If an account exists for this email, a reset link is on its way. Check your inbox and spam folder.';
      return;
    }
    const password = $('pw').value;
    let r;
    if (up) r = await sb.auth.signUp({ email, password, options: { emailRedirectTo: authRedirect, data: { full_name: $('nm').value.trim(), segment: $('sg').value, ...signupSource() } } });
    else r = await sb.auth.signInWithPassword({ email, password });
    if (r.error) {
      if (up && mailProblem(r.error, email, 'signup')) return;
      er.textContent = /not confirmed/i.test(r.error.message) ? 'Please confirm your email first. Click the link we sent you.' : r.error.message;
      if (/not confirmed/i.test(r.error.message)) resendButton(email);
      return;
    }
    // With "Confirm email" on, Supabase answers a sign-up for an existing account with
    // a user that has no identities (and sends no email), so say so plainly.
    if (up && r.data.user && Array.isArray(r.data.user.identities) && r.data.user.identities.length === 0) {
      authView('in', 'An account with this email already exists. Please sign in, or use "Forgot password?" if you don\'t remember your password.', email, false);
      return;
    }
    if (up && !r.data.session) {
      authView('in', `Almost done! We sent a confirmation link to ${email}. Click it, then sign in here. Check your spam folder if you don't see it.`);
      resendButton(email);
    }
  };
}
// Supabase could not hand the email to our mail service, or the hourly email limit is used up.
// Says so plainly and offers WhatsApp, so the visitor is not lost. A failed sign-up saves no
// account, so pressing Create account again later with the same email is safe.
function mailProblem(error, email, kind) {
  if (!/error sending|email rate limit/i.test(error.message || '')) return false;
  $('err').className = 'err';
  $('err').textContent = kind === 'signup'
    ? 'Sorry, we could not send your confirmation email, so your account is not created yet. This is a problem on our side, not with your details. Please try again in a few minutes.'
    : 'Sorry, we could not send the email just now. This is a problem on our side. Please try again in a few minutes.';
  if (C.UPI_WHATSAPP) {
    const what = kind === 'signup' ? 'create my account' : kind === 'reset' ? 'reset my password' : 'confirm my email';
    const text = `Hi, I tried to ${what} on ${C.COURSE_NAME} but the email could not be sent.\nMy email: ${email}`;
    let p = $('mailhelp');
    if (!p) { p = document.createElement('p'); p.id = 'mailhelp'; $('extra').append(p); }
    p.innerHTML = `<a class="btn sec" target="_blank" rel="noopener" href="https://wa.me/${encodeURIComponent(C.UPI_WHATSAPP)}?text=${encodeURIComponent(text)}">Get help on WhatsApp</a>`;
  }
  return true;
}
function resendButton(email) {
  $('extra').innerHTML = `<p><button type="button" class="sec" id="rs">Resend confirmation email to ${esc(email)}</button></p>`;
  $('rs').onclick = async () => {
    $('rs').disabled = true;
    const r = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: authRedirect } });
    $('err').className = r.error ? 'err' : 'err ok';
    if ($('mailhelp')) $('mailhelp').remove();
    if (!(r.error && mailProblem(r.error, email, 'resend'))) $('err').textContent = r.error ? r.error.message : 'Sent again. It can take a few minutes to arrive.';
    setTimeout(() => { if ($('rs')) $('rs').disabled = false; }, 60000);
  };
}
function newPasswordView() {
  $('app').innerHTML = `<main><div class="auth card"><h1>Choose a new password</h1>
  <form id="f"><label>New password (min 8 characters)</label><input id="pw" type="password" minlength="8" required autocomplete="new-password">
  <label>Repeat new password</label><input id="pw2" type="password" minlength="8" required autocomplete="new-password">
  <div class="err" id="err"></div><button type="submit">Save password</button></form></div></main>`;
  $('f').onsubmit = async e => {
    e.preventDefault();
    const er = $('err'); er.className = 'err';
    if ($('pw').value !== $('pw2').value) { er.textContent = 'The passwords do not match.'; return; }
    er.textContent = 'Saving...';
    const r = await sb.auth.updateUser({ password: $('pw').value });
    if (r.error) { er.textContent = r.error.message; return; }
    recovering = false; history.replaceState(null, '', location.pathname + '#/home');
    if (user) start(); else authView('in', 'Password changed. Please sign in.');
  };
}

// The visitor's choice is remembered on this device, so it wins over the guess next time.
function bindCurrencySwitch(redraw) {
  document.querySelectorAll('.cur-pick').forEach(b => b.onclick = () => {
    try { localStorage.setItem('currency', b.dataset.cur); } catch (e) {}
    redraw();
  });
}

/* ---------- enrol and pay ---------- */
async function callFn(name, body) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch (e) {}
    throw new Error(msg);
  }
  return data;
}
async function enrolView(note = '') {
  // A free course has no payment step. A friend's referral code is kept for the first paid course.
  const noPay = !!cf('is_free');
  const [{ data: outline }] = await Promise.all([sb.rpc('course_outline', courseArg()), noPay ? null : autoApplyRef()]);
  const free = freeWithCode(), demo = !noPay && COURSES.find(c => c.is_free && c.published);
  $('app').innerHTML = `<header>${logo()}<nav></nav>
  <div class="who">${visibleCourses().length > 1 ? '<a href="#/courses">All courses</a> &nbsp;' : ''}${esc(profile.full_name || profile.email)} &nbsp;<button class="sec" style="padding:5px 14px;font-size:13px" id="out">Sign out</button></div></header>
  <main><h1>Join the ${esc(SITE_NAME())}</h1><p class="sub" style="margin-bottom:8px">${esc(cf('subtitle') || C.COURSE_NAME)}</p>${trainerBadge()}
  ${cf('description') ? `<div class="card"><p style="margin:0;white-space:pre-line">${esc(cf('description'))}</p></div>` : ''}
  <div class="card"><h2>What you get</h2><ul>${(outline || []).map(l => `<li>${esc(l.title)} <small class="sub">(${l.mins} min)</small></li>`).join('')}
  <li>The full interactive training slides, viewable inside the portal</li><li>Final quiz with instant feedback</li><li>Homework review by your trainer</li><li>Certificate of completion</li></ul>
  <div class="err ${note ? 'ok' : ''}" id="perr">${esc(note)}</div></div>
  ${noPay ? `<div class="card"><h2>Join free</h2><p class="sub">No payment and no card needed.</p><button id="joinfree">Join free</button><div class="err" id="jerr"></div></div>
  <p class="sub" style="font-size:13px">By joining you agree to our <a href="terms.html" target="_blank">Terms &amp; Conditions</a>. Questions? <a href="contact.html" target="_blank">Contact us</a>.</p>` : `${couponCardHtml()}
  ${C.RAZORPAY_ENABLED !== false ? `<div class="card"><h2>Pay online</h2>${currencySwitch()}${codePriceTag()}<p class="sub">One-time payment &middot; instant access</p>
  ${free ? '<p class="sub">Your code makes this course free. Use the "Join free" button above.</p>' : `<button id="pay">${inUsd() ? 'Pay by card in US$' : 'Pay with UPI, card or netbanking'}</button>`}
  <p class="sub" style="font-size:13px">Processed securely by Razorpay. ${inUsd()
    ? 'International Visa and Mastercard cards are accepted, charged in US dollars.'
    : (usdOk(cf('price_usd')) ? 'Outside India? Choose US$ above to pay the international price by card.' : 'Outside India? International Visa and Mastercard cards are accepted: you are charged in Indian rupees and your bank converts it.')}</p></div>` : ''}
  ${C.UPI_ID ? upiCard() : ''}
  ${C.PAYPAL_CLIENT_ID ? `<div class="card"><h2>International students</h2><p style="font-size:22px"><b>${esc(usdOk(cf('price_usd')) ? usdLabel(cf('price_usd')) : cf('price_label'))}</b> <small class="sub">one-time payment</small></p>
  <div id="ppb" style="max-width:360px"><p class="sub">Loading PayPal...</p></div>
  <p class="sub" style="font-size:13px">Processed securely by PayPal.</p></div>` : ''}
  ${demo ? `<p class="sub" style="font-size:13px">Want to see how the lessons work first? <a href="#/course/${demo.id}">Open the free demo session</a>.</p>` : ''}
  <p><button class="sec" id="chk">I have already paid</button></p>
  <p class="sub" style="font-size:13px">Your card and bank details go straight to the payment provider and never touch this site.</p>
  <p class="sub" style="font-size:13px">By paying you agree to our <a href="terms.html" target="_blank">Terms &amp; Conditions</a> and <a href="refund.html" target="_blank">Refund &amp; Cancellation Policy</a>. Access is delivered online (<a href="shipping.html" target="_blank">Delivery Policy</a>). Questions? <a href="contact.html" target="_blank">Contact us</a>.</p>`}</main>${footer()}`;
  $('out').onclick = async () => { await sb.auth.signOut(); };
  if (noPay) { $('joinfree').onclick = joinFree; return; }
  $('chk').onclick = checkPaid;
  autoCheckPaid();
  if ($('pay')) $('pay').onclick = startPayment;
  bindCurrencySwitch(enrolView);
  bindCoupon(() => enrolView());
  if (C.UPI_ID) upiQr();
  if (C.PAYPAL_CLIENT_ID) paypalButtons();
}
// The database allows this only for a published course marked free.
async function joinFree() {
  const er = $('jerr'); $('joinfree').disabled = true; er.className = 'err ok'; er.textContent = 'Joining...';
  const { error } = await sb.rpc('enrol_free', { p_course: COURSE.id });
  if (error) { $('joinfree').disabled = false; er.className = 'err'; er.textContent = error.message; return; }
  history.replaceState(null, '', '#/home'); start();
}
function upiLink(prefix = 'upi://pay') {
  const p = new URLSearchParams({ pa: C.UPI_ID, pn: C.UPI_NAME || C.TRAINER, am: cf('upi_amount') || C.UPI_AMOUNT, cu: 'INR', tn: SITE_NAME().slice(0, 50) });
  return prefix + '?' + p.toString().replace(/\+/g, '%20').replace(/%40/g, '@');
}
// A plain upi:// link opens whichever app the device picked as default (often WhatsApp,
// and on a computer usually nothing useful), so phones get one button per app.
function upiButtons() {
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/i.test(ua), android = /Android/i.test(ua);
  if (!ios && !android) return '<p class="sub">On a computer? Scan the QR code with your phone\'s UPI app.</p>';
  const apps = [
    ['Google Pay', ios ? 'gpay://upi/pay' : 'tez://upi/pay'],
    ['PhonePe', 'phonepe://pay'],
    ['Paytm', 'paytmmp://pay'],
    ['Other UPI app', 'upi://pay']
  ];
  return `<p class="sub" style="margin-bottom:6px">Pay ${esc(cf('price_label'))} with:</p><p style="display:flex;flex-wrap:wrap;gap:8px">${apps.map(([n, pre], i) =>
    `<a class="btn${i === 3 ? ' sec' : ''}" href="${esc(upiLink(pre))}">${n}</a>`).join('')}</p>
  <p class="sub" style="font-size:13px">If an app doesn't open, scan the QR code or copy the UPI ID instead.</p>`;
}
function upiCard() {
  return `<div class="card"><h2>${C.RAZORPAY_ENABLED !== false ? 'Or pay' : 'Pay'} directly by UPI</h2>
  ${priceTag(false)}<p class="sub">Google Pay, PhonePe, Paytm or any UPI app</p>
  <div style="display:flex;gap:20px;flex-wrap:wrap;align-items:center">
  <div style="text-align:center"><div id="upiqr" style="background:${C.UPI_QR_IMAGE ? '#1f2023' : '#fff'};padding:${C.UPI_QR_IMAGE ? 0 : 8}px;border-radius:12px;overflow:hidden;width:220px;height:220px;display:flex;align-items:center;justify-content:center;color:#333">${C.UPI_QR_IMAGE ? `<img src="${esc(C.UPI_QR_IMAGE)}" alt="Google Pay UPI QR code for ${esc(C.UPI_ID)}" style="width:100%;height:100%;object-fit:contain">` : 'Loading QR...'}</div>
  ${C.UPI_QR_IMAGE ? `<p style="margin:8px 0 0"><b>Enter ${esc(cf('price_label'))} as the amount</b></p>` : `<p class="sub" style="margin:8px 0 0;font-size:13px">Amount is filled in for you</p>`}</div>
  <div><p>UPI ID: <b id="upiid">${esc(C.UPI_ID)}</b> <button class="sec" style="padding:4px 12px;font-size:13px" id="upicp">Copy</button></p>
  ${upiButtons()}</div></div>
  <ol><li>Scan the QR or pay <b>${esc(cf('price_label'))}</b> to the UPI ID above.</li>
  <li>Send the UPI transaction ID (or a screenshot) and your sign-in email <b>${esc(user.email)}</b>${C.UPI_CONTACT ? ` to <b>${esc(C.UPI_CONTACT)}</b>` : ' to your trainer'}.</li>
  <li>Your trainer unlocks the course, usually within a few hours. Then click "I have already paid".</li></ol>
  ${C.UPI_WHATSAPP ? `<p><a class="btn" target="_blank" rel="noopener" href="https://wa.me/${encodeURIComponent(C.UPI_WHATSAPP)}?text=${encodeURIComponent(`Hi, I paid ${cf('price_label')} by UPI for the ${SITE_NAME()}.\nAccount email: ${user.email}\nUPI transaction ID: `)}">Send payment proof on WhatsApp</a></p>` : ''}</div>`;
}
function upiQr() {
  $('upicp').onclick = async () => { try { await navigator.clipboard.writeText(C.UPI_ID); $('upicp').textContent = 'Copied'; } catch (e) {} };
  if (C.UPI_QR_IMAGE) return;
  const draw = () => { const q = qrcode(0, 'M'); q.addData(upiLink()); q.make(); $('upiqr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); };
  if (window.qrcode) return draw();
  const s = document.createElement('script'); s.src = 'vendor/qrcode.js'; s.onload = draw;
  s.onerror = () => { $('upiqr').textContent = 'QR unavailable. Use the UPI ID.'; };
  document.head.appendChild(s);
}
function loadPayPal() {
  if (window.paypal) return Promise.resolve();
  return new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = 'https://www.paypal.com/sdk/js?client-id=' + encodeURIComponent(C.PAYPAL_CLIENT_ID) + '&currency=USD&intent=capture';
    s.onload = ok; s.onerror = () => bad(new Error('PayPal could not load. Check your connection or ad blocker.'));
    document.head.appendChild(s);
  });
}
async function paypalButtons() {
  const box = $('ppb'), er = () => $('perr');
  try { await loadPayPal(); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  if (!$('ppb')) return;
  box.innerHTML = '';
  paypal.Buttons({
    style: { layout: 'vertical', shape: 'pill' },
    createOrder: async () => (await callFn('paypal-create-order', { course_id: COURSE.id, code: appliedCode() })).order_id,
    onApprove: async d => {
      er().className = 'err ok'; er().textContent = 'Payment approved. Confirming...';
      try { await callFn('paypal-capture-order', { order_id: d.orderID }); await waitForEnrolment(); }
      catch (e) { er().className = 'err'; er().textContent = e.message; }
    },
    onCancel: () => { er().className = 'err'; er().textContent = 'Payment cancelled.'; },
    onError: e => { er().className = 'err'; er().textContent = e?.message || 'PayPal payment failed. Please try again.'; }
  }).render('#ppb');
}
async function startPayment() {
  const er = $('perr'), btn = $('pay');
  er.className = 'err'; er.textContent = 'Starting payment...'; btn.disabled = true;
  try {
    if (!window.Razorpay) throw new Error('The payment window could not load. Check your connection or ad blocker and try again.');
    const o = await callFn('create-order', { course_id: COURSE.id, currency: inUsd() ? 'USD' : 'INR', code: appliedCode() });
    const rzp = new Razorpay({
      key: o.key_id, order_id: o.order_id, amount: o.amount, currency: o.currency,
      name: C.COURSE_NAME, description: SITE_NAME().slice(0, 250),
      prefill: { name: profile.full_name || '', email: user.email },
      theme: { color: '#1f6f6a' },
      handler: async resp => {
        er.className = 'err ok'; er.textContent = 'Payment received. Confirming...';
        try { await callFn('verify-payment', resp); await waitForEnrolment(); }
        catch (e) { er.className = 'err'; er.textContent = e.message; btn.disabled = false; }
      },
      modal: { ondismiss: () => { er.textContent = 'Payment cancelled.'; btn.disabled = false; } }
    });
    rzp.on('payment.failed', r => { er.className = 'err'; er.textContent = 'Payment failed: ' + (r.error?.description || 'please try again.'); btn.disabled = false; });
    rzp.open();
    // US$ payments were refused by Razorpay, so the server made a rupee order instead.
    er.className = 'err ok';
    er.textContent = o.fallback ? `US$ payments are not available right now, so you are paying ${cf('price_label') || 'the rupee price'} in Indian rupees. Your bank converts it.` : '';
  } catch (e) { er.className = 'err'; er.textContent = e.message; btn.disabled = false; }
}
// Asks the server to check with Razorpay, for payments whose checkout callback never
// reached this page (e.g. a phone that reloaded after switching to a UPI app).
async function checkPaid() {
  const er = $('perr'), b = $('chk');
  if (b) b.disabled = true;
  er.className = 'err ok'; er.textContent = 'Checking your payment with Razorpay...';
  try {
    const r = await callFn('verify-payment', { check: true });
    if (r.enrolled) { location.hash = '#/home'; return start(); }
    await start();
    if ($('perr') && !enrolled) { $('perr').className = 'err'; $('perr').textContent = 'We could not find a completed payment yet. If money left your account, wait a minute and try again, or contact us.'; }
  } catch (e) { er.className = 'err'; er.textContent = e.message; }
  if ($('chk')) $('chk').disabled = false;
}
async function autoCheckPaid() {
  if (!C.RAZORPAY_ENABLED) return;
  const { data } = await sb.from('orders').select('id').eq('user_id', user.id).eq('provider', 'razorpay').eq('status', 'created').limit(1);
  if (!data || !data.length) return;
  try { const r = await callFn('verify-payment', { check: true }); if (r.enrolled) { location.hash = '#/home'; start(); } } catch (e) {}
}
async function waitForEnrolment() {
  for (let i = 0; i < 10; i++) {
    const { data } = await withCourse(sb.from('enrolments').select('user_id').eq('user_id', user.id)).maybeSingle();
    if (data) { codeUsed(); location.hash = '#/home'; return start(); }
    await new Promise(r => setTimeout(r, 2000));
  }
  enrolView('Your payment is being confirmed. Click "I have already paid" in a minute.');
}

/* ---------- home ---------- */
async function homeView() {
  const done = LESSONS.filter(l => progress.has(l.id)).length, pct = LESSONS.length ? Math.round(done / LESSONS.length * 100) : 0;
  const { data: at } = await withCourse(sb.from('attempts').select('score,total,finished_at').eq('user_id', user.id).not('finished_at', 'is', null));
  const b = bestAttempt(at), best = b ? `${b.score} / ${b.total}` : 'not taken yet';
  const gate = await quizGate();
  shell('home', `<h1>Welcome, ${esc((profile.full_name || '').split(' ')[0] || 'student')}</h1><p class="sub">${esc(SITE_NAME())}${cf('subtitle') ? ' &middot; ' + esc(cf('subtitle')) : ''}</p>
  <div class="card"><b>Your progress: ${done} of ${LESSONS.length} lessons</b><div class="bar"><i style="width:${pct}%"></i></div><span class="sub">Best quiz score: ${best}</span></div>
  <div class="grid">${LESSONS.map(l => `<a class="lesson" href="#/lesson/${l.id}"><b>${lessonNo(l)}. ${esc(l.title)}</b>${progress.has(l.id)?'<span class="tag done">Done</span>':''}<br><small>${l.mins} min</small></a>`).join('')}
  <a class="lesson" href="#/slides"><b>Interactive training slides</b><br><small>Click through the full deck inside the portal</small></a>
  <a class="lesson" href="#/quiz"><b>Final quiz</b>${gate.unlocked ? '' : '<span class="tag warn">Locked</span>'}<br><small>${gate.unlocked ? 'Instant feedback &middot; score saved' : 'Opens after all lessons and slides'}</small></a></div>`);
  referralCard();
}

/* ---------- lesson ---------- */
function lessonView(id) {
  const l = LESSONS.find(x => x.id === id); if (!l) return homeView();
  const idx = LESSONS.indexOf(l), prev = LESSONS[idx - 1], next = LESSONS[idx + 1], done = progress.has(id);
  shell('home', `<p><a href="#/home">&lsaquo; All lessons</a></p><div class="card lesson-body"><h1>${lessonNo(l)}. ${esc(l.title)}</h1><p class="sub">${l.mins} minutes</p>${videoBlock(l)}${l.html}
  <div class="row"><span>${prev?`<a class="btn sec" href="#/lesson/${prev.id}">&lsaquo; Previous</a>`:''}</span>
  <button id="mark" ${done?'class="sec"':''}>${done?'Completed (undo)':'Mark as completed'}</button>
  <span>${next?`<a class="btn" href="#/lesson/${next.id}">Next &rsaquo;</a>`:`<a class="btn" href="#/quiz">Take the quiz</a>`}</span></div></div>${!next && done ? upgradeCard() : ''}`);
  bindLessonFiles(document.querySelector('.lesson-body'));
  bindVideo(document.querySelector('.lesson-body'));
  $('mark').onclick = async () => {
    $('mark').disabled = true;
    const r = done ? await sb.from('lesson_progress').delete().eq('user_id', user.id).eq('lesson_id', id)
                   : await sb.from('lesson_progress').insert({ user_id: user.id, lesson_id: id });
    if (!r.error || r.error.code === '23505') { done ? progress.delete(id) : progress.add(id); lessonView(id); } else { alert(r.error.message); $('mark').disabled = false; }
  };
}

// Files and images the trainer attached in the editor live in the private course-files
// bucket. Links open with a short-lived signed URL; images get one when the page shows.
function bindLessonFiles(root) {
  if (!root) return;
  root.querySelectorAll('a[data-file]').forEach(a => a.onclick = async e => {
    e.preventDefault();
    const { data, error } = await sb.storage.from('course-files').createSignedUrl(a.dataset.file, 300);
    if (error) return alert(error.message);
    window.open(data.signedUrl, '_blank');
  });
  const imgs = [...root.querySelectorAll('img[data-file]')];
  if (imgs.length) sb.storage.from('course-files').createSignedUrls(imgs.map(x => x.dataset.file), 3600).then(({ data }) => {
    (data || []).forEach((u, k) => { if (u.signedUrl) imgs[k].src = u.signedUrl; });
  });
}

/* ---------- quiz ---------- */
// The final quiz opens once every lesson is completed and every slide has been viewed.
// The server (start_attempt) enforces this too; trainers are never locked out.
async function quizGate() {
  if (profile.role === 'trainer') return { unlocked: true };
  const { data, error } = await sb.rpc('quiz_status', courseArg());
  if (!error && data) return data;
  // Older database without slide tracking: check the lessons only.
  const left = LESSONS.filter(l => !progress.has(l.id)).map(l => l.id);
  return { lessons_total: LESSONS.length, lessons_left: left, slides_total: 0, slides_missing: [], unlocked: !left.length };
}
function lockedQuizHtml(g) {
  const left = (g.lessons_left || []).map(id => LESSONS.find(l => l.id === id)).filter(Boolean);
  const miss = g.slides_missing || [], lt = g.lessons_total ?? LESSONS.length, st = g.slides_total || 0;
  const lessonsLine = left.length
    ? `<li><b>Lessons: ${lt - left.length} of ${lt} completed.</b> Still to do: ${left.map(l => `<a href="#/lesson/${l.id}">${lessonNo(l)}. ${esc(l.title)}</a>`).join(', ')}. Open each lesson and click <b>Mark as completed</b>.</li>`
    : `<li><span class="tag done">Done</span> All ${lt} lessons completed.</li>`;
  const slidesLine = !st ? '' : miss.length
    ? `<li><b>Slides: ${st - miss.length} of ${st} viewed.</b> ${miss.length <= 12 ? `Not viewed yet: ${miss.map(n => `<a href="#/slides/${n}">${n}</a>`).join(', ')}.` : ''} <a class="btn sec" href="#/slides/${miss[0]}">Continue slides</a></li>`
    : `<li><span class="tag done">Done</span> All ${st} slides viewed.</li>`;
  return `<h1>Final quiz</h1><div class="card locked"><h2>&#128274; The quiz opens when you finish the course</h2>
  <p class="sub">Complete every lesson and go through all the training slides, then come back here.</p><ul class="todo">${lessonsLine}${slidesLine}</ul></div>`;
}
let QZ = null;
async function quizView() {
  shell('quiz', '<p class="sub">Loading quiz...</p>');
  const gate = await quizGate();
  if (!gate.unlocked) { $('app').querySelector('main').innerHTML = lockedQuizHtml(gate); return; }
  const { data: qs, error } = await withCourse(sb.from('questions').select('*')).order('id');
  if (error) { $('app').querySelector('main').innerHTML = `<div class="card">Could not load questions. ${esc(error.message || '')}</div>`; return; }
  // A course that is still being released has no quiz questions yet: say so instead of showing an error.
  if (!qs?.length) { $('app').querySelector('main').innerHTML = `<h1>Final quiz</h1><div class="card"><p style="margin:0">The final quiz opens when the course is complete. New lessons are added every week, so keep going with the lessons and come back here at the end.</p><p style="margin:12px 0 0"><a class="btn" href="#/home">Back to the lessons</a></p></div>`; return; }
  const { data: aid, error: e2 } = await sb.rpc('start_attempt', courseArg());
  if (e2) { $('app').querySelector('main').innerHTML = `<div class="card">Could not start the quiz. ${esc(e2.message)}</div>`; return; }
  QZ = { qs, aid, i: 0, res: {}, score: 0 };
  quizStep();
}
function quizStep() {
  const { qs, i, res } = QZ;
  if (i >= qs.length) return quizFinish();
  const q = qs[i], r = res[q.id], L = 'ABCD';
  $('app').querySelector('main').innerHTML = `<h1>Final quiz</h1><div class="bar"><i style="width:${i/qs.length*100}%"></i></div>
  <div class="meta"><span>Question ${i+1} of ${qs.length}</span><span>Score: ${QZ.score}</span></div>
  <div class="card"><p class="q">${esc(q.question)}</p>
  ${q.options.map((o, k) => `<button class="opt ${r ? (k===r.correct_index?'good':(k===r.choice?'bad':'')) : ''}" data-k="${k}" ${r?'disabled':''}>${L[k]}.&nbsp; ${esc(o)}</button>`).join('')}
  ${r ? `<div class="fb"><b>${r.correct?'Correct!':'Not quite.'}</b> ${r.correct?'':`The answer is ${L[r.correct_index]}. `}${esc(r.explanation)}</div>` : ''}
  <div class="row"><button class="sec" id="pv" ${i===0?'disabled':''}>&lsaquo; Previous</button><button id="nx" ${r?'':'disabled'}>${i===qs.length-1?'See result':'Next &rsaquo;'}</button></div></div>`;
  document.querySelectorAll('.opt').forEach(b => b.onclick = async () => {
    document.querySelectorAll('.opt').forEach(x => x.disabled = true);
    const { data, error } = await sb.rpc('answer_question', { p_attempt: QZ.aid, p_question: q.id, p_choice: +b.dataset.k });
    if (error) { alert(error.message); return quizStep(); }
    QZ.res[q.id] = data; if (data.correct) QZ.score++; quizStep();
  });
  $('pv').onclick = () => { QZ.i--; quizStep(); };
  $('nx').onclick = () => { QZ.i++; quizStep(); };
}
async function quizFinish() {
  const { data, error } = await sb.rpc('finish_attempt', { p_attempt: QZ.aid });
  if (error) { alert(error.message); return; }
  const s = data.score, t = data.total;
  const m = passed({ score: s, total: t }) ? 'Excellent! You already have the consultant mindset. Ready for Power BI Desktop.' : s * 2 >= t ? 'Solid! You are starting to think business-first. Review the questions you missed.' : (COURSE.id === 1 ? 'Good start! Revisit the 10-step framework (lesson 4), then try again.' : 'Good start! Review the lessons, then try again.');
  const dots = QZ.qs.map((q, k) => `<div class="dot" style="background:${QZ.res[q.id]?.correct?'#3ddc97':'#ff6b7a'}">${k+1}</div>`).join('');
  $('app').querySelector('main').innerHTML = `<div class="card res"><div>Your score (saved)</div><div class="big">${s} / ${t}</div><div class="dots">${dots}</div><p style="font-size:20px">${m}</p>
  <button id="again">Try again</button> <a class="btn sec" href="#/home">Back to lessons</a></div>`;
  $('again').onclick = quizView;
}

/* ---------- trainer ---------- */
let batchFilter = '';
const reloadTrainer = () => trainerView().then(trainerSubs).then(emailSettingsCard).then(growthTrainerCard).then(acquisitionCard);
async function trainerView() {
  shell('trainer', '<p class="sub">Loading students...</p>');
  const slidesTotal = hasCourses ? (COURSE.slide_count || 0) : 0;
  const [p, a, l, en, bt, sp] = await Promise.all([
    sb.from('profiles').select('id,full_name,email,role,created_at').order('created_at'),
    withCourse(sb.from('attempts').select('user_id,score,total,finished_at').not('finished_at', 'is', null)).order('finished_at', { ascending: false }),
    sb.from('lesson_progress').select('user_id,lesson_id'),
    withCourse(sb.from('enrolments').select('*')),
    hasCourses ? sb.from('batches').select('*').eq('course_id', COURSE.id).order('created_at') : Promise.resolve({ data: [] }),
    slidesTotal ? sb.from('slide_progress').select('user_id,seen').eq('course_id', COURSE.id) : Promise.resolve({ data: [] })]);
  const err = p.error || a.error || l.error || en.error;
  if (err) { $('app').querySelector('main').innerHTML = `<div class="card">${esc(err.message)}</div>`; return; }
  const batches = bt.data || [], bname = id => esc((batches.find(x => x.id === id) || {}).name || '');
  if (batchFilter && batchFilter !== 'none' && !batches.some(x => String(x.id) === batchFilter)) batchFilter = '';
  let students = p.data.filter(x => x.role === 'student');
  const enr = id => en.data.find(x => x.user_id === id);
  if (batchFilter === 'none') students = students.filter(s => enr(s.id) && !enr(s.id).batch_id);
  else if (batchFilter) students = students.filter(s => enr(s.id) && String(enr(s.id).batch_id) === batchFilter);
  const batchSelect = (e, uid) => !hasCourses ? '' : `<select class="bsel mini-select" data-u="${uid}"><option value="">No batch</option>${batches.map(x => `<option value="${x.id}"${e.batch_id === x.id ? ' selected' : ''}>${esc(x.name)}${x.active ? '' : ' (closed)'}</option>`).join('')}</select>`;
  const rows = students.map(s => {
    const at = a.data.filter(x => x.user_id === s.id), done = l.data.filter(x => x.user_id === s.id && LESSONS.some(y => y.id === x.lesson_id)).length;
    const best = at.length ? Math.max(...at.map(x => x.score)) : null;
    const e = enr(s.id);
    const seen = ((sp.data || []).find(x => x.user_id === s.id)?.seen || []).filter(n => n <= slidesTotal).length;
    const access = e ? (e.source !== 'manual' ? (e.source === 'paypal' ? 'Paid (PayPal)' : e.source === 'free' ? 'Joined free' : 'Paid') : `Free <a href="#" class="rv" data-u="${s.id}">remove</a>`) : `<a href="#" class="gv" data-u="${s.id}">Give free access</a>`;
    return `<tr><td>${esc(s.full_name || '-')}</td><td>${esc(s.email)}</td><td>${access}</td>${hasCourses ? `<td>${e ? batchSelect(e, s.id) : '-'}</td>` : ''}<td>${done} / ${LESSONS.length}</td>${slidesTotal ? `<td>${seen} / ${slidesTotal}</td>` : ''}<td>${at.length}</td><td>${best === null ? '-' : best + ' / ' + at[0].total}</td><td>${at.length ? fmt(at[0].finished_at) : '-'}</td></tr>`;
  }).join('');
  const name = id => esc(p.data.find(x => x.id === id)?.full_name || p.data.find(x => x.id === id)?.email || '-');
  const hist = a.data.slice(0, 30).map(x => `<tr><td>${name(x.user_id)}</td><td>${x.score} / ${x.total}</td><td>${fmt(x.finished_at)}</td></tr>`).join('');
  const enrolledCount = p.data.filter(x => x.role === 'student' && enr(x.id)).length;
  $('app').querySelector('main').innerHTML = `<h1>Trainer view</h1><p class="sub">${esc(SITE_NAME())} &middot; ${enrolledCount} enrolled${visibleCourses().length > 1 ? ' &middot; <a href="#/courses">switch course</a>' : ''}</p>
  ${hasCourses ? `<div class="card" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:14px 22px"><label style="margin:0">Show</label>
    <select id="bfilter" class="mini-select"><option value="">All students</option><option value="none"${batchFilter === 'none' ? ' selected' : ''}>Enrolled, no batch</option>${batches.map(x => `<option value="${x.id}"${String(x.id) === batchFilter ? ' selected' : ''}>Batch: ${esc(x.name)}</option>`).join('')}</select>
    <small class="sub" style="margin:0">Free access is given for this course${batchFilter && batchFilter !== 'none' ? `, straight into the batch ${bname(+batchFilter)}` : ''}.</small></div>` : ''}
  <div class="card scroll"><table><tr><th>Name</th><th>Email</th><th>Access</th>${hasCourses ? '<th>Batch</th>' : ''}<th>Lessons done</th>${slidesTotal ? '<th>Slides seen</th>' : ''}<th>Quiz attempts</th><th>Best score</th><th>Last attempt</th></tr>${rows || `<tr><td colspan="9">No students${batchFilter ? ' in this view' : ' yet'}.</td></tr>`}</table><div class="err" id="terr"></div></div>
  ${hasCourses ? batchesCard(batches) : ''}
  <div class="card scroll"><h2>Recent quiz attempts</h2><table><tr><th>Student</th><th>Score</th><th>Finished</th></tr>${hist || '<tr><td colspan="3">None yet.</td></tr>'}</table></div>
  <div class="card"><h2>Course content</h2><p class="sub" style="margin-bottom:10px">Add or change lessons, quiz questions, slides and courses in the editor.</p><a class="btn" href="#/editor">Open the editor</a></div>`;
  if ($('bfilter')) $('bfilter').onchange = e => { batchFilter = e.target.value; reloadTrainer(); };
  document.querySelectorAll('.bsel').forEach(x => x.onchange = async () => {
    const { error } = await sb.rpc('set_enrolment_batch', { p_user: x.dataset.u, p_course: COURSE.id, p_batch: x.value ? +x.value : null });
    if (error) { $('terr').textContent = error.message; return; }
    $('terr').className = 'err ok'; $('terr').textContent = 'Batch saved.';
  });
  document.querySelectorAll('.gv').forEach(x => x.onclick = async ev => {
    ev.preventDefault();
    const row = courseRow({ user_id: x.dataset.u, source: 'manual' });
    if (hasCourses && batchFilter && batchFilter !== 'none') row.batch_id = +batchFilter;
    const r = await sb.from('enrolments').insert(row);
    if (r.error) return alert(r.error.message);
    reloadTrainer();
  });
  document.querySelectorAll('.rv').forEach(x => x.onclick = async ev => {
    ev.preventDefault();
    if (!confirm(`Remove free access to ${SITE_NAME()} for this student?`)) return;
    const r = await withCourse(sb.from('enrolments').delete().eq('user_id', x.dataset.u).eq('source', 'manual'));
    if (r.error) return alert(r.error.message);
    reloadTrainer();
  });
  bindBatches(batches);
}
function batchesCard(batches) {
  return `<div class="card"><h2>Batches</h2><p class="sub" style="margin-bottom:10px">Group the students of this course, for example by start date. Pick a batch for each student in the table above.</p>
  ${batches.length ? `<table>${batches.map(b => `<tr><td><b>${esc(b.name)}</b>${b.starts_on ? `<br><small class="sub">Starts ${new Date(b.starts_on + 'T00:00').toLocaleDateString('en-GB', { dateStyle: 'medium' })}</small>` : ''}</td>
    <td>${b.active ? '<span class="tag done">Open</span>' : '<span class="tag">Closed</span>'}</td><td style="white-space:nowrap"><a href="#" class="btog" data-b="${b.id}">${b.active ? 'Close' : 'Reopen'}</a> &middot; <a href="#" class="bdel" data-b="${b.id}">Delete</a></td></tr>`).join('')}</table>` : ''}
  <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin-top:10px"><div style="flex:2;min-width:200px"><label>New batch name</label><input id="bnm" maxlength="80" placeholder="e.g. January 2027 weekend"></div>
  <div style="flex:1;min-width:150px"><label>Start date (optional)</label><input id="bst" type="date"></div><button id="badd" style="margin-bottom:12px">Add batch</button></div><div class="err" id="berr"></div></div>`;
}
function bindBatches(batches) {
  if (!$('badd')) return;
  $('badd').onclick = async () => {
    const nm = $('bnm').value.trim(), er = $('berr');
    if (!nm) { er.textContent = 'Give the batch a name.'; return; }
    const { error } = await sb.from('batches').insert({ course_id: COURSE.id, name: nm, starts_on: $('bst').value || null });
    if (error) { er.textContent = error.message; return; }
    reloadTrainer();
  };
  document.querySelectorAll('.btog').forEach(a => a.onclick = async e => {
    e.preventDefault(); const b = batches.find(x => x.id === +a.dataset.b);
    const { error } = await sb.from('batches').update({ active: !b.active }).eq('id', b.id);
    if (error) return alert(error.message);
    reloadTrainer();
  });
  document.querySelectorAll('.bdel').forEach(a => a.onclick = async e => {
    e.preventDefault();
    if (!confirm('Delete this batch? Its students stay enrolled, just without a batch.')) return;
    const { error } = await sb.from('batches').delete().eq('id', +a.dataset.b);
    if (error) return alert(error.message);
    reloadTrainer();
  });
}

/* ---------- all courses ---------- */
async function coursesView() {
  const list = visibleCourses(), isT = profile.role === 'trainer';
  // Show the price on every card, for the trainer too, so they see what students see.
  const price = c => inUsd(c)
    ? `<b style="color:var(--yel)">${esc(usdLabel(c.price_usd))}</b>${usdOk(c.regular_price_usd) ? ` <span class="later">later ${esc(usdLabel(c.regular_price_usd))}</span>` : ''}`
    : c.price_label
    ? `<b style="color:var(--yel)">${esc(c.price_label)}</b>${c.regular_price_label ? ` <span class="later">later ${esc(c.regular_price_label)}</span>` : ''}`
    : (isT ? '<span class="tag warn">No price set</span>' : '');
  const body = `<h1>Courses</h1><p class="sub">Choose a course to open, or see what is inside before you join.</p>${currencySwitch(list.some(c => usdOk(c.price_usd)))}
  <div class="grid">${list.map(c => {
    const mine = MYCOURSES.has(c.id) || profile.role === 'trainer';
    return `<a class="lesson course${COURSE && c.id === COURSE.id ? ' cur' : ''}" href="#/course/${c.id}"><b>${esc(c.title)}</b>${!c.published ? '<span class="tag warn">Draft</span>' : ''}${MYCOURSES.has(c.id) ? '<span class="tag done">Enrolled</span>' : (isT ? '<span class="tag">Trainer access</span>' : '')}
      ${c.subtitle ? `<br><small>${esc(c.subtitle)}</small>` : ''}<p style="margin:10px 0 0">${price(c)} ${mine ? '<span class="btn sec mini">Open</span>' : '<span class="btn mini">View and join</span>'}</p></a>`;
  }).join('') || '<p class="sub">No courses yet.</p>'}</div>`;
  if (enrolled || profile.role === 'trainer') { shell('courses', body); bindCurrencySwitch(coursesView); return; }
  $('app').innerHTML = `<header>${logo()}<nav></nav><div class="who">${esc(profile.full_name || profile.email)} &nbsp;<button class="sec" style="padding:5px 14px;font-size:13px" id="out">Sign out</button></div></header><main>${body}</main>${footer()}`;
  $('out').onclick = async () => { await sb.auth.signOut(); };
  bindCurrencySwitch(coursesView);
}

/* ---------- homework ---------- */
function bindDownloads() {
  document.querySelectorAll('.dl').forEach(a => a.onclick = async e => {
    e.preventDefault();
    const { data, error } = await sb.storage.from('homework').createSignedUrl(a.dataset.p, 120);
    if (error) return alert(error.message);
    window.open(data.signedUrl, '_blank');
  });
}
async function homeworkView() {
  shell('homework', '<p class="sub">Loading...</p>');
  const { data: subs } = await withCourse(sb.from('submissions').select('*').eq('user_id', user.id)).order('created_at', { ascending: false });
  const rows = (subs || []).map(s => `<div class="sub-item"><div class="row" style="margin:0;align-items:center"><span><b>${esc(s.file_name)}</b> ${reviewTag(s)}<br><small class="sub">Uploaded ${fmt(s.created_at)}${s.note ? ' &middot; your note: ' + esc(s.note) : ''}</small></span>
    <a href="#" class="dl btn sec" style="padding:6px 16px;font-size:14px" data-p="${esc(s.file_path)}">Download</a></div>
    ${s.review_status ? `<div class="fb"><b>Trainer feedback${s.grade ? ' &middot; Grade: ' + esc(s.grade) : ''}</b><br>${s.feedback ? nl2br(s.feedback) : '<span class="sub">No comments.</span>'}<br><small class="sub">Reviewed ${fmt(s.reviewed_at)}</small></div>` : ''}</div>`).join('');
  $('app').querySelector('main').innerHTML = `<h1>Homework</h1><p class="sub">Upload your one-page requirement document (PDF, Word or image, max 10 MB). Your trainer will review it and the feedback appears here.</p>
  <div class="card"><label>File</label><input type="file" id="hf" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"><label>Note to trainer (optional)</label><input id="hn" maxlength="200">
  <div class="err" id="herr"></div><button id="hup">Upload</button></div>
  <div class="card"><h2>My submissions</h2>${rows || '<p class="sub" style="margin:0">Nothing uploaded yet.</p>'}</div>`;
  bindDownloads();
  $('hup').onclick = async () => {
    const f = $('hf').files[0], er = $('herr'); er.className = 'err';
    if (!f) { er.textContent = 'Choose a file first.'; return; }
    if (f.size > 10 * 1024 * 1024) { er.textContent = 'File is larger than 10 MB.'; return; }
    er.textContent = 'Uploading...'; $('hup').disabled = true;
    const path = user.id + '/' + Date.now() + '_' + f.name.replace(/[^A-Za-z0-9._-]/g, '_');
    const up = await sb.storage.from('homework').upload(path, f);
    if (up.error) { er.textContent = up.error.message; $('hup').disabled = false; return; }
    const ins = await sb.from('submissions').insert(courseRow({ user_id: user.id, file_path: path, file_name: f.name, note: $('hn').value.trim() }));
    if (ins.error) { er.textContent = ins.error.message; $('hup').disabled = false; return; }
    homeworkView();
  };
}
const nl2br = t => esc(t).replace(/\n/g, '<br>');
function reviewTag(s) {
  if (s.review_status === 'approved') return '<span class="tag done">Approved</span>';
  if (s.review_status === 'needs_changes') return '<span class="tag warn">Needs changes</span>';
  return '<span class="tag">Waiting for review</span>';
}
async function trainerSubs() {
  const [s, p] = await Promise.all([withCourse(sb.from('submissions').select('*')).order('created_at', { ascending: false }).limit(100), sb.from('profiles').select('id,full_name,email')]);
  if (s.error || !location.hash.startsWith('#/trainer')) return;
  const nm = id => { const x = (p.data || []).find(y => y.id === id); return esc(x ? (x.full_name || x.email) : '-'); };
  const waiting = s.data.filter(x => !x.review_status).length;
  const rows = s.data.map((x, i) => `<tr><td>${nm(x.user_id)}</td><td>${esc(x.file_name)}${x.note ? `<br><small class="sub">${esc(x.note)}</small>` : ''}</td><td>${fmt(x.created_at)}</td><td>${reviewTag(x)}${x.grade ? `<br><small>Grade: ${esc(x.grade)}</small>` : ''}</td>
    <td style="white-space:nowrap"><a href="#" class="dl" data-p="${esc(x.file_path)}">Download</a> &middot; <a href="#" class="rvw" data-i="${i}">${x.review_status ? 'Edit review' : 'Review'}</a></td></tr>
    <tr class="rvrow" id="rvrow${i}" hidden><td colspan="5"><div class="rvbox">
      <label>Result</label><select id="rvs${i}"><option value="approved"${x.review_status === 'approved' ? ' selected' : ''}>Approved</option><option value="needs_changes"${x.review_status === 'needs_changes' ? ' selected' : ''}>Needs changes (ask to upload again)</option></select>
      <label>Grade (optional, e.g. 8/10 or A)</label><input id="rvg${i}" maxlength="40" value="${esc(x.grade || '')}">
      <label>Feedback for the student</label><textarea id="rvf${i}" rows="5" maxlength="4000">${esc(x.feedback || '')}</textarea>
      <div class="err" id="rve${i}"></div><button class="rvsave" data-i="${i}">Save review</button> ${x.review_status ? `<button class="sec rvclear" data-i="${i}">Clear review</button>` : ''}</div></td></tr>`).join('');
  $('app').querySelector('main').insertAdjacentHTML('beforeend', `<div class="card scroll" id="hwcard"><h2>Homework submissions</h2><p class="sub" style="margin-bottom:8px">${waiting} waiting for review</p><table><tr><th>Student</th><th>File</th><th>Uploaded</th><th>Status</th><th></th></tr>${rows || '<tr><td colspan="5">None yet.</td></tr>'}</table></div>`);
  bindDownloads();
  const save = async (i, status) => {
    const x = s.data[i], er = $('rve' + i);
    er.className = 'err ok'; er.textContent = 'Saving...';
    const { error } = await sb.rpc('review_submission', { p_file_path: x.file_path, p_status: status,
      p_grade: status ? $('rvg' + i).value : null, p_feedback: status ? $('rvf' + i).value : null });
    if (error) { er.className = 'err'; er.textContent = error.message; return; }
    $('hwcard').remove(); trainerSubs();
  };
  document.querySelectorAll('.rvw').forEach(a => a.onclick = e => { e.preventDefault(); const r = $('rvrow' + a.dataset.i); r.hidden = !r.hidden; });
  document.querySelectorAll('.rvsave').forEach(b => b.onclick = () => save(+b.dataset.i, $('rvs' + b.dataset.i).value));
  document.querySelectorAll('.rvclear').forEach(b => b.onclick = () => { if (confirm('Remove this review? The student will see "Waiting for review" again.')) save(+b.dataset.i, null); });
}

/* ---------- slides (view only) ---------- */
// The deck is stored as images in the private course-files bucket (slides/ folder), with
// manifest.json describing the clickable areas: slide jumps (Prev, Menu, Next...) and
// "reveal" buttons. Each slide has a "before" image with the hidden answers removed and a
// "-full" image; a reveal copies just that region of the full image on top.
// Images are fetched with short-lived signed URLs, so there is no file to download, but
// anyone can still take a screenshot of what is on screen.
const slideDir = () => coursePrefix() + 'slides/';
let DECK = null;
const pad2 = n => String(n).padStart(2, '0');
async function loadDeck(force) {
  if (DECK && !force && DECK.course === COURSE.id && Date.now() - DECK.at < 50 * 60 * 1000) return DECK;
  const SLIDE_DIR = slideDir();
  const { data: blob, error } = await sb.storage.from('course-files').download(SLIDE_DIR + 'manifest.json');
  if (error) throw new Error(/not.?found|404|Object/i.test(error.message || '') ? 'missing' : error.message);
  const man = JSON.parse(await blob.text());
  // Plain image decks (made in the editor) have no "-full" images, because they have no reveals.
  const paths = man.slides.flatMap((_, i) => [SLIDE_DIR + `slide-${pad2(i + 1)}.webp`, man.full === false ? null : SLIDE_DIR + `slide-${pad2(i + 1)}-full.webp`]);
  const { data: urls, error: e2 } = await sb.storage.from('course-files').createSignedUrls(paths.filter(Boolean), 3600);
  if (e2) throw new Error(e2.message);
  const u = Object.fromEntries(urls.map(x => [x.path, x.signedUrl]));
  DECK = { at: Date.now(), course: COURSE.id, man, base: i => u[paths[i * 2]], full: i => u[paths[i * 2 + 1]] };
  return DECK;
}
function watermark() {
  const t = esc((profile.full_name ? profile.full_name + ' · ' : '') + user.email);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="220"><text x="210" y="110" fill="white" fill-opacity="0.13" font-family="Arial" font-size="16" text-anchor="middle" transform="rotate(-24 210 110)">${t}</text></svg>`;
  return `url('data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg).replace(/'/g, '%27')}')`;
}
const pct = v => (v * 100).toFixed(3) + '%';
function boxStyle(b) { return `left:${pct(b[0])};top:${pct(b[1])};width:${pct(b[2])};height:${pct(b[3])}`; }
function revealStyle(b, url) {
  const [x, y, w, h] = b, px = w < 1 ? x / (1 - w) : 0, py = h < 1 ? y / (1 - h) : 0;
  return `${boxStyle(b)};background-image:url('${url}');background-size:${(100 / w).toFixed(3)}% ${(100 / h).toFixed(3)}%;background-position:${pct(px)} ${pct(py)}`;
}
let slideState = { n: 1, shown: new Set(), keys: null };
// Remember which slides a student has opened, so the final quiz can unlock.
const SEEN = new Set();
function markSlideSeen(n) {
  if (!hasCourses || profile.role === 'trainer') return;
  const k = COURSE.id + ':' + n; if (SEEN.has(k)) return; SEEN.add(k);
  sb.rpc('mark_slide_seen', { p_course: COURSE.id, p_slide: n }).then(({ error }) => { if (error) SEEN.delete(k); });
}
// Full screen: the browser's own full screen where it is allowed. iPhone Safari has no full
// screen for anything but videos, and in-app browsers (WhatsApp, Instagram...) often refuse it,
// so there the deck fills the window instead.
const fullEl = () => document.fullscreenElement || document.webkitFullscreenElement;
function syncFullBtn() {
  const b = $('sfs'); if (b) b.textContent = fullEl() || $('deck')?.classList.contains('fake-fs') ? 'Exit full screen' : 'Full screen';
}
function setFakeFull(on) {
  $('deck')?.classList.toggle('fake-fs', on);
  document.documentElement.classList.toggle('deck-lock', on);
  syncFullBtn();
}
async function toggleDeckFull() {
  const deck = $('deck'); if (!deck) return;
  if (deck.classList.contains('fake-fs')) return setFakeFull(false);
  if (fullEl()) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  const req = deck.requestFullscreen || deck.webkitRequestFullscreen;
  if (req && (document.fullscreenEnabled || document.webkitFullscreenEnabled)) {
    try {
      await req.call(deck);
      // Older Safari returns nothing and can fail silently, so check that it really happened.
      if (!fullEl()) await new Promise(r => setTimeout(r, 300));
      if (!fullEl()) throw new Error('not allowed');
      // Phones: show the slides sideways where the browser allows it (Android Chrome).
      screen.orientation?.lock?.('landscape').catch(() => {});
      return;
    } catch (e) { /* refused: fall back to filling the window */ }
  }
  setFakeFull(true);
}
['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, syncFullBtn));
async function slidesView(n) {
  const already = $('stage');
  if (!already) shell('slides', '<p class="sub">Loading slides...</p>');
  let d;
  try { d = await loadDeck(); }
  catch (e) {
    const main = $('app').querySelector('main');
    main.innerHTML = `<h1>Training slides</h1><div class="card">${e.message === 'missing'
      ? (profile.role === 'trainer' ? 'No slides uploaded yet. Upload them from the Trainer page (Course slides).' : 'The slides will appear here soon.')
      : 'Could not load the slides. ' + esc(e.message)}</div>`;
    return;
  }
  const count = d.man.slides.length;
  n = Math.min(Math.max(1, n), count);
  if (slideState.n !== n) slideState = { n, shown: new Set(), keys: slideState.keys };
  const s = d.man.slides[n - 1], i = n - 1;
  const hot = s.links.map(l => `<button class="hs" data-to="${l.to + 1}" style="${boxStyle(l.box)}" aria-label="Go to slide ${l.to + 1}"></button>`).join('')
    + s.reveals.map((r, k) => r.trigger ? `<button class="hs rv" data-r="${k}" style="${boxStyle(r.trigger)}" aria-label="Reveal"></button>` : '').join('');
  const shown = [...slideState.shown].flatMap(k => s.reveals[k].show.map(b => `<div class="rvl" style="${revealStyle(b, d.full(i))}"></div>`)).join('');
  const inner = `<div class="stage" id="stage" style="background-image:url('${d.base(i)}')">${shown}${hot}<div class="wm" style="background-image:${watermark()}"></div></div>
  <div class="deckbar"><button class="sec" id="sp" ${n === 1 ? 'disabled' : ''}>&lsaquo; Prev</button>
  <span>Slide ${n} / ${count}</span>
  <button class="sec" id="sfs">Full screen</button>${s.reveals.length ? '<button class="sec" id="srs">Hide answers</button>' : ''}
  <button id="sn" ${n === count ? 'disabled' : ''}>Next &rsaquo;</button></div><p class="turn">Turn your phone sideways for bigger slides.</p>`;
  // Keep #deck itself in place between slides so full screen stays on.
  if (already && $('deck')) $('deck').innerHTML = inner;
  else {
    $('app').querySelector('main').innerHTML = `<h1>Training slides</h1><p class="sub">Click the buttons on the slides just like in PowerPoint. Use the arrow keys to move, F for full screen. The slides are for viewing in the portal only.</p><div class="deck" id="deck">${inner}</div>`;
    ['contextmenu', 'dragstart', 'selectstart'].forEach(ev => $('deck').addEventListener(ev, e => e.preventDefault()));
  }
  const deck = $('deck'), stage = $('stage');
  const go = m => { if (m !== n && m >= 1 && m <= count) { history.replaceState(null, '', '#/slides/' + m); slidesView(m); } };
  deck.querySelectorAll('.hs[data-to]').forEach(b => b.onclick = () => go(+b.dataset.to));
  deck.querySelectorAll('.hs.rv').forEach(b => b.onclick = () => {
    const k = +b.dataset.r; if (slideState.shown.has(k)) return;
    slideState.shown.add(k);
    s.reveals[k].show.forEach(x => b.insertAdjacentHTML('beforebegin', `<div class="rvl in" style="${revealStyle(x, d.full(i))}"></div>`));
  });
  $('sp').onclick = () => go(n - 1); $('sn').onclick = () => go(n + 1);
  if ($('srs')) $('srs').onclick = () => { slideState.shown.clear(); stage.querySelectorAll('.rvl').forEach(x => x.remove()); };
  $('sfs').onclick = toggleDeckFull; syncFullBtn();
  let tx = null;
  stage.ontouchstart = e => { tx = e.touches[0].clientX; };
  stage.ontouchend = e => { if (tx === null) return; const dx = e.changedTouches[0].clientX - tx; tx = null; if (Math.abs(dx) > 60) go(dx < 0 ? n + 1 : n - 1); };
  if (!slideState.keys) {
    slideState.keys = e => {
      if (!$('stage') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
      const cur = slideState.n;
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); go2(cur + 1); }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go2(cur - 1); }
      else if (e.key === 'f' || e.key === 'F') $('sfs')?.click();
      else if (e.key === 'Escape' && $('deck')?.classList.contains('fake-fs')) setFakeFull(false);
    };
    const go2 = m => { if (DECK && m >= 1 && m <= DECK.man.slides.length) { history.replaceState(null, '', '#/slides/' + m); slidesView(m); } };
    document.addEventListener('keydown', slideState.keys);
  }
  markSlideSeen(n);
  // warm the cache for the next slide
  if (n < count) { new Image().src = d.base(i + 1); }
  if (s.reveals.length) { new Image().src = d.full(i); }
}

/* trainer: upload the slide images and manifest.json produced from the PPTX */
function slidesUploadCard() {
  return `<div class="card"><h2>Course slides</h2>
  <p class="sub" style="margin-bottom:10px"><b>Easiest:</b> in PowerPoint choose <b>File &gt; Export &gt; PNG</b> (all slides), then select all the exported images here. They are shown in name order (Slide1, Slide2, ...).<br>
  <b>Interactive deck:</b> select every file from the converted <b>slides</b> folder, including manifest.json, to keep the clickable buttons and reveals.<br>Uploading again replaces the old slides.</p>
  <input type="file" id="sfiles" multiple accept=".webp,.png,.jpg,.jpeg,.json">
  <button id="sup">Upload slides</button> <a class="btn sec" href="#/slides">Open slides</a><div class="err" id="serr"></div></div>`;
}
// Plain images are resized to at most 1920 px wide and saved as WebP so they load fast.
function toWebp(file) {
  return new Promise((ok, bad) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1920 / img.naturalWidth), cv = document.createElement('canvas');
      cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      cv.toBlob(b => b ? ok(b) : bad(new Error('Could not read ' + file.name)), 'image/webp', 0.86);
    };
    img.onerror = () => bad(new Error(`"${file.name}" is not an image`));
    img.src = url;
  });
}
const natural = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
function bindSlidesUpload() {
  if (!$('sup')) return;
  $('sup').onclick = async () => {
    const files = [...$('sfiles').files], er = $('serr'); er.className = 'err';
    if (!files.length) { er.textContent = 'Choose the slide files first.'; return; }
    const interactive = files.some(f => f.name === 'manifest.json');
    let uploads, slideCount;
    if (interactive) {
      const bad = files.find(f => !/^(slide-\d{2}(-full)?\.(webp|png|jpg)|manifest\.json)$/.test(f.name));
      if (bad) { er.textContent = `"${bad.name}" is not a slide file. Select only the files from the slides folder.`; return; }
      try { slideCount = JSON.parse(await files.find(f => f.name === 'manifest.json').text()).slides.length; }
      catch (e) { er.textContent = 'manifest.json could not be read.'; return; }
      // images first, manifest last, so students never see a manifest without its images
      uploads = files.sort((x, y) => (x.name === 'manifest.json') - (y.name === 'manifest.json'))
        .map(f => ({ name: f.name, get: async () => f, type: f.type || (f.name.endsWith('.json') ? 'application/json' : 'image/webp') }));
    } else {
      const imgs = files.filter(f => /\.(png|jpe?g|webp)$/i.test(f.name)).sort(natural);
      if (imgs.length !== files.length) { er.textContent = 'Select only images (PNG, JPG or WebP).'; return; }
      if (imgs.length > 99) { er.textContent = 'A deck can have at most 99 slides.'; return; }
      const man = { full: false, slides: imgs.map(() => ({ links: [], reveals: [] })) };
      slideCount = imgs.length;
      uploads = imgs.map((f, i) => ({ name: `slide-${pad2(i + 1)}.webp`, get: () => toWebp(f), type: 'image/webp' }))
        .concat([{ name: 'manifest.json', get: async () => new Blob([JSON.stringify(man)], { type: 'application/json' }), type: 'application/json' }]);
    }
    $('sup').disabled = true;
    for (let k = 0; k < uploads.length; k++) {
      er.className = 'err ok'; er.textContent = `Uploading ${k + 1} of ${uploads.length}...`;
      const u = uploads[k];
      try {
        const body = await u.get();
        const r = await sb.storage.from('course-files').upload(slideDir() + u.name, body, { upsert: true, contentType: u.type });
        if (r.error) throw new Error(r.error.message);
      } catch (e) { er.className = 'err'; er.textContent = `${u.name}: ${e.message}`; $('sup').disabled = false; return; }
    }
    // The final quiz needs students to see every slide, so the course keeps the slide count.
    if (hasCourses) {
      const r = await sb.from('courses').update({ slide_count: slideCount }).eq('id', COURSE.id);
      if (!r.error) COURSE.slide_count = slideCount;
    }
    DECK = null; er.className = 'err ok'; er.textContent = `Done. ${interactive ? files.length + ' files' : (uploads.length - 1) + ' slides'} uploaded.`; $('sup').disabled = false;
  };
}

/* ---------- certificate ---------- */
const SITE_URL = () => C.SITE_URL || authRedirect;
async function certView() {
  shell('cert', '<p class="sub">Checking...</p>');
  const { data: at } = await withCourse(sb.from('attempts').select('score,total,finished_at').eq('user_id', user.id).not('finished_at', 'is', null));
  const best = bestAttempt(at), done = LESSONS.filter(l => progress.has(l.id)).length;
  const main = $('app').querySelector('main');
  const eligible = passed(best) && done === LESSONS.length, preview = !eligible && profile.role === 'trainer';
  if (!eligible && !preview) {
    main.innerHTML = `<h1>Certificate</h1><div class="card"><p>To earn your certificate:</p><ul><li>${done === LESSONS.length ? '&#10003;' : '&#10007;'} Complete all ${LESSONS.length} lessons (${done} done)</li><li>${passed(best) ? '&#10003;' : '&#10007;'} Score at least 80% on the quiz (8 out of 10) (best: ${best ? best.score + ' / ' + best.total : 'not taken yet'})</li></ul></div>${reviewCard()}`;
    return;
  }
  // The server checks eligibility again and hands out the certificate ID.
  let cert = null, certErr = '';
  if (eligible) {
    const r = await sb.rpc('issue_certificate', courseArg());
    if (r.error) certErr = r.error.message; else cert = r.data;
  }
  if (!location.hash.startsWith('#/certificate')) return;
  const b = cert || (preview ? { score: 10, total: 10, issued_at: new Date().toISOString(), full_name: profile.full_name || profile.email } : { ...best, issued_at: best.finished_at });
  const id = cert ? cert.id : preview ? 'JBA-SAMPLE' : '';
  const verifyUrl = cert ? SITE_URL() + '#/verify/' + cert.id : '';
  const data = {
    name: b.full_name || profile.full_name || profile.email, session: SITE_NAME(), course: C.COURSE_NAME, sub: cf('subtitle'), trainer: C.TRAINER,
    score: b.score, total: b.total, date: new Date(b.issued_at || b.finished_at).toLocaleDateString('en-GB', { dateStyle: 'long' }),
    id, verifyUrl, verifyText: cert ? SITE_URL().replace(/^https?:\/\//, '') + '#/verify' : '', sample: preview
  };
  const vt = CERT.videoType(), vext = vt && vt.startsWith('video/mp4') ? 'MP4' : 'WebM';
  main.innerHTML = `${preview ? '<p class="sub" style="text-align:center">Trainer preview with a sample score. Students see their own certificate, with a real ID and QR code, only after completing all lessons and scoring 8/10 or more.</p>' : ''}
  ${certErr ? `<div class="card err" style="color:var(--red)">Your certificate ID could not be created right now (${esc(certErr)}). You can still download the certificate, but it will not have an ID. Please try again later.</div>` : ''}
  <div class="certwrap play" id="certwrap"><canvas id="certcv" role="img" aria-label="${esc(`Certificate of Participation. ${data.name} has taken part in and completed the ${data.session}, with a quiz score of ${data.score} out of ${data.total}. ${data.date}. Certificate ID ${id}.`)}"></canvas></div>
  <div class="certbar"><button class="sec" id="replay">Replay animation</button>
  <button id="dlpdf">Download PDF</button>
  ${vt ? `<button id="dlvid">Download video (${vext})</button>` : ''}</div>
  <p class="sub" id="certmsg" style="text-align:center;font-size:14px">${vt ? `The video is recorded live in your browser and takes about 7 seconds. Keep this tab open while it records.${vext === 'WebM' ? ' Your browser saves videos as WebM. For an MP4 file, use Chrome or Edge.' : ''}` : 'Video download needs Chrome or Edge on a computer. The PDF works everywhere.'}</p>
  ${id && !preview ? `<p class="sub" style="text-align:center;font-size:14px">Certificate ID <b>${esc(id)}</b> &middot; anyone can check it at <a href="${esc(verifyUrl)}" target="_blank" rel="noopener">the verify page</a></p>` : ''}
  <div id="vidbox" class="vidbox" hidden><canvas id="vidcv"></canvas></div>${upgradeCard()}${reviewCard()}`;
  const fileBase = ('Certificate-' + data.name + (id ? '-' + id : '')).replace(/[^A-Za-z0-9-]+/g, '-').replace(/-+/g, '-');
  const player = await CERT.mount($('certcv'), data);
  const replay = () => { player.replay(); confetti(); };
  confetti();
  $('replay').onclick = replay;
  const wrap = $('certwrap');
  wrap.onmousemove = e => {
    const r = wrap.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    wrap.style.transform = `perspective(900px) rotateY(${x * 6}deg) rotateX(${-y * 6}deg)`;
  };
  wrap.onmouseleave = () => { wrap.style.transform = ''; };
  const msg = $('certmsg');
  $('dlpdf').onclick = async () => {
    $('dlpdf').disabled = true;
    try { CERT.save(await CERT.pdfBlob(data), fileBase + '.pdf'); }
    catch (e) { msg.className = 'err'; msg.textContent = 'Could not make the PDF: ' + e.message; }
    $('dlpdf').disabled = false;
  };
  if ($('dlvid')) $('dlvid').onclick = async () => {
    const btn = $('dlvid'); btn.disabled = true; $('vidbox').hidden = false;
    msg.className = 'sub';
    try {
      const v = await CERT.videoBlob(data, $('vidcv'), p => { msg.textContent = `Recording video... ${Math.round(p * 100)}%`; });
      CERT.save(v.blob, fileBase + '.' + v.ext);
      msg.textContent = `Done. Your ${v.ext.toUpperCase()} video has been downloaded.`;
    } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
    btn.disabled = false; $('vidbox').hidden = true;
  };
}

/* ---------- public certificate check (no sign-in needed) ---------- */
async function verifyView(id) {
  id = (id || '').trim().toUpperCase();
  const back = user ? '<a href="#/home">Back to the academy</a>' : '<a href="#/home">Go to the academy</a>';
  const form = `<form id="vf" style="display:flex;gap:8px;flex-wrap:wrap"><input id="vid" placeholder="JBA-XXXX-XXXX" value="${esc(id)}" style="flex:1;min-width:200px;margin:0" autocomplete="off"><button type="submit">Check</button></form>`;
  const page = body => {
    if ($('pubfoot')) $('pubfoot').remove();
    $('app').innerHTML = `<header>${logo()}<div class="who">${back}</div></header>
    <main><h1>Verify a certificate</h1><p class="sub">Enter the certificate ID printed at the bottom of the certificate.</p><div class="card">${form}</div>${body}</main>${footer()}`;
    $('vf').onsubmit = e => { e.preventDefault(); const v = $('vid').value.trim().toUpperCase(); if (v) location.hash = '#/verify/' + encodeURIComponent(v); };
  };
  if (!id) return page('');
  page('<div class="card"><p class="sub" style="margin:0">Checking...</p></div>');
  const { data, error } = await sb.rpc('verify_certificate', { p_id: id });
  if (!isVerify()) return;
  const c = data && data[0];
  if (error) return page(`<div class="card"><p class="err" style="margin:0">Could not check right now. Please try again later.</p></div>`);
  if (!c) return page(`<div class="card verify bad"><h2>&#10007; No certificate found</h2><p style="margin:0">There is no certificate with the ID <b>${esc(id)}</b>. Check that it was typed exactly as printed.</p></div>`);
  if (c.revoked) return page(`<div class="card verify bad"><h2>&#10007; Certificate withdrawn</h2><p style="margin:0">Certificate <b>${esc(c.id)}</b> is no longer valid.</p></div>`);
  page(`<div class="card verify good"><h2>&#10003; Valid certificate</h2><table>
    <tr><th>Name</th><td>${esc(c.full_name)}</td></tr><tr><th>Certificate</th><td>Certificate of Participation</td></tr>
    <tr><th>Course</th><td>${esc(c.session_name)}, ${esc(C.COURSE_NAME)}</td></tr><tr><th>Quiz score</th><td>${c.score} / ${c.total}</td></tr>
    <tr><th>Issued</th><td>${new Date(c.issued_at).toLocaleDateString('en-GB', { dateStyle: 'long' })}</td></tr><tr><th>Trainer</th><td>${esc(C.TRAINER)}</td></tr>
    <tr><th>ID</th><td>${esc(c.id)}</td></tr></table></div>`);
}

// Shown when a student finishes the demo (last lesson and certificate page): the next course,
// from config.js FEATURED_COURSE. Prices come from the course row. Hidden once they own it.
function upgradeCard() {
  const f = C.FEATURED_COURSE, c = f && hasCourses && COURSES.find(x => x.id === +f.ID);
  if (!c || !c.published || c.id === COURSE.id || MYCOURSES.has(c.id)) return '';
  const now = [c.price_label && `<b>${esc(c.price_label)}</b> in India`, usdOk(c.price_usd) && `<b>${esc(usdLabel(c.price_usd))}</b> outside India`].filter(Boolean).join(' &middot; ');
  const later = [c.regular_price_label, usdOk(c.regular_price_usd) && usdLabel(c.regular_price_usd)].filter(Boolean).join(' or ');
  const ask = C.UPI_WHATSAPP && `https://wa.me/${encodeURIComponent(C.UPI_WHATSAPP)}?text=${encodeURIComponent(`Hi Nayan, I finished the ${SITE_NAME()} and have a question about ${c.title}.`)}`;
  return `<div class="card" id="upgrade" style="border-color:var(--cyan)"><h2>Your next step: ${esc(c.title)}</h2>
  <p>Keep going with real business projects, homework reviewed by ${esc(C.TRAINER)} and preparation for the Microsoft PL-300 exam. New modules are added as they are released; the course page shows what is ready now.</p>
  ${now ? `<p style="font-size:18px">${now}${later ? ` <span class="later" style="font-size:15px">later ${esc(later)}</span>` : ''}</p>` : ''}
  <p style="display:flex;gap:10px;flex-wrap:wrap;margin:0"><a class="btn" href="#/course/${c.id}">See the course</a>${ask ? `<a class="btn sec" target="_blank" rel="noopener" href="${esc(ask)}">Ask Nayan on WhatsApp</a>` : ''}</p></div>`;
}
function reviewCard() {
  if (!C.LINKEDIN_URL && !C.YOUTUBE_URL && !C.INSTAGRAM_URL) return '';
  return `<div class="card review"><h2>Connect and share your review</h2>
  <p>Did this course help you think business-first? Connect with ${esc(C.TRAINER)} on LinkedIn and share a short review of what you learned, or leave a comment on YouTube. Your feedback helps other learners find the course.</p>
  <p style="display:flex;gap:10px;flex-wrap:wrap">${trainerLinks()}</p></div>`;
}
function confetti() {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const old = document.getElementById('confetti'); if (old) old.remove();
  const cv = document.createElement('canvas'); cv.id = 'confetti';
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:50';
  cv.width = innerWidth; cv.height = innerHeight; document.body.appendChild(cv);
  const g = cv.getContext('2d'), cols = ['#f2c811', '#38c8ff', '#3ddc97', '#ff6b7a', '#ffffff'];
  const ps = Array.from({ length: 140 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * .5, w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, vx: -1.5 + Math.random() * 3, vy: 2 + Math.random() * 4, r: Math.random() * 6, vr: -.2 + Math.random() * .4, c: cols[(Math.random() * cols.length) | 0] }));
  const t0 = performance.now();
  (function tick(t) {
    const el = t - t0; g.clearRect(0, 0, cv.width, cv.height);
    ps.forEach(p => { p.x += p.vx; p.y += p.vy; p.r += p.vr; g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.globalAlpha = Math.max(0, 1 - el / 3500); g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore(); });
    if (el < 3500 && document.getElementById('confetti') === cv) requestAnimationFrame(tick); else cv.remove();
  })(t0);
}

boot();
