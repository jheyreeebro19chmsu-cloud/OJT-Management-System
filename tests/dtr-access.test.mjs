import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceAccess, inScope, scopedDtr } from '../utils/dtrAccess.js';
import handler from '../api/time-records.js';

test('attendance rejects missing credentials before reading or writing', async () => {
  assert.equal(await attendanceAccess({ headers: {} }), null);
  for (const method of ['GET', 'POST', 'PUT']) {
    const res = { setHeader() {}, end() {} };
    await handler({ method, headers: {} }, res);
    assert.equal(res.statusCode, 401);
  }
});

test('private DTR snapshots filter both record types and reject conflicting identifiers', () => {
  const access = { readable: new Set(['own', 'student-code']), writable: new Set() };
  const own = { employeeId: 'own' }, legacy = { employee_id: 'student-code' };
  const rows = [own, legacy, { employeeId: 'other' }, {}, { employeeId: 'own', employee_id: 'other' }];
  assert.deepEqual(scopedDtr({ timeRecords: rows, monthlyDttrs: rows }, access), {
    timeRecords: [own, legacy], monthlyDttrs: [own, legacy],
  });
  assert.equal(inScope(own, access.writable), false);
  assert.equal(inScope(own, new Set(['own'])), true);
});
