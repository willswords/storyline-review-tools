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
    check('a message over the course when it completes', !!(await wait(() => G(`!document.getElementById('toast').hidden && /complete/.test(document.getElementById('toast').textContent)`))));
    await frameEval(`(d) => { d.getElementById('pass').click(); return true; }`);
    check('its onclick runs (a listener now): Passed', !!(await wait(() => P(`/Passed/.test(document.getElementById('compNow').textContent)`))));
    saveScreenshot('package-scorm-panel.png', (await cdp.send('Page.captureScreenshot', {}, panel)).result.data);
    saveScreenshot('package-scorm.png', (await cdp.send('Page.captureScreenshot', {}, page)).result.data);

    // ── A Storyline course: summary, compare, play ──
    const v1 = await upload(zips.v1);
    check('a Storyline zip opens on its summary', v1.startsWith('id:') && /Storyline, SCORM 2004/.test(await G(`document.getElementById('meta').textContent`)), v1);
    const summary = await wait(() => frameEval(`(d) => /Slides\\s*2/.test(d.body.innerText) && /View all 2 slides/.test(d.body.innerText) && d.body.innerText`));
    check('the summary reads the course without playing it', !!summary, summary || await frameEval(`(d) => d.body.innerText`));
    check('… the player wasn’t started', (await frameEval(`(d, w) => !w.__fixtureLoaded`)) === true);
    check('the panel shows the summary', !!(await wait(() => P(`/summary of the uploaded/.test(document.getElementById('course').textContent) && /Not playing/.test(document.getElementById('compNow').textContent)`))));
    check('… how it completes and its seat time', /View all 2 slides/.test(await P(`document.getElementById('compHow').textContent`)) && /About/.test(await P(`document.getElementById('compSeat').textContent`)));
    check('… Changes since an earlier version: none yet', !!(await wait(() => P(`!document.getElementById('versSec').hidden && !document.getElementById('versNone').hidden`))));
    saveScreenshot('package-summary.png', (await cdp.send('Page.captureScreenshot', {}, page)).result.data);
    saveScreenshot('package-summary-panel.png', (await cdp.send('Page.captureScreenshot', {}, panel)).result.data);

    const v2 = await upload(zips.v2);
    check('a second build opens', v2.startsWith('id:') && v2 !== v1, v2);
    const compared = await wait(() => P(`!document.getElementById('versSome').hidden && document.getElementById('versList').innerText`));
    check('… and is compared with the first: slide 2 changed', !!compared && /Safety first/.test(compared) && /gloves/.test(compared), compared);
    await P(`document.querySelector('#versSec .sec-toggle').click()`);
    await sleep(300);
    saveScreenshot('package-compare-panel.png', (await cdp.send('Page.captureScreenshot', {}, panel)).result.data);

    await G(`document.getElementById('btnPlay').click()`);
    check('played: the course’s page gets the extension’s scripts and its player loads the data', !!(await wait(() => frameEval(`(d, w) => !!w.__storylineReviewCore && (w.__fixtureLoaded || []).includes('data')`))));
    check('the panel follows the played course (not the summary)', !!(await wait(() => P(`!/summary of the uploaded/.test(document.getElementById('course').textContent) && /from a \\.zip/.test(document.getElementById('course').textContent)`))));
    const lms = await wait(() => P(`!document.getElementById('compLmsLive').hidden && /"passed"/.test(document.getElementById('lmsValues').innerText) && document.getElementById('lmsValues').innerText`));
    check('Completion shows what the course reported to the test LMS (SCORM 2004)', !!lms && /cmi\.success_status/.test(lms) && /SCORM 2004/.test(await P(`document.getElementById('lmsHead').textContent`)), lms || '');
    // A setting reloads the course in its frame (bridge.js, inside the extension)
    await P(`chrome.storage.local.set({ settings: { freeNav: true } }).then(() => 1)`);
    check('turning an option on reloads the course with it', !!(await wait(() => frameEval(`(d, w) => JSON.parse(w.localStorage.getItem('storylineReviewTools.settings') || '{}').freeNav === true && (w.__fixtureLoaded || []).includes('data')`))));
    await P(`chrome.storage.local.set({ settings: {} }).then(() => 1)`);
    saveScreenshot('package-storyline.png', (await cdp.send('Page.captureScreenshot', {}, page)).result.data);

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
    saveScreenshot('package-pick.png', (await cdp.send('Page.captureScreenshot', {}, page)).result.data);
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
