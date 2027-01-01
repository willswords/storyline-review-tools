// Storyline Review Tools: added first to every page of an uploaded package. Pages inside the extension can't run code
// from a string (eval, new Function, setTimeout with a string) or inline script the upload couldn't move to a file;
// Chrome blocks it and reports it here. It's passed on to the package page, which says so above the course.
(function () {
  'use strict';
  if (window.__storylineReviewFrameWatch) return;
  Object.defineProperty(window, '__storylineReviewFrameWatch', { value: true });
  document.addEventListener('securitypolicyviolation', e => {
    try {
      const report = window.top && window.top.__storylineReviewBlocked;
      if (typeof report === 'function') report({
        directive: e.effectiveDirective || e.violatedDirective || '', blocked: e.blockedURI || '', sample: e.sample || '',
        source: e.sourceFile || '', line: e.lineNumber || 0, page: location.pathname
      });
    } catch (err) { /* the package page isn't there (the page was opened on its own) */ }
  });
})();
