const C = window.CONFIG, LESSONS = window.LESSONS;
const sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = d => d ? new Date(d).toLocaleString([], {dateStyle:'medium', timeStyle:'short'}) : '-';
let user = null, profile = null, progress = new Set();

async function boot() {
  if (C.SUPABASE_URL.startsWith('PASTE')) { $('app').innerHTML = '<main><div class="card"><h2>Setup needed</h2><p>Open <b>config.js</b> and paste your Supabase URL and anon key.</p></div></main>'; return; }
  const { data } = await sb.auth.getSession();
  user = data.session?.user || null;
  sb.auth.onAuthStateChange((ev, s) => { const u = s?.user || null; if ((u?.id) !== (user?.id)) { user = u; start(); } });
  start();
}
async function start() {
  if (!user) { profile = null; return authView(); }
  const { data: p } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  profile = p || { full_name: user.email, role: 'student', email: user.email };
  const { data: lp } = await sb.from('lesson_progress').select('lesson_id');
  progress = new Set((lp || []).map(r => r.lesson_id));
  route();
}
window.addEventListener('hashchange', () => user && profile && route());

function shell(active, body) {
  const trainer = profile.role === 'trainer';
  $('app').innerHTML = `<header><div class="brand">Power <span>BI</span> Academy</div>
  <nav><a href="#/home" class="${active==='home'?'on':''}">Lessons</a><a href="#/quiz" class="${active==='quiz'?'on':''}">Quiz</a>${trainer?`<a href="#/trainer" class="${active==='trainer'?'on':''}">Trainer</a>`:''}</nav>
  <div class="who">${esc(profile.full_name || profile.email)}${trainer?' (trainer)':''} &nbsp;<button class="sec" style="padding:5px 14px;font-size:13px" id="out">Sign out</button></div></header><main>${body}</main>`;
  $('out').onclick = async () => { await sb.auth.signOut(); };
}
function route() {
  const h = location.hash.replace('#/', '') || 'home';
  const [page, arg] = h.split('/');
  if (page === 'lesson') return lessonView(+arg);
  if (page === 'quiz') return quizView();
  if (page === 'trainer' && profile.role === 'trainer') return trainerView();
  return homeView();
}

/* ---------- auth ---------- */
function authView(mode = 'in') {
  $('app').innerHTML = `<main><div class="auth card"><h1>${esc(C.COURSE_NAME)}</h1><p class="sub">Trainer: ${esc(C.TRAINER)}</p>
  <form id="f">${mode==='up'?'<label>Full name</label><input id="nm" required autocomplete="name">':''}
  <label>Email</label><input id="em" type="email" required autocomplete="email">
  <label>Password (min 6 characters)</label><input id="pw" type="password" minlength="6" required autocomplete="${mode==='up'?'new-password':'current-password'}">
  <div class="err" id="err"></div><button type="submit">${mode==='up'?'Create account':'Sign in'}</button>
  <p><a href="#" id="sw">${mode==='up'?'I already have an account':'New student? Create an account'}</a></p></form></div></main>`;
  $('sw').onclick = e => { e.preventDefault(); authView(mode === 'up' ? 'in' : 'up'); };
  $('f').onsubmit = async e => {
    e.preventDefault(); $('err').className = 'err'; $('err').textContent = 'Please wait...';
    const email = $('em').value.trim(), password = $('pw').value;
    let r;
    if (mode === 'up') r = await sb.auth.signUp({ email, password, options: { data: { full_name: $('nm').value.trim() } } });
    else r = await sb.auth.signInWithPassword({ email, password });
    if (r.error) { $('err').textContent = r.error.message; return; }
    if (mode === 'up' && !r.data.session) { $('err').className = 'err ok'; $('err').textContent = 'Account created. Check your email to confirm, then sign in.'; }
  };
}

/* ---------- home ---------- */
async function homeView() {
  const done = LESSONS.filter(l => progress.has(l.id)).length, pct = Math.round(done / LESSONS.length * 100);
  const { data: at } = await sb.from('attempts').select('score,total,finished_at').eq('user_id', user.id).not('finished_at', 'is', null).order('score', { ascending: false }).limit(1);
  const best = at && at[0] ? `${at[0].score} / ${at[0].total}` : 'not taken yet';
  shell('home', `<h1>Welcome, ${esc((profile.full_name || '').split(' ')[0] || 'student')}</h1><p class="sub">Business problem first. Dashboard second.</p>
  <div class="card"><b>Your progress: ${done} of ${LESSONS.length} lessons</b><div class="bar"><i style="width:${pct}%"></i></div><span class="sub">Best quiz score: ${best}</span></div>
  <div class="grid">${LESSONS.map(l => `<a class="lesson" href="#/lesson/${l.id}"><b>${l.id}. ${esc(l.title)}</b>${progress.has(l.id)?'<span class="tag done">Done</span>':''}<br><small>${l.mins} min</small></a>`).join('')}
  <a class="lesson" href="#/quiz"><b>Final quiz</b><br><small>10 questions &middot; instant feedback &middot; score saved</small></a></div>`);
}

/* ---------- lesson ---------- */
function lessonView(id) {
  const l = LESSONS.find(x => x.id === id); if (!l) return homeView();
  const idx = LESSONS.indexOf(l), prev = LESSONS[idx - 1], next = LESSONS[idx + 1], done = progress.has(id);
  shell('home', `<p><a href="#/home">&lsaquo; All lessons</a></p><div class="card lesson-body"><h1>${l.id}. ${esc(l.title)}</h1><p class="sub">${l.mins} minutes</p>${l.html}
  <div class="row"><span>${prev?`<a class="btn sec" href="#/lesson/${prev.id}">&lsaquo; Previous</a>`:''}</span>
  <button id="mark" ${done?'class="sec"':''}>${done?'Completed (undo)':'Mark as completed'}</button>
  <span>${next?`<a class="btn" href="#/lesson/${next.id}">Next &rsaquo;</a>`:`<a class="btn" href="#/quiz">Take the quiz</a>`}</span></div></div>`);
  $('mark').onclick = async () => {
    $('mark').disabled = true;
    const r = done ? await sb.from('lesson_progress').delete().eq('user_id', user.id).eq('lesson_id', id)
                   : await sb.from('lesson_progress').insert({ user_id: user.id, lesson_id: id });
    if (!r.error || r.error.code === '23505') { done ? progress.delete(id) : progress.add(id); lessonView(id); } else { alert(r.error.message); $('mark').disabled = false; }
  };
}

/* ---------- quiz ---------- */
let QZ = null;
async function quizView() {
  shell('quiz', '<p class="sub">Loading quiz...</p>');
  const { data: qs, error } = await sb.from('questions').select('*').order('id');
  if (error || !qs?.length) { $('app').querySelector('main').innerHTML = `<div class="card">Could not load questions. ${esc(error?.message || '')}</div>`; return; }
  const { data: aid, error: e2 } = await sb.rpc('start_attempt');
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
  const m = s >= 8 ? 'Excellent! You already have the consultant mindset. Ready for Power BI Desktop.' : s >= 5 ? 'Solid! You are starting to think business-first. Review the questions you missed.' : 'Good start! Revisit the 10-step framework (lesson 4), then try again.';
  const dots = QZ.qs.map((q, k) => `<div class="dot" style="background:${QZ.res[q.id]?.correct?'#3ddc97':'#ff6b7a'}">${k+1}</div>`).join('');
  $('app').querySelector('main').innerHTML = `<div class="card res"><div>Your score (saved)</div><div class="big">${s} / ${t}</div><div class="dots">${dots}</div><p style="font-size:20px">${m}</p>
  <button id="again">Try again</button> <a class="btn sec" href="#/home">Back to lessons</a></div>`;
  $('again').onclick = quizView;
}

/* ---------- trainer ---------- */
async function trainerView() {
  shell('trainer', '<p class="sub">Loading students...</p>');
  const [p, a, l] = await Promise.all([
    sb.from('profiles').select('id,full_name,email,role,created_at').order('created_at'),
    sb.from('attempts').select('user_id,score,total,finished_at').not('finished_at', 'is', null).order('finished_at', { ascending: false }),
    sb.from('lesson_progress').select('user_id,lesson_id')]);
  const err = p.error || a.error || l.error;
  if (err) { $('app').querySelector('main').innerHTML = `<div class="card">${esc(err.message)}</div>`; return; }
  const students = p.data.filter(x => x.role === 'student');
  const rows = students.map(s => {
    const at = a.data.filter(x => x.user_id === s.id), done = l.data.filter(x => x.user_id === s.id).length;
    const best = at.length ? Math.max(...at.map(x => x.score)) : null;
    return `<tr><td>${esc(s.full_name || '-')}</td><td>${esc(s.email)}</td><td>${done} / ${LESSONS.length}</td><td>${at.length}</td><td>${best === null ? '-' : best + ' / ' + at[0].total}</td><td>${at.length ? fmt(at[0].finished_at) : '-'}</td></tr>`;
  }).join('');
  const name = id => esc(p.data.find(x => x.id === id)?.full_name || p.data.find(x => x.id === id)?.email || '-');
  const hist = a.data.slice(0, 30).map(x => `<tr><td>${name(x.user_id)}</td><td>${x.score} / ${x.total}</td><td>${fmt(x.finished_at)}</td></tr>`).join('');
  $('app').querySelector('main').innerHTML = `<h1>Trainer view</h1><p class="sub">${students.length} student(s)</p>
  <div class="card scroll"><table><tr><th>Name</th><th>Email</th><th>Lessons done</th><th>Quiz attempts</th><th>Best score</th><th>Last attempt</th></tr>${rows || '<tr><td colspan="6">No students yet.</td></tr>'}</table></div>
  <div class="card scroll"><h2>Recent quiz attempts</h2><table><tr><th>Student</th><th>Score</th><th>Finished</th></tr>${hist || '<tr><td colspan="3">None yet.</td></tr>'}</table></div>`;
}

boot();
