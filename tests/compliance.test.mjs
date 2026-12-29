import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { createElement as h } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';

const require = createRequire(import.meta.url);
function loadComponent(entry) {
  const result = buildSync({
    entryPoints: [entry], platform: 'node', format: 'cjs', jsx: 'automatic',
    packages: 'external', bundle: true, write: false,
  });
  const mod = { exports: {} };
  new Function('module', 'require', result.outputFiles[0].text)(mod, require);
  return mod.exports;
}

const { complianceFor } = loadComponent('src/app/utils/compliance.ts');
const { MissingRequirements } = loadComponent('src/app/components/MissingRequirements.tsx');
const { reportCsv } = loadComponent('src/app/utils/reportCsv.ts');
const { REQUIRED_TRAINEE_DOCUMENTS } = loadComponent('src/app/data/documentRequirements.ts');
const emp = { id: 'a1', employeeId: 'T1', name: 'Test Student', section: '4X', approvalStatus: 'pending' };
const file = { fileUrl: '/private/test', status: 'passed' };
const complete = Object.fromEntries(REQUIRED_TRAINEE_DOCUMENTS.map(r => [r.key, file]));
const resolve = () => ({ hasFile: false, isPassed: false });

test('partial uploads stay incomplete despite outdated passed flags, with legacy keys supported', () => {
  const row = complianceFor({ ...emp, documentsPassed: true, documentsStatus: 'passed',
    submittedDocuments: { agreement: { ...file, status: 'submitted' }, moa: { status: 'passed' } },
  }, [], resolve);
  assert.equal(row.state, 'incomplete');
  assert.equal(row.gaps.length, 9);
  assert.equal(row.uploadedCount, 1);
  assert.equal(row.passedCount, 0);
  const html = render(h(MissingRequirements, { rows: [row] }));
  assert.match(html, /Test Student/);
  assert.match(html, /4X/);
  assert.match(html, /Memorandum of Agreement/i);
  assert.doesNotMatch(html, /Internship Agreement/);
});

test('complete, pending review and rejected uploads are distinct', () => {
  const check = status => complianceFor({ ...emp, submittedDocuments: {
    ...complete, moa: { files: [file], status },
  } }, [], resolve);
  assert.equal(check('passed').state, 'compliant');
  assert.equal(check('submitted').state, 'pending');
  assert.equal(check('pending').gaps.length, 0);
  assert.equal(check('rejected').gaps[0].status, 'rejected');
  assert.equal(complianceFor(emp, [], resolve).gaps.length, 10);
});

test('only assigned mandatory additions count, including during and post phases', () => {
  const extra = { id: 'custom', employeeId: 'all', assignedEmployeeIds: ['a1'], title: 'Field Log', phase: 'during', required: true };
  const row = complianceFor({ ...emp, submittedDocuments: complete }, [
    extra, { ...extra, id: 'optional', required: false }, { ...extra, id: 'other', assignedEmployeeIds: ['a2'] },
    { ...extra, id: 'final', title: 'Final Log', phase: 'post' },
  ], resolve);
  assert.deepEqual(row.gaps.map(g => g.phase), ['during', 'post']);
  assert.equal(row.items.length, 12);
});

test('report CSV preserves multiline text and quotes and escapes formulas', () => {
  assert.equal(reportCsv([['A, "B"', 'x\ny', '=1+1', null]]), '"A, ""B""","x\ny","\'=1+1",""');
});

test('disapproved days only appear in detail and CSV, and missing status means pending', () => {
  const { attendanceRows } = loadComponent('src/app/utils/reportRecords.ts');
  const records = [{ approvalStatus: 'approved' }, {}, { approvalStatus: 'disapproved' }];
  assert.deepEqual(attendanceRows(records, 'all').countedRecords, records.slice(0, 2));
  assert.deepEqual(attendanceRows(records, 'pending').displayedDetailedRecords, [records[1]]);
  assert.deepEqual(attendanceRows(records, 'disapproved').displayedDetailedRecords, [records[2]]);
  assert.deepEqual(attendanceRows(records, 'approved').displayedDetailedRecords, [records[0]]);
});

test('pre-requirements stay at ten for every trainee despite legacy uploads and assignments', () => {
  const names = ['evaluationForm', 'evaluationReport', 'dutiesAndResponsibilities'];
  const uploads = Object.fromEntries(names.map(id => [id, { ...file, name: id + '.pdf' }]));
  for (const id of ['a1', 'a2']) {
    const additional = names.map((key, index) => ({
      id: key, title: key + '.pdf', employeeId: id, required: true, phase: index ? 'pre' : undefined,
    }));
    const student = { ...emp, id, submittedDocuments: { ...complete, ...uploads } };
    const result = complianceFor(student, additional, resolve);
    assert.equal(result.items.length, 10);
    assert.equal(result.uploadedCount, 10);
    assert.equal(result.passedCount, 10);
    assert.equal(result.gaps.length, 0);
    assert.ok(names.every(key => student.submittedDocuments[key]));
  }
});
