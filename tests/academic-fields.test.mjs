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

const { AcademicFields } = loadComponent('src/app/components/AcademicFields.tsx');
const { AcademicFilters } = loadComponent('src/app/components/AcademicFilters.tsx');
const college = 'College of Computer Studies';
const course = 'Bachelor of Science in Information Systems';
const value = { department: college, course, section: 'Block 12' };

test('registration shows exactly three required fields and permits a typed section', () => {
  const html = render(h(AcademicFields, { value, onChange() {} }));
  assert.equal(html.match(/required=""/g).length, 3);
  assert.equal(html.match(/<select/g).length, 2);
  assert.match(html, /<input[^>]*value="Block 12"/);
  assert.match(html, /Bachelor of Science in Information Technology/);
  assert.doesNotMatch(html, /Campus|Bachelor of Science in Civil Engineering/);
});

test('filter dropdowns only offer courses and sections matching the parent selection', () => {
  const rows = [value, { ...value, department: 'Other College', course: 'Unrelated', section: 'Unrelated section' }];
  const html = render(h(AcademicFilters, { rows, value: { department: college.toLowerCase(), course: course.toLowerCase(), section: '' }, onChange() {} }));
  assert.equal(html.match(/<select/g).length, 3);
  assert.match(html, /Other College/);
  assert.match(html, /Block 12/);
  assert.doesNotMatch(html, /Unrelated|Campus/);
});
