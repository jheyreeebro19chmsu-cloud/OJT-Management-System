import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyGroup, groupOptions, matchesGroup } from '../src/app/utils/academicGroups.ts';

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
  assert.deepEqual(groupOptions(rows, 'section', 'bs it'), [['4a', '4A']]);
  assert.deepEqual(groupOptions(rows, 'section', 'bsis'), [['4a', '4A'], ['4b', '4B']]);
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
  const options = groupOptions(trainees, 'section', 'bsis');
  assert.equal(options.length, 5);
  assert.ok(options.some(([key, label]) => key === 'block 12' && label === 'Block 12'));
  assert.equal(trainees.filter(row => matchesGroup(row, { section: 'block 12' })).length, 2);
});
