// Storyline Review Tools: the summary of an uploaded Storyline course, before it's played.
// This page is stored in the course's own folder (next to story.html), after core.js, hook.js and bridge.js. It hands the
// course's frame.js and data.js to hook.js as the player would, without starting the player: hook.js then reads every
// slide, and works out the answer key, how the course completes, its seat time and what changed since an earlier upload,
// just as it does while the course plays. The side panel shows all of it; this page shows a short summary.
(function () {
  'use strict';
  const core = window.__storylineReviewCore;
  let pkg = {};
  try { pkg = (window.top && window.top.__storylineReviewPackage) || {}; } catch (e) {}
  Object.defineProperty(window, '__storylineReviewSummary', { value: true });
  // What the player would have set: the publish time (from story.html, read when the zip was uploaded) and the title
  window.globals = Object.assign({}, window.globals, { publishTimestamp: pkg.published || '' });
  document.title = pkg.title || 'Storyline course';

  // (this runs in <head>, before the page's <body> is there)
  const main = { set innerHTML(html) { const el = document.getElementById('summary'); if (el) el.innerHTML = html; else document.addEventListener('DOMContentLoaded', () => { main.innerHTML = html; }, { once: true }); } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const minutes = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); };

  let state = null;
  function show() {
    if (!state) return;
    const quiz = state.quiz, info = state.completion && state.completion.info, seat = state.completion && state.completion.seat;
    const slides = state.locks ? state.locks.slideFiles : null;
    const v = state.versions, d = v && v.diff;
    const changes = d ? d.added.length + d.removed.length + d.changed.length : null;
    const rows = [
      ['Slides', slides != null ? String(slides) : '…'],
      ['Quiz questions', quiz ? String(quiz.questions.length) + (quiz.questions.length ? ' (' + quiz.questions.filter(q => q.prefill).length + ' can be pre-filled)' : '') : state.locks && state.locks.checked ? 'None' : '…'],
      ['Completes when', info ? (info.criteria.length ? info.criteria.map(c => c.text).join(info.any ? '; or ' : '; and ') : 'No tracking settings found') : '…'],
      ['Seat time', seat ? 'About ' + minutes(seat.ms) + (seat.layersMs >= 30000 ? ' (up to ' + minutes(seat.ms + seat.layersMs) + ' if every layer is opened)' : '') : '…'],
      ['Changes', !v ? '…' : !v.others.length ? 'No earlier upload of this course to compare with yet.' : d ? (changes ? changes + ' slide(s) changed, added or removed since the earlier upload.' : 'No changes in the text since the earlier upload.') : '…']
    ];
    const problems = info ? info.problems : [];
    main.innerHTML = '<h1>' + esc(state.title || pkg.title || 'Storyline course') + '</h1>' +
      '<p class="muted">Summary of the uploaded course. It hasn’t been played yet: press <b>Play course</b> above to play it.</p>' +
      '<dl>' + rows.map(([k, val]) => '<dt>' + esc(k) + '</dt><dd>' + esc(val) + '</dd>').join('') + '</dl>' +
      problems.map(p => '<p class="problem">⚠ ' + esc(p) + '</p>').join('') +
      (state.errors && state.errors.length ? '<p class="problem">Some parts couldn’t be read: ' + esc(state.errors.join('; ')) + '</p>' : '') +
      '<p class="muted">The side panel (the extension’s toolbar button) shows the quiz answers, how the course completes, and what changed, in full.</p>';
  }
  document.addEventListener('storyline-review-tools:state', e => { try { state = JSON.parse(e.detail); show(); } catch (err) {} });

  async function provide(file) {
    const r = await fetch(file);
    if (!r.ok) throw new Error(file + ' is missing');
    const p = core.readProvided(await r.text());
    if (!p) throw new Error(file + ' can’t be read');
    window.globalProvideData(p.kind, JSON.stringify(p.data));
  }
  // A player that does nothing: assigning it is what installs hook.js
  window.globalProvideData = function () {};
  (async () => {
    try {
      await provide('html5/data/js/frame.js').catch(() => {});   // (the menu's numbering and the notes; the rest works without it)
      await provide('html5/data/js/data.js');
    } catch (e) {
      main.innerHTML = '<h1>' + esc(pkg.title || 'Storyline course') + '</h1><p class="problem">The course’s data couldn’t be read: ' + esc(e.message) + '</p>';
    }
  })();
})();
