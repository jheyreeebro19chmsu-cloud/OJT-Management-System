import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { createElement as h } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';

const require = createRequire(import.meta.url);
function loadComponent(entry, load = require) {
  const result = buildSync({
    entryPoints: [entry], platform: 'node', format: 'cjs', jsx: 'automatic',
    packages: 'external', bundle: true, write: false,
  });
  const mod = { exports: {} };
  new Function('module', 'require', result.outputFiles[0].text)(mod, load);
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

test('legacy extras cannot expand Pre and later phases keep their own documents', () => {
  const docs = [{ title: 'Legacy file' }, { phase: 'during', title: 'Weekly report' }, { phase: 'post', title: 'Final reflection' }];
  const panels = groups(JSON.parse(JSON.stringify(docs)));
  assert.doesNotMatch(panels.join(''), /Legacy file/);
  assert.equal((panels[0].match(/<p>/g) || []).length, 10);
  assert.match(panels[1], /Weekly report/);
  assert.match(panels[2], /Final reflection/);
});

test('new documents can choose a phase while standard templates stay locked to pre', () => {
  const select = standard => render(h(RequirementPhaseSelect, { value: 'post', standard, onChange() {} }));
  assert.equal(select(false).match(/<option/g).length, 2);
  assert.doesNotMatch(select(false), /value="pre"/);
  assert.match(select(false), /value="during"/);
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

test('shared requirement groups only show add buttons when explicitly enabled', () => {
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

test('trainee checklist shows only the ten standard upload slots and their templates', () => {
  const { StaticRouter } = require('react-router-dom');
  const result = buildSync({
    entryPoints: ['src/app/pages/Documents.tsx'], platform: 'node', format: 'cjs',
    jsx: 'automatic', packages: 'external', bundle: true, write: false,
    external: ['*/store/AppContext', '../services/*', '*/utils/attachmentHelper'],
  });
  const employee = {
    id: 'qa', role: 'employee', approvalStatus: 'pending',
    submittedDocuments: { oldKey: { name: 'hidden-extra.pdf', title: 'Legacy extra upload' } },
  };
  const ctx = {
    currentUser: employee, getCurrentEmployee: () => employee, settings: {},
    getEmployeeRequiredDocuments: () => [
      { id: 'extra1', title: 'Extra assigned document', employeeId: 'qa', required: true },
      { id: 'extra2', title: 'Extra post document', employeeId: 'qa', phase: 'post' },
      { id: 'template', title: 'Template', targetRequirementKey: standard[0].key,
        fileName: 'agreement-template.pdf', fileUrl: '/example.pdf' },
    ],
  };
  const mod = { exports: {} };
  new Function('module', 'require', result.outputFiles[0].text)(mod, id => {
    if (id.endsWith('/store/AppContext')) return { useApp: () => ctx };
    if (id.includes('/services/') || id.endsWith('/attachmentHelper')) return {};
    return require(id);
  });
  const html = render(h(StaticRouter, { location: '/trainee/documents' }, h(mod.exports.Documents)));
  assert.equal((html.match(/for="attach-doc-btn-/g) || []).length, 10);
  assert.match(html, /agreement-template.pdf/);
  assert.doesNotMatch(html, /Extra assigned document|Extra post document|Legacy extra upload|hidden-extra.pdf|Additional documents|Add Document/i);
  assert.ok(employee.submittedDocuments.oldKey);
});

test('instructor compliance shows each phase and switches the selected trainee’s documents', () => {
  let active;
  const { CompliancePhases } = loadComponent('src/app/components/RequirementGroups.tsx', id => {
    if (id !== 'react') return require(id);
    return { ...require(id), useState: initial => [active ?? initial, value => { active = value; }] };
  });
  const props = {
    standardCount: standard.length, standard: h('p', null, 'Standard checklist'),
    additional: [
      { title: 'evaluationForm.pdf' },
      { title: 'evaluationReport.pdf', phase: 'pre' },
      { title: 'dutiesAndResponsibilities.pdf' },
      { phase: 'during', title: 'Weekly log' },
      { phase: 'post', title: 'Final certificate' },
    ],
    renderAdditional: docs => docs.map(doc => h('p', { key: doc.title }, doc.title)),
  };
  const tree = () => CompliancePhases(props);
  const buttons = tree().props.children[0].props.children;
  const html = render(tree());
  assert.match(html, /Pre-Requirements.*>10<.*During Requirements.*>1<.*Post-Requirements.*>1</);
  for (const [i, title] of ['Standard checklist', 'Weekly log', 'Final certificate'].entries()) {
    if (i) buttons[i].props.onClick();
    const output = render(tree());
    assert.ok(output.includes(title));
    assert.doesNotMatch(output, /evaluationForm|evaluationReport|dutiesAndResponsibilities/);
    assert.equal((output.match(/<p>/g) || []).length, 1);
  }
  props.additional = [];
  assert.match(render(tree()), /No requirements assigned for this phase/);
});
