/* ---------- notifications ----------
   The bell in the header shows unread alerts. The alerts themselves are created on the
   server (database triggers), so the browser only reads them and marks them read.
   Emails are sent by the database through Brevo when the trainer switches them on. */

const NOTE_ICONS = { homework_reviewed: '&#128221;', homework_uploaded: '&#128229;', access_granted: '&#127881;', lesson_published: '&#128218;', referral_reward: '&#127873;', new_lead: '&#128100;', payment_received: '&#128176;' };

async function refreshBell() {
  const { data, error } = await sb.from('notifications').select('id').is('read_at', null).limit(99);
  const c = $('bellc'); if (!c) return;
  if (error) { $('bell').hidden = true; return; }       // notifications not set up yet
  const n = (data || []).length;
  c.hidden = !n; c.textContent = n > 9 ? '9+' : n;
  $('bell').title = n ? `${n} new notification${n > 1 ? 's' : ''}` : 'Notifications';
}

async function notificationsView() {
  shell('notes', '<p class="sub">Loading...</p>');
  const { data, error } = await sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(50);
  const main = $('app').querySelector('main');
  if (error) { main.innerHTML = '<h1>Notifications</h1><div class="card">Notifications are not switched on yet.</div>'; return; }
  const rows = (data || []).map(n => `<a class="note${n.read_at ? '' : ' unread'}" href="${esc(/^#\//.test(n.link) ? n.link : '#/home')}">
    <span class="ni">${NOTE_ICONS[n.kind] || '&#128276;'}</span><span><b>${esc(n.title)}</b>${n.body ? `<br><span class="nb">${nl2br(n.body)}</span>` : ''}<br><small class="sub">${fmt(n.created_at)}</small></span></a>`).join('');
  main.innerHTML = `<h1>Notifications</h1><p class="sub">Homework reviews, course access and new lessons appear here.</p>
  <div class="card">${rows || '<p class="sub" style="margin:0">Nothing yet.</p>'}</div>
  <div class="card"><label class="check" style="margin:0"><input type="checkbox" id="emailme" ${profile.email_notifications === false ? '' : 'checked'}> Also email me at ${esc(user.email)}</label><div class="err" id="emerr"></div></div>`;
  $('emailme').onchange = async e => {
    const on = e.target.checked, er = $('emerr');
    const { error } = await sb.rpc('set_email_notifications', { p_on: on });
    if (error) { er.className = 'err'; er.textContent = error.message; e.target.checked = !on; return; }
    profile.email_notifications = on; er.className = 'err ok'; er.textContent = on ? 'Emails are on.' : 'Emails are off. You will still see alerts here.';
  };
  if ((data || []).some(n => !n.read_at)) { await sb.rpc('mark_notifications_read'); refreshBell(); }
}

/* trainer: email settings card on the Trainer page */
async function emailSettingsCard() {
  const { data: s, error } = await sb.from('notification_settings').select('*').eq('id', 1).maybeSingle();
  const main = $('app').querySelector('main');
  if (error || !s || !location.hash.startsWith('#/trainer')) return;
  main.insertAdjacentHTML('beforeend', `<div class="card" id="mailcard"><h2>Email notifications</h2>
  <p class="sub" style="margin-bottom:10px">Students always get alerts under the bell. Switch this on to email them too, through your Brevo account. The Brevo API key is stored in Supabase Vault (secret name <b>brevo_api_key</b>), never on this page.</p>
  <label class="check"><input type="checkbox" id="mson" ${s.email_enabled ? 'checked' : ''}> Send emails</label>
  <label>Sender email (must be a verified sender in Brevo)</label><input id="msem" type="email" value="${esc(s.sender_email)}" placeholder="you@yourdomain.com">
  <label>Sender name</label><input id="msnm" maxlength="80" value="${esc(s.sender_name)}">
  <label>Website address (used for the button in emails)</label><input id="msurl" value="${esc(s.site_url)}">
  <div class="err" id="mserr"></div><button id="mssave">Save email settings</button></div>`);
  $('mssave').onclick = async () => {
    const er = $('mserr'), on = $('mson').checked, em = $('msem').value.trim(), url = $('msurl').value.trim();
    er.className = 'err';
    if (on && !EMAIL_RE.test(em)) { er.textContent = 'Enter the sender email you verified in Brevo.'; return; }
    if (!/^https:\/\//.test(url)) { er.textContent = 'The website address must start with https://'; return; }
    const { error } = await sb.from('notification_settings').update({ email_enabled: on, sender_email: em, sender_name: $('msnm').value.trim() || C.COURSE_NAME, site_url: url }).eq('id', 1);
    if (error) { er.textContent = error.message; return; }
    er.className = 'err ok'; er.textContent = on ? 'Saved. Emails are on.' : 'Saved. Emails are off.';
  };
}
