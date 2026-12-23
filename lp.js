// Segment landing pages: keep campaign tags on the demo links, and send the guide form to the leads table.
(function () {
  const C = window.CONFIG || {}, seg = document.body.dataset.seg, q = new URLSearchParams(location.search);
  // Demo links keep the visitor's utm tags and add ?seg= so the sign-up form is pre-filled.
  const keep = new URLSearchParams();
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ref'].forEach(k => { if (q.get(k)) keep.set(k, q.get(k)); });
  keep.set('seg', seg);
  document.querySelectorAll('a[data-demo]').forEach(a => { a.href = '/?' + keep.toString() + '#/join'; });

  const f = document.getElementById('lead'); if (!f) return;
  const box = document.getElementById('leadmsg'), btn = f.querySelector('button');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (f.website.value) return; // filled only by bots
    const email = f.email.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { box.textContent = 'Please enter a valid email address.'; return; }
    let t = {}; try { t = JSON.parse(localStorage.getItem('firsttouch') || '{}') || {}; } catch (x) {}
    const row = { email, first_name: f.fname.value.trim().slice(0, 60), segment: seg, country: f.country.value };
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'referrer'].forEach(k => { if (t[k]) row[k] = String(t[k]).slice(0, 100); });
    const wa = f.whatsapp ? f.whatsapp.value.trim().slice(0, 30) : ''; if (wa) row.whatsapp = wa;
    btn.disabled = true; box.textContent = 'Sending...';
    try {
      const send = () => fetch(C.SUPABASE_URL + '/rest/v1/leads', { method: 'POST',
        headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + C.SUPABASE_ANON_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(row) });
      let r = await send();
      // Before 20261226000000_lead_alerts.sql is run there is no whatsapp column: save the lead without it.
      if (r.status === 400 && row.whatsapp) { delete row.whatsapp; r = await send(); }
      if (!r.ok && r.status !== 409) throw new Error('status ' + r.status); // 409 = already signed up: still show the guide
      f.hidden = true;
      document.getElementById('leadok').hidden = false;
    } catch (x) {
      btn.disabled = false;
      box.textContent = 'Something went wrong. Please try again, or message us on WhatsApp.';
    }
  });
})();
