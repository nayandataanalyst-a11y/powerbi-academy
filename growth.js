// Coupons and referral codes (needs supabase/migrations/20261222000000_coupons_referrals.sql).
// Prices shown here are only a preview: the create-order function works the price out again on
// the server, so nothing in the browser can change what is charged.

/* ---------- referral links: ?ref=CODE is remembered until the student uses it ---------- */
(function captureRef() {
  try {
    const r = new URLSearchParams(location.search).get('ref');
    if (r && /^[A-Za-z0-9_-]{3,30}$/.test(r)) localStorage.setItem('refcode', r.toUpperCase());
  } catch (e) {}
})();
/* ---------- first visit: where the student came from (saved with their account at sign-up) ---------- */
// Keeps the first visit that had campaign tags, or else the very first visit. ?seg=student|graduate|professional
// (used by the segment landing pages) pre-selects the "I am a" choice on the sign-up form.
(function captureFirstTouch() {
  try {
    const q = new URLSearchParams(location.search), clean = v => (v || '').trim().slice(0, 100);
    const tags = {};
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(k => { const v = clean(q.get(k)); if (v) tags[k] = v; });
    const seg = (q.get('seg') || '').toLowerCase();
    if (['student', 'graduate', 'professional'].includes(seg)) localStorage.setItem('segment', seg);
    const old = JSON.parse(localStorage.getItem('firsttouch') || 'null');
    if (old && (old.utm_source || !tags.utm_source)) return;
    let ref = ''; try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) {}
    if (ref === location.hostname) ref = '';
    localStorage.setItem('firsttouch', JSON.stringify({ ...tags, referrer: ref, landing: clean(location.pathname + (location.hash || '')) }));
  } catch (e) {}
})();
// What goes into the sign-up metadata: the first visit plus the browser's time zone.
function signupSource() {
  let t = {}; try { t = JSON.parse(localStorage.getItem('firsttouch') || '{}') || {}; } catch (e) {}
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  const out = { timezone: tz };
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'referrer', 'landing'].forEach(k => { if (t[k]) out[k] = String(t[k]).slice(0, 100); });
  return out;
}
const storedSegment = () => { try { return localStorage.getItem('segment') || ''; } catch (e) { return ''; } };

const storedRef = () => { try { return localStorage.getItem('refcode') || ''; } catch (e) { return ''; } };
const clearRef = () => { try { localStorage.removeItem('refcode'); } catch (e) {} };

/* ---------- the code a student applied on the enrol page ---------- */
// CODEQ = { course, code, kind, label, inr, usd, inr_off, usd_off } once a code is accepted, else null.
let CODEQ = null, codeTried = 0, refTried = false;
const codeFor = () => (CODEQ && COURSE && CODEQ.course === COURSE.id) ? CODEQ : null;
const money = (n, cur) => (cur === 'USD' ? 'US$' : '₹') + (n / 100).toLocaleString(cur === 'USD' ? 'en-US' : 'en-IN', n % 100 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
// The code to send with a payment, if one is applied to this course.
const appliedCode = () => (codeFor() || {}).code || '';
// The discounted price in the currency this visitor pays in, or null with no code / no discount there.
function codeAmount(usd = inUsd()) {
  const q = codeFor(); if (!q) return null;
  const n = usd ? q.usd : q.inr;
  return Number.isInteger(n) && (usd ? q.usd_off : q.inr_off) ? n : null;
}
const freeWithCode = () => { const q = codeFor(); return !!q && q.kind === 'coupon' && codeAmount() === 0; };

// Price line for the enrol page: the normal one, or the discounted price with the full price crossed out.
function codePriceTag() {
  const q = codeFor(), usd = inUsd(), n = codeAmount(usd);
  if (!q) return priceTag();
  if (n === null) return priceTag() + `<p class="sub" style="font-size:13px;margin:0 0 6px">The code ${esc(q.code)} (${esc(q.label)}) does not give a discount when paying in ${usd ? 'US$' : '₹'}.</p>`;
  const full = usd ? usdLabel(cf('price_usd')) : cf('price_label');
  return `<p style="font-size:22px;margin:0 0 4px"><b>${n === 0 ? 'Free' : esc(money(n, usd ? 'USD' : 'INR'))}</b>${full ? ` <s class="sub" style="font-size:16px">${esc(full)}</s>` : ''}
    <span class="tag done">${esc(q.label)} with ${esc(q.code)}</span></p>`;
}

function couponCardHtml() {
  if (!hasCourses) return '';
  const q = codeFor();
  return `<div class="card"><h2>Have a coupon or referral code?</h2>
  <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end"><div style="flex:1;min-width:180px"><input id="ccode" maxlength="30" autocomplete="off" placeholder="e.g. FOUNDING50" value="${esc(q ? q.code : '')}" style="text-transform:uppercase;margin:0"></div>
  <button id="capply" class="sec">${q ? 'Change' : 'Apply'}</button>${q ? ' <button id="cclear" class="sec">Remove</button>' : ''}</div>
  <div class="err ${q ? 'ok' : ''}" id="cerr">${q ? esc(`${q.label} applied. The price below includes it.`) : ''}</div>
  ${freeWithCode() ? `<button id="cfree">Join free with this code</button>` : ''}</div>`;
}
async function quoteCode(code) {
  const { data, error } = await sb.rpc('my_price_quote', { p_course: COURSE.id, p_code: code });
  if (error) throw new Error(error.message);
  return data;
}
function bindCoupon(rerender) {
  if (!$('capply')) return;
  const apply = async () => {
    const code = $('ccode').value.trim().toUpperCase(), er = $('cerr');
    er.className = 'err';
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) { er.textContent = 'Codes use letters and numbers only.'; return; }
    if (++codeTried > 15) { er.textContent = 'Too many tries. Please reload the page.'; return; }
    er.className = 'err ok'; er.textContent = 'Checking...';
    try {
      const q = await quoteCode(code);
      if (!q || !q.ok) { er.className = 'err'; er.textContent = (q && q.error) || 'This code is not valid.'; return; }
      CODEQ = { course: COURSE.id, ...q };
      rerender();
    } catch (e) { er.className = 'err'; er.textContent = e.message; }
  };
  $('capply').onclick = apply;
  $('ccode').onkeydown = e => { if (e.key === 'Enter') apply(); };
  if ($('cclear')) $('cclear').onclick = () => { CODEQ = null; clearRef(); rerender(); };
  if ($('cfree')) $('cfree').onclick = async () => {
    const btn = $('cfree'), er = $('cerr');
    btn.disabled = true; er.className = 'err ok'; er.textContent = 'Joining...';
    const { error } = await sb.rpc('enrol_with_free_coupon', { p_course: COURSE.id, p_code: appliedCode() });
    if (error) { er.className = 'err'; er.textContent = error.message; btn.disabled = false; return; }
    CODEQ = null; location.hash = '#/home'; start();
  };
}
// Applies a referral code from a ?ref= link once, quietly (no error if it does not apply).
async function autoApplyRef() {
  const code = storedRef();
  if (!hasCourses || !code || codeFor() || refTried) return;
  refTried = true;
  try {
    const q = await quoteCode(code);
    if (q && q.ok) CODEQ = { course: COURSE.id, ...q }; else clearRef();
  } catch (e) {}
}
// Called after a paid enrolment, so a used referral link is not applied again.
function codeUsed() { if (CODEQ && CODEQ.code === storedRef()) clearRef(); CODEQ = null; }

/* ---------- "Invite friends" card on a student's home page ---------- */
async function referralCard() {
  if (!hasCourses || profile.role === 'trainer') return;
  const [r, rw] = await Promise.all([sb.rpc('my_referral'), sb.from('referral_rewards').select('amount,currency,status').eq('referrer_id', user.id)]);
  const main = $('app').querySelector('main');
  if (r.error || !r.data || !r.data.active || !main || $('refcard') || !$('nav-home') || !/^(#\/home)?$/.test(location.hash)) return;
  const d = r.data, link = `${(C.SITE_URL || location.origin + location.pathname).replace(/[?#].*$/, '')}?ref=${encodeURIComponent(d.code)}`;
  const sum = (st, cur) => (rw.data || []).filter(x => x.status === st && x.currency === cur).reduce((s, x) => s + x.amount, 0);
  const total = st => [sum(st, 'INR') && money(sum(st, 'INR'), 'INR'), sum(st, 'USD') && money(sum(st, 'USD'), 'USD')].filter(Boolean).join(' + ') || '₹0';
  const n = (rw.data || []).filter(x => x.status !== 'cancelled').length;
  const msg = `I'm learning Power BI with ${C.TRAINER} at ${C.COURSE_NAME}.${d.friend_percent_off ? ` Use my code ${d.code} to get ${d.friend_percent_off}% off your first course:` : ' Join here:'} ${link}`;
  main.insertAdjacentHTML('beforeend', `<div class="card" id="refcard" style="margin-top:16px"><h2>Invite friends${d.reward_percent ? `, earn ${d.reward_percent}%` : ''}</h2>
  <p class="sub" style="margin-bottom:10px">${d.friend_percent_off ? `Your friends get <b>${d.friend_percent_off}% off</b> their first course with your code.` : 'Share your code with friends.'}${d.reward_percent ? ` You earn <b>${d.reward_percent}%</b> of what they pay, sent to you by UPI.` : ''}</p>
  <p>Your code: <b style="font-size:20px;letter-spacing:1px">${esc(d.code)}</b></p>
  <p style="display:flex;gap:8px;flex-wrap:wrap"><button class="sec" id="refcp">Copy link</button>
  <a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">Share on WhatsApp</a>
  <a class="btn sec" target="_blank" rel="noopener" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}">Share on LinkedIn</a></p>
  ${n ? `<p class="sub" style="margin:0">${n} friend${n === 1 ? '' : 's'} joined &middot; ${esc(total('pending'))} waiting to be paid to you, ${esc(total('paid'))} paid</p>` : ''}</div>`);
  $('refcp').onclick = async () => { try { await navigator.clipboard.writeText(link); $('refcp').textContent = 'Copied'; } catch (e) {} };
}

/* ---------- trainer: coupons, referral settings and rewards ---------- */
async function growthTrainerCard() {
  if (!hasCourses || !location.hash.startsWith('#/trainer')) return;
  const [cp, us, st, rw, pr] = await Promise.all([
    sb.from('coupons').select('*').order('created_at', { ascending: false }),
    sb.rpc('coupon_uses'),
    sb.from('referral_settings').select('*').eq('id', 1).maybeSingle(),
    sb.from('referral_rewards').select('*').order('created_at', { ascending: false }).limit(200),
    sb.from('profiles').select('id,full_name,email')]);
  const main = $('app').querySelector('main');
  if (cp.error || !main || !location.hash.startsWith('#/trainer') || $('growthcard')) return;
  const uses = c => ((us.data || []).find(x => x.code === c) || {}).uses || 0;
  const cname = id => id ? esc((COURSES.find(c => c.id === id) || {}).title || 'Course ' + id) : 'All courses';
  const off = c => (c.percent_off ? `${c.percent_off}%` : [!c.usd_only && c.inr_off && money(c.inr_off, 'INR'), c.usd_off && money(c.usd_off, 'USD')].filter(Boolean).join(' / '));
  const who = id => { const x = (pr.data || []).find(y => y.id === id); return x ? esc(x.full_name || x.email) + (x.full_name ? `<br><small class="sub">${esc(x.email)}</small>` : '') : '-'; };
  const s = st.data || { active: true, friend_percent_off: 10, reward_percent: 20 };
  const coupons = (cp.data || []).map(c => {
    const expired = c.expires_at && new Date(c.expires_at) < new Date();
    return `<tr><td><b>${esc(c.code)}</b>${c.note ? `<br><small class="sub">${esc(c.note)}</small>` : ''}</td><td>${esc(off(c))} off${c.usd_only ? '<br><small class="sub">US$ prices only</small>' : ''}</td><td>${cname(c.course_id)}</td>
    <td>${uses(c.code)}${c.max_uses ? ' / ' + c.max_uses : ''}</td><td>${c.expires_at ? new Date(c.expires_at).toLocaleDateString('en-GB', { dateStyle: 'medium' }) : '-'}</td>
    <td>${!c.active ? '<span class="tag">Off</span>' : expired ? '<span class="tag warn">Expired</span>' : '<span class="tag done">On</span>'}</td>
    <td style="white-space:nowrap"><a href="#" class="ctog" data-c="${esc(c.code)}">${c.active ? 'Turn off' : 'Turn on'}</a>${uses(c.code) ? '' : ` &middot; <a href="#" class="cdel" data-c="${esc(c.code)}">Delete</a>`}</td></tr>`;
  }).join('');
  const rewards = (rw.data || []).map(r => `<tr><td>${who(r.referrer_id)}</td><td>${who(r.referred_id)}</td><td>${cname(r.course_id)}</td>
    <td>${esc(money(r.amount, r.currency))}</td><td>${fmt(r.created_at)}</td>
    <td>${r.status === 'paid' ? `<span class="tag done">Paid</span><br><small class="sub">${fmt(r.paid_at)}</small>` : r.status === 'cancelled' ? '<span class="tag">Cancelled</span>' : `<a href="#" class="rpay" data-r="${r.id}">Mark paid</a> &middot; <a href="#" class="rcan" data-r="${r.id}">Cancel</a>`}</td></tr>`).join('');
  main.insertAdjacentHTML('beforeend', `<div class="card scroll" id="growthcard"><h2>Coupons</h2>
  <p class="sub" style="margin-bottom:10px">Codes students type on the enrol page. A % discount works for both ₹ and US$ prices; a fixed amount only works in its own currency, so for both, fill in the ₹ and the US$ amount. A 100% coupon lets students join free (useful for scholarships). Each student can use a code once.</p>
  ${coupons ? `<table><tr><th>Code</th><th>Discount</th><th>Course</th><th>Used</th><th>Expires</th><th>Status</th><th></th></tr>${coupons}</table>` : ''}
  <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin-top:10px">
  <div style="flex:1;min-width:130px"><label>Code</label><input id="nc_code" maxlength="30" placeholder="FOUNDING50" style="text-transform:uppercase"></div>
  <div style="flex:1;min-width:110px"><label>Discount</label><select id="nc_kind" class="mini-select" style="width:100%"><option value="pct">% off</option><option value="fixed">Fixed amount off</option></select></div>
  <div style="flex:1;min-width:90px" id="nc_pctbox"><label>Percent</label><input id="nc_pct" inputmode="numeric" placeholder="50"></div>
  <div style="flex:1;min-width:90px" id="nc_inrbox" hidden><label>₹ off</label><input id="nc_inr" inputmode="decimal" placeholder="500"></div>
  <div style="flex:1;min-width:90px" id="nc_usdbox" hidden><label>US$ off</label><input id="nc_usd" inputmode="decimal" placeholder="10"></div>
  <div style="flex:2;min-width:160px"><label>Course</label><select id="nc_course" class="mini-select" style="width:100%"><option value="">All courses</option>${COURSES.map(c => `<option value="${c.id}">${esc(c.title)}</option>`).join('')}</select></div>
  <div style="flex:1;min-width:100px"><label>Max uses</label><input id="nc_max" inputmode="numeric" placeholder="no limit"></div>
  <div style="flex:1;min-width:140px"><label>Last day</label><input id="nc_exp" type="date"></div>
  <div style="flex:2;min-width:160px"><label>Note (only you see it)</label><input id="nc_note" maxlength="120" placeholder="e.g. Founding batch launch"></div>
  <button id="nc_add" style="margin-bottom:12px">Add coupon</button></div><div class="err" id="ncerr"></div>
  <h2 style="margin-top:20px">Referrals</h2>
  <p class="sub" style="margin-bottom:10px">Every student gets a personal code and link on their home page. Their friend gets a discount on their first course, and the student earns a share of what the friend paid. Pay rewards by UPI, then click "Mark paid".</p>
  <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:end"><label class="check" style="margin-bottom:12px"><input type="checkbox" id="rs_on" ${s.active ? 'checked' : ''}> Referrals on</label>
  <div style="flex:1;min-width:150px"><label>Friend's discount (%)</label><input id="rs_friend" inputmode="numeric" value="${s.friend_percent_off}"></div>
  <div style="flex:1;min-width:150px"><label>Student's reward (% of what friend paid)</label><input id="rs_reward" inputmode="numeric" value="${s.reward_percent}"></div>
  <button id="rs_save" class="sec" style="margin-bottom:12px">Save</button></div><div class="err" id="rserr"></div>
  ${rewards ? `<table><tr><th>Student (referrer)</th><th>Friend</th><th>Course</th><th>Reward</th><th>Date</th><th>Status</th></tr>${rewards}</table>` : '<p class="sub" style="margin:0">No referral rewards yet.</p>'}</div>`);

  $('nc_kind').onchange = () => {
    const pct = $('nc_kind').value === 'pct';
    $('nc_pctbox').hidden = !pct; $('nc_inrbox').hidden = pct; $('nc_usdbox').hidden = pct;
  };
  $('nc_add').onclick = async () => {
    const er = $('ncerr'), code = $('nc_code').value.trim().toUpperCase(), pct = $('nc_kind').value === 'pct', max = $('nc_max').value.trim();
    const amt = id => { const v = $(id).value.trim(); return v ? (/^\d+(\.\d{1,2})?$/.test(v) && +v > 0 ? Math.round(+v * 100) : NaN) : null; };
    er.className = 'err';
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) { er.textContent = 'Use 3 to 30 letters or numbers for the code.'; return; }
    const p = $('nc_pct').value.trim(), inr = amt('nc_inr'), usd = amt('nc_usd');
    if (pct && (!/^\d+$/.test(p) || +p < 1 || +p > 100)) { er.textContent = 'The percent must be a whole number from 1 to 100.'; return; }
    if (!pct && (Number.isNaN(inr) || Number.isNaN(usd) || (inr === null && usd === null))) { er.textContent = 'Enter the ₹ amount, the US$ amount, or both.'; return; }
    if (max && !/^[1-9]\d*$/.test(max)) { er.textContent = 'Max uses must be a whole number, or empty for no limit.'; return; }
    const exp = $('nc_exp').value;
    const row = { code, note: $('nc_note').value.trim(), course_id: $('nc_course').value ? +$('nc_course').value : null, max_uses: max ? +max : null,
      expires_at: exp ? new Date(exp + 'T23:59:59').toISOString() : null,
      percent_off: pct ? +p : null, inr_off: pct ? null : inr, usd_off: pct ? null : usd };
    const { error } = await sb.from('coupons').insert(row);
    if (error) { er.textContent = /duplicate|unique/i.test(error.message) ? 'That code already exists.' : error.message; return; }
    reloadTrainer();
  };
  document.querySelectorAll('.ctog').forEach(a => a.onclick = async e => {
    e.preventDefault(); const c = (cp.data || []).find(x => x.code === a.dataset.c);
    const { error } = await sb.from('coupons').update({ active: !c.active }).eq('code', c.code);
    if (error) return alert(error.message);
    reloadTrainer();
  });
  document.querySelectorAll('.cdel').forEach(a => a.onclick = async e => {
    e.preventDefault();
    if (!confirm(`Delete the coupon ${a.dataset.c}?`)) return;
    const { error } = await sb.from('coupons').delete().eq('code', a.dataset.c);
    if (error) return alert(error.message);
    reloadTrainer();
  });
  $('rs_save').onclick = async () => {
    const er = $('rserr'), f = $('rs_friend').value.trim(), r = $('rs_reward').value.trim();
    er.className = 'err';
    if (!/^\d+$/.test(f) || +f > 90) { er.textContent = "Friend's discount must be 0 to 90."; return; }
    if (!/^\d+$/.test(r) || +r > 100) { er.textContent = "Student's reward must be 0 to 100."; return; }
    const { error } = await sb.from('referral_settings').update({ active: $('rs_on').checked, friend_percent_off: +f, reward_percent: +r }).eq('id', 1);
    if (error) { er.textContent = error.message; return; }
    er.className = 'err ok'; er.textContent = 'Saved.';
  };
  const setReward = (cls, status) => document.querySelectorAll(cls).forEach(a => a.onclick = async e => {
    e.preventDefault();
    if (status === 'cancelled' && !confirm('Cancel this reward?')) return;
    const { error } = await sb.from('referral_rewards').update({ status, paid_at: status === 'paid' ? new Date().toISOString() : null }).eq('id', +a.dataset.r);
    if (error) return alert(error.message);
    reloadTrainer();
  });
  setReward('.rpay', 'paid'); setReward('.rcan', 'cancelled');
}

/* ---------- trainer: where students come from (needs 20261223000000_acquisition_tracking.sql) ---------- */
const SEGMENT_NAMES = { student: 'College students', graduate: 'Graduates & job seekers', professional: 'Working professionals', unknown: 'Not asked (older accounts)' };
async function acquisitionCard(days) {
  if (!location.hash.startsWith('#/trainer')) return;
  if (days === undefined) { try { days = +(sessionStorage.getItem('acqDays') || 30); } catch (e) { days = 30; } }
  const since = days ? new Date(Date.now() - days * 864e5).toISOString() : '2000-01-01';
  const [r, ld] = await Promise.all([sb.rpc('acquisition_summary', { p_days: days }),
    sb.from('leads').select('created_at,first_name,email,segment,country,utm_source,utm_campaign,utm_content,emailed').gte('created_at', since).order('created_at', { ascending: false }).limit(2000)]);
  const main = $('app').querySelector('main');
  if (r.error || !main || !location.hash.startsWith('#/trainer')) return;
  const rows = r.data || [], courses = (COURSES.length ? COURSES : [{ id: 1, title: C.SESSION_NAME || 'Course' }]);
  const cell = (p, id) => { const x = (p || {})[String(id)]; return x ? x.students : 0; };
  const rev = p => { let inr = 0, usd = 0; Object.values(p || {}).forEach(x => { inr += x.inr || 0; usd += x.usd || 0; }); return [inr && money(inr, 'INR'), usd && money(usd, 'USD')].filter(Boolean).join(' + ') || '-'; };
  const tot = {}; rows.forEach(x => { const t = tot[x.segment] || (tot[x.segment] = { signups: 0, paid: {} });
    t.signups += x.signups; Object.entries(x.paid || {}).forEach(([k, v]) => { const q = t.paid[k] || (t.paid[k] = { students: 0, inr: 0, usd: 0 }); q.students += v.students; q.inr += v.inr; q.usd += v.usd; }); });
  const head = `<tr><th>Segment</th><th>Source</th><th>Campaign</th><th>Sign-ups</th>${courses.map(c => `<th>Paid: ${esc(c.title)}</th>`).join('')}<th>Revenue</th></tr>`;
  const line = (seg, src, camp, n, p, b) => `<tr${b ? ' style="font-weight:700"' : ''}><td>${esc(SEGMENT_NAMES[seg] || seg)}</td><td>${esc(src)}</td><td>${esc(camp)}</td><td>${n}</td>${courses.map(c => `<td>${cell(p, c.id)}</td>`).join('')}<td>${esc(rev(p))}</td></tr>`;
  const summary = Object.entries(tot).map(([seg, t]) => line(seg, 'All', 'All', t.signups, t.paid, true)).join('');
  const detail = rows.map(x => line(x.segment, x.source, x.campaign, x.signups, x.paid, false)).join('');
  const opt = (v, t) => `<option value="${v}"${days === v ? ' selected' : ''}>${t}</option>`;
  const html = `<div class="card scroll" id="acqcard"><h2>Where students come from</h2>
  <p class="sub" style="margin-bottom:10px">New accounts by the "I am a" answer at sign-up and the link they first arrived from (utm_source and utm_campaign tags, or the referring site). Paid counts and revenue are for those same students.
  <select id="acqdays" class="mini-select">${opt(7, 'Last 7 days')}${opt(30, 'Last 30 days')}${opt(90, 'Last 90 days')}${opt(0, 'All time')}</select></p>
  ${rows.length ? `<table>${head}${summary}${detail}</table>` : '<p class="sub" style="margin:0">No sign-ups in this period yet.</p>'}
  ${leadsHtml(ld.error ? null : (ld.data || []))}</div>`;
  if ($('acqcard')) $('acqcard').outerHTML = html; else main.insertAdjacentHTML('beforeend', html);
  if ($('leadcsv')) $('leadcsv').onclick = () => {
    const cols = ['created_at', 'first_name', 'email', 'segment', 'country', 'utm_source', 'utm_campaign', 'utm_content', 'emailed'];
    // A leading = + - @ would run as a formula in Excel or Sheets, so such cells start with '.
    const q = v => { let t = String(v === null || v === undefined ? '' : v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
    const csv = [cols.join(',')].concat((ld.data || []).map(x => cols.map(c => q(x[c])).join(','))).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
    a.download = 'leads-' + new Date().toISOString().slice(0, 10) + '.csv'; a.click(); URL.revokeObjectURL(a.href);
  };
  $('acqdays').onchange = e => { const d = +e.target.value; try { sessionStorage.setItem('acqDays', String(d)); } catch (x) {} acquisitionCard(d); };
}

// Leads from the free-guide forms on /students, /freshers and /professionals (needs 20261224000000_leads.sql).
function leadsHtml(list) {
  if (list === null) return '';
  const by = {}; list.forEach(x => { const k = x.segment; const t = by[k] || (by[k] = { n: 0, c: {} }); t.n++; t.c[x.country || '-'] = (t.c[x.country || '-'] || 0) + 1; });
  const rows = Object.entries(by).map(([k, t]) => `<tr><td>${esc(SEGMENT_NAMES[k] || k)}</td><td>${t.n}</td><td>${Object.entries(t.c).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, n]) => esc(c) + ' ' + n).join(' · ')}</td></tr>`).join('');
  return `<h2 style="margin-top:20px">Free-guide leads</h2>
  <p class="sub" style="margin-bottom:10px">People who asked for a free guide on the segment pages (<a href="students/" target="_blank">students</a>, <a href="freshers/" target="_blank">freshers</a>, <a href="professionals/" target="_blank">professionals</a>). They get the guide by email and are added to your Brevo contacts. Same period as above.</p>
  ${list.length ? `<table><tr><th>Segment</th><th>Leads</th><th>Top countries</th></tr>${rows}</table><p style="margin:10px 0 0"><button class="sec mini" id="leadcsv">Download leads (CSV)</button></p>` : '<p class="sub" style="margin:0">No guide requests in this period yet.</p>'}`;
}
