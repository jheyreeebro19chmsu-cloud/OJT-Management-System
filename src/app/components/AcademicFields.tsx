import { departmentOptions, coursesForCollege } from '../data/academicOptions';
import { changeGroup, type AcademicSelection } from '../utils/academicGroups';

const control = 'mt-1 block w-full min-w-0 truncate rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm font-normal text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:text-gray-500';
const label = 'block min-w-0 text-xs font-semibold text-gray-600';

export function CourseField({ department, course, onChange }: {
  department: string;
  course: string;
  onChange: (value: string) => void;
}) {
  const courses = coursesForCollege(department);
  return (
    <label className={label}>
      Course *
      <select className={control} required disabled={!department} value={course}
        onChange={(event) => onChange(event.target.value)}>
        <option value="">{department ? 'Select course' : 'Select a college first'}</option>
        {course && !courses.includes(course) && <option value={course}>{course}</option>}
        {courses.map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
    </label>
  );
}

export function AcademicFields({ value, onChange }: {
  value: AcademicSelection;
  onChange: (selection: AcademicSelection) => void;
}) {
  const { department, course, section } = value;
  const update = (field: keyof AcademicSelection, next: string) =>
    onChange(changeGroup({ department, course, section }, field, next));

  return (
    <>
      <label className={label}>
        College *
        <select className={control} required value={department}
          onChange={(event) => update('department', event.target.value)}>
          <option value="">Select college</option>
          {departmentOptions.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <CourseField department={department} course={course} onChange={(next) => update('course', next)} />
      <label className={label}>
        Section *
        <input className={control} required disabled={!course} maxLength={50}
          placeholder={course ? 'Enter your section, e.g. 4A' : 'Select a course first'}
          value={section} onChange={(event) => update('section', event.target.value)} />
      </label>
    </>
  );
}
