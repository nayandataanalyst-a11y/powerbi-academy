/* ---------- video lessons ----------
   A lesson can have one video, shown above its text:
     * a YouTube or Vimeo link (recommended: unlisted YouTube costs nothing and has no
       bandwidth limit), or
     * a short file uploaded to the private course-files bucket, played with a signed URL.
       Supabase's free plan allows 50 MB per file and about 5 GB of downloads a month for
       the whole project, so keep uploads for short clips.
   lessons.video_url holds the link, or "storage:videos/<file>" ("storage:courses/<id>/videos/<file>"
   for courses after the first) for an uploaded file. */

const VIDEO_MAX_MB = 50;

function parseVideo(url) {
  const u = String(url || '').trim();
  if (!u) return null;
  if (u.startsWith('storage:')) return { kind: 'file', path: u.slice(8) };
  let m = u.match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([A-Za-z0-9_-]{11})/);
  if (m) {
    const t = u.match(/[?&](?:t|start)=(\d+)s?/);
    return { kind: 'youtube', id: m[1], start: t ? +t[1] : 0 };
  }
  m = u.match(/^https?:\/\/(?:www\.)?(?:player\.)?vimeo\.com\/(?:video\/)?(\d+)(?:\/([0-9a-f]+))?(?:\?h=([0-9a-f]+))?/);
  if (m) return { kind: 'vimeo', id: m[1], hash: m[2] || m[3] || '' };
  return { kind: 'bad' };
}

function videoEmbedHtml(v) {
  if (!v || v.kind === 'bad') return '';
  if (v.kind === 'youtube') return `<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/${v.id}?rel=0&modestbranding=1${v.start ? '&start=' + v.start : ''}" title="Lesson video" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>`;
  if (v.kind === 'vimeo') return `<div class="video"><iframe src="https://player.vimeo.com/video/${v.id}${v.hash ? '?h=' + v.hash : ''}" title="Lesson video" allow="fullscreen; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>`;
  return `<div class="video"><video controls playsinline preload="metadata" controlslist="nodownload" data-path="${esc(v.path)}"></video></div>`;
}

// Lesson page: the player above the lesson text.
function videoBlock(l) { return videoEmbedHtml(parseVideo(l.video_url)); }
async function bindVideo(root) {
  const el = (root || document).querySelector('video[data-path]');
  if (!el) return;
  const { data, error } = await sb.storage.from('course-files').createSignedUrl(el.dataset.path, 4 * 3600);
  if (error) { el.replaceWith(Object.assign(document.createElement('p'), { className: 'err', textContent: 'The video could not be loaded. ' + error.message })); return; }
  el.src = data.signedUrl;
  el.oncontextmenu = e => e.preventDefault();
}

/* ----- editor field ----- */
function videoFieldHtml(l) {
  const v = l.video_url || '';
  const isFile = v.startsWith('storage:');
  return `<label>Video (optional)</label>
  <div class="vfield"><input id="evu" placeholder="Paste a YouTube or Vimeo link" value="${esc(isFile ? '' : v)}" ${isFile ? 'disabled' : ''}>
  <button type="button" class="sec mini" id="evup">Upload a file</button>${v ? ' <button type="button" class="sec mini danger" id="evrm">Remove video</button>' : ''}</div>
  <input type="hidden" id="evv" value="${esc(v)}"><input type="file" id="evf" accept="video/mp4,video/webm,video/quicktime" hidden>
  <p class="sub" id="evnote" style="font-size:13px;margin:0 0 6px">${isFile ? 'Uploaded video: ' + esc(v.slice(8).replace(/^(courses\/\d+\/)?videos\/\d+_/, '')) : 'Tip: upload to YouTube as <b>Unlisted</b> and paste the link. It is free with no limits. Uploaded files must be under ' + VIDEO_MAX_MB + ' MB, and the free Supabase plan allows only about 5 GB of video viewing a month in total.'}</p>
  <div id="evprev">${videoEmbedHtml(parseVideo(v))}</div>`;
}
function bindVideoField() {
  if (!$('evu')) return;
  const show = () => { $('evprev').innerHTML = videoEmbedHtml(parseVideo($('evv').value)); bindVideo($('evprev')); };
  bindVideo($('evprev'));
  $('evu').oninput = () => {
    $('evv').value = $('evu').value.trim();
    const p = parseVideo($('evv').value);
    $('evnote').className = p && p.kind === 'bad' ? 'err' : 'sub';
    if (p && p.kind === 'bad') $('evnote').textContent = 'That does not look like a YouTube or Vimeo link.';
    show();
  };
  $('evup').onclick = () => { $('evf').value = ''; $('evf').click(); };
  if ($('evrm')) $('evrm').onclick = () => { $('evv').value = ''; $('evu').value = ''; $('evu').disabled = false; $('evnote').className = 'sub'; $('evnote').textContent = 'Video removed. Click Save to confirm.'; show(); };
  $('evf').onchange = async () => {
    const f = $('evf').files[0], note = $('evnote'); if (!f) return;
    if (f.size > VIDEO_MAX_MB * 1024 * 1024) { note.className = 'err'; note.textContent = `This file is ${(f.size / 1048576).toFixed(0)} MB. The limit is ${VIDEO_MAX_MB} MB. Please upload it to YouTube as Unlisted instead.`; return; }
    note.className = 'sub ok'; note.textContent = `Uploading ${f.name}... keep this page open.`;
    $('evup').disabled = true;
    const path = coursePrefix() + 'videos/' + Date.now() + '_' + f.name.replace(/[^A-Za-z0-9._-]/g, '_');
    const r = await sb.storage.from('course-files').upload(path, f, { contentType: f.type || 'video/mp4' });
    $('evup').disabled = false;
    if (r.error) { note.className = 'err'; note.textContent = r.error.message; return; }
    $('evv').value = 'storage:' + path; $('evu').value = ''; $('evu').disabled = true;
    note.className = 'sub'; note.textContent = 'Uploaded ' + f.name + '. Click Save to add it to the lesson.';
    show();
  };
}
function readVideo() {
  const v = ($('evv') || {}).value || '';
  const p = parseVideo(v);
  if (p && p.kind === 'bad') throw new Error('The video link is not a YouTube or Vimeo link. Fix it or clear the box.');
  return { video_url: v || null };
}
