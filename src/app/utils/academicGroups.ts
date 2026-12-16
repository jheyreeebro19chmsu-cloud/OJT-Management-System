export type AcademicGroup = { department?: string; course?: string; section?: string };
export const emptyGroup = { department: '', course: '', section: '' };
export type AcademicSelection = typeof emptyGroup;

function clean(value?: string) {
  return value?.trim().replace(/\s+/g, ' ') || '';
}

// Instructor sign-in uses the admin session role in this app.
export function canFilterAcademics(role?: string, position?: string, employeeRole?: string) {
  if (role === 'instructor') return true;
  return role === 'admin' && (employeeRole === 'instructor' || /\b(instructor|faculty)\b/i.test(position ?? ''));
}

export function matchesGroup(row: AcademicGroup, selection: AcademicGroup) {
  return (!selection.department || clean(row.department).toLowerCase() === selection.department) &&
    (!selection.course || clean(row.course).toLowerCase() === selection.course) &&
    (!selection.section || clean(row.section).toLowerCase() === selection.section);
}

export function groupOptions(rows: AcademicGroup[], field: keyof AcademicGroup, selection: AcademicGroup = {}) {
  const options = new Map<string, string>();
  const parents = {
    department: field === 'department' ? undefined : selection.department,
    course: field === 'section' ? selection.course : undefined,
  };
  for (const row of rows) {
    if (!matchesGroup(row, parents)) continue;
    const label = clean(row[field]);
    const key = label.toLowerCase();
    if (key && key !== 'n/a' && !options.has(key)) options.set(key, label);
  }
  return Array.from(options).sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }));
}

export function changeGroup(current: AcademicSelection, field: keyof AcademicGroup, value: string): AcademicSelection {
  if (field === 'department') return { ...emptyGroup, department: value };
  if (field === 'course') return { ...current, course: value, section: '' };
  return { ...current, section: value };
}

export function groupLabel(row: AcademicGroup) {
  return [row.course, row.section].filter(Boolean).join(' / ') || 'Unspecified';
}
