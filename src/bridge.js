// Storyline Review Tools: the extension side of the course frame (an isolated content script).
// - Copies the extension's settings into the frame's localStorage, where hook.js reads them synchronously
//   before the Storyline player loads anything.
// - Reloads the course when the settings it started with are out of date (a setting was changed, or this is
//   the first time the frame sees them), so the player reads its files again with the new settings.
// - Passes hook.js's state (what the course locks, the answer key, what was changed) to the side panel.
(function () {
  'use strict';
  // Once per frame: an added site (Options) whose pattern also covers Review would run this a second time
  if (globalThis.__storylineReviewBridge) return;
  globalThis.__storylineReviewBridge = true;
  // In a course opened from a .zip, this runs as a script of the course's page, inside the extension (package/store.js
  // adds it), not as a content script. The side panel's messages to a tab don't reach extension pages, so there it
  // sends them to the whole extension, with the tab's id, and this answers only those for its own tab.
  const inExtension = location.protocol === 'chrome-extension:';
  let myTab = null;
  if (inExtension) chrome.tabs.getCurrent(t => { myTab = t ? t.id : null; });
  const SETTINGS_KEY = 'storylineReviewTools.settings';
  const RELOADS_KEY = 'storylineReviewTools.reloads';
  const norm = s => ({ freeNav: !!(s && s.freeNav), seekbar: !!(s && s.seekbar), nav: !!(s && s.nav), unhide: !!(s && s.unhide), menuNumbers: !!(s && s.menuNumbers), answers: !!(s && s.answers) });
  const same = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));

  let wanted = null;      // the extension's settings
  let started = null;     // the settings this page load started with (from hook.js)
  let lastState = null;
  let reloading = false;

  function store(settings) {
    wanted = norm(settings);
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(wanted)); } catch (e) {}
  }
  // Reload when this page load used other settings. Guarded so a browser that blocks storage can't loop: at most
  // 3 reloads in 20 seconds for the same settings. Reloads for settings the user has since changed don't count, so
  // turning options on and off quickly still reloads each time.
  function reloadIfOutOfDate() {
    if (reloading || !wanted || !started || same(wanted, started)) return;
    const key = JSON.stringify(wanted);
    let recent = [];
    try { recent = JSON.parse(sessionStorage.getItem(RELOADS_KEY) || '[]').filter(r => r && Date.now() - r.t < 20000); } catch (e) {}
    if (recent.filter(r => r.w === key).length >= 3) return;
    try { sessionStorage.setItem(RELOADS_KEY, JSON.stringify(recent.concat({ t: Date.now(), w: key }))); } catch (e) {}
    reloading = true;
    location.reload();
  }

  chrome.storage.local.get('settings', r => { store(r && r.settings); reloadIfOutOfDate(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    store(changes.settings.newValue);
    reloadIfOutOfDate();
  });

  document.addEventListener('storyline-review-tools:state', e => {
    let state;
    try { state = JSON.parse(e.detail); } catch (err) { return; }
    started = state.settings;
    lastState = state;
    reloadIfOutOfDate();
    if (state.player && !reloading) chrome.runtime.sendMessage(inExtension ? { type: 'state', state, tabId: myTab } : { type: 'state', state }).catch(() => {});   // fails harmlessly when the side panel is closed
  });

  // The side panel asks every frame in the tab; only a frame running a Storyline course answers
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!lastState || !lastState.player) return;
    if (inExtension && (!msg || msg.tabId == null || msg.tabId !== myTab)) return;
    if (msg && msg.type === 'get-state') sendResponse({ state: lastState });
    else if (msg && msg.type === 'reload') { sendResponse({ ok: true }); location.reload(); }
    else if (msg && msg.type === 'goto') { sendResponse({ ok: true }); document.dispatchEvent(new CustomEvent('storyline-review-tools:goto', { detail: msg.slide || '' })); }
    else if (msg && msg.type === 'nav') { sendResponse({ ok: true }); document.dispatchEvent(new CustomEvent('storyline-review-tools:nav', { detail: msg.dir === 'prev' ? 'prev' : 'next' })); }
    else if (msg && msg.type === 'compare') { sendResponse({ ok: true }); document.dispatchEvent(new CustomEvent('storyline-review-tools:compare', { detail: msg.folder || '' })); }
  });
})();
