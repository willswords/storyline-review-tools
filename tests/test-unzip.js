// The .zip reader (src/unzip.js) and the HTML rewriting done as a package is stored (package/store.js), in Node: no browser.
const fs = require('fs'), path = require('path'), os = require('os');
const { reporter } = require('./lib/browser');
const { makeZip } = require('./lib/fixtures');
const unzip = require('../src/unzip');
const store = require('../package/store');
const { check, finish } = reporter();

(async () => {
  // Reading: stored and deflated files, UTF-8 names, folders, and a name that tries to leave the package
  const big = Buffer.alloc(200000, 7);
  const zip = makeZip({ 'a.txt': 'hello', 'dir/ünïcode.js': 'var x = "é";', 'bin/data.bin': big, '../evil.txt': 'no' });
  const blob = new Blob([zip]);
  const z = await unzip.readZip(blob);
  check('lists every file', z.entries.length === 4, z.entries.map(e => e.name).join(', '));
  const byName = n => z.entries.find(e => e.name === n);
  check('reads a deflated file', (await (await unzip.entryBlob(z, byName('a.txt'))).text()) === 'hello');
  check('reads a UTF-8 name and content', (await (await unzip.entryBlob(z, byName('dir/ünïcode.js'))).text()) === 'var x = "é";');
  const bin = Buffer.from(await (await unzip.entryBlob(z, byName('bin/data.bin'))).arrayBuffer());
  check('reads a stored file byte for byte', bin.equals(big), bin.length);
  check('a name with ".." has no path (isn’t stored)', byName('../evil.txt').path === null);
  let err = '';
  try { await unzip.readZip(new Blob([Buffer.from('not a zip at all, just some text to be long enough')])); } catch (e) { err = e.message; }
  check('a file that isn’t a zip is refused', /isn’t a \.zip/.test(err), err);

  // A .zip from a file on disk, if tests/courses.json names one (a published course)
  try {
    const courses = JSON.parse(fs.readFileSync(path.join(__dirname, 'courses.json'), 'utf8'));
    const pkg = courses.questionTypesPackage;
    if (pkg && /\.zip$/i.test(pkg) && fs.existsSync(pkg)) {
      const real = await unzip.readZip(new Blob([fs.readFileSync(pkg)]));
      const story = real.entries.find(e => /(^|\/)story\.html$/.test(e.path));
      check('reads the published course (questionTypesPackage)', !!story && (await (await unzip.entryBlob(real, story)).text()).includes('<'), real.entries.length + ' files');
    }
  } catch (e) { /* no courses.json: skipped */ }

  // Rewriting a page: inline scripts to files, on…="" to listeners, the extension's scripts first in <head>
  const html = `<!DOCTYPE html><html><head><title>t</title>
<script>var a = "<b onclick='x'>";</script>
<script src="lib.js"></script>
<script type="text/template"><div onclick="tpl()"></div></script>
<!-- <div onclick="commented()"></div> -->
</head><body onload="start()" onunload="stop()"><a href="#" onClick="go(1); return false;">Go &amp; see</a><img src=x onerror=bad()></body></html>`;
  const r = store.rewriteHtml(html, { fileName: 'story.html', inject: ['/src/core.js', '/src/hook.js'] });
  check('the inline script moved to a file', r.files.some(f => f.name === 'story.html.srt-inline-0.js' && f.text.includes('var a')) && r.html.includes('<script src="story.html.srt-inline-0.js"></script>'));
  check('a script with src is left alone', r.html.includes('<script src="lib.js"></script>'));
  check('a template script is left alone, and not scanned', r.html.includes('<script type="text/template"><div onclick="tpl()"></div></script>'));
  check('a comment is left alone', r.html.includes('<!-- <div onclick="commented()"></div> -->'));
  const handlers = r.files.find(f => f.name === 'story.html.srt-handlers.js');
  check('<body onload> and onunload become window listeners', !!handlers && /\(window\)/.test(handlers.text) && handlers.text.includes('"load"') && handlers.text.includes('start()') && handlers.text.includes('"unload"'));
  check('onclick becomes a listener on its element (entities decoded, return false kept)', !!handlers && handlers.text.includes('go(1); return false;') && /<a href="#" data-srt-handler="h\d+">/.test(r.html));
  check('an unquoted onerror is handled too', !!handlers && handlers.text.includes('"error"') && handlers.text.includes('bad()'));
  check('no on… attributes are left', !/\son(load|unload|click|error)=/i.test(r.html.replace(/<script type="text\/template">[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '')));
  check('the listeners script is at the end of <body>', /<script src="story\.html\.srt-handlers\.js"><\/script><\/body>/.test(r.html));
  check('the extension’s scripts come first in <head>', /<head><script src="\/src\/core\.js"><\/script><script src="\/src\/hook\.js"><\/script><title>/.test(r.html));
  check('counts', r.moved === 1 && r.handlers === 4, r.moved + ' moved, ' + r.handlers + ' handlers');
  const bare = store.rewriteHtml('<p>no head</p>', { fileName: 'x.html', inject: ['/a.js'] });
  check('a page without <head> still gets the scripts first', bare.html.startsWith('<script src="/a.js"></script>'));

  check('file types', store.mimeOf('a/b.MP4') === 'video/mp4' && store.mimeOf('x.js') === 'text/javascript' && store.mimeOf('x.unknown') === 'application/octet-stream');
  check('addresses are encoded per part', store.urlFor('abc', 'story content/é#1.png') === '/pkg/abc/story%20content/%C3%A9%231.png');
  finish();
})().catch(e => { console.error(e); process.exit(1); });
