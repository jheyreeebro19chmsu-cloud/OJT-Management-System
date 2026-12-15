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

const { RequirementGroups, RequirementPhaseSelect } = loadComponent('src/app/components/RequirementGroups.tsx');
const { REQUIRED_TRAINEE_DOCUMENTS: standard } = loadComponent('src/app/data/documentRequirements.ts');

function groups(additional) {
  const html = render(h(RequirementGroups, {
    standardCount: standard.length,
    standard: standard.map(doc => h('p', { key: doc.key }, doc.title)),
    additional,
    renderAdditional: docs => docs.map(doc => h('p', { key: doc.title }, doc.title)),
  }));
  return html.split('<details').slice(1);
}

test('all three categories remain visible with ten standard pre-requirements', () => {
  const panels = groups([]);
  assert.equal(panels.length, 3);
  assert.match(panels[0], /Pre-Requirements/);
  assert.equal((panels[0].match(/<p>/g) || []).length, 10);
  assert.match(panels[1], /During Requirements.*No requirements added yet/);
  assert.match(panels[2], /Post-Requirements.*No requirements added yet/);
});

test('saved and legacy documents appear only in their own category', () => {
  const docs = [{ title: 'Legacy file' }, { phase: 'during', title: 'Weekly report' }, { phase: 'post', title: 'Final reflection' }];
  const panels = groups(JSON.parse(JSON.stringify(docs)));
  docs.forEach((doc, i) => assert.deepEqual(panels.map(panel => panel.includes(doc.title)), [0, 1, 2].map(j => i === j)));
});

test('new documents can choose a phase while standard templates stay locked to pre', () => {
  const select = standard => render(h(RequirementPhaseSelect, { value: 'post', standard, onChange() {} }));
  assert.equal(select(false).match(/<option/g).length, 3);
  assert.match(select(false), /value="post" selected/);
  assert.match(select(true), /disabled.*value="pre" selected/);
});

test('matching titles in different phases remain separate', () => {
  const { sameRequirementTitle } = loadComponent('src/app/data/requirementPhases.ts');
  const { isStandardRequirementItem } = loadComponent('src/app/data/documentRequirements.ts');
  const report = { title: 'Report', phase: 'during' };
  assert.equal(sameRequirementTitle(report, { title: ' report ', phase: 'during' }), true);
  assert.equal(sameRequirementTitle(report, { title: 'Report', phase: 'post' }), false);
  assert.equal(isStandardRequirementItem({ title: standard[0].title, phase: 'post' }), false);
  assert.equal(isStandardRequirementItem({ title: 'Template', targetRequirementKey: standard[0].key }), true);
});

test('trainees can add documents from all three panels, including empty ones', () => {
  const added = [];
  const props = { standardCount: 10, additional: [], standard: null, renderAdditional: () => null };
  const html = render(h(RequirementGroups, { ...props, onAdd: phase => added.push(phase) }));
  for (const label of ['Pre-Requirements', 'During Requirements', 'Post-Requirements']) {
    assert.ok(html.includes('aria-label="Add document to ' + label + '"'));
  }
  assert.doesNotMatch(render(h(RequirementGroups, props)), /Add document to/);
  const tree = RequirementGroups({ ...props, onAdd: phase => added.push(phase) });
  function pressButtons(node) {
    if (Array.isArray(node)) return node.forEach(pressButtons);
    if (node?.type === 'button') node.props.onClick();
    if (node?.props) pressButtons(node.props.children);
  }
  pressButtons(tree);
  assert.deepEqual(added, ['pre', 'during', 'post']);
});
