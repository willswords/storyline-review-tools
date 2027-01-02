# Tests

Automated checks in headless Edge and Chrome against real Storyline courses. Each test prints `PASS`/`FAIL` lines and exits non-zero if anything fails.

## Setting up

You need:

- Node.js 22 or later (for the built-in `fetch` and `WebSocket`).
- Microsoft Edge and Google Chrome, installed in their usual places. Set `EDGE_PATH` or `CHROME_PATH` if they're elsewhere.
- Windows (the clean-up uses PowerShell).

The test courses go in `tests/courses.json`. It isn't in git, because anyone with a Review link can view the course:

1. Copy `courses.example.json` to `courses.json`.
2. Fill in the Review links, and the path to a published Storyline course with fill-in, numeric and hotspot questions.

## Running

From the project folder:

```bash
node tests/run-all.js
```

Or one or more by name, for example:

```bash
node tests/run-all.js navigation answers
```

All twelve take about nine minutes. Screenshots go to `tests/output/` (not in git).

## The tests

| Test | Course | Checks |
|---|---|---|
| `test-navigation.js` | `navigation`: a "restricted" menu, and triggers disabling Next/Prev | With the settings off, the course is exactly as published: the menu locks slides, and the hook counts the locks without changing anything. With them on, the menu is free and its entries are numbered, Next is enabled, and it moves on. This slide explains slide 1.1's timeline lock and where Next goes. With `hiddenNav` (a course whose slides hide Next/Prev in their Player features), This slide follows slides 1.1 and 1.2 live (Next turned off; then greyed out until the timeline ends), and Add Next/Prev buttons where turned off shows the buttons and they move between slides. With the options off, the panel's Next and Prev (sent as the panel sends them) run a slide's own Next, go on from a slide whose Next is turned off, go back, and go on while Next is greyed out. |
| `test-menu.js` | `navigation` again, published as if its menu were turned off | Its `frame.js` is changed as it loads, before the extension sees it (no Menu tab, the sidebar off, every slide leaving the menu out). Without options the course has no menu; with Free navigation the menu is back, with all its entries, and goes to the last slide. |
| `test-answers.js` | `answers`: courses with a multiple-choice or true/false quiz | Goes to the first question through the menu. With the settings on, the correct choice is selected and nothing else is; with them off, nothing is selected. |
| `test-question-types.js` | `questionTypesPackage`: a published course (.zip or folder), served locally | Every question type that can be pre-filled opens filled in, and Storyline's feedback after Submit says it's correct. |
| `test-completion.js` | `completion`: three courses, tracked by a Complete Course trigger (`trigger`), slides viewed (`views`) and a quiz result (`quiz`) | The completion section reads each course's tracking and where it's met. Playing each, the status is reported on the right slide and for the right reason; the quiz is failed (Failed, score 0%), retried (back to Incomplete) and passed (Passed, score 100%). |
| `test-versions.js` | `versions`: a course with several versions on Review | Opens the current version (saved, nothing to compare yet), uses Review's own version menu to open Version 2 (compared with the newer current version) and to go back (the renamed slide 1.1, the two removed slides and the added one are found). |
| `test-sites.js` | `questionTypesPackage`, served on localhost (standing in for an LMS) | The Options page: Sites is hidden until the heading is Ctrl+clicked (a plain click doesn't show it) or Ctrl+Shift+S is pressed; before the site is added, the extension doesn't run there; an address that isn't a site is turned away; Add saves `http://localhost/*` (any port), registers the scripts and, after a reload, the side panel finds and reads the course, without Changes since an earlier version (Review only); the reviewmyelearning.com switch shows without Ctrl+click, and turning it on and off adds and removes that address from the registered scripts; turning Quiz answers off in Options hides it in the panel (and on again shows it); Remove unregisters them, and the extension stops running there. Chrome's prompt to allow a site can't be answered in a headless browser, so this loads a copy of the extension that already has access to localhost. |
| `test-unzip.js` | Generated in the test (no course needed) | The .zip reader (stored and deflated files, UTF-8 names, a `..` path refused, a file that isn't a zip) and the rewriting of a page as it's stored: inline scripts moved to files, `on…=""` attributes to listeners (not inside templates or comments), the extension's scripts first in `<head>`. Runs in Node, without a browser. |
| `test-inspector.js` | Generated in the test (no course needed) | The LMS inspector's reading of the test LMS data: interactions and objectives from SCORM 1.2 and 2004 values (in order, with gaps), the values grouped and marked as set by the course, suspend data against its limit (and JSON formatted), CSV and tab-separated text escaping, and the JSON export. Runs in Node, without a browser. |
| `test-fixes.js` | Generated in the test (no course needed) | Fixing code built from text: the function written for each kind (an expression or a declaration for `eval`, `new Function` with its parameters, a handler with `this` and `event`, a timer), patterns (numbers and quoted strings as values, the same in `frame-watch.js` and `fixes.js`), that the file they're written into runs and declares globals, and that each page loads it once, after `frame-watch.js`. Runs in Node, without a browser. |
| `test-package.js` | Generated in the test: a SCORM 1.2 course that isn't Storyline, and two builds of a stand-in Storyline course (SCORM 2004) | The extension loaded into Chrome. The SCORM course opens on its details, the panel hides the Storyline sections, and played, its inline script and `<body onload>` run, it reports completed then (from an `onclick`) passed to the test LMS, shown under Completion, and what it builds from text is blocked, with a message on the page naming each one (its code, and the element a handler or `javascript:` link was on). **Fix and restart** then runs its `eval`, `new Function`, string timer, a function declared by `eval`, and a handler and `javascript:` link added while it runs, and a handler added later with a different number; an `eval` that uses local variables fails and the page says why; **Remove the fixes** blocks them again. The Storyline course opens on its summary without playing; the second build is compared with the first (slide 2 reworded); played, the course gets the extension's scripts, reports passed to the test LMS, and reloads when an option is turned on. The same zip again isn't stored twice, only the last 5 are kept (the oldest's files deleted), Remove works, and a zip that isn't a course is refused. The LMS inspector: its log lists every call and highlights a call made before LMSInitialize (and Errors only leaves just that one), Data marks what the course set, Interactions and Objectives show what the course recorded, Suspend data shows its length against the limit; the JSON and CSV exports and Copy; Restart clears the log; and the side panel's Open LMS inspector opens it on a Storyline course. |
| `test-extension.js` | `extension`: a "restricted" menu and a quiz | The extension itself, loaded into Chrome: the side panel finds the course, its notes and answer list are right, its checkboxes reload the course with the settings (menu free, toolbar badge ON), and turning them off goes back to the published course. The panel's Prev and Next show in the simple view and move the course. **Unlock all navigation** turns on only the options the course can use, shows a dash when some are on, and turns them all off again. |

The first four inject `src/core.js` and `src/hook.js` into the course frame the way the extension's content script would, which makes them faster to run and works in Edge. `test-extension.js` loads the whole extension.

## Things that broke these tests before

`lib/browser.js` handles these; they're listed here in case they come back.

- **Loading the extension.** Branded Edge and Chrome ignore `--load-extension`. The test loads it through the DevTools pipe (`Extensions.loadUnpacked`, with `--enable-unsafe-extension-debugging`). That works in Chrome. Edge relaunches itself and drops the pipe, so the extension test uses Chrome.
- **Headless Chrome crashing after about 20 seconds,** when its updater couldn't connect. It's started with `--disable-component-update --disable-background-networking --disable-gpu`.
- **`chrome.storage` failing** with `IO error: …/LOCK: File not found`, when the browser profile was in a long folder path: the files inside go past Windows' 260-character limit. Profiles are made in the system temp folder.
- **Tests talking to a browser left over from an earlier run.** Edge leaves processes behind, and one still listening on a reused port answered for the new run, still holding old scripts. Each run uses a free port, and every process using the run's profile folder is stopped afterwards (`kill-browser.ps1`).
- **Clicks not reaching the course menu.** Review's cookie notice covers the lower-left corner of the course. The tests hide it in their own profile (no cookie choice is made).
- **Scenes collapsed in the course menu.** A slide's menu item has no size until its scene is expanded with the scene's arrow (clicking the scene's name goes to the scene instead).
- **Review replacing the course frame** after its first load. The tests look the frame up again when its connection goes.
- **The course tab in the background.** After reloading there, the player may not finish building the page, so the extension test brings it to the front.
