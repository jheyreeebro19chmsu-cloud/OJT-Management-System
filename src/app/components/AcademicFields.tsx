import { useId } from 'react';

const inputClass = 'block w-full mt-1 px-3 py-2.5 border border-gray-200 rounded-xl text-sm font-normal focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50';

interface AcademicFieldsProps {
  course: string;
  section: string;
  suggestions: readonly string[];
  onChange: (field: 'course' | 'section', value: string) => void;
  required?: boolean;
}

export function CourseField({ course, suggestions, onChange, required }: Omit<AcademicFieldsProps, "section" | "onChange"> & { onChange: (value: string) => void }) {
  const listId = useId();
  return (
      <label className="block text-xs font-semibold text-gray-600">
        Course{required && ' *'}
        <input className={inputClass} list={listId} required={required} maxLength={250}
          placeholder="Type or select a course" value={course}
          onChange={(event) => onChange(event.target.value)} />
        <datalist id={listId}>
          {suggestions.map((name) => <option key={name} value={name} />)}
        </datalist>
      </label>
  );
}

export function AcademicFields({ section, onChange, ...props }: AcademicFieldsProps) {
  return (
    <>
      <CourseField {...props} onChange={(value) => onChange("course", value)} />
      <label className="block text-xs font-semibold text-gray-600">
        Section{props.required && ' *'}
        <input className={inputClass} required={props.required} maxLength={50}
          placeholder="e.g. 4A" value={section}
          onChange={(event) => onChange('section', event.target.value)} />
      </label>
    </>
  );
}
