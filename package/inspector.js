// Storyline Review Tools: the LMS inspector on the page of a course opened from a .zip (package.html).
// A drawer beside the course showing everything the test LMS (lms.js) has received: every call, every value, the
// interactions and objectives the course recorded, and its suspend data. It updates as the course plays, and the data
// can be copied (as tab-separated text, which pastes into a spreadsheet) or downloaded (JSON, and the log as CSV).
// The parts that only read data are pure functions, also used by the tests in Node (tests/test-inspector.js).
(function (root) {
  'use strict';

  // ── Reading the data ──
  // A key's parts, so cmi.interactions.10 sorts after cmi.interactions.9
  const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true });

  // cmi.interactions.N.* → one row per interaction (SCORM 1.2 and 2004 names)
  function interactions(values) {
    const rows = new Map();
    for (const [k, v] of Object.entries(values || {})) {
      const m = /^cmi\.interactions\.(\d+)\.(.+)$/.exec(k);
      if (!m) continue;
      if (!rows.has(+m[1])) rows.set(+m[1], { index: +m[1], id: '', type: '', response: '', correct: [], result: '', weighting: '', latency: '', time: '', description: '', objectives: [] });
      const r = rows.get(+m[1]), part = m[2];
      let c;
      if (part === 'id' || part === 'type' || part === 'result' || part === 'weighting' || part === 'latency' || part === 'description') r[part] = v;
      else if (part === 'student_response' || part === 'learner_response') r.response = v;
      else if (part === 'time' || part === 'timestamp') r.time = v;
      else if ((c = /^correct_responses\.(\d+)\.pattern$/.exec(part))) r.correct[+c[1]] = v;
      else if ((c = /^objectives\.(\d+)\.id$/.exec(part))) r.objectives[+c[1]] = v;
    }
    return [...rows.values()].sort((a, b) => a.index - b.index)
      .map(r => Object.assign(r, { correct: r.correct.filter(x => x != null), objectives: r.objectives.filter(x => x != null) }));
  }
  // cmi.objectives.N.* → one row per objective
  function objectives(values) {
    const rows = new Map();
    for (const [k, v] of Object.entries(values || {})) {
      const m = /^cmi\.objectives\.(\d+)\.(.+)$/.exec(k);
      if (!m) continue;
      if (!rows.has(+m[1])) rows.set(+m[1], { index: +m[1], id: '', status: '', completion: '', raw: '', min: '', max: '', scaled: '', progress: '', description: '' });
      const r = rows.get(+m[1]), part = m[2];
      if (part === 'id' || part === 'description') r[part] = v;
      else if (part === 'status' || part === 'success_status') r.status = v;
      else if (part === 'completion_status') r.completion = v;
      else if (part === 'progress_measure') r.progress = v;
      else if (/^score\.(raw|min|max|scaled)$/.test(part)) r[part.slice(6)] = v;
    }
    return [...rows.values()].sort((a, b) => a.index - b.index);
  }
  // Every value, in groups a reviewer would look for them in
  const GROUPS = [
    ['Status and score', /^cmi\.(core\.lesson_status|core\.score\.|completion_status|success_status|score\.|progress_measure|scaled_passing_score|completion_threshold|student_data\.mastery_score)/],
    ['Interactions', /^cmi\.interactions\./],
    ['Objectives', /^cmi\.objectives\./],
    ['Suspend and launch data', /^cmi\.(suspend_data|launch_data|comments)/],
    ['Location and session', /^cmi\.(core\.)?(lesson_location|location|entry|exit|session_time|total_time|credit|lesson_mode|mode|max_time_allowed|time_limit_action)$|^cmi\.student_data\.(max_time_allowed|time_limit_action)$/],
    ['Learner', /^cmi\.(core\.student_|learner_|student_preference|learner_preference)/],
    ['Other', /./]
  ];
  function groupValues(values, setByCourse) {
    const set = new Set(setByCourse || []);
    const groups = GROUPS.map(([name]) => ({ name, rows: [] }));
    for (const key of Object.keys(values || {}).sort(natural)) {
      const g = GROUPS.findIndex(([, re]) => re.test(key));
      groups[g].rows.push({ key, value: values[key], set: set.has(key) });
    }
    return groups.filter(g => g.rows.length);
  }
  // Suspend data: its size against the limit, and pretty-printed if it's JSON
  function suspendInfo(text, version) {
    text = String(text || '');
    const limit = version === '2004' ? 64000 : 4096;
    let json = null;
    if (/^\s*[{[]/.test(text)) { try { json = JSON.stringify(JSON.parse(text), null, 2); } catch (e) {} }
    return { length: text.length, limit, over: text.length > limit, json };
  }

  // Tables as text: CSV (quoted where needed) for the log download, tab-separated for the clipboard
  const csvCell = v => { const s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = rows => rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  const tsv = rows => rows.map(r => r.map(v => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n') + '\n';
  const secs = ms => (ms / 1000).toFixed(1);
  const LOG_HEAD = ['#', 'Seconds', 'Call', 'Element', 'Value', 'Returned', 'Error', 'Error name'];
  const logRows = (log, errorName, version) => log.map(e => [e.n, secs(e.at), e.fn, e.element, e.value, e.result, e.error, e.error !== '0' ? errorName(e.error, version === '2004') : '']);
  const INTERACTION_HEAD = ['#', 'ID', 'Type', 'Learner response', 'Correct response', 'Result', 'Weighting', 'Latency', 'Time', 'Description', 'Objectives'];
  const interactionRows = list => list.map(r => [r.index, r.id, r.type, r.response, r.correct.join(' | '), r.result, r.weighting, r.latency, r.time, r.description, r.objectives.join(' | ')]);
  const OBJECTIVE_HEAD = ['#', 'ID', 'Status', 'Completion', 'Raw', 'Min', 'Max', 'Scaled', 'Progress', 'Description'];
  const objectiveRows = list => list.map(r => [r.index, r.id, r.status, r.completion, r.raw, r.min, r.max, r.scaled, r.progress, r.description]);

  // Everything, for the JSON download
  function exportData(details, pkg, errorName) {
    const v = details.values || {};
    return {
      exported: new Date().toISOString(),
      course: pkg ? { title: pkg.title, fileName: pkg.fileName, scormVersion: pkg.scormVersion, launch: pkg.launch, masteryScore: pkg.masteryScore, storyline: !!pkg.storyline } : null,
      scormVersion: details.version,
      session: { initialized: details.initialized, terminated: details.terminated, startedAt: new Date(details.startedAt).toISOString() },
      values: v,
      setByCourse: details.setByCourse,
      interactions: interactions(v),
      objectives: objectives(v),
      suspendData: Object.assign({ text: v['cmi.suspend_data'] || '' }, suspendInfo(v['cmi.suspend_data'], details.version), { json: undefined }),
      log: details.log.map(e => Object.assign({}, e, { errorName: e.error !== '0' ? errorName(e.error, details.version === '2004') : '' })),
      logDropped: details.dropped
    };
  }

  const api = { interactions, objectives, groupValues, suspendInfo, csv, tsv, logRows, LOG_HEAD, interactionRows, INTERACTION_HEAD, objectiveRows, OBJECTIVE_HEAD, exportData };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.__storylineReviewInspector = api;

  // ── The drawer (only on the package page) ──
  const lms = root.__storylineReviewLms;
  const $ = id => document.getElementById(id);
  if (!lms || !$('inspector')) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pkg = () => root.__storylineReviewPackage || null;
  const drawer = $('inspector'), body = $('inspBody');
  const OPEN_KEY = 'storylineReviewTools.inspector.open', WIDTH_KEY = 'storylineReviewTools.inspector.width';
  let tab = 'log', renderedLog = 0, logFilterKey = '';
  const MAX_CELL = 300;   // longer values (such as suspend data) are cut in the table; the full text is in its title, the copy and the download
  // Long names wrap after their dots, underscores and slashes (cmi.interactions.<wbr>0.<wbr>result,
  // Scene2_<wbr>QuestionDraw11_<wbr>…), never in the middle of a word
  const dotted = s => esc(s).replace(/([._\/])(?=.)/g, '$1<wbr>');
  const cell = v => { const s = String(v == null ? '' : v); return s.length > MAX_CELL ? '<span title="' + esc(s.slice(0, 5000)) + '">' + dotted(s.slice(0, MAX_CELL)) + '… <i>(' + s.length + ' characters)</i></span>' : dotted(s); };

  // Open and close (remembered), and the width (dragged at its left edge, remembered)
  function setOpen(open) {
    drawer.hidden = !open;
    $('btnInspector').setAttribute('aria-pressed', String(open));
    try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch (e) {}
    if (open) render(true);
  }
  api.open = () => setOpen(true);
  api.close = () => setOpen(false);
  $('btnInspector').addEventListener('click', () => setOpen(drawer.hidden));
  $('inspClose').addEventListener('click', () => setOpen(false));
  const setWidth = w => { w = Math.max(320, Math.min(Math.round(w), window.innerWidth - 240)); drawer.style.width = w + 'px'; return w; };
  try { const w = +localStorage.getItem(WIDTH_KEY); if (w) setWidth(w); } catch (e) {}
  $('inspResize').addEventListener('pointerdown', e => {
    e.preventDefault();
    const frame = $('frame');
    frame.style.pointerEvents = 'none';   // (the course frame would take the pointer as it passes over it)
    const move = ev => setWidth(window.innerWidth - ev.clientX);
    const up = ev => {
      frame.style.pointerEvents = '';
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      try { localStorage.setItem(WIDTH_KEY, String(setWidth(window.innerWidth - ev.clientX))); } catch (err) {}
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  // Keyboard: the handle is a separator that arrow keys move
  $('inspResize').addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const w = setWidth(drawer.getBoundingClientRect().width + (e.key === 'ArrowLeft' ? 40 : -40));
    try { localStorage.setItem(WIDTH_KEY, String(w)); } catch (err) {}
  });

  // Tabs
  const tabs = [...drawer.querySelectorAll('[role="tab"]')];
  for (const b of tabs) b.addEventListener('click', () => { tab = b.dataset.tab; render(true); });
  // (arrow keys move between the tabs, as in any tab list)
  drawer.querySelector('[role="tablist"]').addEventListener('keydown', e => {
    const i = tabs.findIndex(b => b.dataset.tab === tab), k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!k) return;
    e.preventDefault();
    const next = tabs[(i + k + tabs.length) % tabs.length];
    tab = next.dataset.tab; render(true); next.focus();
  });
  for (const id of ['inspFilter', 'inspHideGets', 'inspErrors']) $(id).addEventListener('input', () => render(true));

  // ── Each tab ──
  const filterText = () => $('inspFilter').value.trim().toLowerCase();
  const logVisible = (e, d) => {
    if ($('inspHideGets').checked && /Get(Value|LastError|ErrorString|Diagnostic)$/.test(e.fn)) return false;
    if ($('inspErrors').checked && e.error === '0') return false;
    const f = filterText();
    return !f || (e.fn + ' ' + e.element + ' ' + e.value + ' ' + e.result).toLowerCase().includes(f);
  };
  const logRow = (e, d) => {
    const err = e.error !== '0';
    return '<tr class="' + (err ? 'err' : /Set|Initialize|Terminate|Finish|Commit/.test(e.fn) ? 'set' : '') + '"><td class="num">' + e.n + '</td><td class="num">' + secs(e.at) + '</td><td class="fn">' + esc(e.fn) + '</td><td><code>' + dotted(e.element) + '</code></td>' +
      '<td>' + cell(e.value) + '</td><td>' + cell(e.result) + '</td><td>' + (err ? esc(e.error + ' ' + lms.errorName(e.error, d.version === '2004')) : '') + '</td></tr>';
  };
  function renderLog(d, full) {
    const key = [filterText(), $('inspHideGets').checked, $('inspErrors').checked].join('|');
    let tbody = body.querySelector('tbody.log');
    // Only the new calls are added, unless the filter changed or the log was cleared (Restart)
    if (full || !tbody || key !== logFilterKey || d.logCount < renderedLog) {
      body.innerHTML = (d.dropped ? '<p class="insp-note">The first ' + d.dropped + ' calls aren’t kept (the last ' + d.log.length + ' are).</p>' : '') +
        '<table class="insp-table"><thead><tr><th>#</th><th>s</th><th>Call</th><th>Element</th><th>Value</th><th>Returned</th><th>Error</th></tr></thead><tbody class="log"></tbody></table>';
      tbody = body.querySelector('tbody.log');
      renderedLog = 0;
      logFilterKey = key;
    }
    const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
    const fresh = d.log.filter(e => e.n > renderedLog && logVisible(e, d));
    if (fresh.length) tbody.insertAdjacentHTML('beforeend', fresh.map(e => logRow(e, d)).join(''));
    renderedLog = d.logCount;
    if (atEnd) body.scrollTop = body.scrollHeight;
    if (!tbody.children.length) body.querySelector('table').insertAdjacentHTML('afterend', '<p class="insp-note insp-none">No calls match.</p>');
    else { const none = body.querySelector('.insp-none'); if (none) none.remove(); }
  }
  function renderData(d) {
    const f = filterText();
    const groups = groupValues(d.values, d.setByCourse).map(g => Object.assign(g, { rows: g.rows.filter(r => !f || (r.key + ' ' + r.value).toLowerCase().includes(f)) })).filter(g => g.rows.length);
    body.innerHTML = !groups.length ? '<p class="insp-note">No values match.</p>' : groups.map(g => '<h4>' + esc(g.name) + ' <span class="insp-count">' + g.rows.length + '</span></h4><table class="insp-table kv"><tbody>' +
      g.rows.map(r => '<tr class="' + (r.set ? 'set' : 'default') + '"><td><code>' + dotted(r.key) + '</code></td><td>' + cell(r.value) + '</td><td class="src">' + (r.set ? 'set by the course' : 'default') + '</td></tr>').join('') +
      '</tbody></table>').join('');
  }
  const table = (head, rows, cls) => '<table class="insp-table"><thead><tr>' + head.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((r, i) => '<tr class="' + (cls ? cls(i) : '') + '">' + r.map(v => '<td>' + cell(v) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  function renderInteractions(d) {
    const list = interactions(d.values);
    body.innerHTML = !list.length ? '<p class="insp-note">The course hasn’t recorded any interactions (cmi.interactions). Storyline records a question when it’s submitted, if the course is published to report them.</p>'
      : table(INTERACTION_HEAD, interactionRows(list), i => /^(correct)$/i.test(list[i].result) ? 'ok' : /^(wrong|incorrect)$/i.test(list[i].result) ? 'err' : '');
  }
  function renderObjectives(d) {
    const list = objectives(d.values);
    body.innerHTML = !list.length ? '<p class="insp-note">The course hasn’t recorded any objectives (cmi.objectives).</p>'
      : table(OBJECTIVE_HEAD, objectiveRows(list), i => /^(passed|completed)$/.test(list[i].status) ? 'ok' : /^failed$/.test(list[i].status) ? 'err' : '');
  }
  function renderSuspend(d) {
    const text = d.values['cmi.suspend_data'] || '';
    const s = suspendInfo(text, d.version);
    body.innerHTML = '<p class="' + (s.over ? 'insp-warn' : 'insp-note') + '">' + s.length.toLocaleString() + ' characters, of the ' + s.limit.toLocaleString() + ' SCORM ' + esc(d.version || '1.2') + ' allows' +
      (s.over ? ': over the limit, so an LMS may cut it off, and the course won’t resume where the learner left it.' : '.') + '</p>' +
      (!text ? '<p class="insp-note">The course hasn’t saved any suspend data (resume data) yet.</p>'
        : (s.json ? '<p class="insp-note">It’s JSON, shown formatted.</p>' : (pkg() && pkg().storyline ? '<p class="insp-note">Storyline compresses its resume data, so it isn’t readable text.</p>' : '')) +
          '<textarea class="insp-suspend" readonly spellcheck="false" aria-label="Suspend data">' + esc(s.json || text) + '</textarea>');
  }

  function render(full) {
    if (drawer.hidden) return;
    const d = lms.details();
    for (const b of drawer.querySelectorAll('[role="tab"]')) { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
    const v = d.values;
    $('inspCountLog').textContent = d.logCount;
    $('inspCountInt').textContent = interactions(v).length;
    $('inspCountObj').textContent = objectives(v).length;
    $('inspVer').textContent = d.version ? 'SCORM ' + d.version + (d.terminated ? ' · session ended' : d.initialized ? ' · connected' : '') : '';
    // The search box is for the log and the values; the two checkboxes for the log
    $('inspTools').hidden = tab !== 'log' && tab !== 'data';
    $('inspLogOnly').hidden = tab !== 'log';
    $('inspFilter').placeholder = tab === 'log' ? 'Filter the calls' : 'Search the values';
    // CSV downloads the open table; the suspend data is one value, so it's Copy or JSON
    $('inspCsv').disabled = !TAB_FILES[tab];
    $('inspCsv').title = TAB_FILES[tab] ? 'Download the ' + TAB_FILES[tab] + ' as CSV, for a spreadsheet' : 'The suspend data is one value: use Copy, or JSON';
    const connected = !!d.version;
    $('inspEmpty').hidden = connected;
    body.hidden = !connected;
    if (!connected) { body.innerHTML = ''; renderedLog = 0; return; }
    if (tab === 'log') renderLog(d, full);
    else if (tab === 'data') renderData(d);
    else if (tab === 'int') renderInteractions(d);
    else if (tab === 'obj') renderObjectives(d);
    else renderSuspend(d);
  }
  // As the course calls the LMS (only the log is added to; the other tabs are redrawn unless the reviewer is selecting in them)
  lms.onLog(() => { if (tab === 'log') render(false); else if (!body.contains(document.activeElement) && !String(getSelection()).length) render(true); });

  // ── Copy and download ──
  // The open tab as rows (with its header), for Copy and CSV. The log: the calls shown, for Copy; every call, for CSV
  const TAB_FILES = { log: 'log', data: 'values', int: 'interactions', obj: 'objectives' };
  function tabRows(t, d, shownOnly) {
    if (t === 'log') return [LOG_HEAD].concat(logRows(shownOnly ? d.log.filter(e => logVisible(e, d)) : d.log, lms.errorName, d.version));
    if (t === 'data') return [['Element', 'Value', 'Source']].concat(groupValues(d.values, d.setByCourse).flatMap(g => g.rows).map(r => [r.key, r.value, r.set ? 'set by the course' : 'default']));
    if (t === 'int') return [INTERACTION_HEAD].concat(interactionRows(interactions(d.values)));
    if (t === 'obj') return [OBJECTIVE_HEAD].concat(objectiveRows(objectives(d.values)));
    return null;
  }
  function copyText() {
    const d = lms.details(), rows = tabRows(tab, d, true);
    return rows ? tsv(rows) : d.values['cmi.suspend_data'] || '';
  }
  api.copyText = copyText;
  api.exportJson = () => JSON.stringify(exportData(lms.details(), pkg(), lms.errorName), null, 2);
  // The open tab as CSV (any tab but the suspend data), or the one named
  api.csv = t => { const rows = tabRows(t || tab, lms.details(), false); return rows ? csv(rows) : ''; };
  const flash = (btn, text) => { const was = btn.textContent; btn.textContent = text; setTimeout(() => { btn.textContent = was; }, 1500); };
  $('inspCopy').addEventListener('click', async e => {
    const btn = e.currentTarget, text = copyText();
    try { await navigator.clipboard.writeText(text); }
    catch (err) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    flash(btn, 'Copied');
  });
  const fileBase = () => ((pkg() && pkg().title) || 'Course').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80);
  function download(text, name, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  $('inspJson').addEventListener('click', () => download(api.exportJson(), fileBase() + ' LMS data.json', 'application/json'));
  $('inspCsv').addEventListener('click', () => { if (TAB_FILES[tab]) download('\ufeff' + api.csv(tab), fileBase() + ' LMS ' + TAB_FILES[tab] + '.csv', 'text/csv'); });   // (the BOM so Excel reads it as UTF-8)

  try { if (localStorage.getItem(OPEN_KEY) === '1') setOpen(true); } catch (e) {}
})(typeof globalThis !== 'undefined' ? globalThis : this);
