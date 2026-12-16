import assert from 'node:assert/strict';
import test from 'node:test';
import { canFilterAcademics, changeGroup, emptyGroup, groupOptions, matchesGroup } from '../src/app/utils/academicGroups.ts';

const rows = [
  { course: ' BS IT ', section: ' 4A ' },
  { course: 'bs  it', section: '4a' },
  { course: 'BSIS', section: '4A' },
  { course: 'BSIS', section: '4B' },
  { course: 'BSIT' },
  {},
];

test('course and section options come from normalized saved entries', () => {
  assert.equal(groupOptions(rows, 'course').length, 3);
  assert.deepEqual(groupOptions(rows, 'section', { course: 'bs it' }), [['4a', '4A']]);
  assert.deepEqual(groupOptions(rows, 'section', { course: 'bsis' }), [['4a', '4A'], ['4b', '4B']]);
});

test('independent and combined filters preserve unclassified trainees on reset', () => {
  const count = (group) => rows.filter(row => matchesGroup(row, group)).length;
  assert.equal(count({ section: '4a' }), 3);
  assert.equal(count({ course: 'bsit' }), 1);
  assert.equal(count({ course: 'bs it', section: '4a' }), 2);
  assert.equal(count({ course: 'bs it', section: '4b' }), 0);
  assert.equal(count(emptyGroup), rows.length);
});

test('existing letters and typed section names are filterable together', () => {
  const trainees = ['A', 'B', 'C', '4D', 'Block 12', ' block  12 '].map(section => ({ course: 'BSIS', section }));
  const options = groupOptions(trainees, 'section', { course: 'bsis' });
  assert.equal(options.length, 5);
  assert.ok(options.some(([key, label]) => key === 'block 12' && label === 'Block 12'));
  assert.equal(trainees.filter(row => matchesGroup(row, { section: 'block 12' })).length, 2);
});

import { coursesForCollege, departmentOptions, traineeAcademicError } from '../src/app/data/academicOptions.ts';

test('all colleges have distinct course lists that combine their programs across campuses', () => {
  for (const college of departmentOptions) {
    const courses = coursesForCollege(college);
    assert.ok(courses.length > 0, college);
    assert.equal(new Set(courses).size, courses.length);
  }
  const engineering = coursesForCollege('College of Engineering');
  assert.ok(engineering.includes('Bachelor of Science in Civil Engineering'));
  assert.ok(engineering.includes('Bachelor of Science in Computer Engineering'));
  assert.ok(!engineering.includes('Bachelor of Science in Information Systems'));
  assert.deepEqual(coursesForCollege(''), []);
});

test('registration requires college, a matching course and a typed section without campus', () => {
  const valid = { department: 'College of Computer Studies', course: 'Bachelor of Science in Information Systems', section: 'Block 12' };
  assert.equal(traineeAcademicError(valid), undefined);
  for (const field of Object.keys(valid)) assert.ok(traineeAcademicError({ ...valid, [field]: ' ' }));
  assert.ok(traineeAcademicError({ ...valid, department: 'College of Engineering' }));
  assert.ok(traineeAcademicError({ ...valid, section: 'a'.repeat(51) }));
});

test('changing college clears both dependent fields and changing course clears only section', () => {
  const current = { department: 'ccs', course: 'bsis', section: 'block 12' };
  assert.deepEqual(changeGroup(current, 'department', 'engineering'), { ...emptyGroup, department: 'engineering' });
  assert.deepEqual(changeGroup(current, 'course', 'bsit'), { ...current, course: 'bsit', section: '' });
  assert.deepEqual(changeGroup(current, 'section', '4a'), { ...current, section: '4a' });
});

test('college scopes both courses and sections even when titles overlap', () => {
  const students = [
    { department: ' College  One ', course: 'Program', section: 'A' },
    { department: 'college one', course: 'Other', section: 'B' },
    { department: 'College Two', course: 'Program', section: 'C' },
    {},
  ];
  const selection = { department: 'college one', course: 'program', section: 'a' };
  assert.equal(groupOptions(students, 'department', selection).length, 2);
  assert.equal(groupOptions(students, 'course', selection).length, 2);
  assert.deepEqual(groupOptions(students, 'section', selection), [['a', 'A']]);
  assert.deepEqual(students.filter(row => matchesGroup(row, selection)), [students[0]]);
  assert.equal(students.filter(row => matchesGroup(row, emptyGroup)).length, 4);
});

test('only instructor sessions can filter academic groups', () => {
  assert.ok(canFilterAcademics('instructor'));
  assert.ok(canFilterAcademics('admin', 'OJT Instructor'));
  assert.ok(canFilterAcademics('admin', 'Faculty'));
  assert.equal(canFilterAcademics('admin', 'Administrator'), false);
  for (const role of ['employee', 'trainee', 'hte', 'host', undefined]) {
    assert.equal(canFilterAcademics(role, 'OJT Instructor'), false);
  }
});
