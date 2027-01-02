// Small generated packages for the .zip tests (test-unzip.js, test-package.js): no real course is needed.
// - scormZip(): a SCORM 1.2 course that isn't Storyline. Its page reports "completed" and a score to the LMS from an
//   inline script run by <body onload>, has a button with an onclick, and tries an eval (which the extension blocks).
// - storylineZip(version): a stand-in for a published Storyline course (SCORM 2004): story.html and index_lms.html,
//   html5/data/js/frame.js, data.js and two slide files in Storyline's format. Its "player" hands the data files to
//   globalProvideData and reports passed to the LMS; version 2 rewords slide 2.
const zlib = require('zlib');

// A .zip from { path: string | Buffer }; text files are deflated, others stored
function makeZip(files) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const deflate = !Buffer.isBuffer(content);
    const body = deflate ? zlib.deflateRawSync(data) : data;
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(deflate ? 8 : 0, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nameBuf.length, 26);
    local.push(h, nameBuf, body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x800, 8); c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

const manifest12 = (title, href) => `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="m" version="1" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="o"><organization identifier="o"><title>${title}</title>
    <item identifier="i" identifierref="r"><title>${title}</title><adlcp:masteryscore>80</adlcp:masteryscore></item>
  </organization></organizations>
  <resources><resource identifier="r" type="webcontent" adlcp:scormtype="sco" href="${href}"><file href="${href}"/></resource></resources>
</manifest>`;

function scormZip(title = 'Plain SCORM course') {
  return makeZip({
    'imsmanifest.xml': manifest12(title, 'content/index.html'),
    'content/index.html': `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${title}</title>
<script>
  // Each answer adds the next, with its own number in its handler (as a quiz builds each question's options)
  function pick(n) {
    document.body.setAttribute('data-picked', String(n));
    if (n < 4) { var more = document.createElement('span'); more.innerHTML = '<button id="answer' + (n + 1) + '" onclick="pick(' + (n + 1) + ')">Answer ' + (n + 1) + '</button>'; document.body.appendChild(more); }
  }
  function next() { document.body.setAttribute('data-next', 'ran'); }
  function findAPI(w) { for (var i = 0; w && i < 10; i++) { if (w.API) return w.API; if (w.parent === w) break; w = w.parent; } return null; }
  var api = null;
  function start() {
    api = findAPI(window);
    document.getElementById('out').textContent = api ? 'connected' : 'no LMS';
    if (!api) return;
    api.LMSGetValue('cmi.core.lesson_status');   // (before LMSInitialize: error 301, for the LMS inspector's log)
    api.LMSInitialize('');
    api.LMSSetValue('cmi.interactions.0.id', 'Scene2_QuestionDraw11_Slide1_MultiChoice_0_0');
    api.LMSSetValue('cmi.interactions.0.type', 'choice');
    api.LMSSetValue('cmi.interactions.0.student_response', 'The_physical_and_organizational_zones_where_work_happens_on_a_site');
    api.LMSSetValue('cmi.interactions.0.correct_responses.0.pattern', 'The_physical_and_organizational_zones_where_work_happens_on_a_site');
    api.LMSSetValue('cmi.interactions.0.result', 'correct');
    api.LMSSetValue('cmi.interactions.1.id', 'Scene2_QuestionDraw11_Slide2_TrueFalse_0_1');
    api.LMSSetValue('cmi.interactions.1.type', 'true-false');
    api.LMSSetValue('cmi.interactions.1.student_response', 'f');
    api.LMSSetValue('cmi.interactions.1.correct_responses.0.pattern', 't');
    api.LMSSetValue('cmi.interactions.1.result', 'wrong');
    api.LMSSetValue('cmi.objectives.0.id', 'safety');
    api.LMSSetValue('cmi.objectives.0.status', 'passed');
    api.LMSSetValue('cmi.objectives.0.score.raw', '90');
    api.LMSSetValue('cmi.suspend_data', '{"slide":2,"answers":["a","f"]}');
    api.LMSSetValue('cmi.core.lesson_status', 'incomplete');
    api.LMSSetValue('cmi.core.score.raw', '90');
    api.LMSSetValue('cmi.core.lesson_status', 'completed');
    api.LMSCommit('');
    // Code built from text: blocked inside the extension until it's fixed (package/fixes.js)
    try { document.body.setAttribute('data-eval', String(eval('1 + 1'))); } catch (e) { document.body.setAttribute('data-eval', 'blocked'); }
    try { var add = new Function('a', 'b', 'return a + b'); document.body.setAttribute('data-fn', String(add(2, 3))); } catch (e) { document.body.setAttribute('data-fn', 'blocked'); }
    try { eval('function shout(s) { return s.toUpperCase(); }'); document.body.setAttribute('data-global', shout('ok')); } catch (e) { document.body.setAttribute('data-global', e.name); }
    document.body.setAttribute('data-json', String(eval('({"ok": true})').ok));   // (JSON: read without a fix)
    setTimeout("document.body.setAttribute('data-timer', 'ran')", 10);
    (function () { var local = 21; try { document.body.setAttribute('data-local', String(eval('local * 2'))); } catch (e) { document.body.setAttribute('data-local', e.name); } })();
    // Handlers written into HTML while the course runs, which the upload can't turn into listeners
    var quiz = document.createElement('div');
    quiz.innerHTML = '<button id="answer2" class="choice big" onclick="pick(2)">Hard hat and gloves</button> <a id="nextLink" href="javascript:next()">Next</a>';
    document.body.appendChild(quiz);
  }
</script></head>
<body onload="start()"><p id="out">not started</p><button id="pass" onclick="api.LMSSetValue('cmi.core.lesson_status', 'passed'); api.LMSCommit(''); return false;">Pass</button></body></html>`,
    'content/pic.png': Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
  });
}

// globalProvideData('<kind>', '<JSON as a single-quoted JS string>'), as Storyline writes its data files
const provide = (kind, obj) => `window.globalProvideData('${kind}', '${JSON.stringify(obj).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}');`;
const textObj = (text, y) => ({ kind: 'vectorshape', xPos: 10, yPos: y, textLib: [{ vartext: { blocks: [{ spans: [{ text }] }] } }] });
const slideFile = (id, title, lines) => provide('slide', { id, title, slideLayers: [{ timeline: { duration: 20000 }, objects: lines.map((t, i) => textObj(t, 40 * i)) }] });

function storylineZip(version = 1) {
  const data = {
    courseId: 'fixture-course', projectId: 'fixture-course',
    scenes: [{ id: 'sc1', sceneNumber: 1, slides: [
      { id: 's1', title: 'Welcome', slideNumberInScene: 1, html5url: 'html5/data/js/s1.js', trackViews: true },
      { id: 's2', title: 'Safety first', slideNumberInScene: 2, html5url: 'html5/data/js/s2.js', trackViews: true }
    ] }],
    scorings: [{ type: 'view', viewThreshold: 2, passStatus: 'complete', failStatus: 'incomplete' }],
    quizzes: []
  };
  const published = version === 1 ? '2026-11-01T10:00:00Z' : '2026-11-02T10:00:00Z';
  const player = `
  // A stand-in for the Storyline player: loads the data files the way the real one does, then reports to the LMS
  window.globalProvideData = function (kind, json) { (window.__fixtureLoaded = window.__fixtureLoaded || []).push(kind); };
  ['html5/data/js/frame.js', 'html5/data/js/data.js', 'html5/data/js/s1.js'].forEach(function (f) { var s = document.createElement('script'); s.src = f; s.async = false; document.head.appendChild(s); });
  function findAPI(w) { for (var i = 0; w && i < 10; i++) { if (w.API_1484_11) return w.API_1484_11; if (w.parent === w) break; w = w.parent; } return null; }
  setTimeout(function () {
    var api = findAPI(window);
    if (!api) return;
    api.Initialize('');
    api.SetValue('cmi.completion_status', 'completed');
    api.SetValue('cmi.success_status', 'passed');
    api.SetValue('cmi.score.scaled', '1');
    api.SetValue('cmi.interactions.0.id', 'Q1');
    api.SetValue('cmi.interactions.0.type', 'choice');
    api.SetValue('cmi.interactions.0.learner_response', 'hard_hat');
    api.SetValue('cmi.interactions.0.result', 'correct');
    api.SetValue('cmi.interactions.0.description', 'What do you wear on site?');
    api.SetValue('cmi.suspend_data', new Array(5001).join('x'));
    api.Commit('');
  }, 500);`;
  const page = title => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<script>window.globals = { publishTimestamp: "${published}", courseTitle: "Fixture course" };</script>
<script>${player}</script>
</head><body><div id="app">Fixture player</div></body></html>`;
  return makeZip({
    'imsmanifest.xml': `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="m" version="1" xmlns="http://www.imsglobal.org/xsd/imscp_v1p1" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3" xmlns:imsss="http://www.imsglobal.org/xsd/imsss">
  <metadata><schema>ADL SCORM</schema><schemaversion>2004 3rd Edition</schemaversion></metadata>
  <organizations default="o"><organization identifier="o"><title>Fixture course</title>
    <item identifier="i" identifierref="r"><title>Fixture course</title>
      <imsss:sequencing><imsss:objectives><imsss:primaryObjective objectiveID="p" satisfiedByMeasure="true"><imsss:minNormalizedMeasure>0.8</imsss:minNormalizedMeasure></imsss:primaryObjective></imsss:objectives></imsss:sequencing>
    </item></organization></organizations>
  <resources><resource identifier="r" type="webcontent" adlcp:scormType="sco" href="index_lms.html"><file href="index_lms.html"/></resource></resources>
</manifest>`,
    'index_lms.html': page('Fixture course'),
    'story.html': page('Fixture course'),
    'html5/data/js/frame.js': provide('frame', {}),
    'html5/data/js/data.js': provide('data', data),
    'html5/data/js/s1.js': slideFile('s1', 'Welcome', ['Welcome to the course.']),
    'html5/data/js/s2.js': slideFile('s2', 'Safety first', version === 1 ? ['Wear your hard hat on site.'] : ['Wear your hard hat and gloves on site.'])
  });
}

module.exports = { makeZip, scormZip, storylineZip };
