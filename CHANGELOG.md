# Changelog

## 1.12.1

- **Fix and restart** fixes code that differs only in its numbers and quoted strings once, as a pattern. A quiz whose options each get a handler like `toggleOption(0)`, `toggleOption(1)` needed a fix for every option of every question; one fix now covers them all, including questions not reached yet. (If a pattern isn't valid JavaScript on its own, the exact code is fixed instead.)

## 1.12.0

- **Fix and restart** for code a course builds from text, which Chrome blocks in a page inside an extension. The page offers it above the course: the extension writes the code the course tried to run (`eval`, `new Function`, `setTimeout` or `setInterval` with a string, handlers and `<script>`s added while it runs, `javascript:` links) into a file in its copy of the course, as real functions, and plays the course again. Your .zip isn't changed; **Remove the fixes** takes them away.
  - Each blocked item shows its code, and whether it can be fixed, was fixed, or was fixed but failed when it ran (code that uses the variables around its `eval` can only run in an LMS).
  - JSON read with `eval` now works without a fix, and libraries that find the global object with `Function('return this')` get it.

## 1.11.1

- The LMS inspector's **CSV** button (was **Log CSV**) downloads the open tab's table: the log, the values, the interactions or the objectives (`<course> LMS interactions.csv` and so on). It's off on the Suspend data tab, which is one value: use Copy or JSON.

## 1.11.0

- **LMS inspector** for courses opened from a .zip: a drawer beside the course (the **LMS inspector** button at the top of the page, or **Open LMS inspector** in the side panel) with everything the test LMS has received, updating as the course plays.
  - **Log:** every call, with its element, value, what was returned, and the error code and name. Failed calls are highlighted; filter by text, hide Get calls, or show errors only.
  - **Data:** every value, grouped, each marked as set by the course or a default.
  - **Interactions** and **Objectives** as tables.
  - **Suspend data** in full, with its length against the SCORM limit.
- **Copy** the open tab (as tab-separated text, for a spreadsheet), or download everything as **JSON**, or the log as **CSV**.
- **What was blocked** now says what each blocked script was (an event handler added at run time, a `javascript:` link, `eval`), the element it was on (tag, id, classes and text), its code, and where it came from, so you can find it in the course.
- Inspector tables wrap long IDs (like Storyline's `Scene2_QuestionDraw11_Slide1_MultiChoice_0_0`) at their underscores, and keep words whole.
- The "Marked complete" message now also shows for a course that completes within moments of loading.

## 1.10.0

- **Open a course from a .zip.** **Open .zip**, at the top of the side panel, opens a page where you choose or drop a published course's .zip (a SCORM 1.2 or 2004 package, or Storyline's web output). It opens in this browser, inside the extension; nothing is uploaded anywhere.
  - A Storyline course opens on a summary read from its files without playing it (slides, quiz questions, how it completes, seat time, changes), with the side panel's sections as on Review. **Play course** plays it with every option.
  - Any other SCORM course opens on its details from `imsmanifest.xml`. The panel hides the Storyline-only sections and says why, and shows the status the course reports.
  - A **test LMS** on the page takes the course's SCORM calls. **Test LMS received**, under Completion, shows what the course set (status, score) and each change. **Restart** clears it.
  - **Changes since an earlier version** compares an upload with the builds of the same course uploaded before.
  - The last 5 uploads are kept, to open again or remove.
  - Code built from text at run time (`eval`) can't run inside an extension. If a course tries it, the page says so and lists what was blocked.
- New permission: **unlimitedStorage**, to keep uploaded courses (with their media) in the browser.

## 1.9.1 (2026-11-11)

- **Courses on reviewmyelearning.com**, a switch of its own in Options (shown to everyone, off by default): turning it on asks Chrome for access to `https://reviewmyelearning.com/content/*` and runs the extension there.
- **Choose the side panel's sections**, also in Options: Storyline testing, This slide, Changes since an earlier version, Completion and Quiz answers can each be turned off. All are on by default.

## 1.9.0 (2026-11-10)

- **Prev and Next buttons in the panel**, below Add Next/Prev buttons where turned off, in both the simple view and Developer mode. They work on every slide without reloading the course: each runs the slide's own Prev or Next, even while the course hides or greys it out, and where Player features turn the button off, Next goes to the next slide in the menu and Prev goes back. A button is orange when the course hides it on the current slide.
- **Free navigation (menu) also shows the menu** when the course's Player features turn it off, for the whole course or on some slides. The note under the option says when the menu is turned off, and the option is available for such a course even when its menu navigation is already "free".

## 1.8.0 (2026-11-06)

- **Developer mode**, a new checkbox at the top of the panel. Off (the default), the panel is simpler, for a content reviewer such as an SME: the options without the notes above and under them, the slide's text always ready to copy (without the explanation of Next and Prev), Changes since an earlier version (collapsed, without the note on what it compares), the course's completion status and estimated seat time only, and the quiz answers (collapsed). On, the panel is as before. The choice is remembered, and doesn't reload the course.
- **Text size:** A− and A+ buttons at the top of the panel make its text smaller or larger (90% to 180%), remembered in this browser. The browser's Ctrl+ zooms the page with the keyboard focus, usually the course, not the panel.
- Developer mode, the text size buttons and Reload course are in a row at the top of the panel, so they're there when Storyline testing is collapsed.

## 1.7.1 (2026-11-05)

- **Captions and notes headings appear once.** In Changes since an earlier version, a slide's caption changes are listed under one "Captions:" heading, and its notes changes under one "Notes:", instead of the heading repeating on every line. Captions on a layer have their own heading, such as "Captions (Layer 2):", in place of the "[Layer 2]" label on each line.

## 1.7.0 (2026-11-05)

- **Number the menu entries**, a new option: the course menu shows each entry numbered (1.1, 1.2…), by turning on the player's "Number entries automatically" menu setting (`autonumber` in `frame.js`) as the course loads. It's greyed out when the menu is already numbered.
- **Slide numbers match the course menu.** This slide, Changes since an earlier version and Completion number slides as the menu does (from the menu's outline in `frame.js`), instead of by scene, so a slide grouped under the menu's 6th heading is "6.3" in the panel too. A slide that isn't in the menu keeps its scene number, marked "(not in menu)". A version kept before 1.7.0 has scene numbers, so slides aren't reported as moved when comparing with it.

- **Changes since an earlier version ignores line breaks.** Captions are compared sentence by sentence: each clip's captions are read as one text first, so captions whose line breaks moved after a rewording no longer show as changed, only the sentence that was reworded. Notes are compared by sentence too (listed as "Notes:"), and line breaks and spacing inside slide text don't count as changes. Versions already kept by 1.6.0 and 1.6.1 compare the same way.
- **The slide you're on is marked** in Changes since an earlier version: highlighted and tagged "You're on this slide", following you through the course.
- **The exact words that changed stand out.** Changed lines are compared word by word (punctuation counts as its own word): added words are bold and highlighted in the new text, a red “[…]” marks where words were removed (pointing at it shows them), and the removed words are bold in the struck-through old text.
- **Copy text doesn't break sentences across lines.** Captions are shown one sentence per line, instead of one caption per line. In slide text, a line break inside a paragraph is a space, and a paragraph that carries on a sentence joins the one before: one that starts with a small letter, "&", a dash or a comma, or follows one ending in a word like "and", "of" or "the" (so "Team Member Safety and" / "Workplace Violence" reads as one title). Separate paragraphs, such as list items, stay on their own lines.

## 1.6.1 (2026-11-05)

- **Changes since an earlier version compares closed captions**, caption by caption, shown under each slide as "Captions: “old” → “new”". Each version is now kept with its captions (read from each clip's captions file, four at a time, when the version opens). Versions kept by 1.6.0 have no captions, so the panel says captions weren't compared until that version is opened again.
- **Old and new text on separate lines:** in a change, the new text starts on its own line after the arrow, so the two are easier to compare.

## 1.6.0 (2026-11-05)

- **Changes since an earlier version**, a new side panel section (starts collapsed): for a course republished to Review, the slides added, removed, moved or renamed, and the text and notes changed on each, shown as “old → new”. Pick the version to compare with; by default it's the latest one published before the version showing. Each slide in the list is a link that goes straight to it, even when the menu is restricted (through the player's `requestSlideForReview`, which Review uses for comments, or in older players the request Next makes). Slides are matched by Storyline's slide IDs. Images, media, triggers and layout aren't compared.
- Each version's text is kept in the browser when it's opened (the most recent 30 versions, in the storage of Review's course pages), since Review doesn't share its list of versions with the course. Nothing is sent anywhere; the privacy policy says so.
- **Copy text includes closed captions**: the captions of the slide's audio and video (from each clip's captions file, listed in `data.js` `assetLib`), one caption per line, after the slide's text and before its notes. Each clip is labelled ("Closed captions: Audio", "Closed captions: Video “Media1.mp4”"), with its layer if it isn't on the base layer.
- **Tests:** `test-versions.js` uses Review's own version menu on a course with four versions; the extension test checks the new section's starting message, and the captions in Copy text.

## 1.5.0 (2026-11-04)

- **Copy text**, in This slide's heading: a box with all the text on the slide you're on, layer by layer, in reading order, to select part of and paste into a Review comment (or **Copy all**). Line breaks inside a paragraph are kept. The slide's notes (the player's Notes tab, from `notesData` in `frame.js`) come last, under the tab's name in the course, such as "Transcript".

## 1.2.0 (2026-11-04)

- **This slide**, a new side panel section that explains why you can or can't move on. For the slide you're on, it shows whether Next and Prev are available, greyed out or not showing right now, and why: turned off in the slide's Player features, or triggers that disable, enable, hide or show them, each with when it runs and what it waits for (for example "Disabled as the slide appears, if the timeline hasn't played to the end yet"; "Shown and enabled when “Tab A” is visited…"). It also shows where Next and Prev go, the slide's own buttons that go to other slides, the current values of variables the triggers check, and which option gets past a lock. It starts collapsed, so a new user isn't shown everything at once; once opened, it stays open.
- **Estimated seat time**, in the Completion section, for LMS catalogue entries: slide timelines, plus reading time for slides whose text takes longer to read than their timeline (200 words a minute), with layers as "up to" and question bank draws at the bank's average. "How it's worked out" shows each part, and says how many questions' answering time isn't included.
- **The Next/Prev lock count leaves out Storyline's own trigger** that disables Prev on the first slide you open (it's on every slide, so it made courses look far more locked than they are).
- **Add Next/Prev buttons where turned off is no longer part of Unlock all navigation.** It adds buttons the course doesn't have, rather than unlocking ones it has, so it now sits on its own below the group and is turned on separately.
- **Unlock all navigation** no longer shows a dash, or turns on options the course doesn't need, while a reloaded course is still being checked.
- **Tests:** the navigation test checks This slide on two courses (a timeline lock; a slide with Next turned off and one that greys it out until its timeline ends); the extension test checks the section in the side panel, and the seat time.

## 1.1.1 (2026-11-02)

- **Add Next/Prev buttons where turned off**, a new option next to Unlock Next/Prev buttons. Unlock keeps buttons enabled that triggers disable (greyed out); Add Next/Prev buttons where turned off shows buttons that a slide's Player features leave out (a control layout in `frame.js` with `"previous": false` or `"next": false`), question slides included, where Next appears beside Submit. Those slides are published without a Next or Prev trigger, so they get Storyline's usual ones: Next goes to the next slide in the menu, Prev goes back. The panel counts them, for example "42 slide(s) turn off Next/Prev in their Player features". Unlock all navigation includes it.
- **Tests:** the navigation test checks a course whose slides hide Next/Prev; the extension test waits for the slide check before using Unlock all navigation.

## 1.1.0 (2026-10-31)

- **Completion**, a new side panel section, to check a course will complete correctly once it's published for an LMS:
  - **How this course completes:** the course's Tracking settings (slides viewed, quiz result, Complete Course trigger), the slides where each can be met and when (for example "slide 1.3, when the timeline starts"), and the status words it reports. Warns about setups that never complete, and about Complete Course triggers the player ignores because tracking doesn't use triggers.
  - **The status as you play:** what the course has reported in this session, the score, and a history (including a retried quiz setting the status back to Incomplete).
  - **A message over the course** when it's marked passed, complete or failed, with a flash (green, or red for failed), like the SCORM Test LMS's.
  - **LMS details**, closed until opened, in the message and the panel: what SCORM 1.2, SCORM 2004 and xAPI would get.
  - Follows the Storyline player's own status events and the rules of its SCORM code, so the moments match a published course. Always on; changes nothing in the course.
- **Unlock all navigation:** one checkbox over the three navigation options (free navigation, seekbar, Next/Prev). It turns on the ones the course has something to unlock, in one save, so the course reloads once; it shows a dash when only some are on.
- **Changing options quickly** always reloads the course with the latest settings. The guard against a reload loop (3 reloads in 20 seconds) now only counts reloads for the same settings, so it no longer blocks real changes.
- **`pack.ps1`** builds the store zip with only the extension's own files. The zip is no longer kept in git: the 1.0.0 zip in the repository had been made from the whole folder, including `.git`, the tests, test screenshots and `tests/courses.json`.
- **Tests:** `test-completion.js` plays a course for each tracking option (trigger, slides viewed, and a quiz failed, retried and passed); the extension test checks the new section and Unlock all navigation.

## 1.0.0 (2026-10-24)

First version, based on the Storyline testing options of the [SCORM Test LMS](https://github.com/willswords/scorm-test-lms).

- **Runs on Articulate Review.** Works in the frame Review shows Storyline courses in (`articulateusercontent.com/review/…`), and changes the course's data as it loads in this browser only.
- **Free navigation (menu):** the menu opens as "free". Reads the setting from current Storyline output (`controlOptions.menuOptions`) and older output (top-level `menuOptions`).
- **Unlock seekbar:** a read-only seekbar opens as draggable.
- **Unlock Next/Prev buttons:** triggers that disable Next, Prev or the swipe gestures are kept enabled, in slide files and in slides embedded in `data.js`.
- **Pre-select correct quiz answers:** multiple choice, multiple response, true/false, fill in the blank, numeric and hotspot questions open with the correct answer filled in.
- **Side panel**, opened from the toolbar button:
  - the options, with notes on what the course locks and what's changed;
  - the course's quiz answers, as the course scores them, with each question's slide title so copies of a question (such as "1st Attempt" and "2nd Attempt" slides) can be told apart.
- Changing an option reloads the course. The options apply to every Review course until turned off, and the toolbar button shows **ON** while any is on.
- **Tests** (`tests/`): navigation, quiz answers and every pre-fillable question type on real courses in headless Edge, and the whole extension loaded into headless Chrome.
