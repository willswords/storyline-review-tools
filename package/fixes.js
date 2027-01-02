// Storyline Review Tools: fixing code the extension's pages can't run. Pages inside an extension can't turn text into
// code (eval, new Function, setTimeout with a string, a handler or <script> added while the course runs, a javascript:
// link). frame-watch.js records the text of each one the course tried. Fixing writes that text into a file in the
// extension's copy of the course, __srt_fixes.js, as functions keyed by the text, and adds the file to every page,
// after frame-watch.js, whose shims then run the function when the course asks for the same text again.
//
// What a file can't do that eval could: see the variables of the function that called eval. Code that uses them fails
// when it runs, and frame-watch.js says so.
(function (root) {
  'use strict';

  const FILE = '__srt_fixes.js';
  const LIST = '__srt_fixes.json';
  const WATCH_TAG = '<script src="/package/frame-watch.js"></script>';

  // Names that code run by eval at the top level (or by a timer, a javascript: link or a <script>) declares as
  // globals: a function in a file would keep them to itself, so they're copied to the window. (A rough reading:
  // declarations at the start of a line or after ; or }.)
  function declaredNames(code) {
    const names = new Set();
    const re = /(?:^|[;}\n])\s*(?:var|let|const)\s+([A-Za-z_$][\w$]*)|(?:^|[;}\n])\s*(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|(?:^|[;}\n])\s*class\s+([A-Za-z_$][\w$]*)/g;
    let m;
    while ((m = re.exec(code))) names.add(m[1] || m[2] || m[3]);
    return [...names];
  }
  const exportNames = code => declaredNames(code).map(n => '\ntry { window[' + JSON.stringify(n) + '] = ' + n + '; } catch (e) {}').join('');

  // The functions to try for a piece of code, in order: the first that's valid JavaScript is used
  function sources(fix) {
    const code = fix.code;
    if (fix.kind === 'eval') {
      const expression = 'function () { return (\n' + code + '\n); }';                // an expression: its value, as eval returns it
      const statements = 'function () {\n' + code + '\n;' + exportNames(code) + '\n}';  // statements (their last value isn't returned)
      // (function f() {} is an expression too, but eval declares it)
      return /^\s*(?:async\s+)?(?:function\b|class\b|var\b|let\b|const\b)/.test(code) ? [statements, expression] : [expression, statements];
    }
    if (fix.kind === 'function') return ['function (' + (fix.params || []).join(', ') + ') {\n' + code + '\n}'];
    if (fix.kind === 'handler') return ['function (event) {\n' + code + '\n}'];
    return ['function () {\n' + code + '\n;' + exportNames(code) + '\n}'];   // a timer, a javascript: link, a <script>
  }

  // The file: each fix as F["<kind>:<text>"] = function …
  function fileText(fixes) {
    return '// Storyline Review Tools: code this course builds from text, which pages inside the extension can\'t run,\n' +
      '// written here as functions (see package/fixes.js in the extension). ' + fixes.length + ' fix' + (fixes.length === 1 ? '' : 'es') + '.\n' +
      '(function (F) {\n' + fixes.map(f => 'F[' + JSON.stringify(f.key) + '] = ' + f.source + ';').join('\n') + '\n})(window.__storylineReviewFixes || (window.__storylineReviewFixes = Object.create(null)));\n' +
      'if (window.__storylineReviewFixesLoaded) window.__storylineReviewFixesLoaded();\n';
  }

  // A page, with the fixes file loaded right after frame-watch.js (once)
  function patchHtml(html, src) {
    const tag = '<script src="' + src + '"></script>';
    if (html.includes(tag)) return html;
    if (html.includes(WATCH_TAG)) return html.replace(WATCH_TAG, WATCH_TAG + tag);
    if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, m => m + tag);
    return tag + html;
  }

  const api = { FILE, LIST, declaredNames, sources, fileText, patchHtml };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.__storylineReviewFixTools = api;

  // ── In the package page: reading, saving and removing a package's fixes ──
  const store = root.__storylineReviewPackages;
  const cacheKey = (id, path) => store.keyFor(id, path);
  const put = async (id, path, text, type) => (await caches.open(store.CACHE)).put(cacheKey(id, path), new Response(text, { headers: { 'Content-Type': type } }));

  // The package's fixes: [{ kind, key, code, params, source }]
  async function load(id) {
    const r = await (await caches.open(store.CACHE)).match(cacheKey(id, LIST));
    if (!r) return [];
    try { const list = await r.json(); return Array.isArray(list) ? list : []; } catch (e) { return []; }
  }

  // Whether a function's source is valid JavaScript: it's loaded as a file in this page (which only defines it)
  let checks = 0;
  async function valid(id, source) {
    const n = ++checks, name = '__srt_check_' + Date.now().toString(36) + '_' + n;
    const path = '__srt_checks/' + name + '.js';
    await put(id, path, 'window[' + JSON.stringify(name) + '] = ' + source + ';\n', 'text/javascript');
    try {
      await new Promise(resolve => {
        const s = document.createElement('script');
        s.src = store.urlFor(id, path);
        s.onload = s.onerror = () => { s.remove(); resolve(); };
        document.head.appendChild(s);
      });
      return typeof root[name] === 'function';
    } finally {
      delete root[name];
      (await caches.open(store.CACHE)).delete(cacheKey(id, path)).catch(() => {});
    }
  }

  // Every page of the package loads the fixes file (pages stored before there were fixes don't yet)
  async function patchPages(id) {
    const cache = await caches.open(store.CACHE);
    const prefix = store.KEY_ROOT + id + '/';
    const src = store.urlFor(id, FILE);
    for (const req of await cache.keys()) {
      if (!req.url.startsWith(prefix) || !/\.html?$/i.test(req.url)) continue;
      const res = await cache.match(req);
      const html = await res.text();
      const patched = patchHtml(html, src);
      if (patched !== html) await cache.put(req, new Response(patched, { headers: { 'Content-Type': res.headers.get('Content-Type') || 'text/html; charset=utf-8' } }));
    }
  }

  // Add fixes ({ kind, key, code, params }) to the package's. Resolves to { added: [fix], invalid: [fix] }: the code that
  // isn't JavaScript on its own can't be fixed.
  async function add(id, wanted) {
    const list = await load(id);
    const have = new Set(list.map(f => f.key));
    const added = [], invalid = [];
    for (const f of wanted) {
      if (have.has(f.key)) continue;
      have.add(f.key);
      let source = null;
      for (const s of sources(f)) if (await valid(id, s)) { source = s; break; }
      if (source) added.push({ kind: f.kind, key: f.key, code: f.code, params: f.params || undefined, source });
      else invalid.push(f);
    }
    const all = list.concat(added);
    await put(id, LIST, JSON.stringify(all), 'application/json');
    await put(id, FILE, fileText(all), 'text/javascript');
    await patchPages(id);
    return { added, invalid, all };
  }

  // Remove them all (the pages keep loading the file, which is empty)
  async function clear(id) {
    await put(id, LIST, '[]', 'application/json');
    await put(id, FILE, fileText([]), 'text/javascript');
  }

  Object.assign(api, { load, add, clear });
})(typeof globalThis !== 'undefined' ? globalThis : this);
