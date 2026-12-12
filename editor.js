/* ---------- trainer: course editor ----------
   Lessons, quiz questions and slides, edited in the browser. Uses the helpers defined in
   app.js (sb, $, esc, shell, ALL_LESSONS...). Everything here is also protected on the
   server: only a trainer account can write lessons, questions or answer keys. */

function editorRoute(kind, id) {
  if (kind === 'lesson') return lessonEditor(id === 'new' ? null : +id);
  if (kind === 'question') return questionEditor(id === 'new' ? null : +id);
  return editorHome();
}
const emain = () => $('app').querySelector('main');
async function reloadLessons() {
  const { data, error } = await sb.from('lessons').select('*').order('id');
  if (error) throw new Error(error.message);
  setLessons(data || []);
}

async function editorHome(note = '') {
  shell('editor', '<p class="sub">Loading...</p>');
  let qs, keys;
  try {
    await reloadLessons();
    const [q, k] = await Promise.all([sb.from('questions').select('*').order('id'), sb.from('question_keys').select('*')]);
    if (q.error) throw new Error(q.error.message);
    qs = q.data || []; keys = k.data || [];
  } catch (e) { emain().innerHTML = `<div class="card err">Could not load the course. ${esc(e.message)}</div>`; return; }
  if (!location.hash.startsWith('#/editor')) return;
  const L = 'ABCDEF';
  const lrows = ALL_LESSONS.map((l, i) => `<tr><td style="width:84px;white-space:nowrap"><button class="sec mini mv" data-i="${i}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Move up">&uarr;</button> <button class="sec mini mv" data-i="${i}" data-d="1" ${i < ALL_LESSONS.length - 1 ? '' : 'disabled'} aria-label="Move down">&darr;</button></td>
    <td><b>${esc(l.title)}</b><br><small class="sub">${l.mins} min${l.video_url ? ' &middot; video' : ''}</small></td>
    <td>${l.published === false ? '<span class="tag warn">Draft</span>' : '<span class="tag done">Published</span>'}</td>
    <td style="white-space:nowrap"><a href="#/editor/lesson/${l.id}">Edit</a> &middot; <a href="#/lesson/${l.id}">View</a></td></tr>`).join('');
  const qrows = qs.map((q, i) => {
    const k = keys.find(x => x.question_id === q.id);
    return `<tr><td>${i + 1}.</td><td>${esc(q.question)}<br><small class="sub">${q.options.length} options &middot; answer: ${k ? L[k.correct] + '. ' + esc(q.options[k.correct] || '') : '<b style="color:var(--red)">not set</b>'}</small></td>
    <td style="white-space:nowrap"><a href="#/editor/question/${q.id}">Edit</a></td></tr>`;
  }).join('');
  emain().innerHTML = `<h1>Course editor</h1><p class="sub">Changes go live for students as soon as you save. Drafts stay hidden until you publish them.</p>
  ${note ? `<div class="card ok">${esc(note)}</div>` : ''}
  <div class="card scroll"><div class="row" style="margin:0 0 10px;align-items:center"><h2 style="margin:0">Lessons</h2><a class="btn" href="#/editor/lesson/new">+ Add lesson</a></div>
  <table>${lrows || '<tr><td>No lessons yet.</td></tr>'}</table><div class="err" id="lerr"></div></div>
  <div class="card scroll"><div class="row" style="margin:0 0 10px;align-items:center"><h2 style="margin:0">Final quiz</h2><a class="btn" href="#/editor/question/new">+ Add question</a></div>
  <p class="sub" style="margin-bottom:8px">${qs.length} question(s). Students need 80% to earn the certificate.</p>
  <table>${qrows || '<tr><td>No questions yet.</td></tr>'}</table></div>
  ${slidesUploadCard()}`;
  bindSlidesUpload();
  document.querySelectorAll('.mv').forEach(b => b.onclick = async () => {
    const i = +b.dataset.i, j = i + +b.dataset.d, ids = ALL_LESSONS.map(l => l.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    document.querySelectorAll('.mv').forEach(x => x.disabled = true);
    const { error } = await sb.rpc('reorder_lessons', { p_ids: ids });
    if (error) { $('lerr').textContent = error.message; return; }
    editorHome();
  });
}

/* ----- lesson editor ----- */
const TOOLS = [
  ['h', 'Heading', '<b>H</b>'], ['b', 'Bold', '<b>B</b>'], ['i', 'Italic', '<i>I</i>'],
  ['ul', 'Bullet list', '&bull; List'], ['ol', 'Numbered list', '1. List'], ['callout', 'Highlight box', 'Box'],
  ['link', 'Link', 'Link'], ['img', 'Insert image', 'Image'], ['file', 'Attach a file (PDF, Excel...)', 'File'],
  ['clear', 'Remove formatting', 'Clear'], ['html', 'Edit the HTML directly', '&lt;/&gt;']
];
async function lessonEditor(id) {
  shell('editor', '<p class="sub">Loading...</p>');
  try { await reloadLessons(); } catch (e) { emain().innerHTML = `<div class="card err">${esc(e.message)}</div>`; return; }
  const l = id ? ALL_LESSONS.find(x => x.id === id) : { title: '', mins: 10, html: '<p></p>', published: false, video_url: '' };
  if (!l) return editorHome('That lesson no longer exists.');
  emain().innerHTML = `<p><a href="#/editor">&lsaquo; Back to the editor</a></p><h1>${id ? 'Edit lesson' : 'New lesson'}</h1>
  <div class="card"><label>Title</label><input id="et" maxlength="120" value="${esc(l.title)}">
  <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:end"><div style="width:160px"><label>Minutes</label><input id="em" type="number" min="1" max="600" value="${+l.mins || 10}"></div>
  <label class="check"><input type="checkbox" id="ep" ${l.published === false ? '' : 'checked'}> Published (students can see it)</label></div>
  ${videoField(l)}
  <label>Lesson content</label>
  <div class="toolbar">${TOOLS.map(([k, t, h]) => `<button type="button" class="sec mini" data-t="${k}" title="${t}" aria-label="${t}">${h}</button>`).join('')}</div>
  <div id="ed" class="editor lesson-body" contenteditable="true">${sanitizeHtml(l.html)}</div>
  <textarea id="eh" rows="16" hidden spellcheck="false" style="font-family:Consolas,monospace;font-size:14px"></textarea>
  <input type="file" id="efile" hidden>
  <div class="err" id="eerr"></div>
  <div class="row"><span><button id="esave">Save</button> <a class="btn sec" href="#/editor">Cancel</a></span>${id ? '<button class="sec danger" id="edel">Delete lesson</button>' : ''}</div></div>`;
  const ed = $('ed'), eh = $('eh'), er = $('eerr');
  bindLessonFiles(ed);
  ed.addEventListener('paste', e => {
    const html = e.clipboardData.getData('text/html');
    if (!html) return;
    e.preventDefault();
    document.execCommand('insertHTML', false, sanitizeHtml(html));
  });
  let fileMode = 'file';
  const cmd = (c, v) => { ed.focus(); document.execCommand(c, false, v); };
  document.querySelectorAll('.toolbar button').forEach(b => b.onclick = () => {
    const t = b.dataset.t;
    if (t !== 'html' && !eh.hidden) return;
    if (t === 'h') cmd('formatBlock', 'h3');
    else if (t === 'b') cmd('bold');
    else if (t === 'i') cmd('italic');
    else if (t === 'ul') cmd('insertUnorderedList');
    else if (t === 'ol') cmd('insertOrderedList');
    else if (t === 'clear') { cmd('removeFormat'); cmd('formatBlock', 'p'); }
    else if (t === 'callout') {
      const sel = String(getSelection() || '').trim() || 'Key point';
      cmd('insertHTML', `<div class="callout">${esc(sel)}</div><p></p>`);
    } else if (t === 'link') {
      const u = prompt('Link address (starting with https://)', 'https://');
      if (u && /^https?:\/\//i.test(u.trim())) cmd('createLink', u.trim());
    } else if (t === 'img' || t === 'file') {
      fileMode = t; $('efile').accept = t === 'img' ? 'image/*' : ''; $('efile').value = ''; $('efile').click();
    } else if (t === 'html') {
      if (eh.hidden) { eh.value = ed.innerHTML; eh.hidden = false; ed.hidden = true; b.classList.remove('sec'); }
      else { ed.innerHTML = sanitizeHtml(eh.value); bindLessonFiles(ed); eh.hidden = true; ed.hidden = false; b.classList.add('sec'); }
    }
  });
  // Keep the cursor position for inserting files after the file picker closes.
  let range = null;
  ed.addEventListener('blur', () => { const s = getSelection(); if (s.rangeCount && ed.contains(s.anchorNode)) range = s.getRangeAt(0); });
  $('efile').onchange = async () => {
    const f = $('efile').files[0]; if (!f) return;
    if (f.size > 20 * 1024 * 1024) { er.textContent = 'Files must be under 20 MB.'; return; }
    er.className = 'err ok'; er.textContent = 'Uploading ' + f.name + '...';
    const path = 'files/' + Date.now() + '_' + f.name.replace(/[^A-Za-z0-9._-]/g, '_');
    const r = await sb.storage.from('course-files').upload(path, f, { contentType: f.type || undefined });
    if (r.error) { er.className = 'err'; er.textContent = r.error.message; return; }
    er.textContent = '';
    ed.focus();
    if (range) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); }
    document.execCommand('insertHTML', false, fileMode === 'img'
      ? `<p><img data-file="${esc(path)}" alt="${esc(f.name)}"></p>`
      : `<p><a class="btn sec" href="#" data-file="${esc(path)}">Download ${esc(f.name)}</a></p>`);
    bindLessonFiles(ed);
  };
  $('esave').onclick = async () => {
    const html = sanitizeHtml(eh.hidden ? ed.innerHTML : eh.value), title = $('et').value.trim(), mins = Math.round(+$('em').value);
    er.className = 'err';
    if (!title) { er.textContent = 'Give the lesson a title.'; return; }
    if (!(mins >= 1 && mins <= 600)) { er.textContent = 'Minutes must be between 1 and 600.'; return; }
    let video;
    try { video = readVideoField(); } catch (e) { er.textContent = e.message; return; }
    const row = { title, mins, html, published: $('ep').checked, ...video };
    $('esave').disabled = true; er.className = 'err ok'; er.textContent = 'Saving...';
    let r;
    if (id) r = await sb.from('lessons').update(row).eq('id', id);
    else r = await sb.from('lessons').insert({ ...row, position: (Math.max(0, ...ALL_LESSONS.map(x => x.position ?? x.id)) + 1) });
    if (r.error) { $('esave').disabled = false; er.className = 'err'; er.textContent = r.error.message; return; }
    location.hash = '#/editor';
    editorHome(`Saved "${title}".`);
  };
  if ($('edel')) $('edel').onclick = async () => {
    if (!confirm(`Delete the lesson "${l.title}"? This cannot be undone. Tip: untick "Published" instead to just hide it.`)) return;
    const r = await sb.from('lessons').delete().eq('id', id);
    if (r.error) { er.className = 'err'; er.textContent = r.error.message; return; }
    location.hash = '#/editor';
    editorHome(`Deleted "${l.title}".`);
  };
  if (typeof bindVideoField === 'function') bindVideoField();
}
// Video lessons plug in here (see video.js); without it the editor shows no video field.
function videoField() { return typeof videoFieldHtml === 'function' ? videoFieldHtml(...arguments) : ''; }
function readVideoField() { return typeof readVideo === 'function' ? readVideo() : {}; }

/* ----- quiz question editor ----- */
async function questionEditor(id) {
  shell('editor', '<p class="sub">Loading...</p>');
  let q = { question: '', options: ['', '', '', ''] }, k = { correct: 0, explanation: '' };
  if (id) {
    const [a, b] = await Promise.all([sb.from('questions').select('*').eq('id', id).maybeSingle(), sb.from('question_keys').select('*').eq('question_id', id).maybeSingle()]);
    if (!a.data) return editorHome('That question no longer exists.');
    q = a.data; if (b.data) k = b.data;
  }
  const L = 'ABCDEF';
  const optRow = (o, i) => `<div class="optrow"><label class="check" title="Correct answer"><input type="radio" name="qc" value="${i}" ${i === k.correct ? 'checked' : ''}> ${L[i]}</label>
    <input class="qo" maxlength="300" value="${esc(o)}" placeholder="Option ${L[i]}"><button type="button" class="sec mini qx" data-i="${i}" aria-label="Remove option">&times;</button></div>`;
  emain().innerHTML = `<p><a href="#/editor">&lsaquo; Back to the editor</a></p><h1>${id ? 'Edit question' : 'New question'}</h1>
  <div class="card"><label>Question</label><textarea id="qq" rows="3" maxlength="500">${esc(q.question)}</textarea>
  <label>Options (tick the correct answer)</label><div id="qopts">${q.options.map(optRow).join('')}</div>
  <p><button type="button" class="sec mini" id="qadd">+ Add option</button></p>
  <label>Explanation (shown after the student answers)</label><textarea id="qe" rows="3" maxlength="1000">${esc(k.explanation)}</textarea>
  <div class="err" id="qerr"></div>
  <div class="row"><span><button id="qsave">Save</button> <a class="btn sec" href="#/editor">Cancel</a></span>${id ? '<button class="sec danger" id="qdel">Delete question</button>' : ''}</div></div>`;
  const read = () => ({ opts: [...document.querySelectorAll('.qo')].map(x => x.value), c: +((document.querySelector('input[name=qc]:checked') || {}).value ?? -1) });
  const redraw = (opts, c) => {
    k.correct = c; $('qopts').innerHTML = opts.map(optRow).join('');
    document.querySelectorAll('.qx').forEach(b => b.onclick = () => {
      const { opts, c } = read(), i = +b.dataset.i;
      if (opts.length <= 2) { $('qerr').textContent = 'A question needs at least 2 options.'; return; }
      opts.splice(i, 1); redraw(opts, c === i ? -1 : c > i ? c - 1 : c);
    });
  };
  redraw(q.options, k.correct);
  $('qadd').onclick = () => { const { opts, c } = read(); if (opts.length >= 6) return; opts.push(''); redraw(opts, c); };
  $('qsave').onclick = async () => {
    const { opts, c } = read(), er = $('qerr'); er.className = 'err';
    const clean = opts.map(o => o.trim());
    if (!$('qq').value.trim()) { er.textContent = 'Write the question.'; return; }
    if (clean.some(o => !o)) { er.textContent = 'Fill in every option, or remove the empty ones.'; return; }
    if (c < 0) { er.textContent = 'Tick the correct answer.'; return; }
    $('qsave').disabled = true;
    const { error } = await sb.rpc('save_question', { p_id: id, p_question: $('qq').value, p_options: clean, p_correct: c, p_explanation: $('qe').value });
    if (error) { $('qsave').disabled = false; er.textContent = error.message; return; }
    location.hash = '#/editor';
    editorHome('Question saved.');
  };
  if ($('qdel')) $('qdel').onclick = async () => {
    if (!confirm('Delete this question? Past quiz scores stay, but their answers to this question are removed.')) return;
    const r = await sb.from('questions').delete().eq('id', id);
    if (r.error) { $('qerr').textContent = r.error.message; return; }
    location.hash = '#/editor';
    editorHome('Question deleted.');
  };
}

/* ----- keep lesson HTML safe and tidy ----- */
// Only simple formatting survives: no scripts, styles, event handlers or pasted Word clutter.
const ALLOWED_TAGS = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'A', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'DIV', 'SPAN', 'IMG', 'BLOCKQUOTE', 'HR', 'IFRAME']);
const DROP_WITH_CONTENT = new Set(['SCRIPT', 'STYLE', 'TITLE', 'META', 'LINK', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'TEMPLATE', 'XML']);
const ALLOWED_CLASSES = new Set(['callout', 'scroll', 'btn', 'sec']);
function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
  const walk = node => {
    [...node.childNodes].forEach(n => {
      if (n.nodeType === 8) return n.remove();              // comments (Word adds many)
      if (n.nodeType !== 1) return;
      const tag = n.tagName;
      if (DROP_WITH_CONTENT.has(tag) || (tag === 'IFRAME' && !safeEmbed(n.getAttribute('src')))) return n.remove();
      walk(n);
      if (!ALLOWED_TAGS.has(tag)) { n.replaceWith(...n.childNodes); return; }
      [...n.attributes].forEach(a => {
        const name = a.name.toLowerCase(), v = a.value.trim();
        if (name === 'class') {
          const cls = v.split(/\s+/).filter(c => ALLOWED_CLASSES.has(c)).join(' ');
          if (cls) n.setAttribute('class', cls); else n.removeAttribute('class');
          return;
        }
        const keep =
          (name === 'href' && tag === 'A' && /^(https?:|mailto:|#)/i.test(v)) ||
          (name === 'data-file' && /^[A-Za-z0-9._\/-]+$/.test(v) && !v.includes('..')) ||
          (name === 'alt' && tag === 'IMG') || name === 'colspan' || name === 'rowspan' ||
          (tag === 'IFRAME' && ['src', 'allow', 'allowfullscreen', 'title'].includes(name));
        if (!keep) n.removeAttribute(a.name);
      });
      if (tag === 'A' && /^https?:/i.test(n.getAttribute('href') || '')) { n.target = '_blank'; n.rel = 'noopener'; }
      if (tag === 'IMG' && !n.getAttribute('data-file')) n.remove();
      if (tag === 'SPAN' && !n.attributes.length) n.replaceWith(...n.childNodes);
    });
  };
  walk(doc.body);
  return doc.body.innerHTML.replace(/(<p><br><\/p>\s*){2,}/g, '<p><br></p>').trim();
}
function safeEmbed(src) {
  return /^https:\/\/(www\.youtube-nocookie\.com|www\.youtube\.com|player\.vimeo\.com)\/(embed|video)\//.test(src || '');
}
