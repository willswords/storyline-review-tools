// Storyline Review Tools: a test LMS for a course uploaded as a SCORM package.
// The course's SCORM code looks for the LMS's API in the windows above it, and finds it here, on the package page:
// window.API (SCORM 1.2) and window.API_1484_11 (SCORM 2004). Every call succeeds, nothing is sent anywhere, and the
// values the course sets are kept for this page (so a reloaded course resumes, as it would in an LMS), until Restart.
// The side panel shows what the course reported: hook.js (in a Storyline course) or package.js (any other) subscribe
// to window.__storylineReviewLms.
(function () {
  'use strict';
  if (window.__storylineReviewLms) return;

  const ERRORS = {
    '0': 'No error', '101': 'General exception', '201': 'Invalid argument error', '202': 'Element cannot have children', '203': 'Element not an array',
    '301': 'Not initialized', '401': 'Not implemented error', '402': 'Invalid set value, element is a keyword', '403': 'Element is read only',
    '404': 'Element is write only', '405': 'Incorrect data type',
    // SCORM 2004
    '102': 'General initialization failure', '103': 'Already initialized', '104': 'Content instance terminated', '111': 'General termination failure',
    '112': 'Termination before initialization', '113': 'Termination after termination', '122': 'Retrieve data before initialization',
    '123': 'Retrieve data after termination', '132': 'Store data before initialization', '133': 'Store data after termination',
    '142': 'Commit before initialization', '143': 'Commit after termination', '351': 'General set failure', '391': 'General commit failure',
    '401_2004': 'Undefined data model element', '403_2004': 'Data model element value not initialized'
  };
  const CHILDREN = {
    'cmi.core._children': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
    'cmi.core.score._children': 'raw,min,max',
    'cmi.objectives._children': 'id,score,status',
    'cmi.interactions._children': 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency',
    'cmi.student_data._children': 'mastery_score,max_time_allowed,time_limit_action',
    'cmi.student_preference._children': 'audio,language,speed,text',
    'cmi._children': 'core,suspend_data,launch_data,comments,objectives,student_data,student_preference,interactions',
    // SCORM 2004
    'cmi.score._children': 'scaled,raw,min,max',
    'cmi.learner_preference._children': 'audio_level,language,delivery_speed,audio_captioning',
    'cmi.comments_from_learner._children': 'comment,location,timestamp',
    'cmi.comments_from_lms._children': 'comment,location,timestamp'
  };
  // Elements whose changes are listed as they happen (the status and score, what an LMS reports on)
  const TRACKED = /^cmi\.(core\.lesson_status|core\.score\.raw|completion_status|success_status|score\.(raw|scaled)|progress_measure)$/;

  const pkg = () => window.__storylineReviewPackage || {};
  let values, version, initialized, terminated, lastError, history, calls, commits, startedAt;
  // For the LMS inspector (inspector.js): every call, and which values the course set itself
  const LOG_KEEP = 5000;
  let log, logCount, setByCourse;
  const listeners = new Set(), logListeners = new Set();

  function reset() {
    const mastery = pkg().masteryScore;
    values = {
      // SCORM 1.2
      'cmi.core.student_id': 'reviewer', 'cmi.core.student_name': 'Reviewer, Storyline', 'cmi.core.lesson_location': '', 'cmi.core.credit': 'credit',
      'cmi.core.lesson_status': 'not attempted', 'cmi.core.entry': 'ab-initio', 'cmi.core.score.raw': '', 'cmi.core.score.min': '', 'cmi.core.score.max': '',
      'cmi.core.total_time': '0000:00:00', 'cmi.core.lesson_mode': 'normal', 'cmi.suspend_data': '', 'cmi.launch_data': '', 'cmi.comments': '',
      'cmi.comments_from_lms': '', 'cmi.student_data.mastery_score': mastery != null ? String(mastery) : '', 'cmi.student_data.max_time_allowed': '',
      'cmi.student_data.time_limit_action': 'continue,no message', 'cmi.student_preference.audio': '0', 'cmi.student_preference.language': '',
      'cmi.student_preference.speed': '0', 'cmi.student_preference.text': '0',
      // SCORM 2004
      'cmi._version': '1.0', 'cmi.learner_id': 'reviewer', 'cmi.learner_name': 'Reviewer, Storyline', 'cmi.location': '', 'cmi.credit': 'credit',
      'cmi.completion_status': 'unknown', 'cmi.success_status': 'unknown', 'cmi.entry': 'ab-initio', 'cmi.mode': 'normal', 'cmi.total_time': 'PT0H0M0S',
      'cmi.scaled_passing_score': mastery != null ? String(mastery / 100) : '', 'cmi.completion_threshold': '', 'cmi.progress_measure': '',
      'cmi.score.scaled': '', 'cmi.score.raw': '', 'cmi.score.min': '', 'cmi.score.max': '', 'cmi.max_time_allowed': '',
      'cmi.time_limit_action': 'continue,no message', 'cmi.learner_preference.audio_level': '1', 'cmi.learner_preference.language': '',
      'cmi.learner_preference.delivery_speed': '1', 'cmi.learner_preference.audio_captioning': '0'
    };
    version = null; initialized = false; terminated = false; lastError = '0'; history = []; calls = 0; commits = 0; startedAt = Date.now();
    log = []; logCount = 0; setByCourse = new Set();
    notify();
    notifyLog();
  }

  function snapshot() {
    const tracked = {};
    const keys = version === '2004'
      ? ['cmi.completion_status', 'cmi.success_status', 'cmi.score.scaled', 'cmi.score.raw', 'cmi.score.min', 'cmi.score.max', 'cmi.progress_measure', 'cmi.location', 'cmi.exit', 'cmi.session_time']
      : ['cmi.core.lesson_status', 'cmi.core.score.raw', 'cmi.core.score.min', 'cmi.core.score.max', 'cmi.core.lesson_location', 'cmi.core.exit', 'cmi.core.session_time'];
    for (const k of keys) if (values[k] != null && values[k] !== '') tracked[k] = values[k];
    const suspend = values['cmi.suspend_data'] || '';
    return { version, initialized, terminated, values: tracked, suspendData: suspend.length, history: history.slice(-60), calls, commits, status: statusOf() };
  }
  // The course's status as an LMS would list it: passed / failed / completed / incomplete / not attempted …
  function statusOf() {
    if (version === '2004') {
      const s = values['cmi.success_status'], c = values['cmi.completion_status'];
      return s === 'passed' || s === 'failed' ? s : c && c !== 'unknown' ? c : initialized || terminated ? 'incomplete' : 'not attempted';
    }
    return values['cmi.core.lesson_status'] || 'not attempted';
  }
  let notifyTimer = 0;
  function notify() {
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => {
      const s = snapshot();
      for (const fn of [...listeners]) { try { fn(s); } catch (e) { listeners.delete(fn); } }   // (a listener in a frame that's gone)
    }, 30);
  }

  // Each call for the log: run it, then note what it returned and the error it left. Only the last LOG_KEEP are kept.
  // (The inspector is told separately, so a course reading values many times a second doesn't update the side panel.)
  let logTimer = 0;
  function notifyLog() {
    clearTimeout(logTimer);
    logTimer = setTimeout(() => { for (const fn of [...logListeners]) { try { fn(logCount); } catch (e) { logListeners.delete(fn); } } }, 100);
  }
  function logged(fn, element, value, run) {
    const result = run();
    logCount++;
    log.push({ n: logCount, at: Date.now() - startedAt, fn, element: element == null ? '' : String(element), value: value == null ? '' : String(value), result: String(result), error: lastError });
    if (log.length > LOG_KEEP) log.splice(0, log.length - LOG_KEEP);
    notifyLog();
    return result;
  }
  // Asking for the last error doesn't change it
  function loggedQuiet(fn, code, run) {
    const keep = lastError, result = run();
    logCount++;
    log.push({ n: logCount, at: Date.now() - startedAt, fn, element: code == null ? '' : String(code), value: '', result: String(result), error: keep });
    if (log.length > LOG_KEEP) log.splice(0, log.length - LOG_KEEP);
    notifyLog();
    return result;
  }

  const count = prefix => {
    let n = 0;
    const re = new RegExp('^' + prefix.replace(/\./g, '\\.') + '\\.(\\d+)\\.');
    for (const k of Object.keys(values)) { const m = re.exec(k); if (m) n = Math.max(n, +m[1] + 1); }
    return String(n);
  };
  function getValue(el, v2004) {
    calls++;
    el = String(el);
    if (!initialized) { lastError = v2004 ? (terminated ? '123' : '122') : '301'; return ''; }
    lastError = '0';
    if (CHILDREN[el]) return CHILDREN[el];
    const m = /^(.*)\._count$/.exec(el);
    if (m) return count(m[1]);
    if (el in values) return values[el];
    // Something the course hasn't set: empty, as an LMS with no value for it gives
    lastError = v2004 ? '403' : '0';
    return '';
  }
  function setValue(el, v, v2004) {
    calls++;
    el = String(el); v = String(v);
    if (!initialized) { lastError = v2004 ? (terminated ? '133' : '132') : '301'; return 'false'; }
    lastError = '0';
    const was = values[el];
    values[el] = v;
    setByCourse.add(el);
    if (TRACKED.test(el) && was !== v) history.push({ at: Date.now() - startedAt, element: el, value: v });
    notify();
    return 'true';
  }
  function initialize(v2004) {
    calls++;
    version = v2004 ? '2004' : '1.2';
    // A course reloaded in the same page (after a setting changes) starts again as a resumed session
    if (values['cmi.suspend_data'] || values['cmi.core.lesson_location'] || values['cmi.location']) { values['cmi.core.entry'] = 'resume'; values['cmi.entry'] = 'resume'; }
    initialized = true; terminated = false; lastError = '0';
    history.push({ at: Date.now() - startedAt, element: v2004 ? 'Initialize' : 'LMSInitialize', value: '' });
    notify();
    return 'true';
  }
  function terminate(v2004) {
    calls++;
    if (!initialized) { lastError = v2004 ? (terminated ? '113' : '112') : '301'; return 'false'; }
    initialized = false; terminated = true; lastError = '0';
    history.push({ at: Date.now() - startedAt, element: v2004 ? 'Terminate' : 'LMSFinish', value: '' });
    notify();
    return 'true';
  }
  function commit(v2004) {
    calls++;
    if (!initialized) { lastError = v2004 ? (terminated ? '143' : '142') : '301'; return 'false'; }
    commits++; lastError = '0';
    notify();
    return 'true';
  }
  const errorString = code => ERRORS[String(code)] || '';

  window.API = {
    LMSInitialize: arg => logged('LMSInitialize', '', arg, () => initialize(false)),
    LMSFinish: arg => logged('LMSFinish', '', arg, () => terminate(false)),
    LMSGetValue: el => logged('LMSGetValue', el, '', () => getValue(el, false)),
    LMSSetValue: (el, v) => logged('LMSSetValue', el, v, () => setValue(el, v, false)),
    LMSCommit: arg => logged('LMSCommit', '', arg, () => commit(false)),
    LMSGetLastError: () => loggedQuiet('LMSGetLastError', '', () => lastError),
    LMSGetErrorString: code => loggedQuiet('LMSGetErrorString', code, () => errorString(code)),
    LMSGetDiagnostic: code => loggedQuiet('LMSGetDiagnostic', code, () => errorString(code || lastError))
  };
  window.API_1484_11 = {
    Initialize: arg => logged('Initialize', '', arg, () => initialize(true)),
    Terminate: arg => logged('Terminate', '', arg, () => terminate(true)),
    GetValue: el => logged('GetValue', el, '', () => getValue(el, true)),
    SetValue: (el, v) => logged('SetValue', el, v, () => setValue(el, v, true)),
    Commit: arg => logged('Commit', '', arg, () => commit(true)),
    GetLastError: () => loggedQuiet('GetLastError', '', () => lastError),
    GetErrorString: code => loggedQuiet('GetErrorString', code, () => (ERRORS[code + '_2004'] || errorString(code))),
    GetDiagnostic: code => loggedQuiet('GetDiagnostic', code, () => (ERRORS[(code || lastError) + '_2004'] || errorString(code || lastError)))
  };
  // An error code's name, for the log (SCORM 2004 names where they differ)
  const errorName = (code, v2004) => (v2004 && ERRORS[code + '_2004']) || ERRORS[String(code)] || '';
  function details() {
    return { version, initialized, terminated, startedAt, values: Object.assign({}, values), setByCourse: [...setByCourse], log: log.slice(), logCount, dropped: logCount - log.length };
  }
  Object.defineProperty(window, '__storylineReviewLms', {
    value: {
      subscribe(fn) { listeners.add(fn); try { fn(snapshot()); } catch (e) {} return () => listeners.delete(fn); },
      snapshot,
      reset,
      // For the LMS inspector: everything recorded, and a call when there's more (with the number of calls so far)
      details,
      errorName,
      onLog(fn) { logListeners.add(fn); return () => logListeners.delete(fn); }
    }
  });
  reset();
})();
