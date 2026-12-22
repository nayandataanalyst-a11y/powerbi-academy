// Nayan's portfolio page: two-scene hero, robot, drifting projects, ID card, project lift, skills table and the sideways experience strip.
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
  }, 4500);

  // Pause control for the drifting projects and the brush lettering
  let paused = false;
  $('pause').addEventListener('click', () => {
    paused = !paused; $('reel').classList.toggle('still', paused); hero.classList.toggle('stillness', paused);
    $('pause').textContent = paused ? 'Play motion' : 'Pause motion';
  });

  // Depth: the robot and the name shift a few pixels in opposite directions as the pointer moves.
  const lead = document.getElementById('bot'), giant = document.querySelector('.giant');
  addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || paused || calm.matches || !hero.classList.contains('scenes')) return;
    const x = e.clientX / innerWidth - .5;
    lead.style.translate = `${(x * 14).toFixed(1)}px 0`;
    giant.style.setProperty('--shift', `${(x * -18).toFixed(1)}px`);
  }, { passive: true });

  // The robot: blinks, and taps the screen to bring up the next project
  const bot = $('bot'), screen = $('mon').firstElementChild, shots = [...document.querySelectorAll('.belt a img')];
  let shot = 0, botSeen = true;
  const flash = (name, ms) => { bot.classList.add(name); setTimeout(() => bot.classList.remove(name), ms); };
  const botIdle = () => paused || calm.matches || document.hidden || !botSeen;
  new IntersectionObserver(e => { botSeen = e[0].isIntersecting; }).observe(bot);
  setInterval(async () => {
    if (botIdle()) return;
    const img = new Image(); img.alt = ''; const next = shots[shot = (shot + 1) % shots.length]; img.src = next.getAttribute('src');
    try { await img.decode(); } catch (e) { return; }
    flash('tap', 900);
    setTimeout(() => { screen.append(img); $('ask').textContent = next.alt; setTimeout(() => { while (screen.children.length > 1) screen.firstChild.remove(); }, 500); }, 430);
  }, 4500);
  setInterval(() => { if (!botIdle()) flash('blink', 140); }, 3100);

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
