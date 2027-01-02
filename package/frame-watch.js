// Storyline Review Tools: added first to every page of an uploaded package. Pages inside the extension can't run code
// from a string (eval, new Function, setTimeout with a string) or inline script the upload couldn't move to a file;
// Chrome blocks it and reports it here. It's passed on to the package page, which says so above the course.
(function () {
  'use strict';
  if (window.__storylineReviewFrameWatch) return;
  Object.defineProperty(window, '__storylineReviewFrameWatch', { value: true });
  // The element an inline handler, javascript: link or added <script> was on, so the report can say which one:
  // its tag, id and classes, the handler attributes and their code, and its text
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  function describe(el) {
    if (!el || el.nodeType !== 1) return null;
    const handlers = [];
    for (const a of el.attributes) {
      if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) handlers.push({ name: a.name, code: clip(a.value, 120) });
    }
    return {
      tag: el.localName, id: el.id || '', classes: [...el.classList].slice(0, 3),
      handlers, text: el.localName === 'script' ? '' : clip(el.textContent, 60),
      code: el.localName === 'script' ? clip(el.textContent, 120) : ''
    };
  }
  // Chrome reports a blocked javascript: link with no element, so the link last clicked stands in for it
  let lastLink = null, lastLinkAt = 0;
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest && e.target.closest('[href]');
    if (a && /^\s*javascript:/i.test(a.getAttribute('href'))) { lastLink = a; lastLinkAt = Date.now(); }
  }, true);
  document.addEventListener('securitypolicyviolation', e => {
    try {
      let el = e.target;
      if ((!el || el.nodeType !== 1) && /script-src/.test(e.effectiveDirective || '') && e.blockedURI === 'inline' && lastLink && Date.now() - lastLinkAt < 1000) el = lastLink;
      const report = window.top && window.top.__storylineReviewBlocked;
      if (typeof report === 'function') report({
        directive: e.effectiveDirective || e.violatedDirective || '', blocked: e.blockedURI || '', sample: e.sample || '',
        source: e.sourceFile || '', line: e.lineNumber || 0, page: location.pathname,
        element: describe(el)
      });
    } catch (err) { /* the package page isn't there (the page was opened on its own) */ }
  });
})();
