// Nayan's portfolio page: two-scene hero, cartoon, drifting projects, ID card, project lift, skills table and the sideways experience strip.
(function () {
  const $ = id => document.getElementById(id), calm = matchMedia('(prefers-reduced-motion: reduce)');
  const wait = ms => new Promise(r => setTimeout(r, calm.matches ? 0 : ms));

  // Demo links keep the visitor's campaign tags.
  const q = new URLSearchParams(location.search), keep = new URLSearchParams();
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ref'].forEach(k => { if (q.get(k)) keep.set(k, q.get(k)); });
  if ([...keep].length) document.querySelectorAll('a[data-demo]').forEach(a => { a.href = '../?' + keep + '#/join'; });

  // Hero: once the visitor scrolls, the name and card make way for the projects drifting behind the portrait.
  const hero = $('hero'), roomy = matchMedia('(min-width: 901px)');
  const scene = () => hero.classList.toggle('two-up', hero.classList.contains('scenes') && scrollY > innerHeight * .3);
  const setScenes = () => { hero.classList.toggle('scenes', roomy.matches && !calm.matches); scene(); };
  roomy.addEventListener('change', setScenes); calm.addEventListener('change', setScenes);
  addEventListener('scroll', scene, { passive: true }); setScenes();

  // Brush lettering across the name
  const words = ['Power BI', 'DAX', 'Power Apps', 'Automation', 'Copilot'];
  let r = 0;
  setInterval(() => {
    if (paused || calm.matches || document.hidden) return;
    const el = $('role'); r = (r + 1) % words.length;
    el.textContent = words[r]; el.classList.remove('turn'); void el.offsetWidth; el.classList.add('turn');
  }, 2800);

  // Pause control for the drifting projects and the brush lettering
  let paused = false;
  $('pause').addEventListener('click', () => {
    paused = !paused; $('reel').classList.toggle('still', paused); hero.classList.toggle('stillness', paused);
    $('pause').textContent = paused ? 'Play motion' : 'Pause motion';
  });

  // The cartoon: looks at the pointer (or glances around), blinks, and waves on arrival and when tapped
  const toon = $('toon'), pups = toon.querySelectorAll('.t-pup'), look = { x: 0, y: 0 }, aim = { x: 0, y: 0 };
  let lastPointer = -1e9, onScreen = true;
  const idle = () => paused || calm.matches || document.hidden || !onScreen;
  const clamp = n => Math.max(-1, Math.min(1, n));
  addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    const b = toon.getBoundingClientRect(); lastPointer = performance.now();
    aim.x = clamp((e.clientX - b.left - b.width / 2) / (innerWidth * .4)); aim.y = clamp((e.clientY - b.top - b.height * .33) / (innerHeight * .45));
  }, { passive: true });
  setInterval(() => { // no pointer for a while: glance around, or up at the projects in scene two
    if (performance.now() - lastPointer < 2500) return;
    aim.x = Math.random() * 1.6 - .8; aim.y = hero.classList.contains('two-up') ? -.9 : Math.random() * .8 - .4;
  }, 2200);
  function pose() {
    if (!idle() && Math.abs(aim.x - look.x) + Math.abs(aim.y - look.y) > .002) {
      look.x += (aim.x - look.x) * .09; look.y += (aim.y - look.y) * .09;
      const { x, y } = look, move = (id, k) => $(id).setAttribute('transform', `translate(${(x * k).toFixed(2)} ${(y * k * .7).toFixed(2)})`);
      $('tHead').setAttribute('transform', `translate(${(x * 5).toFixed(2)} ${(y * 4).toFixed(2)}) rotate(${(x * 5).toFixed(2)} 380 430)`);
      move('tFeat', 11); move('tHair1', 3); move('tEars', -5);
      pups.forEach(p => p.setAttribute('transform', `translate(${(x * 8).toFixed(2)} ${(y * 5).toFixed(2)})`));
    }
    requestAnimationFrame(pose);
  }
  requestAnimationFrame(pose);
  (function blink() {
    setTimeout(() => { if (!idle()) { toon.classList.add('blink'); setTimeout(() => toon.classList.remove('blink'), 130); } blink(); }, 1800 + Math.random() * 3200);
  })();
  const wave = () => { if (idle() || toon.classList.contains('wave')) return; toon.classList.add('wave'); setTimeout(() => toon.classList.remove('wave'), 1900); };
  toon.addEventListener('click', wave); setTimeout(wave, 900); setInterval(wave, 14000);
  new IntersectionObserver(e => { onScreen = e[0].isIntersecting; }).observe(toon);

  // ID card: swings when it comes into view, flips on request
  const hang = $('hang'), card = $('idcard'), faces = card.children;
  const swing = () => { hang.classList.remove('swing'); void hang.offsetWidth; hang.classList.add('swing'); };
  new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { swing(); o.disconnect(); } }, { threshold: .4 }).observe(hang);
  $('flip').addEventListener('click', () => {
    const on = card.classList.toggle('on');
    $('flip').setAttribute('aria-pressed', on);
    faces[0].inert = on; faces[1].inert = !on; swing();
  });

  // Lift: close the doors, count the floors, open on the chosen project
  const lift = $('lift'), links = [...$('floors').querySelectorAll('a')];
  let floor = links.length, trip = 0;
  async function goTo(a) {
    const to = +a.dataset.floor, me = ++trip, img = $('shotimg');
    links.forEach(l => l === a ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current'));
    lift.classList.add('shut'); await wait(650);
    const next = new Image(); next.src = a.dataset.img;
    const loaded = next.decode().catch(() => {});
    $('arrow').className = to === floor ? '' : 'go' + (to < floor ? ' down' : '');
    while (floor !== to) {
      if (me !== trip) return;
      floor += Math.sign(to - floor); $('num').textContent = floor; await wait(130);
    }
    await loaded; if (me !== trip) return;
    img.src = a.dataset.img; $('shot').href = $('open').href = a.href;
    $('q').textContent = a.querySelector('span').lastChild.textContent;
    $('arrow').className = ''; lift.classList.remove('shut');
  }
  links.forEach(a => a.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // new tab opens the project itself
    e.preventDefault(); goTo(a);
  }));

  // Skills table
  const els = document.querySelectorAll('.el');
  els.forEach(b => b.addEventListener('click', () => {
    els.forEach(x => x.setAttribute('aria-pressed', x === b));
    $('sn').textContent = b.dataset.n; $('sd').textContent = b.dataset.d;
  }));

  // Experience strip: scrolling down moves it sideways on wide screens; otherwise it is a normal swipe strip.
  const proof = $('proof'), rail = $('rail'), wide = matchMedia('(min-width: 901px) and (min-height: 560px)');
  let dist = 0;
  const move = () => { if (dist) rail.style.transform = `translateX(${-Math.min(dist, Math.max(0, -proof.getBoundingClientRect().top))}px)`; };
  function measure() {
    const on = wide.matches && !calm.matches;
    proof.classList.toggle('moving', on); rail.tabIndex = on ? -1 : 0;
    dist = on ? Math.max(0, rail.scrollWidth - document.documentElement.clientWidth) : 0;
    proof.style.height = on ? innerHeight + dist + 'px' : ''; rail.style.transform = ''; move();
  }
  addEventListener('scroll', move, { passive: true }); addEventListener('resize', measure);
  calm.addEventListener('change', measure);
  measure(); if (document.fonts) document.fonts.ready.then(measure);
})();
