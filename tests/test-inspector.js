// The LMS inspector's reading of the test LMS data (package/inspector.js), in Node: no browser.
const { reporter } = require('./lib/browser');
const ins = require('../package/inspector');
const { check, finish } = reporter();

// SCORM 1.2 interactions, with a gap in the numbering and two correct responses
const v12 = {
  'cmi.core.lesson_status': 'passed', 'cmi.core.score.raw': '90', 'cmi.core.student_id': 'reviewer', 'cmi.suspend_data': 'abc',
  'cmi.interactions.0.id': 'Q1', 'cmi.interactions.0.type': 'choice', 'cmi.interactions.0.student_response': 'a', 'cmi.interactions.0.result': 'correct',
  'cmi.interactions.0.correct_responses.1.pattern': 'b', 'cmi.interactions.0.correct_responses.0.pattern': 'a',
  'cmi.interactions.2.id': 'Q3', 'cmi.interactions.2.result': 'wrong', 'cmi.interactions.2.objectives.0.id': 'obj1',
  'cmi.interactions.10.id': 'Q11',
  'cmi.objectives.0.id': 'obj1', 'cmi.objectives.0.status': 'passed', 'cmi.objectives.0.score.raw': '80', 'cmi.objectives.0.score.max': '100',
  'cmi.something_else': 'x'
};
const list = ins.interactions(v12);
check('interactions: one row each, in order (10 after 2)', list.map(r => r.id).join(',') === 'Q1,Q3,Q11', list.map(r => r.id).join(','));
check('… learner response and correct responses in their order', list[0].response === 'a' && list[0].correct.join('|') === 'a|b');
check('… result and the objectives it counts toward', list[1].result === 'wrong' && list[1].objectives[0] === 'obj1');
const obj = ins.objectives(v12);
check('objectives (1.2): status and score', obj.length === 1 && obj[0].status === 'passed' && obj[0].raw === '80' && obj[0].max === '100');

// SCORM 2004 names
const v2004 = {
  'cmi.interactions.0.id': 'Q1', 'cmi.interactions.0.learner_response': 'x', 'cmi.interactions.0.timestamp': '2027-01-01T10:00:00', 'cmi.interactions.0.description': 'Pick one',
  'cmi.objectives.0.id': 'o', 'cmi.objectives.0.success_status': 'failed', 'cmi.objectives.0.completion_status': 'completed', 'cmi.objectives.0.score.scaled': '0.4'
};
const i2 = ins.interactions(v2004)[0], o2 = ins.objectives(v2004)[0];
check('interactions (2004): learner_response, timestamp, description', i2.response === 'x' && i2.time === '2027-01-01T10:00:00' && i2.description === 'Pick one');
check('objectives (2004): success and completion status, scaled score', o2.status === 'failed' && o2.completion === 'completed' && o2.scaled === '0.4');

// Groups, and which values the course set
const groups = ins.groupValues(v12, ['cmi.core.lesson_status', 'cmi.suspend_data']);
const names = groups.map(g => g.name);
check('values grouped', names[0] === 'Status and score' && names.includes('Interactions') && names.includes('Objectives') && names.includes('Learner') && names[names.length - 1] === 'Other', names.join(', '));
const status = groups[0].rows.find(r => r.key === 'cmi.core.lesson_status'), raw = groups[0].rows.find(r => r.key === 'cmi.core.score.raw');
check('… set by the course or not', status.set === true && raw.set === false);
const inter = groups.find(g => g.name === 'Interactions').rows.map(r => r.key);
check('… in natural order', inter.indexOf('cmi.interactions.10.id') > inter.indexOf('cmi.interactions.2.id'));

// Suspend data
const s1 = ins.suspendInfo('x'.repeat(5000), '1.2'), s2 = ins.suspendInfo('{"a":1}', '2004');
check('suspend data over the SCORM 1.2 limit', s1.length === 5000 && s1.limit === 4096 && s1.over === true);
check('suspend data that’s JSON is formatted (2004 limit)', s2.limit === 64000 && !s2.over && s2.json === '{\n  "a": 1\n}');
check('suspend data that isn’t JSON', ins.suspendInfo('g1abc', '1.2').json === null);

// CSV and tab-separated text
const csv = ins.csv([['a', 'b,c', 'say "hi"', 'two\nlines']]);
check('CSV quotes commas, quotes and line breaks', csv === 'a,"b,c","say ""hi""","two\nlines"\r\n', JSON.stringify(csv));
check('tab-separated text keeps each row on one line', ins.tsv([['a\tb', 'c\nd']]) === 'a b\tc d\n');

// The log and the JSON export
const log = [{ n: 1, at: 1500, fn: 'LMSGetValue', element: 'cmi.core.lesson_status', value: '', result: '', error: '301' },
  { n: 2, at: 2000, fn: 'LMSSetValue', element: 'cmi.core.lesson_status', value: 'passed', result: 'true', error: '0' }];
const errorName = c => ({ '301': 'Not initialized' })[c] || '';
const rows = ins.logRows(log, errorName, '1.2');
check('log rows: seconds, error and its name', rows[0][1] === '1.5' && rows[0][6] === '301' && rows[0][7] === 'Not initialized' && rows[1][7] === '');
const out = ins.exportData({ version: '1.2', initialized: true, terminated: false, startedAt: 0, values: v12, setByCourse: ['cmi.core.lesson_status'], log, dropped: 0 }, { title: 'T', fileName: 't.zip' }, errorName);
check('JSON export: values, interactions, objectives, log with error names, suspend data', out.values === v12 && out.interactions.length === 3 && out.objectives.length === 1 &&
  out.log[0].errorName === 'Not initialized' && out.suspendData.text === 'abc' && out.course.title === 'T' && !('json' in JSON.parse(JSON.stringify(out.suspendData))));
finish();
