// Fixing code built from text (package/fixes.js): the functions written for each kind, the file, and the pages.
// Run: node tests/test-fixes.js
'use strict';
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const fx = require('../package/fixes.js');

let failed = 0;
const check = (name, ok, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  — ' + detail : '')); if (!ok) failed++; };

// Load a file as a page would, with a window, and return its fixes
function loadFile(text) {
  const window = { __storylineReviewFixes: Object.create(null) };
  window.window = window;
  vm.runInNewContext(text, window);
  return window;
}

check('declared names: functions, var, let, const and classes at the top', JSON.stringify(fx.declaredNames('var a = 1; function b() { var inner; }\nlet c; const d = 2;\nclass E {}')) === JSON.stringify(['a', 'b', 'c', 'd', 'E']), JSON.stringify(fx.declaredNames('var a = 1; function b() { var inner; }\nlet c; const d = 2;\nclass E {}')));
check('eval of an expression: returns its value first', /^function \(__srt_v\) \{ return \(/.test(fx.sources({ kind: 'eval', code: '1 + 1' })[0]));
check('eval of a declaration: statements first (so it declares)', /^function \(__srt_v\) \{\n/.test(fx.sources({ kind: 'eval', code: 'function f() {}' })[0]));

const fixes = [
  { kind: 'eval', key: 'eval:1 + 1', code: '1 + 1' },
  { kind: 'eval', key: 'eval:function shout(s) { return s.toUpperCase(); }', code: 'function shout(s) { return s.toUpperCase(); }' },
  { kind: 'function', key: 'fn:["a","b","return a + b"]', code: 'return a + b', params: ['a', 'b'] },
  { kind: 'handler', key: 'on:return this.id + event.type', code: 'return this.id + event.type' },
  { kind: 'timer', key: 'code:window.ran = 1 // a comment at the end', code: 'window.ran = 1 // a comment at the end' }
].map(f => Object.assign(f, { source: fx.sources(f)[0] }));
let win;
try { win = loadFile(fx.fileText(fixes)); } catch (e) { win = null; check('the file is valid JavaScript', false, e.message); }
if (win) {
  const F = win.__storylineReviewFixes;
  check('the file: every fix, keyed by its text', Object.keys(F).length === 5);
  check('… eval of an expression returns its value', F['eval:1 + 1']() === 2);
  F['eval:function shout(s) { return s.toUpperCase(); }']();
  check('… eval of a function declaration makes it a global', typeof win.shout === 'function' && win.shout('ok') === 'OK');
  check('… new Function takes its parameters', F['fn:["a","b","return a + b"]'](2, 3) === 5);
  check('… a handler gets this and event', F['on:return this.id + event.type'].call({ id: 'b1' }, { type: 'click' }) === 'b1click');
  F['code:window.ran = 1 // a comment at the end']();
  check('… a comment at the end of the code doesn’t swallow the rest', win.ran === 1);
}
check('an empty file is valid too', (() => { try { loadFile(fx.fileText([])); return true; } catch (e) { return false; } })());

// Patterns: code whose numbers and quoted strings vary is fixed once
const t1 = fx.templateOf('if(!showFeedback) toggleOption(0)'), t2 = fx.templateOf('if(!showFeedback) toggleOption(12)');
check('a pattern: numbers become values', t1 && t1.code === 'if(!showFeedback) toggleOption(__srt_v[0])' && t2.code === t1.code && t2.values[0] === 12, JSON.stringify(t1));
const t3 = fx.templateOf(`choose('a', "it's \\"b\\"", 'don\\'t', 2.5)`);
check('… and quoted strings, single or double, with their escapes', t3 && t3.code === 'choose(__srt_v[0], __srt_v[1], __srt_v[2], __srt_v[3])' && JSON.stringify(t3.values) === JSON.stringify(['a', 'it\'s "b"', "don't", 2.5]), JSON.stringify(t3));
check('… not numbers in names (option1, a.b2), or code with nothing to vary', fx.templateOf('show(option1, a.b2)') === null && fx.templateOf('handleNext()') === null);
check('… not code with / or ` (a regular expression or template string)', fx.templateOf('x.match(/a{2}/)') === null && fx.templateOf('f(`a${1}`)') === null);
const fw = fs.readFileSync(path.join(__dirname, '..', 'package', 'frame-watch.js'), 'utf8'), fxs = fs.readFileSync(path.join(__dirname, '..', 'package', 'fixes.js'), 'utf8');
const between = t => t.slice(t.indexOf('// <template>'), t.indexOf('// </template>'));
check('frame-watch.js and fixes.js read patterns the same way (the same templateOf)', between(fw).length > 100 && between(fw) === between(fxs));
{
  const f = { kind: 'handler', key: 'on~:' + t1.code, code: 'if(!showFeedback) toggleOption(0)', template: t1.code };
  f.source = fx.sources(f)[0];
  const w = loadFile(fx.fileText([f]));
  w.showFeedback = false; w.picked = [];
  w.toggleOption = n => w.picked.push(n);
  vm.runInNewContext('showFeedback = window.showFeedback; toggleOption = window.toggleOption', w);
  w.__storylineReviewFixes[f.key].call({}, { type: 'click' }, [3]);
  w.__storylineReviewFixes[f.key].call({}, { type: 'click' }, [7]);
  check('… a pattern’s function runs with each value it’s given', JSON.stringify(w.picked) === '[3,7]', JSON.stringify(w.picked));
}

const page = '<html><head><script src="/package/frame-watch.js"></script><script src="/src/core.js"></script></head></html>';
const once = fx.patchHtml(page, '/pkg/abc/__srt_fixes.js');
check('a page loads the file right after frame-watch.js', once.includes('frame-watch.js"></script><script src="/pkg/abc/__srt_fixes.js"></script><script src="/src/core.js">'));
check('… once', fx.patchHtml(once, '/pkg/abc/__srt_fixes.js') === once);

console.log(failed ? failed + ' FAILED' : 'all passed');
process.exit(failed ? 1 : 0);
