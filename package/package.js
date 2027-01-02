// Storyline Review Tools: the page for a course opened from a .zip (package.html).
// Without ?id=, it takes a .zip (chosen or dropped), stores it (store.js) and opens it; it also lists the recent uploads.
// With ?id=<package>, it shows that course: a Storyline course starts on its summary (summary.js, in a frame), any other
// SCORM course on its details; Play course opens the package's launch page in the frame, with the test LMS (lms.js)
// on this page for its SCORM code to find. For a course that isn't Storyline, this page also answers the side panel
// (as bridge.js does in a Storyline course), with what the course has reported to the test LMS.
'use strict';
const store = window.__storylineReviewPackages;
const lms = window.__storylineReviewLms;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const params = new URLSearchParams(location.search);
const sizeOf = n => n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
const kindOf = p => p.storyline ? 'Storyline' + (p.scorm ? ', SCORM ' + (p.scormVersion || '') : ', web output') : 'SCORM ' + (p.scormVersion || '');

// ── Choosing a .zip ──
async function showPick(message) {
  $('pick').hidden = false;
  $('course').hidden = true;
  document.title = 'Open a course from a .zip · Storyline Review Tools';
  if (message) showError(message);
  await showRecent();
}
function showError(text) { $('error').hidden = !text; $('error').textContent = text || ''; }
async function showRecent() {
  const items = await store.list();
  $('recentHead').hidden = $('keepNote').hidden = !items.length;
  $('keepNote').textContent = 'The last ' + store.KEEP + ' uploads are kept in this browser; older ones are removed. Changes since an earlier version still compares a new upload with the versions of a course opened before.';
  $('recent').innerHTML = items.map(p => '<li><div class="what"><div class="name">' + esc(p.title) + '</div><div class="sub">' +
    esc([p.fileName, sizeOf(p.size), kindOf(p), 'uploaded ' + new Date(p.added).toLocaleString()].join(' · ')) + '</div></div>' +
    '<a class="btn" href="package.html?id=' + esc(p.id) + '">Open</a><button class="btn" data-remove="' + esc(p.id) + '">Remove</button></li>').join('');
}
$('recent').addEventListener('click', async e => {
  const b = e.target.closest('[data-remove]');
  if (!b) return;
  b.disabled = true;
  await store.remove(b.dataset.remove);
  showRecent();
});
async function upload(file) {
  if (!file) return;
  showError('');
  if (!/\.zip$/i.test(file.name) && !/zip/.test(file.type)) return showError('“' + file.name + '” isn’t a .zip file.');
  $('progress').hidden = false;
  $('bar').style.width = '0';
  $('progressText').textContent = 'Reading ' + file.name + '…';
  try {
    const entry = await store.add(file, (done, total) => {
      $('bar').style.width = Math.round(done / total * 100) + '%';
      $('progressText').textContent = 'Unzipping: ' + done + ' of ' + total + ' files';
    });
    location.href = 'package.html?id=' + encodeURIComponent(entry.id);
  } catch (err) {
    $('progress').hidden = true;
    showError('This .zip can’t be opened. ' + (err && err.message || err));
  }
}
$('file').addEventListener('change', e => { upload(e.target.files[0]); e.target.value = ''; });
const drop = $('drop');
for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); });
for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
drop.addEventListener('drop', e => { e.preventDefault(); upload(e.dataTransfer.files[0]); });
// (a file dropped anywhere else on the page would open it in the tab)
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); if (!$('pick').hidden) upload(e.dataTransfer.files[0]); });

// ── A course ──
let entry = null, view = null, lmsSnap = null, myTab = null;
chrome.tabs.getCurrent(t => { myTab = t ? t.id : null; sendState(); });

async function showCourse(id) {
  entry = await store.touch(id);
  if (!entry) return showPick('That upload is no longer kept in this browser. Choose the .zip again.');
  // For the test LMS (the mastery score), the summary (title, publish time) and hook.js (the package's details)
  window.__storylineReviewPackage = entry;
  lms.reset();
  await loadFixes();
  $('pick').hidden = true;
  $('course').hidden = false;
  document.title = entry.title + ' · Storyline Review Tools';
  $('title').textContent = entry.title;
  $('meta').textContent = [entry.fileName, sizeOf(entry.size), kindOf(entry)].join(' · ');
  $('btnSummary').textContent = entry.storyline ? 'Summary' : 'Details';
  setView(params.get('view') === 'play' ? 'play' : 'summary');
}
function setView(v) {
  view = v;
  const url = new URL(location.href);
  if (v === 'play') url.searchParams.set('view', 'play'); else url.searchParams.delete('view');
  history.replaceState(null, '', url);
  $('btnSummary').setAttribute('aria-pressed', String(v !== 'play'));
  $('btnPlay').hidden = v === 'play';
  $('btnRestart').hidden = v !== 'play';
  const frame = $('frame');
  if (v === 'play') {
    frame.hidden = false; $('details').hidden = true;
    frame.src = store.urlFor(entry.id, entry.launch) + (entry.parameters || '');
  } else if (entry.storyline) {
    frame.hidden = false; $('details').hidden = true;
    frame.src = store.urlFor(entry.id, entry.storyDir + store.SUMMARY_PAGE);
  } else {
    frame.hidden = true; frame.src = 'about:blank';
    $('details').hidden = false;
    showDetails();
  }
  sendState();
}
$('btnSummary').addEventListener('click', () => setView('summary'));
$('btnPlay').addEventListener('click', () => setView('play'));
$('btnRestart').addEventListener('click', () => { lms.reset(); lastStatus = 'not attempted'; setView('play'); });   // (what was blocked is kept: some only shows on a click)

// A course that isn't Storyline: what the package says about itself
function showDetails() {
  const rows = [
    ['Package', entry.scorm ? 'SCORM ' + (entry.scormVersion || '(version not stated)') : 'Web page'],
    ['Launches', entry.launch + (entry.parameters || '')],
    ['Mastery score', entry.masteryScore != null ? entry.masteryScore + '%' : 'None set in imsmanifest.xml'],
    ['Files', String(entry.files)]
  ];
  $('details').innerHTML = '<div class="inner"><h1>' + esc(entry.title) + '</h1>' +
    '<p class="muted">This isn’t a Storyline course, so the Storyline options, slide text, version changes and quiz answers aren’t available. ' +
    'Press <b>Play course</b> to play it with the test LMS: the side panel’s Completion section shows what it reports.</p>' +
    '<dl>' + rows.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl></div>';
}

// Code the extension's pages can't run (frame-watch.js reports it): said once above the course, with each thing
// blocked: what kind it was, its code, the element it was on (when Chrome says), and where in the course's scripts.
// Code the course built from text can be fixed (fixes.js): written into a file in the extension's copy of the course,
// which Chrome allows, and the course restarted.
const fixTools = window.__storylineReviewFixTools;
const blocked = new Map();
let storedFixes = new Map(), failedFixes = new Map(), invalidFixes = new Set(), fixing = false;
function blockedElement(el) {
  if (!el) return '';
  return '<' + el.tag + (el.id ? ' id="' + el.id + '"' : '') + (el.classes && el.classes.length ? ' class="' + el.classes.join(' ') + '"' : '') + '>';
}
function blockedKind(x) {
  const h = x.element && x.element.handlers && x.element.handlers[0];
  const f = x.fix;
  if (f && f.kind === 'function') return 'Code run from text (new Function)';
  if (f && f.kind === 'timer') return 'Code run from text (' + (x.timer || 'setTimeout') + ' with a string)';
  if (x.blocked === 'eval' || /eval/.test(x.blocked)) return 'Code run from text (eval' + (f ? '' : ', new Function or setTimeout with a string') + ')';
  if (/script-src-attr/.test(x.directive)) return 'An event handler written into the page’s HTML while the course runs' + (h ? ' (' + h.name + ')' : '');
  if (h && /^\s*javascript:/i.test(h.code)) return 'A javascript: link';
  if (x.element && x.element.tag === 'script') return 'A <script> added to the page while the course runs';
  if (x.blocked === 'inline') return 'Inline script (a javascript: link, or a <script> added while the course runs)';
  return 'A script from ' + x.blocked;
}
function blockedWhere(x) {
  const page = x.page.replace(/^\/pkg\/[^/]+\//, '');
  if (x.source && x.source !== 'chrome-extension') return x.source.replace(/^chrome-extension:\/\/[^/]+\/pkg\/[^/]+\//, '') + (x.line ? ', line ' + x.line : '') + ' (in ' + page + ')';
  return (x.line > 1 ? 'line ' + x.line + ' of a script in ' : '') + page;   // (Chrome doesn't name a script inside an extension)
}
const fixesOf = x => x.fix ? [x.fix] : (x.fixes || []);
// The code blocked in this run that could be fixed, and isn't yet
const fixable = () => {
  const out = new Map();
  for (const x of blocked.values()) for (const f of fixesOf(x)) if (!storedFixes.has(f.key) && !invalidFixes.has(f.key)) out.set(f.key, f);
  return [...out.values()];
};
function fixStatus(f) {
  if (failedFixes.has(f.key)) return '<div class="fix-state failed">Fixed, but it failed when it ran: ' + esc(failedFixes.get(f.key)) +
    '. It probably uses variables of the code around it, which only eval can see, so it only works in an LMS.</div>';
  if (storedFixes.has(f.key)) return '<div class="fix-state ok">Fixed: it runs from the file the extension wrote.</div>';
  if (invalidFixes.has(f.key)) return '<div class="fix-state">Can’t be fixed: it isn’t JavaScript on its own.</div>';
  return '<div class="fix-state can">Can be fixed.</div>';
}
function renderBlocked() {
  const box = $('blocked');
  // Fixes that failed when they ran are listed too (the code wasn't blocked this time: it ran, and threw)
  const items = [...blocked.values()];
  for (const [key] of failedFixes) if (!items.some(x => fixesOf(x).some(f => f.key === key)) && storedFixes.has(key)) {
    const f = storedFixes.get(key);
    items.push({ directive: '', blocked: f.kind === 'eval' || f.kind === 'function' || f.kind === 'timer' ? 'eval' : 'inline', fix: f, code: f.code.slice(0, 160), page: '', failedOnly: true });
  }
  const can = fixable();
  const n = storedFixes.size;
  $('fixesNote').hidden = !n || fixing;
  $('fixesNote').innerHTML = n ? esc(n + (n === 1 ? ' piece of code this course builds from text runs' : ' pieces of code this course builds from text run') + ' from a file the extension wrote into its copy of the course. ') +
    '<button class="link" id="btnUnfix" type="button">Remove the fixes</button>' : '';
  box.hidden = !items.length;
  if (!items.length) return;
  const evals = items.some(x => x.blocked === 'eval' || /unsafe-eval/.test(x.directive) || /eval/.test(x.blocked));
  const open = box.querySelector('details') && box.querySelector('details').open;
  const onlyFailed = items.every(x => x.failedOnly || fixesOf(x).some(f => failedFixes.has(f.key)));
  box.innerHTML = (onlyFailed ? '⚠ Code this course builds from text ran from the extension’s file, but failed, so parts of it may not work here. '
    : '⚠ This course tried to run ' + (evals ? 'code from text (eval)' : 'a script') + ', which Chrome doesn’t allow in a page inside an extension, so parts of it may not work here. ') +
    'Check it on Articulate Review or in your LMS as well.' +
    (can.length ? '<div class="fix-bar">The extension can write ' + (can.length === 1 ? 'this code' : 'these ' + can.length + ' pieces of code') + ' into a file in its copy of the course, which Chrome allows, and play the course again. ' +
      'Your .zip isn’t changed. <button class="btn small primary" id="btnFix" type="button"' + (fixing ? ' disabled' : '') + '>' + (fixing ? 'Fixing…' : 'Fix ' + can.length + ' and restart') + '</button></div>' : '') +
    '<details' + (open ? ' open' : '') + '><summary>What was blocked (' + items.length + ')</summary><ul class="blocked-list">' +
    items.map(x => {
      const e = x.element;
      return '<li><b>' + esc(blockedKind(x)) + '</b>' +
        (e ? '<div>On <code>' + esc(blockedElement(e)) + '</code>' + (e.text ? ' “' + esc(e.text) + '”' : '') + '</div>' +
          (e.handlers || []).map(h => '<div><code>' + esc(h.name + '="' + h.code + '"') + '</code></div>').join('') +
          (e.code ? '<div><code>' + esc(e.code) + '</code></div>' : '') : '') +
        (x.code ? '<div><code>' + esc(x.code) + '</code></div>' : '') +
        (x.sample ? '<div><code>' + esc(x.sample) + '</code></div>' : '') +
        fixesOf(x).map(fixStatus).join('') +
        (x.page ? '<div class="blocked-where">' + esc(blockedWhere(x)) + (x.directive ? ' · ' + esc(x.directive) : '') + '</div>' : '') + '</li>';
    }).join('') + '</ul></details>';
}
window.__storylineReviewBlocked = r => {
  if (r.failed) { failedFixes.set(r.failed.key, r.failed.error); renderBlocked(); return; }
  const el = r.element;
  const key = r.directive + ' ' + (r.blocked || '') + ' ' + r.source + ':' + r.line + ' ' + (r.fix ? r.fix.key : '') + (el ? blockedElement(el) + (el.handlers || []).map(h => h.name + h.code).join() : '');
  if (blocked.has(key) || blocked.size > 40) return;
  blocked.set(key, r);
  renderBlocked();
};
function restartCourse() {
  blocked.clear(); failedFixes.clear();
  lms.reset(); lastStatus = 'not attempted';
  renderBlocked();
  setView('play');
}
async function loadFixes() {
  blocked.clear(); failedFixes.clear(); invalidFixes = new Set();
  storedFixes = new Map((await fixTools.load(entry.id)).map(f => [f.key, f]));
  renderBlocked();
}
document.addEventListener('click', async e => {
  if (e.target.id === 'btnFix' && !fixing) {
    const want = fixable();
    if (!want.length) return;
    fixing = true; renderBlocked();
    try {
      const r = await fixTools.add(entry.id, want);
      storedFixes = new Map(r.all.map(f => [f.key, f]));
      for (const f of r.invalid) invalidFixes.add(f.key);
      showToast('✓ Fixed ' + r.added.length + (r.invalid.length ? ' (' + r.invalid.length + ' isn’t JavaScript on its own)' : '') + ', and playing the course again');
    } catch (err) {
      showToast('✕ Couldn’t fix it: ' + (err && err.message || err), true);
    } finally { fixing = false; }
    restartCourse();
  } else if (e.target.id === 'btnUnfix') {
    await fixTools.clear(entry.id);
    storedFixes = new Map(); invalidFixes = new Set();
    showToast('✓ Removed the fixes, and playing the course again');
    restartCourse();
  }
});

// ── Not Storyline: answering the side panel, and a message when the status changes ──
const WORDS = { passed: 'Marked passed', completed: 'Marked complete', failed: 'Marked failed' };
// The test LMS starts at 'not attempted' (and again on Restart), so a course that completes within moments of loading still gets its message
let lastStatus = 'not attempted', toastTimer = 0;
function showToast(text, fail) {
  const t = $('toast');
  t.textContent = text;
  t.classList.toggle('fail', !!fail);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 8000);
}
function genericState() {
  return {
    player: true, storyline: false, title: entry.title, playing: view === 'play',
    package: { scormVersion: entry.scormVersion, launch: entry.launch, masteryScore: entry.masteryScore, fileName: entry.fileName },
    completion: { lms: lmsSnap }
  };
}
function sendState() {
  if (!entry || entry.storyline || myTab == null) return;
  chrome.runtime.sendMessage({ type: 'state', state: genericState(), tabId: myTab }).catch(() => {});   // (fails harmlessly when the panel is closed)
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!entry || !msg || msg.tabId == null || msg.tabId !== myTab) return;
  // From the side panel's "Open LMS inspector", for any course (inspector.js)
  if (msg.type === 'open-inspector') { sendResponse({ ok: true }); window.__storylineReviewInspector.open(); return; }
  if (entry.storyline) return;
  if (msg.type === 'get-state') sendResponse({ state: genericState() });
  else if (msg.type === 'reload') { sendResponse({ ok: true }); if (view === 'play') setView('play'); }
});
lms.subscribe(s => {
  lmsSnap = s;
  if (!entry || entry.storyline) return;
  if (s.status !== lastStatus) {
    const was = lastStatus;
    lastStatus = s.status;
    if (was !== null && WORDS[s.status]) {
      showToast((s.status === 'failed' ? '✕ ' : '✓ ') + WORDS[s.status] + ' (reported to the test LMS)', s.status === 'failed');
    }
  }
  sendState();
});

if (params.get('id')) showCourse(params.get('id')); else showPick();
