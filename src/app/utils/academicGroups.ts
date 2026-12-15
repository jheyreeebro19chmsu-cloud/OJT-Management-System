type Group = { course?: string; section?: string };

export const emptyGroup = { course: '', section: '' };

function clean(value?: string) {
  return value?.trim().replace(/\s+/g, ' ') || '';
}

export function matchesGroup(row: Group, selection: Group) {
  return (!selection.course || clean(row.course).toLowerCase() === selection.course) &&
    (!selection.section || clean(row.section).toLowerCase() === selection.section);
}

export function groupOptions(rows: Group[], field: keyof Group, course = '') {
  const options = new Map<string, string>();
  for (const row of rows) {
    if (course && !matchesGroup(row, { course })) continue;
    const label = clean(row[field]);
    const key = label.toLowerCase();
    if (key && key !== 'n/a' && !options.has(key)) options.set(key, label);
  }
  return Array.from(options).sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }));
}

export function groupLabel(row: Group) {
  return [row.course, row.section].filter(Boolean).join(' / ') || 'Unspecified';
}
