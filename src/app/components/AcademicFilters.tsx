import { changeGroup, emptyGroup, groupOptions, type AcademicGroup, type AcademicSelection } from '../utils/academicGroups';

const filters = [
  ['department', 'College', 'All colleges'],
  ['course', 'Course', 'All courses'],
  ['section', 'Section', 'All sections'],
] as const;

export function AcademicFilters({ rows, value, onChange }: {
  rows: AcademicGroup[];
  value: AcademicSelection;
  onChange: (next: AcademicSelection) => void;
}) {
  return (
    <div role="group" aria-label="Academic filters" className="w-full min-w-0 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,0.65fr)_auto] sm:items-end">
      {filters.map(([field, label, placeholder]) => (
        <label key={field} className="min-w-0 text-xs font-semibold text-slate-600">
          {label}
          <select
            className="mt-1 block w-full truncate rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-800 focus:ring-2 focus:ring-blue-500"
            value={value[field]}
            onChange={(event) => onChange(changeGroup(value, field, event.target.value))}
          >
            <option value="">{placeholder}</option>
            {groupOptions(rows, field, value).map(([key, name]) => (
              <option key={key} value={key}>{name}</option>
            ))}
          </select>
        </label>
      ))}
      <button type="button" className="rounded-lg px-2 py-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:text-slate-400 disabled:hover:bg-transparent"
        disabled={!value.department && !value.course && !value.section} onClick={() => onChange(emptyGroup)}>
        Clear filters
      </button>
    </div>
  );
}
