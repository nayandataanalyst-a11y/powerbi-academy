// Robot tour guide on the public home page: offers a short scripted tour once, then waits as a small button.
// No outside service. Prices come from config.js and module dates from the #release table, so the
// robot always says what the page says.
(function () {
  const C = window.CONFIG || {}, pl = C.FEATURED_COURSE, app = document.getElementById('app');
  if (!app || !pl) return;
  const KEY = 'tour', calm = matchMedia('(prefers-reduced-motion:reduce)');
  const seen = () => { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } };
  const remember = () => { try { localStorage.setItem(KEY, 'seen'); } catch (e) {} };
  const $q = s => document.querySelector(s);

  function modules() {
    const rows = [...document.querySelectorAll('#about .release tbody tr')].map(r => [...r.cells].map(c => c.textContent.trim()).concat(!!r.querySelector('.now')));
    const ready = rows.filter(r => r[3]), next = rows.find(r => !r[3]);
    const names = ready.map(r => r[0]);
    const now = names.length > 1 ? `Modules ${names[0]} ${names.length > 2 ? 'to' : 'and'} ${names[names.length - 1]} are` : `Module ${names[0] || 0} is`;
    return `${now} ready now.` + (next ? ` Next is Module ${next[0]}, ${next[1]}, planned for ${next[2]}. After that, one new module a week.` : ' The full course is ready.');
  }
  const STOPS = [
    { at: '#about .about-grid>div:last-child', title: 'Who the course is for', text: () => 'Students, freshers, working professionals and business owners, in India and around the world. You do not need any Power BI experience to start.' },
    { at: '#about .release', from: '#release', title: 'What is ready, and what is next', text: modules },
    { at: '#projects .pj-feat', from: '#projects', title: 'Real projects', text: () => 'These are dashboards and apps built the way the course teaches: business question first. Open any of them and try it.' },
    { at: '#plans .plan.best', title: 'The PL-300 price', text: () => `${pl.PRICE_LABEL} in India, or ${pl.PRICE_LABEL_INTL} outside India. You pay once and keep lifetime access.` + (pl.REGULAR_PRICE_LABEL ? ` The price later will be ${pl.REGULAR_PRICE_LABEL} or ${pl.REGULAR_PRICE_LABEL_INTL}.` : '') + ' The Microsoft exam fee is separate.' },
    { at: '#signin .auth', title: 'How to join', text: () => 'Press Join PL-300 below to create your account. Confirm your email, then pay by UPI, card or netbanking in India, or by Visa or Mastercard anywhere else. The course opens as soon as you pay.' }
  ];

  const EYES = '<path d="M269 157Q280 146 291 149Q303 155 302.5 170.5"/><path d="M342 185.5Q350 175 361 174Q369.5 179 367.5 192.5"/>';
  const img = n => `<image href="img/tour/${n}.webp" width="430" height="490"/>`;
  let box, card, bot, ring, step = -1, movedAt = 0;

  function build() {
    box = document.createElement('div'); box.className = 'tour'; box.hidden = true;
    box.innerHTML = `<button type="button" class="tour-bot"><svg viewBox="0 0 430 462" aria-hidden="true"><g class="t-all">${img('body')}
      <g class="t-head">${img('head')}<g class="t-eyes" fill="none" stroke-linecap="round"><g stroke="#2a7bff" stroke-width="16" opacity=".5">${EYES}</g><g stroke="#e9f7ff" stroke-width="7">${EYES}</g></g></g>
      <g class="t-arm">${img('arm')}</g></g></svg></button><div class="tour-card"></div>`;
    bot = box.firstChild; card = box.lastChild;
    ring = document.createElement('div'); ring.className = 'tour-ring'; ring.hidden = true;
    // First in the page, so keyboard users reach the robot straight away.
    document.body.prepend(box); document.body.append(ring);
    bot.onclick = () => go(0);
    card.addEventListener('click', e => {
      const b = e.target.closest('[data-t]'); if (!b) return;
      if (b.dataset.t === 'go') go(0);
      else if (b.dataset.t === 'next') go(step + 1);
      else if (b.dataset.t === 'back') go(step - 1);
      else if (b.dataset.t === 'join') { const a = $q('#plans .plan.best .btn'); fold(false); if (a) a.click(); }
      else fold(true);
    });
    box.addEventListener('keydown', e => {
      if (box.dataset.state === 'fold') return;
      if (e.key === 'Escape') { e.preventDefault(); fold(true); }
      else if (step >= 0 && e.key === 'ArrowRight' && step < STOPS.length - 1) { e.preventDefault(); go(step + 1); }
      else if (step > 0 && e.key === 'ArrowLeft') { e.preventDefault(); go(step - 1); }
    });
    addEventListener('resize', place);
    if (window.ResizeObserver) new ResizeObserver(resized).observe(document.body);
    // The sign-up form needs the space: put an unanswered offer away when it opens.
    addEventListener('hashchange', () => { if (box.dataset.state === 'offer') fold(false); });
  }
  function state(s) {
    box.dataset.state = s; card.hidden = s === 'fold';
    bot.disabled = s === 'run';
    bot.setAttribute('aria-label', 'Take the website tour');
    bot.firstChild.setAttribute('viewBox', s === 'fold' ? '140 0 280 280' : '0 0 430 462');
  }
  function fold(focus) { step = -1; ring.hidden = true; state('fold'); if (focus) bot.focus({ preventScroll: true }); }
  function offer() {
    remember(); state('offer');
    card.setAttribute('role', 'region'); card.setAttribute('aria-label', 'Website tour');
    card.innerHTML = `<h2>Hi! Want a quick tour?</h2><p>I can show you the PL-300 course in 5 short stops.</p>
      <div class="tour-row"><button type="button" data-t="go">Show me around</button><button type="button" class="tour-quiet" data-t="no">No thanks</button></div>`;
  }
  function go(n) {
    step = n; remember(); state('run');
    const s = STOPS[n], last = n === STOPS.length - 1;
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Website tour');
    card.innerHTML = `<button type="button" class="tour-x" data-t="no" aria-label="Close the tour">&times;</button>
      <small>Stop ${n + 1} of ${STOPS.length}</small><h2 tabindex="-1"></h2><p></p>
      <div class="tour-row">${last ? '<button type="button" data-t="join">Join PL-300</button>' : '<button type="button" data-t="next">Next</button>'}${n ? '<button type="button" class="tour-quiet" data-t="back">Back</button>' : ''}</div>`;
    const h = card.querySelector('h2'); h.textContent = s.title; card.querySelector('p').textContent = s.text();
    h.focus({ preventScroll: true });
    box.classList.remove('wave'); void box.offsetWidth; box.classList.add('wave');
    place();
    movedAt = Date.now(); scroll();
  }
  function scroll() {
    const s = STOPS[step], bar = $q('.pub-top');
    // On a phone the card covers the lower half, so go straight to the marked part.
    const t = (innerWidth > 600 && s.from && $q(s.from)) || $q(s.at);
    if (t) scrollTo({ top: t.getBoundingClientRect().top + scrollY - (bar ? bar.offsetHeight : 0) - 22, behavior: calm.matches ? 'auto' : 'smooth' });
  }
  // Pictures that load on the way change the page height: aim again, unless the visitor has had time to scroll.
  function resized() { place(); if (step >= 0 && Date.now() - movedAt < 2500) scroll(); }
  // The ring sits on the page, not the screen, so it scrolls along with what it marks.
  function place() {
    const t = step >= 0 && $q(STOPS[step].at);
    ring.hidden = !t; if (!t) return;
    const r = t.getBoundingClientRect();
    ring.style.cssText = `left:${r.left + scrollX - 6}px;top:${r.top + scrollY - 6}px;width:${r.width + 12}px;height:${r.height + 12}px`;
  }
  // Only on the public home page. app.js redraws #app on sign-in and sign-out.
  let timer;
  function check() {
    const home = !!$q('#app .hero') && !!$q('#plans .plan.best');
    if (!home) { clearTimeout(timer); timer = 0; if (box) { fold(false); box.hidden = true; } return; }
    if (!box) build();
    if (step >= 0) place();
    if (!box.hidden || timer) return;
    fold(false);
    timer = setTimeout(() => {
      timer = 0; box.hidden = false;
      if (!seen() && !/^#\/(join|course)/.test(location.hash)) offer();
    }, 1500);
  }
  new MutationObserver(check).observe(app, { childList: true });
  check();
})();
