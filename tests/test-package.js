// Courses opened from a .zip (package/package.html): the extension, loaded unpacked into headless Chrome, with generated
// packages (tests/lib/fixtures.js), so no course or Review link is needed:
// - a SCORM 1.2 course that isn't Storyline: its inline script and <body onload> run (moved out of the page), it
//   reports to the test LMS, and the side panel hides the Storyline sections and shows the LMS status; its eval is
//   blocked and the page says so.
// - two builds of a (stand-in) Storyline course: the summary reads the course without playing it, the second build is
//   compared with the first, and played, the course reports passed to the test LMS, shown under Completion.
// - the recent uploads: the same zip again isn't stored twice, only the last 5 are kept, one can be removed, and a zip
//   that isn't a course is refused.
const fs = require('fs'), path = require('path'), os = require('os');
const { launch, reporter, sleep, saveScreenshot } = require('./lib/browser');
const { scormZip, storylineZip, makeZip } = require('./lib/fixtures');
const { check, finish } = reporter();
const EXT = path.join(__dirname, '..');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srt-zips-'));
  const file = (name, buf) => { const f = path.join(dir, name); fs.writeFileSync(f, buf); return f; };
  const zips = {
    scorm: file('plain-scorm.zip', scormZip()),
    v1: file('fixture-v1.zip', storylineZip(1)),
    v2: file('fixture-v2.zip', storylineZip(2)),
    notCourse: file('not-a-course.zip', makeZip({ 'readme.txt': 'hello' }))
  };
  const b = await launch({ browser: 'chrome', extension: EXT });
  const { cdp } = b;
  try {
    check('the extension loads', !!b.extensionId, b.extensionId);
    const base = `chrome-extension://${b.extensionId}`;
    const attach = async targetId => (await cdp.send('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
    const pageTarget = (await cdp.send('Target.createTarget', { url: base + '/package/package.html' })).result.targetId;
    let page = await attach(pageTarget);
    await cdp.send('DOM.enable', {}, page);
    await sleep(1000);
    const G = expr => cdp.evaluate(expr, page);
    const wait = async (fn, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(300); } return null; };
    const pageTab = await G(`chrome.tabs.getCurrent().then(t => t.id)`);

    // The side panel in a tab of its own, pointed at the package page's tab
    const panelTarget = (await cdp.send('Target.createTarget', { url: `${base}/sidepanel/sidepanel.html?tab=${pageTab}` })).result.targetId;
    const panel = await attach(panelTarget);
    const P = expr => cdp.evaluate(expr, panel);
    const shown = id => P(`(e => !!e && !e.closest('[hidden]') && getComputedStyle(e).display !== 'none')(document.getElementById('${id}'))`);
    await wait(() => P(`!!(window.chrome && chrome.storage && document.getElementById('course'))`));
    await P(`chrome.storage.local.set({ devMode: true }).then(() => 1)`);

    // Choose a file in the page's file box, as a person would
    // A screenshot of a tab, brought to the front first: Chrome doesn't draw a tab in the background, and waits minutes
    // for the frame a screenshot needs
    const capture = async target => { await cdp.send('Page.bringToFront', {}, target); return (await cdp.send('Page.captureScreenshot', {}, target)).result.data; };
    async function upload(f) {
      page = await attach(pageTarget);
      await cdp.send('DOM.enable', {}, page);
      if (!(await G(`!!document.getElementById('file') && !document.getElementById('pick').hidden`))) {
        await cdp.send('Page.navigate', { url: base + '/package/package.html' }, page);
        await sleep(800);
        page = await attach(pageTarget);
        await cdp.send('DOM.enable', {}, page);
      }
      const doc = (await cdp.send('DOM.getDocument', {}, page)).result.root;
      const input = (await cdp.send('DOM.querySelector', { nodeId: doc.nodeId, selector: '#file' }, page)).result.nodeId;
      await cdp.send('DOM.setFileInputFiles', { nodeId: input, files: [f] }, page);
      // The page goes to package.html?id=…, or shows an error
      const r = await wait(async () => {
        try { page = await attach(pageTarget); } catch (e) { return null; }
        const v = await G(`location.search.includes('id=') ? 'id:' + new URLSearchParams(location.search).get('id') : (!document.getElementById('error').hidden ? 'error:' + document.getElementById('error').textContent : '')`);
        return v || null;
      });
      await sleep(500);
      return r || '';
    }
    // Run (document, window) => … in the course frame (the same origin as the page, so reachable from it)
    const frameEval = expr => G(`(() => { const f = document.getElementById('frame'); return !!f.contentDocument && (${expr})(f.contentDocument, f.contentWindow); })()`);

    // ── A SCORM course that isn't Storyline ──
    const plain = await upload(zips.scorm);
    check('a SCORM 1.2 zip opens', plain.startsWith('id:'), plain);
    check('… with its details (not Storyline)', /SCORM 1\.2/.test(await G(`document.getElementById('meta').textContent`)) && /Mastery score\s*80%/.test(await G(`document.getElementById('details').innerText`)));
    check('the panel finds it, and hides the Storyline sections', !!(await wait(() => P(`document.body.classList.contains('generic')`))) && !(await shown('slSec')) && !(await shown('quizSec')) && await shown('genericNote'));
    check('… Completion: not reported yet, with the package details', /Not reported yet/.test(await P(`document.getElementById('compNow').textContent`)) && /80%/.test(await P(`document.getElementById('pkgInfo').textContent`)));
    await G(`document.getElementById('btnPlay').click()`);
    const connected = await wait(() => frameEval(`(d) => d.getElementById('out') && d.getElementById('out').textContent === 'connected'`));
    check('played: its inline script and <body onload> run, and find the test LMS', !!connected);
    check('the panel shows Completed, from the test LMS', !!(await wait(() => P(`/Completed/.test(document.getElementById('compNow').textContent)`))), await P(`document.getElementById('compNow').textContent`));
    check('… and what it set', /cmi\.core\.lesson_status.*"completed"/.test(await P(`document.getElementById('lmsValues').innerText.replace(/\\n/g, ' ')`)) && /"90"/.test(await P(`document.getElementById('lmsValues').innerText`)));
    check('its eval is blocked, and the page says so', !!(await wait(() => G(`!document.getElementById('blocked').hidden && /eval/.test(document.getElementById('blocked').textContent)`))));
    check('a message over the course when it completes', !!(await wait(() => G(`/Marked complete/.test(document.getElementById('toast').textContent)`))));   // (it hides after 8 seconds)
    await frameEval(`(d) => { d.getElementById('nextLink').click(); return true; }`);
    const blockedText = await wait(() => G(`(() => { const t = document.getElementById('blocked').textContent; return /javascript: link/.test(t) && t; })()`), 5000) || await G(`document.getElementById('blocked').textContent`);
    check('What was blocked: the handler added at run time, with its element, text and code', /event handler written into the page’s HTML.*\(onclick\)/.test(blockedText) && blockedText.includes('<button id="answer2" class="choice big">') && blockedText.includes('“Hard hat and gloves”') && blockedText.includes('onclick="pick(2)"') && /line \d+ of a script in content\/index\.html/.test(blockedText), blockedText);
    check('… the javascript: link, from the click', blockedText.includes('<a id="nextLink">') && blockedText.includes('href="javascript:next()"'));
    check('… and the eval', /Code run from text \(eval/.test(blockedText));
    await G(`(document.querySelector('#blocked details').open = true, 1)`);
    saveScreenshot('package-blocked.png', await capture(page));
    await G(`(document.querySelector('#blocked details').open = false, 1)`);
    await frameEval(`(d) => { d.getElementById('pass').click(); return true; }`);
    check('its onclick runs (a listener now): Passed', !!(await wait(() => P(`/Passed/.test(document.getElementById('compNow').textContent)`))));
    saveScreenshot('package-scorm-panel.png', await capture(panel));
    saveScreenshot('package-scorm.png', await capture(page));

    // ── The LMS inspector ──
    await G(`document.getElementById('btnInspector').click()`);
    // Run ($, tab) => … on the page; tab('data') opens a tab of the inspector
    const I = expr => G(`(() => { const $ = id => document.getElementById(id); const tab = t => document.querySelector('#inspector [data-tab="' + t + '"]').click(); return (${expr})($, tab); })()`);
    check('the LMS inspector opens', await I(`($) => !$('inspector').hidden && $('btnInspector').getAttribute('aria-pressed') === 'true'`));
    const logText = await wait(() => I(`($) => $('inspBody').innerText.includes('LMSInitialize') && $('inspBody').innerText`));
    check('Log: every call, with the SetValue of lesson_status', !!logText && /LMSSetValue\s+cmi\.core\.lesson_status\s+completed/.test(logText), (logText || '').slice(0, 200));
    check('… a call before LMSInitialize is an error (301), highlighted', await I(`($) => [...$('inspBody').querySelectorAll('tr.err')].some(r => /301 Not initialized/.test(r.textContent))`));
    await I(`($) => { $('inspErrors').click(); return 1; }`);
    check('… Errors only leaves just that call', !!(await wait(() => I(`($) => { const r = $('inspBody').querySelectorAll('tbody tr'); return r.length === 1 && /LMSGetValue/.test(r[0].textContent); }`))));
    await I(`($) => { $('inspErrors').click(); return 1; }`);
    await I(`($, tab) => { tab('data'); return 1; }`);
    check('Data: lesson_status set by the course, student_id a default', await I(`($) => { const rows = [...$('inspBody').querySelectorAll('tr')]; return rows.some(r => r.textContent.includes('cmi.core.lesson_status') && r.classList.contains('set')) && rows.some(r => r.textContent.includes('cmi.core.student_id') && r.classList.contains('default')); }`));
    await I(`($, tab) => { tab('int'); return 1; }`);
    check('Interactions: both, one right and one wrong', await I(`($) => $('inspCountInt').textContent === '2' && $('inspBody').querySelectorAll('tbody tr.ok').length === 1 && $('inspBody').querySelectorAll('tbody tr.err').length === 1 && $('inspBody').textContent.includes('Scene2_QuestionDraw11_Slide2_TrueFalse_0_1')`));
    // Storyline's long IDs and responses wrap at their underscores, not a letter at a time
    check('Interactions: long IDs wrap at underscores, and words stay whole', await I(`($) => { const rows = [...$('inspBody').querySelectorAll('tbody tr')]; const lines = td => { const r = document.createRange(); r.selectNodeContents(td); return Math.round(r.getBoundingClientRect().height / parseFloat(getComputedStyle(td).lineHeight)); }; return rows.every(r => r.getBoundingClientRect().height < 140) && lines(rows[0].children[2]) === 1 && lines(rows[1].children[5]) === 1 && lines(rows[0].children[1]) <= 4; }`), await I(`($) => [...$('inspBody').querySelectorAll('tbody tr')].map(r => Math.round(r.getBoundingClientRect().height) + 'px: ' + [...r.children].map(td => { const g = document.createRange(); g.selectNodeContents(td); return Math.round(g.getBoundingClientRect().height); }).join('/')).join(', ')`));
    saveScreenshot('inspector-interactions.png', await capture(page));
    check('Copy: the open tab as tab-separated text', /^#\tID\tType/.test(await G(`window.__storylineReviewInspector.copyText()`)));
    await I(`($, tab) => { tab('obj'); return 1; }`);
    check('Objectives: status and score', await I(`($) => /safety/.test($('inspBody').textContent) && /passed/.test($('inspBody').textContent) && /90/.test($('inspBody').textContent)`));
    await I(`($, tab) => { tab('suspend'); return 1; }`);
    check('Suspend data: its length against the 1.2 limit, formatted as JSON', await I(`($) => /31 characters, of the 4,096/.test($('inspBody').textContent) && /"slide": 2/.test($('inspBody').querySelector('textarea').value)`), await I(`($) => $('inspBody').textContent.slice(0, 120)`));
    saveScreenshot('inspector-suspend.png', await capture(page));
    const exported = JSON.parse(await G(`window.__storylineReviewInspector.exportJson()`));
    check('JSON export: the log (with error names) and the interactions', exported.log.length >= 20 && exported.interactions.length === 2 && exported.log[0].errorName === 'Not initialized' && exported.scormVersion === '1.2', exported.log.length);
    const csvText = await G(`window.__storylineReviewInspector.csv('log')`);
    check('CSV of the log: a header and a row per call', csvText.startsWith('#,Seconds,Call') && csvText.split('\r\n').filter(Boolean).length === exported.log.length + 1);
    check('… on the Suspend data tab, CSV is off (one value)', await I(`($) => $('inspCsv').disabled`));
    await I(`($, tab) => { tab('int'); return 1; }`);
    check('CSV on the Interactions tab: the interactions, with their IDs and results', await I(`($) => !$('inspCsv').disabled && /interactions/.test($('inspCsv').title)`) &&
      await G(`(() => { const t = window.__storylineReviewInspector.csv(); return t.startsWith('#,ID,Type') && t.split('\\r\\n').filter(Boolean).length === 3 && t.includes('Scene2_QuestionDraw11_Slide2_TrueFalse_0_1') && /,wrong,/.test(t); })()`), await G(`window.__storylineReviewInspector.csv()`));
    // The button itself: the file it downloads
    await G(`(() => { window.__dl = null; const orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__dl = this.download; return; } return orig.call(this); }; document.getElementById('inspCsv').click(); HTMLAnchorElement.prototype.click = orig; return 1; })()`);
    check('… the CSV button downloads "<title> LMS interactions.csv"', await G(`window.__dl`) === 'Plain SCORM course LMS interactions.csv', await G(`window.__dl`));
    await I(`($, tab) => { tab('obj'); return 1; }`);
    check('CSV on the Objectives tab: the objectives', /^#,ID,Status[\s\S]*safety,passed/.test(await G(`window.__storylineReviewInspector.csv()`)));
    await I(`($, tab) => { tab('data'); return 1; }`);
    check('CSV on the Data tab: every value', /^Element,Value,Source[\s\S]*cmi\.core\.lesson_status,/.test(await G(`window.__storylineReviewInspector.csv()`)));
    await I(`($, tab) => { tab('log'); return 1; }`);
    await sleep(300);
    saveScreenshot('inspector-log.png', await capture(page));
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 900, deviceScaleFactor: 1, mobile: false }, page);
    await sleep(300);
    saveScreenshot('inspector-narrow.png', await capture(page));
    await cdp.send('Emulation.clearDeviceMetricsOverride', {}, page);
    const before = await G(`window.__storylineReviewLms.details().logCount`);
    await G(`document.getElementById('btnRestart').click()`);
    check('Restart clears the log (the course starts again)', !!(await wait(() => G(`(d => d.logCount > 5 && d.logCount < ${before} && !d.log.some(e => e.element === 'cmi.core.lesson_status' && e.value === 'passed'))(window.__storylineReviewLms.details())`))));

    // ── Fixing the code it builds from text ──
    const data = () => frameEval(`(d) => Object.assign({}, d.body.dataset)`);
    await frameEval(`(d) => { d.getElementById('nextLink').click(); return true; }`);   // (a link is only reported when it's clicked)
    const before0 = await wait(async () => { const b = await data(); return b.local && b; });
    check('before fixing: eval, new Function and a declared function are refused, JSON is read', before0 && before0.eval === 'blocked' && before0.fn === 'blocked' && before0.global === 'EvalError' && before0.json === 'true' && !before0.timer, JSON.stringify(before0));
    const fixBtn = await wait(() => G(`(b => b && /^Fix 7 and restart$/.test(b.textContent) && b.textContent)(document.getElementById('btnFix'))`));
    check('… the page offers to fix all 7', !!fixBtn, await G(`document.getElementById('blocked').textContent`));
    check('… and lists each one’s code, as “Can be fixed”', await G(`(t => t.includes('local * 2') && t.includes('return a + b') && /setTimeout with a string/.test(t) && (t.match(/Can be fixed/g) || []).length === 7)(document.getElementById('blocked').textContent)`), await G(`document.getElementById('blocked').textContent`));
    await G(`(document.querySelector('#blocked details').open = true, 1)`);
    saveScreenshot('package-fix.png', await capture(page));
    await G(`document.getElementById('btnFix').click()`);
    const fixed = await wait(async () => { const b = await data(); return b.eval === '2' && b.timer === 'ran' && b.local && b; });
    check('Fix and restart: eval, new Function, a declared function and a timer now run', fixed && fixed.fn === '5' && fixed.global === 'OK' && fixed.json === 'true', JSON.stringify(fixed || await data()));
    check('… the fix is written into the copy of the course', /__storylineReviewFixes/.test(await frameEval(`(d, w) => Object.keys(w.__storylineReviewFixes).join(' ') && [...d.scripts].map(s => s.src).join(' ') + ' __storylineReviewFixes'`)) && /__srt_fixes\.js/.test(await frameEval(`(d) => [...d.scripts].map(s => s.src).join(' ')`)));
    await frameEval(`(d) => { d.getElementById('answer2').click(); d.getElementById('nextLink').click(); return true; }`);
    check('… the handler added while it runs, and the javascript: link, work', !!(await wait(async () => { const b = await data(); return b.picked === '2' && b.next === 'ran'; })), JSON.stringify(await data()));
    // A handler it adds later, with a number it hadn't used before the fix: the same pattern, so it works too
    await frameEval(`(d) => { d.getElementById('answer3').click(); return true; }`);
    check('… a new handler with a different number (pick(3)) works from the same fix', !!(await wait(async () => (await data()).picked === '3')) && !!(await frameEval(`(d) => !!d.getElementById('answer4')`)), JSON.stringify(await data()));
    check('… code using the variables around its eval fails when it runs, and the page says why', !!(await wait(() => G(`/Fixed, but it failed when it ran: ReferenceError: local is not defined/.test(document.getElementById('blocked').textContent)`))) && (await data()).local === 'ReferenceError', await G(`document.getElementById('blocked').textContent`));
    check('… nothing else to fix, and a note says the fixes are in place', await G(`!document.getElementById('btnFix') && !document.getElementById('fixesNote').hidden && /7 pieces of code/.test(document.getElementById('fixesNote').textContent)`), await G(`document.getElementById('fixesNote').textContent`));
    await G(`(document.querySelector('#blocked details') && (document.querySelector('#blocked details').open = true), 1)`);
    saveScreenshot('package-fixed.png', await capture(page));
    await G(`document.getElementById('btnUnfix').click()`);
    check('Remove the fixes: refused again', !!(await wait(async () => { const b = await data(); return b.eval === 'blocked' && b.local; })) && await G(`document.getElementById('fixesNote').hidden`) && !!(await wait(() => G(`!!document.getElementById('btnFix')`))));

    // ── A Storyline course: summary, compare, play ──
    const v1 = await upload(zips.v1);
    check('a Storyline zip opens on its summary', v1.startsWith('id:') && /Storyline, SCORM 2004/.test(await G(`document.getElementById('meta').textContent`)), v1);
    const summary = await wait(() => frameEval(`(d) => /Slides\\s*2/.test(d.body.innerText) && /View all 2 slides/.test(d.body.innerText) && d.body.innerText`));
    check('the summary reads the course without playing it', !!summary, summary || await frameEval(`(d) => d.body.innerText`));
    check('… the player wasn’t started', (await frameEval(`(d, w) => !w.__fixtureLoaded`)) === true);
    check('the panel shows the summary', !!(await wait(() => P(`/summary of the uploaded/.test(document.getElementById('course').textContent) && /Not playing/.test(document.getElementById('compNow').textContent)`))));
    check('… how it completes and its seat time', /View all 2 slides/.test(await P(`document.getElementById('compHow').textContent`)) && /About/.test(await P(`document.getElementById('compSeat').textContent`)));
    check('… Changes since an earlier version: none yet', !!(await wait(() => P(`!document.getElementById('versSec').hidden && !document.getElementById('versNone').hidden`))));
    saveScreenshot('package-summary.png', await capture(page));
    saveScreenshot('package-summary-panel.png', await capture(panel));

    const v2 = await upload(zips.v2);
    check('a second build opens', v2.startsWith('id:') && v2 !== v1, v2);
    const compared = await wait(() => P(`!document.getElementById('versSome').hidden && document.getElementById('versList').innerText`));
    check('… and is compared with the first: slide 2 changed', !!compared && /Safety first/.test(compared) && /gloves/.test(compared), compared);
    await P(`document.querySelector('#versSec .sec-toggle').click()`);
    await sleep(300);
    saveScreenshot('package-compare-panel.png', await capture(panel));

    await G(`document.getElementById('btnPlay').click()`);
    check('played: the course’s page gets the extension’s scripts and its player loads the data', !!(await wait(() => frameEval(`(d, w) => !!w.__storylineReviewCore && (w.__fixtureLoaded || []).includes('data')`))));
    check('the panel follows the played course (not the summary)', !!(await wait(() => P(`!/summary of the uploaded/.test(document.getElementById('course').textContent) && /from a \\.zip/.test(document.getElementById('course').textContent)`))));
    const lms = await wait(() => P(`!document.getElementById('compLmsLive').hidden && /"passed"/.test(document.getElementById('lmsValues').innerText) && document.getElementById('lmsValues').innerText`));
    check('Completion shows what the course reported to the test LMS (SCORM 2004)', !!lms && /cmi\.success_status/.test(lms) && /SCORM 2004/.test(await P(`document.getElementById('lmsHead').textContent`)), lms || '');
    // A setting reloads the course in its frame (bridge.js, inside the extension)
    await P(`chrome.storage.local.set({ settings: { freeNav: true } }).then(() => 1)`);
    check('turning an option on reloads the course with it', !!(await wait(() => frameEval(`(d, w) => JSON.parse(w.localStorage.getItem('storylineReviewTools.settings') || '{}').freeNav === true && (w.__fixtureLoaded || []).includes('data')`))));
    await P(`chrome.storage.local.set({ settings: {} }).then(() => 1)`);
    // The side panel's Open LMS inspector opens the drawer on a Storyline course's page too
    await G(`window.__storylineReviewInspector.close()`);
    await P(`document.getElementById('btnInspector').click()`);
    check('the panel’s Open LMS inspector opens it (a Storyline course)', !!(await wait(() => G(`!document.getElementById('inspector').hidden`))));
    await G(`document.querySelector('#inspector [data-tab="suspend"]').click()`);
    check('… SCORM 2004: the suspend data against its limit; Storyline’s isn’t readable text', !!(await wait(() => G(`/5,000 characters, of the 64,000/.test(document.getElementById('inspBody').textContent) && /Storyline compresses/.test(document.getElementById('inspBody').textContent)`))));
    await G(`document.querySelector('#inspector [data-tab="int"]').click()`);
    check('… its 2004 interaction, with its description', await G(`document.getElementById('inspCountInt').textContent === '1' && /What do you wear on site\?/.test(document.getElementById('inspBody').textContent)`));
    saveScreenshot('package-storyline.png', await capture(page));

    // ── Recent uploads ──
    const again = await upload(zips.v1);
    check('the same zip again opens the one already stored', again === v1, again);
    const list = async () => G(`chrome.storage.local.get('packages').then(r => (r.packages || []).map(p => p.id))`);
    check('three uploads listed, newest first', JSON.stringify(await list()) === JSON.stringify([v1, v2, plain].map(x => x.slice(3))), JSON.stringify(await list()));
    for (let i = 1; i <= 3; i++) await upload(file('extra' + i + '.zip', scormZip('Extra course ' + i)));
    const kept = await list();
    check('only the last 5 are kept', kept.length === 5 && !kept.includes(plain.slice(3)), JSON.stringify(kept));
    check('… and the oldest one’s files are gone', (await G(`caches.open('srt-packages').then(c => c.keys()).then(k => k.filter(r => r.url.includes('/${plain.slice(3)}/')).length)`)) === 0);
    const refused = await upload(zips.notCourse);
    check('a zip that isn’t a course is refused', /^error:.*isn’t a SCORM package/.test(refused), refused);
    saveScreenshot('package-pick.png', await capture(page));
    await G(`document.querySelector('[data-remove="${v2.slice(3)}"]').click()`);
    check('Remove takes one off the list', !!(await wait(async () => !(await list()).includes(v2.slice(3)))));
    await cdp.send('Page.navigate', { url: base + '/package/package.html?id=' + plain.slice(3) }, page);
    await sleep(800);
    page = await attach(pageTarget);
    check('an upload no longer kept says so', /no longer kept/.test(await G(`document.getElementById('error').textContent`)));
  } finally {
    b.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  finish();
})().catch(e => { console.error(e); process.exit(1); });
