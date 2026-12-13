// Certificate drawing and downloads.
// One canvas renderer draws the certificate at any moment of its animation (t in seconds),
// so the page, the PDF and the video all show exactly the same design.
(function () {
  const W = 1600, H = 1131;                 // A4 landscape proportions
  const FONT = 'Calibri, "Segoe UI", Arial, sans-serif';
  const SIG = '"JBA Signature", "Brush Script MT", cursive';
  const BLUE = '#2a4fa8', NAVY = '#071230', GOLD = '#f2c811', GREY = '#444';
  const DONE = 4.2;                          // every animation has finished by now

  const clamp = v => Math.max(0, Math.min(1, v));
  const easeOut = p => 1 - Math.pow(1 - clamp(p), 3);
  const easeInOut = p => { p = clamp(p); return p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; };
  const easeBack = p => { p = clamp(p); const c = 1.9, c3 = c + 1; return 1 + c3 * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };

  let fontsReady = null;
  function loadFonts() {
    if (fontsReady) return fontsReady;
    const f = new FontFace('JBA Signature', 'url(fonts/signature.woff2)');
    fontsReady = f.load().then(x => { document.fonts.add(x); }).catch(() => {})
      .then(() => Promise.all([document.fonts.load(`700 40px ${FONT}`), document.fonts.load(`400 40px ${FONT}`)]).catch(() => {}));
    return fontsReady;
  }

  function loadQrLib() {
    if (window.qrcode) return Promise.resolve();
    return new Promise(ok => {
      const s = document.createElement('script'); s.src = 'vendor/qrcode.js';
      s.onload = ok; s.onerror = ok; document.head.appendChild(s);
    });
  }
  function qrMatrix(text) {
    if (!window.qrcode || !text) return null;
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(), m = [];
    for (let r = 0; r < n; r++) { m.push([]); for (let c = 0; c < n; c++) m[r].push(q.isDark(r, c)); }
    return m;
  }

  // Shrink the font until the text fits.
  function fitFont(ctx, text, weight, size, maxW, family = FONT) {
    let s = size;
    do { ctx.font = `${weight} ${s}px ${family}`; if (ctx.measureText(text).width <= maxW) break; s -= 2; } while (s > 18);
    return s;
  }
  // Fade and slide a block in, like the CSS "up" animation.
  function rise(ctx, t, start, dur, fn) {
    const p = easeOut((t - start) / dur);
    if (p <= 0) return;
    ctx.save(); ctx.globalAlpha *= p; ctx.translate(0, 22 * (1 - p)); fn(); ctx.restore();
  }
  function center(ctx, text, y, font, color) {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(text, W / 2, y);
  }
  // A line made of differently styled pieces, centred as a whole.
  function centerPieces(ctx, pieces, y) {
    ctx.textAlign = 'left';
    const widths = pieces.map(p => { ctx.font = p.font; return ctx.measureText(p.text).width; });
    let x = W / 2 - widths.reduce((a, b) => a + b, 0) / 2;
    pieces.forEach((p, i) => { ctx.font = p.font; ctx.fillStyle = p.color; ctx.fillText(p.text, x, y); x += widths[i]; });
  }
  function star(ctx, cx, cy, R, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R;
      ctx[i ? 'lineTo' : 'moveTo'](cx + rr * Math.cos(a), cy + rr * Math.sin(a));
    }
    ctx.closePath();
  }

  // Draw the certificate card into a W x H box at time t.
  function drawCard(ctx, t, d) {
    ctx.save();
    // card entrance
    const pin = easeOut(t / .8);
    ctx.globalAlpha = pin;
    const sc = .93 + .07 * pin;
    ctx.translate(W / 2, H / 2); ctx.scale(sc, sc); ctx.translate(-W / 2, -H / 2);

    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    // soft corner tint
    const g = ctx.createRadialGradient(W, 0, 0, W, 0, 900);
    g.addColorStop(0, 'rgba(242,200,17,.12)'); g.addColorStop(1, 'rgba(242,200,17,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // frame
    ctx.strokeStyle = BLUE; ctx.lineWidth = 8; ctx.strokeRect(22, 22, W - 44, H - 44);
    ctx.lineWidth = 2.5; ctx.strokeRect(40, 40, W - 80, H - 80);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5; ctx.strokeRect(50, 50, W - 100, H - 100);

    rise(ctx, t, .2, .7, () => {
      ctx.save(); ctx.font = `700 24px ${FONT}`; ctx.fillStyle = BLUE; ctx.textAlign = 'center';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '6px';
      ctx.fillText('JAYVANI BI ACADEMY', W / 2, 140); ctx.restore();
      center(ctx, 'Certificate of Participation', 222, `700 68px ${FONT}`, BLUE);
    });
    rise(ctx, t, .45, .7, () => center(ctx, 'This certifies that', 296, `400 30px ${FONT}`, GREY));
    rise(ctx, t, .7, .8, () => {
      const s = fitFont(ctx, d.name, 700, 78, 1120);
      center(ctx, d.name, 392, `700 ${s}px ${FONT}`, NAVY);
      const w = ctx.measureText(d.name).width + 60;
      ctx.fillStyle = GOLD; ctx.fillRect(W / 2 - w / 2, 414, w, 4);
    });
    rise(ctx, t, .95, .7, () => center(ctx, 'has taken part in and completed the', 482, `400 30px ${FONT}`, GREY));
    rise(ctx, t, 1.1, .8, () => {
      const s = fitFont(ctx, d.session, 700, 50, 1200);
      center(ctx, d.session, 552, `700 ${s}px ${FONT}`, BLUE);
      center(ctx, d.sub ? d.course + ' · ' + d.sub : d.course, 600, `400 26px ${FONT}`, GREY);
    });
    rise(ctx, t, 1.3, .7, () => {
      const shown = t >= DONE ? d.score : Math.min(d.score, Math.max(0, Math.floor((t - 1.1) / .11)));
      centerPieces(ctx, [
        { text: 'with a final quiz score of ', font: `400 30px ${FONT}`, color: GREY },
        { text: String(shown), font: `700 36px ${FONT}`, color: BLUE },
        { text: ' / ' + d.total, font: `400 30px ${FONT}`, color: GREY }], 664);
    });
    rise(ctx, t, 1.5, .7, () => center(ctx, d.date, 716, `400 26px ${FONT}`, GREY));

    // signature block
    rise(ctx, t, 1.7, .7, () => {
      ctx.strokeStyle = '#9aa6c4'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(W / 2 - 230, 872); ctx.lineTo(W / 2 + 230, 872); ctx.stroke();
      center(ctx, d.trainer + ', Trainer', 910, `700 30px ${FONT}`, NAVY);
      center(ctx, 'Power Platform Team Lead | Power BI Developer', 946, `700 23px ${FONT}`, BLUE);
      center(ctx, '10 years of experience with a Microsoft Solutions Partner', 980, `italic 400 22px ${FONT}`, GREY);
    });
    const sp = easeInOut((t - 1.8) / 2);
    if (sp > 0) {
      ctx.save();
      const s = fitFont(ctx, d.trainer, 400, 96, 520, SIG);
      ctx.font = `400 ${s}px ${SIG}`;
      const w = ctx.measureText(d.trainer).width, x0 = W / 2 - w / 2 - 30;
      ctx.beginPath(); ctx.rect(x0, 740, (w + 80) * sp, 150); ctx.clip();
      ctx.fillStyle = '#1b2f86'; ctx.textAlign = 'center';
      ctx.translate(W / 2, 852); ctx.rotate(-0.04); ctx.fillText(d.trainer, 0, 0);
      ctx.restore();
    }

    // verify QR, bottom left
    rise(ctx, t, 1.9, .7, () => {
      const x = 96, y = 842, size = 150;
      if (d.qr) {
        const n = d.qr.length, cell = size / n;
        ctx.fillStyle = '#fff'; ctx.fillRect(x - 8, y - 8, size + 16, size + 16);
        ctx.fillStyle = NAVY;
        d.qr.forEach((row, r) => row.forEach((on, c) => { if (on) ctx.fillRect(x + c * cell, y + r * cell, Math.ceil(cell), Math.ceil(cell)); }));
        ctx.font = `700 17px ${FONT}`; ctx.fillStyle = GREY; ctx.textAlign = 'center';
        ctx.fillText('Scan to verify', x + size / 2, y + size + 30);
      }
    });
    // footer with the ID
    rise(ctx, t, 1.9, .7, () => {
      const txt = d.id ? `Certificate ID: ${d.id}` + (d.verifyText ? `  ·  Verify at ${d.verifyText}` : '') : '';
      if (txt) { const s = fitFont(ctx, txt, 400, 19, 860); center(ctx, txt, 1058, `400 ${s}px ${FONT}`, '#666'); }
    });

    // seal, bottom right
    const ps = (t - 1.2) / .9;
    if (ps > 0) {
      const k = easeBack(ps), rot = (1 - easeOut(ps)) * -220 * Math.PI / 180;
      ctx.save(); ctx.translate(1430, 920); ctx.rotate(rot); ctx.scale(.1 + .9 * k, .1 + .9 * k);
      ctx.globalAlpha *= clamp(ps * 2);
      ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 5;
      const sg = ctx.createRadialGradient(-26, -26, 8, 0, 0, 92);
      sg.addColorStop(0, '#ffe36a'); sg.addColorStop(.55, GOLD); sg.addColorStop(1, '#c99a00');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, 86, 0, Math.PI * 2); ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#7a5d00'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 80, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 72, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = NAVY; star(ctx, 0, -14, 30, 12); ctx.fill();
      ctx.font = `700 15px ${FONT}`; ctx.textAlign = 'center';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
      ctx.fillText('CERTIFIED', 0, 40);
      ctx.restore();
    }

    if (d.sample) {
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.42);
      ctx.font = `800 200px ${FONT}`; ctx.fillStyle = 'rgba(255,107,122,.16)'; ctx.textAlign = 'center';
      ctx.fillText('SAMPLE', 0, 70); ctx.restore();
    }
    ctx.restore();
  }

  // Confetti that always falls the same way, so every video looks the same.
  function makeConfetti(w, h, count) {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const cols = ['#f2c811', '#38c8ff', '#3ddc97', '#ff6b7a', '#ffffff'];
    return Array.from({ length: count }, () => ({
      x: rnd() * w, y: -30 - rnd() * h * .5, w: 9 + rnd() * 9, h: 12 + rnd() * 12,
      vx: (-1.5 + rnd() * 3) * 60 * w / 1600, vy: (2 + rnd() * 4) * 60 * h / 900,
      r: rnd() * 6, vr: (-.2 + rnd() * .4) * 60, c: cols[(rnd() * cols.length) | 0]
    }));
  }
  function drawConfetti(ctx, ps, t, start = 0, dur = 3.5) {
    const e = t - start; if (e < 0 || e > dur) return;
    ps.forEach(p => {
      ctx.save(); ctx.translate(p.x + p.vx * e, p.y + p.vy * e); ctx.rotate(p.r + p.vr * e);
      ctx.globalAlpha = Math.max(0, 1 - e / dur); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });
  }

  // One video frame: page background, glowing card, confetti.
  function drawVideoFrame(ctx, VW, VH, t, d, conf) {
    const bg = ctx.createRadialGradient(VW * .8, 0, 0, VW * .8, 0, VW * .75);
    bg.addColorStop(0, '#12307a'); bg.addColorStop(1, NAVY);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, VW, VH);
    const s = Math.min((VW - 140) / W, (VH - 90) / H), cw = W * s, ch = H * s;
    ctx.save(); ctx.translate((VW - cw) / 2, (VH - ch) / 2); ctx.scale(s, s);
    // pulsing gold glow behind the card
    const glow = t < 1 ? 0 : (1 - Math.cos((t - 1) / 3 * Math.PI * 2)) / 2;
    ctx.save(); ctx.globalAlpha = easeOut(t / .8);
    ctx.shadowColor = `rgba(242,200,17,${.15 + .45 * glow})`; ctx.shadowBlur = 60 + 40 * glow; ctx.shadowOffsetY = 20;
    ctx.fillStyle = '#fff'; ctx.fillRect(8, 8, W - 16, H - 16); ctx.restore();
    drawCard(ctx, t, d);
    ctx.restore();
    drawConfetti(ctx, conf, t);
  }

  async function prepare(d) {
    await Promise.all([loadFonts(), d.verifyUrl ? loadQrLib() : null]);
    return Object.assign({}, d, { qr: d.verifyUrl ? qrMatrix(d.verifyUrl) : null });
  }

  // Show the animated certificate in a canvas on the page.
  async function mount(canvas, data) {
    const d = await prepare(data);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext('2d');
    let raf = 0;
    const play = () => {
      cancelAnimationFrame(raf);
      const t0 = performance.now();
      const tick = now => {
        const t = (now - t0) / 1000;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
        drawCard(ctx, Math.min(t, DONE), d);
        if (t < DONE && canvas.isConnected) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawCard(ctx, DONE, d); } else play();
    return { replay: reduced ? () => {} : play };
  }

  // A one-page PDF holding the certificate as a high-resolution picture.
  async function pdfBlob(data) {
    const d = await prepare(data);
    const scale = 1.6, cv = document.createElement('canvas');
    cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
    const ctx = cv.getContext('2d'); ctx.scale(scale, scale); drawCard(ctx, DONE, d);
    const jpg = new Uint8Array(await (await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.92))).arrayBuffer());
    const pw = 842, ph = 595;                // A4 landscape in points
    const enc = new TextEncoder(), parts = [], offs = [];
    let len = 0;
    const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
    obj(3, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
    obj(4, () => { put(`<< /Type /XObject /Subtype /Image /Width ${cv.width} /Height ${cv.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); put(jpg); put('\nendstream'); });
    obj(5, () => put(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(6, () => put('<< /Title (Certificate of Participation) /Author (Jayvani BI Academy) /Creator (Jayvani BI Academy) >>'));
    const xref = len;
    put('xref\n0 7\n0000000000 65535 f \n' + offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
    put(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  const VIDEO_TYPES = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  function videoType() {
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return null;
    return VIDEO_TYPES.find(t => { try { return MediaRecorder.isTypeSupported(t); } catch (e) { return false; } }) || null;
  }

  // Record the animation in real time from a canvas. preview is a canvas shown on the page.
  async function videoBlob(data, preview, onProgress) {
    const type = videoType();
    if (!type) throw new Error('This browser cannot make videos. Please use Chrome or Edge on a computer.');
    const d = await prepare(data);
    const VW = 1920, VH = 1080, LEN = 7;
    preview.width = VW; preview.height = VH;
    const ctx = preview.getContext('2d'), conf = makeConfetti(VW, VH, 170);
    drawVideoFrame(ctx, VW, VH, 0, d, conf);
    const stream = preview.captureStream(30);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 10000000 });
    const chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise(ok => { rec.onstop = ok; });
    rec.start(250);
    await new Promise(done => {
      const t0 = performance.now();
      const tick = now => {
        const t = (now - t0) / 1000;
        drawVideoFrame(ctx, VW, VH, Math.min(t, LEN), d, conf);
        onProgress && onProgress(Math.min(1, t / LEN));
        if (t < LEN) requestAnimationFrame(tick); else done();
      };
      requestAnimationFrame(tick);
    });
    rec.stop(); stream.getTracks().forEach(x => x.stop());
    await stopped;
    const mime = type.split(';')[0];
    return { blob: new Blob(chunks, { type: mime }), ext: mime === 'video/mp4' ? 'mp4' : 'webm' };
  }

  function save(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  window.CERT = { W, H, mount, pdfBlob, videoBlob, videoType, save };
})();
