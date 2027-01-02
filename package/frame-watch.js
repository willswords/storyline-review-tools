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
    if (el.localName === 'script' && !el.src && el.textContent.trim()) out.push(fixFor('script', 'code:', el.textContent));
    for (const a of el.attributes) {
      if (/^on/i.test(a.name) && a.value.trim()) out.push(fixFor('handler', 'on:', a.value, { name: a.name }));
      else if (jsLink(a.value)) { const c = linkCode(a.value); if (c.trim()) out.push(fixFor('link', 'code:', c, { name: a.name })); }
    }
    return out.filter(f => f.code.length <= MAX_CODE);
  }

  // <template> (the same in fixes.js: tests/test-fixes.js checks)
  // Code whose numbers and quoted strings vary (toggleOption(0), toggleOption(1), …) is fixed once, as a pattern: each
  // literal becomes __srt_v[i], passed in when it runs. Not for code with / (a regular expression's {2} isn't a
  // number) or ` (template strings).
  function templateOf(code) {
    if (/[`/]/.test(code)) return null;
    const values = [];
    let bad = false;
    const t = code.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|(?<![\w$.])\d+(?:\.\d+)?(?![\w$.])/g, m => {
      let v;
      try {
        if (m[0] === '"') v = JSON.parse(m);
        else if (m[0] === "'") v = JSON.parse('"' + m.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') + '"');
        else v = Number(m);
      } catch (e) { bad = true; }
      values.push(v);
      return '__srt_v[' + (values.length - 1) + ']';
    });
    return bad || !values.length ? null : { code: t, values };
  }
  // </template>
  // The fix for a piece of code: for the exact text, or for its pattern. { key, fn, values } or null.
  // (prefix: 'eval:', 'code:' or 'on:'; a pattern's key has ~ before the colon: 'on~:toggleOption(__srt_v[0])')
  function findFix(prefix, code) {
    if (FIXES[prefix + code]) return { key: prefix + code, fn: FIXES[prefix + code], values: [] };
    const t = templateOf(code), key = t && prefix.replace(':', '~:') + t.code;
    return t && FIXES[key] ? { key, fn: FIXES[key], values: t.values } : null;
  }
  // What's recorded for a fix: the pattern when there is one, so one fix covers every variation
  function fixFor(kind, prefix, code, extra) {
    const t = templateOf(code);
    return Object.assign({ kind, key: t ? prefix.replace(':', '~:') + t.code : prefix + code, code }, t ? { template: t.code } : null, extra);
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
  const blockedCode = (fix, extra) => {
    refusals++;
    send(Object.assign({ directive: 'script-src', blocked: 'eval', fix: fix.code.length <= MAX_CODE ? fix : null, code: clip(fix.code, 160) }, extra));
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
    const fix = findFix('eval:', s);
    if (fix) return run(fix.key, fix.fn, W, [fix.values]);
    if (!s.trim()) return undefined;
    const json = asJson(s);
    if (json !== NOT_JSON) return json;
    blockedCode(fixFor('eval', 'eval:', s));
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
    blockedCode({ kind: 'function', key, code: args[args.length - 1] || '', params: args.slice(0, -1) });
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
        const fix = findFix('code:', handler);
        if (fix) args[0] = function () { return run(fix.key, fix.fn, W, [fix.values]); };
        else if (handler.trim()) blockedCode(fixFor('timer', 'code:', handler), { timer: name });
      }
      return native.apply(W, args);
    };
  }

  // ── Handlers, javascript: links and <script>s added while the course runs, once their fixes are loaded ──
  const bound = new WeakMap();   // element → { attribute name: [code, listener] }
  function bindHandlers(el) {
    for (const a of Array.from(el.attributes)) {
      if (!/^on/i.test(a.name)) continue;
      const fix = findFix('on:', a.value);
      const had = bound.get(el) || {};
      if (had[a.name] && had[a.name][0] === a.value) continue;
      if (had[a.name]) el.removeEventListener(a.name.slice(2).toLowerCase(), had[a.name][1]);
      if (!fix) continue;
      // As the attribute would: "this" is the element, "event" the event, and returning false cancels it
      const listener = function (event) { if (run(fix.key, fix.fn, this, [event, fix.values]) === false) event.preventDefault(); };
      el.addEventListener(a.name.slice(2).toLowerCase(), listener);
      had[a.name] = [a.value, listener];
      bound.set(el, had);
    }
  }
  const ranScripts = new WeakSet();
  function runScript(el) {
    if (ranScripts.has(el) || el.src) return;
    const fix = findFix('code:', el.textContent);
    if (!fix) return;
    ranScripts.add(el);
    try { run(fix.key, fix.fn, W, [fix.values]); } catch (e) { /* (reported) */ }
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
    if (watching || !Object.keys(FIXES).some(k => /^(on|code)~?:/.test(k))) return;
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
    const fix = findFix('code:', linkCode(a.getAttribute('href')));
    if (fix) { e.preventDefault(); try { run(fix.key, fix.fn, a, [fix.values]); } catch (err) { /* (reported) */ } return; }
    lastLink = a; lastLinkAt = Date.now();
  }, true);

  document.addEventListener('securitypolicyviolation', e => {
    // (eval, new Function and string timers were reported with their text already)
    if (e.blockedURI === 'eval' && refusals > 0) { refusals--; return; }
    let el = e.target;
    if ((!el || el.nodeType !== 1) && /script-src/.test(e.effectiveDirective || '') && e.blockedURI === 'inline' && lastLink && Date.now() - lastLinkAt < 1000) el = lastLink;
    // A handler that has a fix runs from it (the attribute is still refused, but nothing's lost)
    const fixes = fixesOn(el).filter(f => e.effectiveDirective !== 'script-src-attr' || f.kind === 'handler');
    if (fixes.length && fixes.every(f => FIXES[f.key] || findFix(f.key.slice(0, f.key.indexOf(':') + 1).replace('~', ''), f.code))) return;
    send({
      directive: e.effectiveDirective || e.violatedDirective || '', blocked: e.blockedURI || '', sample: e.sample || '',
      source: e.sourceFile || '', line: e.lineNumber || 0, element: describe(el), fixes
    });
  });
})();
