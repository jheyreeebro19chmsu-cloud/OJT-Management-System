import { emptyGroup, groupOptions } from '../utils/academicGroups';

type Selection = typeof emptyGroup;

export function AcademicFilters({ rows, value, onChange }: {
  rows: Parameters<typeof groupOptions>[0];
  value: Selection;
  onChange: (next: Selection) => void;
}) {
  const style = 'min-w-0 max-w-full sm:max-w-[220px] px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:ring-2 focus:ring-blue-500';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Filter by course" className={style} value={value.course}
        onChange={(e) => onChange({ course: e.target.value, section: '' })}>
        <option value="">All courses</option>
        {groupOptions(rows, 'course').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <select aria-label="Filter by section" className={style} value={value.section}
        onChange={(e) => onChange({ ...value, section: e.target.value })}>
        <option value="">All sections</option>
        {groupOptions(rows, 'section', value.course).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      {(value.course || value.section) && (
        <button type="button" className="text-xs font-semibold text-blue-700" onClick={() => onChange(emptyGroup)}>
          Clear course and section
        </button>
      )}
    </div>
  );
}
