import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

const bundle = buildSync({
  stdin: { contents: "export * from './src/app/utils/traineeAttendanceReport'; export * from './src/app/utils/dtrHistory'; export * from './src/app/utils/geo'; export * from './src/app/utils/ojtAttendanceSummary';", resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const { traineeAttendanceReport, withDtrHistory, consolidateTraineeAttendance, sumRenderedHours, calculate4SlotMinutes, calculate4SlotHours, parseTimeToMinutes } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const day = (date, fields) => ({ id: 'rec-' + date, employeeId: 'qa', date, ...fields });
const summary = (timeRecords, monthlyDttrs = []) => consolidateTraineeAttendance({
  timeRecords, monthlyDttrs, employeeIds: ['qa', 'student-1'], includeLocalBackups: false,
});
const sheet = entries => ({ employeeId: 'student-1', year: 2026, month: 2, customEntries: entries });

test('split shifts use actual minutes, excluding lunch, late arrivals and early departures', () => {
  assert.equal(calculate4SlotMinutes('8:07 AM','11:53 AM','1:14 PM','4:55 PM'), 447);
  assert.equal(calculate4SlotHours('08:07','11:53','13:14','16:55'), 7.45);
  assert.equal(calculate4SlotMinutes('07:30','12:50','12:55','18:00'), 480);
  assert.equal(calculate4SlotMinutes('08:00','12:00','13:00','17:00',undefined,undefined,'08:30','16:30'), 420);
});

test('month and cumulative hours round once at the end', () => {
  const records = Array.from({ length: 30 }, (_, i) => day('2026-11-' + String(i+1).padStart(2,'0'), { timeIn:'08:01',timeOut:'17:00' }));
  const result = summary([...records, day('2026-12-01', {timeIn:'13:00',timeOut:'13:01'})]);
  assert.equal(result.monthlySummaries[0].totalHours, 239.5);
  assert.equal(result.cumulativeHours, 239.52);
  assert.equal(sumRenderedHours(result.records.filter(r=>r.monthKey==='2026-11')),239.5);
  assert.equal(result.records.at(-1).totalHours, 7.98);
});

test('two one-minute days on either side of a month boundary add up to two minutes', () => {
  const r = summary(['2026-02-28','2026-03-01'].map(d=>day(d,{timeIn:'08:00',timeOut:'08:01'})));
  assert.deepEqual(r.monthlySummaries.map(m=>m.totalHours),[0.02,0.02]);
  assert.equal(r.cumulativeHours,0.03);
});

test('incomplete shifts cannot claim cached hours or an invented lunch punch', () => {
  const r = summary([
    day('2026-02-01',{amArrival:'08:00',totalHours:8}),
    day('2026-02-02',{amArrival:'08:00',amDeparture:'12:00',pmArrival:'13:00',totalHours:8}),
    day('2026-02-03',{amArrival:'08:00',pmArrival:'13:10',pmDeparture:'16:50',totalHours:8}),
  ]);
  assert.deepEqual(r.records.map(d=>d.renderedMinutes),[220,240,0]);
  assert.equal(r.cumulativeHours,7.67);
});

test('aliases, saved sheets and duplicated punches count once; rejected days stay excluded', () => {
  const first = day('2026-02-01',{timeIn:'08:00',timeOut:'17:00'});
  const r = summary([first,{...first,employeeId:'student-1'},day('2026-02-02',{...first,date:'2026-02-02',approvalStatus:'disapproved'})],
    [sheet({1:{hours:8},2:{hours:8},3:{hours:3.5},4:{tasks:'tasks only'},29:{hours:8}})]);
  assert.equal(r.records.length,2);
  assert.equal(r.cumulativeHours,11.5);
});

test('invalid clock values and reversed pairs cannot add time', () => {
  for (const t of ['23:60','24:00','15:30 PM','09:30:61','00:05 AM']) assert.equal(parseTimeToMinutes(t),null);
  assert.equal(calculate4SlotMinutes('10:00','09:00','15:00','13:00'),0);
  assert.equal(calculate4SlotMinutes('08:00','08:00'),0);
});


test('API records and the DTR agree on missing lunch punches and continuous shifts', async () => {
  const { enrichRecordWithSlots } = await import('../api/time-records.js');
  for (const [slots, expected] of [
    [{}, 8],
    [{ amDeparture: '11:45' }, 3.75],
    [{ pmArrival: '13:15' }, 3.75],
    [{ amDeparture: '11:45', pmArrival: '13:15' }, 7.5],
  ]) {
    const api = enrichRecordWithSlots({
      employee_id: 'qa', date: '2026-03-01', time_in: '08:00:42', time_out: '17:00:00',
      total_hours: 8, notes: '[slots:' + JSON.stringify(slots) + ']',
    });
    assert.equal(api.totalHours, expected);
    assert.equal(summary([api]).cumulativeHours, expected);
  }
});

test('duplicate punches keep the last checkout independent of row order', () => {
  const short = day('2026-06-03',{amArrival:'08:05',amDeparture:'08:05',pmArrival:'13:00',pmDeparture:'13:02'});
  const full = {...short,id:'later',pmDeparture:'17:15'};
  for (const rows of [[short,full],[full,short]]) {
    const result = summary(rows);
    assert.equal(result.records.length,1);
    assert.equal(result.cumulativeHours,4);
  }
});

test('synthetic lunch slots never give an evening punch a full afternoon', () => {
  for (const [end,minutes] of [['20:30',0],['20:36',6]]) {
    const row = day('2026-06-05',{amArrival:'20:30',amDeparture:'12:00',pmArrival:'13:00',pmDeparture:end});
    const open = day(row.date,{amArrival:'20:30',timeIn:'20:30',timeOut:'20:30'});
    for (const rows of [[row],[row,open],[open,row]]) {
      assert.equal(summary(rows).records[0].renderedMinutes,minutes);
    }
    assert.equal(calculate4SlotMinutes('20:30','12:00','13:00',end),minutes);
  }
});

test('monthly copies cannot add a missing punch to a recorded day', () => {
  const row = day('2026-02-01',{pmArrival:'14:00'});
  const copy = sheet({1:{pmArrival:'14:00',pmDeparture:'17:00',hours:3},2:{hours:2}});
  assert.equal(summary([row],[copy]).cumulativeHours,2);
});

test('older history replaces overlapping cache entries and preserves today', () => {
  const recorded = day('2026-02-01',{timeIn:'09:00',timeOut:'12:00'});
  const cached = {...recorded,timeIn:'08:00'};
  const current = day('2026-02-02',{timeIn:'13:00',timeOut:'14:15'});
  const merged = withDtrHistory([cached,current],[recorded]);
  assert.equal(merged.length,2);
  assert.equal(summary(merged).cumulativeHours,4.25);
});

test('trainee badges use individual year totals even when the selected month has no logs', () => {
  const trainees = [
    { id: 'qa', employeeId: 'student-1', userId: 'auth-a', email: 'a@example.test' },
    { id: 'qb', employeeId: 'student-2' },
  ];
  const records = [
    day('2026-02-01', { employeeId: 'auth-a', timeIn: '08:00', timeOut: '17:00' }),
    day('2026-02-01', { employeeId: 'student-1', timeIn: '08:00', timeOut: '17:00' }),
    day('2026-02-01', { employeeId: 'student-2', timeIn: '08:20', timeOut: '17:00' }),
    day('2026-02-02', { employeeId: 'A@EXAMPLE.TEST', timeIn: '08:30', timeOut: '17:00' }),
    day('2026-02-03', { timeIn: '08:00', approvalStatus: 'disapproved' }),
    day('2025-03-05', { timeIn: '08:00', academicYear: '2024-2025' }),
  ];
  const sheets = [
    sheet({ 1: { hours: 8 }, 3: { hours: 8 }, 4: { amArrival: '08:00', amDeparture: '12:00' } }),
    { ...sheet({ 6: { hours: 8 } }), academicYear: '2024-2025', year: 2025 },
  ];
  const report = month => traineeAttendanceReport(trainees, records, sheets, '2025-2026', month);
  const [first, second] = report('2026-03');
  assert.equal(first.monthRecs.length, 0);
  assert.equal(first.selected, undefined);
  assert.deepEqual([first.summary.presentCount, first.summary.lateCount], [2, 1]);
  assert.deepEqual([second.summary.presentCount, second.summary.lateCount], [0, 1]);
  const [feb] = report('2026-02');
  assert.deepEqual([feb.selected.presentCount, feb.selected.lateCount], [2, 1]);
  assert.equal(feb.disapproved.length, 1);
  assert.equal(report('all')[0].monthRecs.length, 3);
});
