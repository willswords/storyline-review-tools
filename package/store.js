// Storyline Review Tools: the SCORM packages uploaded on the package page, kept in this browser.
// Each upload is unzipped into Cache Storage ("srt-packages"), where the service worker (src/background.js) serves it
// at chrome-extension://<id>/pkg/<package id>/<path>. The list of uploads (newest first, the last KEEP) is in
// chrome.storage.local "packages". Nothing is sent anywhere.
//
// Pages inside the extension can't run inline scripts or inline event handlers (the extension's Content Security
// Policy), so each HTML page is rewritten as it's stored: inline <script>s move to files of their own next to the page,
// and on…="" attributes become listeners in a script at the end of the page. In a Storyline course, the extension's
// own scripts (core.js, hook.js, bridge.js) are added at the top of every page too, as the content scripts are on Review.
(function (root) {
  'use strict';

  const CACHE = 'srt-packages';
  const KEY_ROOT = 'https://srt-package.invalid/';   // Cache Storage only takes http(s) addresses as keys
  const KEEP = 5;
  const SUMMARY_PAGE = '__srt_summary.html';
  const MIME = {
    html: 'text/html', htm: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', xml: 'application/xml',
    xsd: 'application/xml', dtd: 'application/xml-dtd', txt: 'text/plain', vtt: 'text/vtt', srt: 'text/plain', svg: 'image/svg+xml', png: 'image/png',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', bmp: 'image/bmp',
    woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
    mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', pdf: 'application/pdf', swf: 'application/x-shockwave-flash'
  };
  const mimeOf = path => MIME[((/\.([^./]+)$/.exec(path) || [])[1] || '').toLowerCase()] || 'application/octet-stream';
  const encodePath = p => String(p).split('/').map(encodeURIComponent).join('/');
  const keyFor = (id, path) => KEY_ROOT + id + '/' + encodePath(path);
  // The address a page uses for a file of a package
  const urlFor = (id, path) => '/pkg/' + id + '/' + encodePath(path);

  // ── Rewriting an HTML page ──
  const JS_TYPES = /^\s*(text\/javascript|application\/javascript|application\/x-javascript|text\/ecmascript|application\/ecmascript|module|text\/jscript)?\s*$/i;
  const attrValue = (attrs, name) => { const m = new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(' ' + attrs); return m ? (m[2] != null ? m[2] : m[3] != null ? m[3] : m[4]) : null; };
  const decodeEntities = s => s.replace(/&(#x[0-9a-f]+|#\d+|quot|amp|lt|gt|apos|nbsp);/gi, (m, e) => {
    const l = e.toLowerCase();
    return l[0] === '#' ? String.fromCodePoint(l[1] === 'x' ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10)) : { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: '\u00a0' }[l];
  });
  // Events that <body> and <frameset> attributes set on the window
  const WINDOW_EVENTS = /^(load|unload|beforeunload|pagehide|pageshow|resize|hashchange|popstate|message|online|offline|storage|error|focus|blur)$/i;

  // rewriteHtml(html, { fileName, inject: [script addresses] }) → { html, files: [{ name, text }], moved, handlers }
  function rewriteHtml(html, opts) {
    const fileName = opts.fileName;
    const files = [];
    let moved = 0, handlers = 0;
    // 1. Inline scripts → files (kept in place, so they still run in the same order). Other <script>s are set aside so
    //    the tag scan below doesn't look inside them.
    const held = [];
    let out = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (all, attrs, body) => {
      const type = attrValue(attrs, 'type');
      if (attrValue(attrs, 'src') == null && body.trim() && (type == null || JS_TYPES.test(type))) {
        const name = fileName + '.srt-inline-' + files.length + '.js';
        files.push({ name, text: body });
        moved++;
        all = '<script' + attrs + ' src="' + encodeURIComponent(name) + '"></script>';
      }
      held.push(all);
      return '\u0000S' + (held.length - 1) + '\u0000';
    });
    // (comments and <style>s aren't scanned for tags either)
    out = out.replace(/<!--[\s\S]*?-->|<style\b[^>]*>[\s\S]*?<\/style\s*>|<textarea\b[^>]*>[\s\S]*?<\/textarea\s*>/gi, all => { held.push(all); return '\u0000S' + (held.length - 1) + '\u0000'; });
    // 2. on…="" attributes → listeners, added by a script at the end of the page
    const listeners = [];
    out = out.replace(/<([a-zA-Z][\w:-]*)(\s[^<>]*?)?(\/?)>/g, (all, tag, attrs, selfClose) => {
      if (!attrs || !/\son[a-z]+\s*=/i.test(attrs)) return all;
      const found = [];
      const rest = attrs.replace(/\s(on[a-z]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (m, name, v, dq, sq, bare) => {
        found.push({ event: name.slice(2).toLowerCase(), code: decodeEntities(dq != null ? dq : sq != null ? sq : bare) });
        return '';
      });
      if (!found.length) return all;
      const onWindow = /^(body|frameset)$/i.test(tag);
      const mark = 'h' + listeners.length;
      for (const f of found) {
        handlers++;
        listeners.push({ target: onWindow && WINDOW_EVENTS.test(f.event) ? 'window' : 'document.querySelector(\'[data-srt-handler~="' + mark + '"]\')', event: f.event, code: f.code });
      }
      const marked = found.some(f => !(onWindow && WINDOW_EVENTS.test(f.event)));
      return '<' + tag + rest + (marked ? ' data-srt-handler="' + mark + '"' : '') + selfClose + '>';
    });
    if (listeners.length) {
      const name = fileName + '.srt-handlers.js';
      // Each handler runs as the attribute would have: "this" is the element, "event" is the event, and returning false cancels it
      files.push({ name, text: '(function () {\n' + listeners.map(l =>
        '  (function (el) { if (el) el.addEventListener(' + JSON.stringify(l.event) + ', function (event) {\n    var r = (function (event) {\n' + l.code + '\n    }).call(this, event);\n    if (r === false) event.preventDefault();\n  }); })(' + l.target + ');'
      ).join('\n') + '\n})();\n' });
      // At the end of the page, after the elements it needs (window handlers are added in time: the load event comes later)
      const tag = '<script src="' + encodeURIComponent(name) + '"></script>';
      out = /<\/body\s*>/i.test(out) ? out.replace(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i, tag + '</body>')
        : /<\/html\s*>/i.test(out) ? out.replace(/<\/html\s*>(?![\s\S]*<\/html\s*>)/i, tag + '</html>') : out + tag;
    }
    out = out.replace(/\u0000S(\d+)\u0000/g, (m, i) => held[+i]);
    // 3. The extension's scripts, first in <head> (before the page's own scripts)
    if (opts.inject && opts.inject.length) {
      const tags = opts.inject.map(src => '<script src="' + src + '"></script>').join('');
      if (/<head\b[^>]*>/i.test(out)) out = out.replace(/<head\b[^>]*>/i, m => m + tags);
      else if (/<html\b[^>]*>/i.test(out)) out = out.replace(/<html\b[^>]*>/i, m => m + '<head>' + tags + '</head>');
      else if (/^\s*<!doctype[^>]*>/i.test(out)) out = out.replace(/^\s*<!doctype[^>]*>/i, m => m + tags);
      else out = tags + out;
    }
    return { html: out, files, moved, handlers };
  }

  // ── imsmanifest.xml ──
  // { scormVersion: '1.2' | '2004' | '', title, launch (a path in the zip), parameters, masteryScore }
  function readManifest(xmlText, manifestPath, DOMParserImpl) {
    const doc = new (DOMParserImpl || root.DOMParser)().parseFromString(xmlText, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('imsmanifest.xml can’t be read (it isn’t valid XML).');
    const all = (el, name) => Array.from(el.getElementsByTagNameNS('*', name));
    const kids = (el, name) => Array.from(el.children || []).filter(c => c.localName === name);
    const text = el => el ? String(el.textContent || '').trim() : '';
    const top = doc.documentElement;
    const schemaVersion = text(all(doc, 'schemaversion')[0]);
    const nsText = Array.from(top.attributes).map(a => a.value).join(' ') + ' ' + xmlText.slice(0, 4000);
    const scormVersion = /2004|CAM\s*1\.3/i.test(schemaVersion) || /adlcp_v1p3|imsss|adlseq/i.test(nsText) ? '2004'
      : /1\.2/.test(schemaVersion) || /adlcp_rootv1p2/i.test(nsText) ? '1.2' : '';
    const orgsEl = all(doc, 'organizations')[0];
    const orgs = orgsEl ? kids(orgsEl, 'organization') : [];
    const def = orgsEl && orgsEl.getAttribute('default');
    const org = orgs.find(o => o.getAttribute('identifier') === def) || orgs[0] || null;
    // The first item that launches something, in the order the LMS would show them
    const findItem = el => {
      for (const it of kids(el, 'item')) {
        if (it.getAttribute('identifierref')) return it;
        const inner = findItem(it);
        if (inner) return inner;
      }
      return null;
    };
    const item = org ? findItem(org) : null;
    const resources = all(doc, 'resource');
    const res = item ? resources.find(r => r.getAttribute('identifier') === item.getAttribute('identifierref'))
      : resources.find(r => r.getAttribute('href') && /sco/i.test(r.getAttributeNS('*', 'scormtype') || r.getAttribute('adlcp:scormtype') || r.getAttribute('adlcp:scormType') || ''))
        || resources.find(r => r.getAttribute('href'));
    const base = manifestPath.includes('/') ? manifestPath.slice(0, manifestPath.lastIndexOf('/') + 1) : '';
    const xmlBase = el => (el && (el.getAttribute('xml:base') || el.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'base'))) || '';
    let launch = '', parameters = '';
    if (res && res.getAttribute('href')) {
      const href = res.getAttribute('href');
      const q = href.search(/[?#]/);
      const resourcesEl = res.parentNode;
      const path = base + xmlBase(resourcesEl) + xmlBase(res) + (q >= 0 ? href.slice(0, q) : href);
      launch = path.split('/').map(p => { try { return decodeURIComponent(p); } catch (e) { return p; } }).join('/');
      parameters = q >= 0 ? href.slice(q) : '';
      const itemParams = item && item.getAttribute('parameters');
      if (itemParams) parameters += (parameters.includes('?') ? '&' : '?') + itemParams.replace(/^[?&]/, '');
    }
    // Mastery score: SCORM 1.2 adlcp:masteryscore (0-100), SCORM 2004 the primary objective's minNormalizedMeasure (0-1)
    let masteryScore = null;
    const ms = item && all(item, 'masteryscore')[0];
    if (ms && text(ms) !== '' && !isNaN(+text(ms))) masteryScore = +text(ms);
    else if (item) {
      const prim = all(item, 'primaryObjective')[0];
      const mnm = prim && prim.getAttribute('satisfiedByMeasure') === 'true' && all(prim, 'minNormalizedMeasure')[0];
      if (mnm && text(mnm) !== '' && !isNaN(+text(mnm))) masteryScore = Math.round(+text(mnm) * 1000) / 10;
    }
    const title = text(org && kids(org, 'title')[0]) || text(item && kids(item, 'title')[0]);
    return { scormVersion, title, launch, parameters, masteryScore };
  }

  // ── The list ──
  async function list() {
    const r = await chrome.storage.local.get('packages');
    return Array.isArray(r.packages) ? r.packages : [];
  }
  async function get(id) { return (await list()).find(p => p.id === id) || null; }
  async function saveList(items) { await chrome.storage.local.set({ packages: items }); }
  async function deleteFiles(id) {
    const cache = await caches.open(CACHE);
    const prefix = KEY_ROOT + id + '/';
    for (const req of await cache.keys()) if (req.url.startsWith(prefix)) await cache.delete(req);
  }
  async function remove(id) {
    await saveList((await list()).filter(p => p.id !== id));
    await deleteFiles(id);
  }
  async function touch(id) {
    const items = await list();
    const it = items.find(p => p.id === id);
    if (it) await saveList([it].concat(items.filter(p => p !== it)));
    return it || null;
  }

  // ── Adding a .zip ──
  // progress(done, total) while the files are stored. Resolves to the package's entry in the list.
  async function add(file, progress) {
    const unzip = root.__storylineReviewUnzip;
    const zip = await unzip.readZip(file);
    // The same zip again (its list of files, with each file's checksum, and its size) is the same package
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await new Blob([zip.directory, String(zip.size)]).arrayBuffer()));
    const id = Array.from(digest.slice(0, 8), b => b.toString(16).padStart(2, '0')).join('');
    const existing = await get(id);
    if (existing) {
      const cache = await caches.open(CACHE);
      if (await cache.match(keyFor(id, existing.launch))) return touch(id);
    }

    const files = zip.entries.filter(e => !e.dir && e.path && !/^__MACOSX\//.test(e.path) && !/(^|\/)\.DS_Store$/.test(e.path));
    const byPath = new Map(files.map(e => [e.path, e]));
    const depth = p => p.split('/').length;
    const shallowest = re => files.filter(e => re.test(e.path)).sort((a, b) => depth(a.path) - depth(b.path))[0] || null;
    const textOf = async e => (await unzip.entryBlob(zip, e)).text();

    // What it is: a SCORM package (imsmanifest.xml), and whether it's a Storyline course (story.html next to html5/data/js/data.js)
    const manifestEntry = shallowest(/(^|\/)imsmanifest\.xml$/i);
    const manifest = manifestEntry ? readManifest(await textOf(manifestEntry), manifestEntry.path) : null;
    const dataEntry = shallowest(/(^|\/)html5\/data\/js\/data\.js$/);
    const storyDir = dataEntry ? dataEntry.path.slice(0, -'html5/data/js/data.js'.length) : '';
    const storyEntry = dataEntry && (byPath.get(storyDir + 'story.html') || byPath.get(storyDir + 'story_html5.html'));
    const storyline = !!storyEntry;
    let launch = manifest && manifest.launch && byPath.has(manifest.launch) ? manifest.launch : '';
    if (manifest && manifest.launch && !launch) throw new Error('imsmanifest.xml launches “' + manifest.launch + '”, which isn’t in the zip.');
    if (!launch && storyline) launch = storyEntry.path;
    if (!launch) throw new Error(manifest ? 'imsmanifest.xml doesn’t say which page to launch.' : 'This zip has no imsmanifest.xml, so it isn’t a SCORM package, and it isn’t a published Storyline course either.');

    // From the story page as published: its title and when Storyline published it (for Changes since an earlier version)
    let storyTitle = '', published = '';
    if (storyline) {
      const html = await textOf(storyEntry);
      storyTitle = decodeEntities(((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '').trim());
      published = (/publishTimestamp["']?\s*:\s*["']([^"']+)["']/.exec(html) || [])[1] || '';
    }

    // Store every file, four at a time; HTML pages rewritten as they go
    const inject = ['/package/frame-watch.js'].concat(storyline ? ['/src/core.js', '/src/hook.js', '/src/bridge.js'] : []);
    const cache = await caches.open(CACHE);
    const put = (path, body, type) => cache.put(keyFor(id, path), new Response(body, { headers: { 'Content-Type': type || mimeOf(path) } }));
    let done = 0, moved = 0, handlers = 0, next = 0;
    const html = /\.html?$/i;
    try {
      await Promise.all(Array.from({ length: 4 }, async () => {
        while (next < files.length) {
          const e = files[next++];
          if (html.test(e.path)) {
            const dir = e.path.includes('/') ? e.path.slice(0, e.path.lastIndexOf('/') + 1) : '';
            const r = rewriteHtml(await textOf(e), { fileName: e.path.slice(dir.length), inject });
            moved += r.moved; handlers += r.handlers;
            for (const f of r.files) await put(dir + f.name, f.text, 'text/javascript');
            await put(e.path, r.html, 'text/html; charset=utf-8');
          } else {
            await put(e.path, await unzip.entryBlob(zip, e));
          }
          done++;
          if (progress) progress(done, files.length);
        }
      }));
      // The summary page: in the story's folder, so the course's data files are where hook.js looks for them
      if (storyline) {
        await put(storyDir + SUMMARY_PAGE, '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Summary</title>' +
          '<link rel="stylesheet" href="/package/summary.css">' + inject.map(s => '<script src="' + s + '"></script>').join('') +
          '<script src="/package/summary.js"></script></head><body><main id="summary"><p class="muted">Reading the course…</p></main></body></html>', 'text/html; charset=utf-8');
      }
    } catch (err) {
      await deleteFiles(id).catch(() => {});
      throw err;
    }

    const entry = {
      id, fileName: file.name || 'course.zip', size: zip.size, added: Date.now(),
      title: (manifest && manifest.title) || storyTitle || (file.name || '').replace(/\.zip$/i, '') || 'Course',
      storyline, storyDir, launch, parameters: (manifest && manifest.parameters) || '',
      scorm: !!manifest, scormVersion: (manifest && manifest.scormVersion) || '', masteryScore: manifest ? manifest.masteryScore : null,
      published, files: files.length, inlineScripts: moved, inlineHandlers: handlers
    };
    // Newest first; the oldest uploads past KEEP are deleted
    const items = [entry].concat((await list()).filter(p => p.id !== id));
    await saveList(items.slice(0, KEEP));
    for (const old of items.slice(KEEP)) await deleteFiles(old.id).catch(() => {});
    return entry;
  }

  const api = { CACHE, KEY_ROOT, KEEP, SUMMARY_PAGE, mimeOf, keyFor, urlFor, encodePath, rewriteHtml, readManifest, list, get, remove, touch, add };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.__storylineReviewPackages = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
