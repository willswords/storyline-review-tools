// Storyline Review Tools: added first to every page of an uploaded package. Pages inside the extension can't run code
// from a string (eval, new Function, setTimeout with a string) or inline script the upload couldn't move to a file;
// Chrome blocks it and reports it here. It's passed on to the package page, which says so above the course.
//
// Code that was blocked can be fixed (fixes.js, from the package page): its text is written into a file in the
// extension's copy of the course, __srt_fixes.js, as real functions, keyed by the text. That file is loaded next, and
// the shims below find the text in it and run the function instead. Without a fix they do what Chrome would (refuse),
// and say what the text was, so it can be fixed.
(function () {
  'use strict';
  const W = window;
  if (W.__storylineReviewFrameWatch) return;
  Object.defineProperty(W, '__storylineReviewFrameWatch', { value: true });
  const FIXES = W.__storylineReviewFixes || (W.__storylineReviewFixes = Object.create(null));
  const MAX_CODE = 20000;   // (longer code isn't offered as a fix)

  // The element an inline handler, javascript: link or added <script> was on, so the report can say which one:
  // its tag, id and classes, the handler attributes and their code, and its text
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const jsLink = v => /^\s*javascript:/i.test(v || '');
  const linkCode = href => { const c = String(href).replace(/^\s*javascript:/i, ''); try { return decodeURIComponent(c); } catch (e) { return c; } };
  function describe(el) {
    if (!el || el.nodeType !== 1) return null;
    const handlers = [];
    for (const a of el.attributes) {
      if (/^on/i.test(a.name) || jsLink(a.value)) handlers.push({ name: a.name, code: clip(a.value, 120) });
    }
    return {
      tag: el.localName, id: el.id || '', classes: [...el.classList].slice(0, 3),
      handlers, text: el.localName === 'script' ? '' : clip(el.textContent, 60),
      code: el.localName === 'script' ? clip(el.textContent, 120) : ''
    };
  }
  // What could be fixed on an element: its on… handlers, its javascript: link, or the text of a <script> added to it
  function fixesOn(el) {
    const out = [];
    if (!el || el.nodeType !== 1) return out;
    if (el.localName === 'script' && !el.src && el.textContent.trim()) out.push({ kind: 'script', key: 'code:' + el.textContent, code: el.textContent });
    for (const a of el.attributes) {
      if (/^on/i.test(a.name) && a.value.trim()) out.push({ kind: 'handler', key: 'on:' + a.value, code: a.value, name: a.name });
      else if (jsLink(a.value)) { const c = linkCode(a.value); if (c.trim()) out.push({ kind: 'link', key: 'code:' + c, code: c, name: a.name }); }
    }
    return out.filter(f => f.code.length <= MAX_CODE);
  }

  const send = r => {
    try {
      const report = W.top && W.top.__storylineReviewBlocked;
      if (typeof report === 'function') report(Object.assign({ directive: '', blocked: '', sample: '', source: '', line: 0, page: location.pathname, element: null }, r));
    } catch (err) { /* the package page isn't there (the page was opened on its own) */ }
  };
  // A fixed piece of code: run, and if it fails, say so (it may use what only eval could see: the variables around it)
  const run = (key, fn, self, args) => {
    try { return fn.apply(self, args); }
    catch (err) { send({ failed: { key, error: (err && err.name ? err.name + ': ' : '') + (err && err.message || String(err)) } }); throw err; }
  };
  // Blocked here: say what the text was. Chrome reports the same refusal too, with no text; that report is left out.
  let refusals = 0;
  const blockedCode = (kind, key, code, extra) => {
    refusals++;
    send(Object.assign({ directive: 'script-src', blocked: 'eval', fix: code.length <= MAX_CODE ? { kind, key, code } : null, code: clip(code, 160) }, extra));
  };

  // ── eval: a fix, or JSON (parsed), or refused ──
  const NOT_JSON = {};
  const asJson = s => {
    const t = s.trim().replace(/^\(([\s\S]*)\)$/, '$1').trim();
    if (!/^([[{"]|-?\d|true$|false$|null$)/.test(t)) return NOT_JSON;
    try { return JSON.parse(t); } catch (e) { return NOT_JSON; }
  };
  const nativeEval = W.eval;
  W.eval = function (s) {
    if (typeof s !== 'string') return s;
    const key = 'eval:' + s;
    if (FIXES[key]) return run(key, FIXES[key], W, []);
    if (!s.trim()) return undefined;
    const json = asJson(s);
    if (json !== NOT_JSON) return json;
    blockedCode('eval', key, s);
    return nativeEval(s);   // (Chrome refuses it: an EvalError, as without this)
  };

  // ── new Function(…, body) ──
  const NativeFunction = W.Function;
  const Fn = function Function() {
    const args = Array.prototype.map.call(arguments, String);
    const key = 'fn:' + JSON.stringify(args);
    const fix = FIXES[key];
    if (fix) return function () { return run(key, fix, this, arguments); };
    if (args.length === 1 && /^\s*return\s+this\s*;?\s*$/.test(args[0])) return function () { return W; };   // (how libraries find the global object)
    blockedCode('function', key, args[args.length - 1] || '', { fix: { kind: 'function', key, code: args[args.length - 1] || '', params: args.slice(0, -1) } });
    return NativeFunction.apply(this, arguments);
  };
  Fn.prototype = NativeFunction.prototype;
  W.Function = Fn;

  // ── setTimeout / setInterval with a string ──
  for (const name of ['setTimeout', 'setInterval']) {
    const native = W[name];
    W[name] = function (handler) {
      const args = Array.prototype.slice.call(arguments);
      if (typeof handler === 'string') {
        const key = 'code:' + handler, fix = FIXES[key];
        if (fix) args[0] = function () { return run(key, fix, W, []); };
        else if (handler.trim()) blockedCode('timer', key, handler, { timer: name });
      }
      return native.apply(W, args);
    };
  }

  // ── Handlers, javascript: links and <script>s added while the course runs, once their fixes are loaded ──
  const bound = new WeakMap();   // element → { attribute name: [code, listener] }
  function bindHandlers(el) {
    for (const a of Array.from(el.attributes)) {
      if (!/^on/i.test(a.name)) continue;
      const key = 'on:' + a.value, fix = FIXES[key];
      const had = bound.get(el) || {};
      if (had[a.name] && had[a.name][0] === a.value) continue;
      if (had[a.name]) el.removeEventListener(a.name.slice(2).toLowerCase(), had[a.name][1]);
      if (!fix) continue;
      // As the attribute would: "this" is the element, "event" the event, and returning false cancels it
      const listener = function (event) { if (run(key, fix, this, [event]) === false) event.preventDefault(); };
      el.addEventListener(a.name.slice(2).toLowerCase(), listener);
      had[a.name] = [a.value, listener];
      bound.set(el, had);
    }
  }
  const ranScripts = new WeakSet();
  function runScript(el) {
    if (ranScripts.has(el) || el.src) return;
    const key = 'code:' + el.textContent, fix = FIXES[key];
    if (!fix) return;
    ranScripts.add(el);
    try { run(key, fix, W, []); } catch (e) { /* (reported) */ }
  }
  function scan(node) {
    if (!node || node.nodeType !== 1) return;
    const all = [node].concat(Array.from(node.getElementsByTagName('*')));
    for (const el of all) {
      if (el.localName === 'script') runScript(el);
      else if (el.attributes.length) bindHandlers(el);
    }
  }
  let watching = false;
  // Called by __srt_fixes.js when it has loaded
  W.__storylineReviewFixesLoaded = () => {
    if (watching || !Object.keys(FIXES).some(k => /^(on|code):/.test(k))) return;
    watching = true;
    new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'attributes') { if (/^on/i.test(m.attributeName)) bindHandlers(m.target); }
        else for (const n of m.addedNodes) scan(n);
      }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true });
    scan(document.documentElement);
  };

  // Chrome reports a blocked javascript: link with no element, so the link last clicked stands in for it. A link
  // with a fix runs it instead.
  let lastLink = null, lastLinkAt = 0;
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest && e.target.closest('[href]');
    if (!a || !jsLink(a.getAttribute('href'))) return;
    const code = linkCode(a.getAttribute('href')), key = 'code:' + code;
    if (FIXES[key]) { e.preventDefault(); try { run(key, FIXES[key], a, []); } catch (err) { /* (reported) */ } return; }
    lastLink = a; lastLinkAt = Date.now();
  }, true);

  document.addEventListener('securitypolicyviolation', e => {
    // (eval, new Function and string timers were reported with their text already)
    if (e.blockedURI === 'eval' && refusals > 0) { refusals--; return; }
    let el = e.target;
    if ((!el || el.nodeType !== 1) && /script-src/.test(e.effectiveDirective || '') && e.blockedURI === 'inline' && lastLink && Date.now() - lastLinkAt < 1000) el = lastLink;
    // A handler that has a fix runs from it (the attribute is still refused, but nothing's lost)
    const fixes = fixesOn(el).filter(f => e.effectiveDirective !== 'script-src-attr' || f.kind === 'handler');
    if (fixes.length && fixes.every(f => FIXES[f.key])) return;
    send({
      directive: e.effectiveDirective || e.violatedDirective || '', blocked: e.blockedURI || '', sample: e.sample || '',
      source: e.sourceFile || '', line: e.lineNumber || 0, element: describe(el), fixes
    });
  });
})();
