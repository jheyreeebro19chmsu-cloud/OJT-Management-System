import { useState } from 'react';
import { AcademicFilters } from './AcademicFilters';
import { emptyGroup, matchesGroup, groupLabel } from '../utils/academicGroups';
import { requirementPhases } from '../data/requirementPhases';
import type { Compliance } from '../utils/compliance';
import { downloadReport } from '../utils/reportCsv';

const control = 'rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white min-w-0';
const initial = { search: '', year: '', phase: '', requirement: '', issue: '', company: '' };
const label = (item: Compliance['gaps'][number]) =>
  requirementPhases.find(p => p.id === item.phase)?.label + ' • ' + item.title;

export function MissingRequirements({ rows }: { rows: Compliance[] }) {
  const [group, setGroup] = useState(emptyGroup);
  const [filter, setFilter] = useState(initial);
  const [page, setPage] = useState(1);
  function change(next: Partial<typeof initial>) {
    setFilter({ ...filter, ...next });
    setPage(1);
  }
  const students = rows.filter(r => r.gaps.length).map(r => r.emp);
  const years = [...new Set(students.map(e => e.academicYear).filter(Boolean))].sort().reverse();
  const companies = [...new Set(students.map(e => e.companyName?.trim() || 'Unassigned'))].sort();
  const options = [...new Set(rows.flatMap(r => r.gaps.filter(g => !filter.phase || g.phase === filter.phase).map(label)))].sort();
  const tokens = filter.search.toLowerCase().trim().split(/\s+/);
  const results = rows.flatMap(({ emp, gaps }) => {
    if (!gaps.length || !matchesGroup(emp, group) ||
        (filter.year && emp.academicYear !== filter.year) ||
        (filter.company && (emp.companyName?.trim() || 'Unassigned') !== filter.company)) return [];
    const text = [emp.name, emp.employeeId, emp.email, emp.department, emp.course, emp.section, emp.companyName].join(' ').toLowerCase();
    if (!tokens.every(t => text.includes(t))) return [];
    const matches = gaps.filter(g => (!filter.phase || g.phase === filter.phase) &&
      (!filter.requirement || label(g) === filter.requirement) && (!filter.issue || filter.issue === g.status));
    return matches.length ? [{ emp, matches }] : [];
  }).sort((a, b) => b.matches.length - a.matches.length || a.emp.name.localeCompare(b.emp.name));
  const pages = Math.max(1, Math.ceil(results.length / 10));
  const current = Math.min(page, pages);
  function exportResults() {
    downloadReport('missing-requirements.csv', [
      ['Student ID', 'Trainee', 'College', 'Course', 'Section', 'Academic year', 'HTE', 'Requirement', 'Issue'],
      ...results.flatMap(({ emp, matches }) => matches.map(g => [emp.employeeId, emp.name, emp.department,
        emp.course, emp.section, emp.academicYear, emp.companyName, label(g), g.status])),
    ]);
  }
  return <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="font-bold text-slate-900">Missing requirements and rejected submissions</h3>
        <p className="text-xs text-slate-500">Includes pending registrations and assigned mandatory documents. Uploads awaiting review are excluded.</p>
      </div>
      <button disabled={!results.length} onClick={exportResults} className="rounded-xl bg-blue-700 text-white text-xs font-bold px-4 py-2 disabled:opacity-50">Export CSV</button>
    </div>
    <AcademicFilters rows={students} value={group} onChange={value => { setGroup(value); setPage(1); }} />
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      <input className={control} aria-label="Search trainees" placeholder="Name, student ID, email or HTE" value={filter.search} onChange={e => change({ search: e.target.value })} />
      <select className={control} aria-label="Academic year" value={filter.year} onChange={e => change({ year: e.target.value })}>
        <option value="">All academic years</option>{years.map(y => <option key={y}>{y}</option>)}
      </select>
      <select className={control} aria-label="HTE" value={filter.company} onChange={e => change({ company: e.target.value })}>
        <option value="">All HTEs</option>{companies.map(c => <option key={c}>{c}</option>)}
      </select>
      <select className={control} aria-label="Phase" value={filter.phase} onChange={e => change({ phase: e.target.value, requirement: '' })}>
        <option value="">All phases</option>{requirementPhases.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
      <select className={control} aria-label="Requirement" value={filter.requirement} onChange={e => change({ requirement: e.target.value })}>
        <option value="">All requirements</option>{options.map(o => <option key={o}>{o}</option>)}
      </select>
      <select className={control} aria-label="Issue" value={filter.issue} onChange={e => change({ issue: e.target.value })}>
        <option value="">Missing or rejected</option><option value="missing">Missing only</option><option value="rejected">Rejected only</option>
      </select>
    </div>
    <div className="flex justify-between text-sm font-semibold">
      <span aria-live="polite">{results.length} trainees · {results.reduce((n, r) => n + r.matches.length, 0)} outstanding items</span>
      <button className="text-blue-700" onClick={() => { change(initial); setGroup(emptyGroup); }}>Reset all</button>
    </div>
    {!results.length && <p className="text-sm text-slate-500">No outstanding items match these filters.</p>}
    {results.slice((current - 1) * 10, current * 10).map(({ emp, matches }) =>
      <article key={emp.id} className="grid gap-3 border-t pt-4 md:grid-cols-[30%_1fr]">
        <div className="text-xs text-slate-600 space-y-1 break-words">
          <h4 className="font-bold text-sm text-slate-900">{emp.name} · {emp.employeeId}</h4>
          <p>{emp.department} · {groupLabel(emp)}</p><p>{emp.academicYear} · {emp.companyName || 'Unassigned HTE'}</p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {matches.map(g => <span key={g.id} className={g.status === 'missing' ? 'text-rose-800 bg-rose-50 rounded-lg p-2 text-xs' : 'text-amber-900 bg-amber-50 rounded-lg p-2 text-xs'}>
            <strong>{g.status === 'missing' ? 'Missing' : 'Rejected'}</strong> · {label(g)}
          </span>)}
        </div>
      </article>)}
    {pages > 1 && <div className="flex justify-end gap-4 text-sm">
      <button disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button>
      {current} / {pages}
      <button disabled={current === pages} onClick={() => setPage(current + 1)}>Next</button>
    </div>}
  </section>;
}
