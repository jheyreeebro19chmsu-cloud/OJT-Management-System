import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isTraineeEnrolledAndDeployed } from '../src/app/utils/hteLocation.ts';
import { deploymentPatch, isInstructorSession, traineeRestrictions } from '../src/app/utils/traineeAccess.ts';

for (const role of ['admin', 'instructor']) {
  test(role + ' cannot change trainee attendance, reviews or submissions', () => {
    assert.equal(isInstructorSession(role), true);
    const commands = traineeRestrictions(role);
    for (const key of [
      'addTimeRecord', 'updateTimeRecord', 'approveTimeRecord', 'disapproveTimeRecord',
      'saveMonthlyDttr', 'signMonthlyDttr', 'addEvaluation', 'updateEvaluation',
      'deleteEvaluation', 'addHostFeedback', 'updateHostFeedback', 'deleteHostFeedback',
      'submitAnnouncementResponse', 'deleteAnnouncementSubmission', 'submitRequiredDocument',
      'reviewMonitoringReport', 'acknowledgeMonitoringReport', 'addTraineeSelfMonitoringReport',
      'updateTraineeSelfMonitoringReport', 'reviewTraineeSelfMonitoringReport',
      'deleteTraineeSelfMonitoringReport',
    ]) {
      assert.throws(() => commands[key](), /read-only/, key);
    }
    assert.equal(commands.getEmployeeRecords, undefined);
    assert.equal(commands.getMonthlyDttr, undefined);
  });
}

test('trainee and workplace commands are preserved', () => {
  for (const role of ['employee', 'hte', 'host']) {
    assert.equal(isInstructorSession(role), false);
    assert.deepEqual(traineeRestrictions(role), {});
  }
});

test('instructor views do not expose direct trainee write paths', () => {
  const page = name => readFileSync(new URL('../src/app/pages/' + name + '.tsx', import.meta.url), 'utf8');
  const roster = page('admin/AdminEmployees');
  assert.doesNotMatch(roster, /registerFace|saveDocumentPassStatus|applyInstantDocApproval|requestEnrollAndDeploy|Delete Trainee/);
  assert.match(roster, /openReview\(found\)/);
  assert.match(roster, /approveAndDeployTrainee\(selectedEmp.id, host\)/);
  assert.doesNotMatch(page('Dashboard'), /handleApproveHte|handleRejectHte|handleLinkStudent|handleReject\(app\)/);
  assert.doesNotMatch(page('admin/AdminReports'), /approveTimeRecord|disapproveTimeRecord|addTimeRecord/);
  assert.doesNotMatch(page('admin/AdminEvaluations') + page('admin/AdminHostFeedback'), /onPassToHte=|onMarkDoneViewed=|onSubmitFinal=/);
  assert.doesNotMatch(page('admin/AdminMonitoringReport'), /reviewSubmission:|handleApproveSubmission/);
  assert.doesNotMatch(page('admin/AdminGeofence'), /updateEmployee\(traineeAcc|assignedTrainees\.forEach/);
});

test('approval and HTE placement work with zero, partial and complete submissions', () => {
  for (const count of [0, 3, 10]) {
    const submittedDocuments = Object.fromEntries(Array.from({ length: count }, (_, i) => [i, { fileUrl: 'sample.pdf' }]));
    const pending = { role: 'employee', position: 'Trainee', active: false, approvalStatus: 'pending',
      applicationStatus: 'pending', name: 'A', section: '4-Z', submittedDocuments, documentsPassed: false };
    assert.equal(isTraineeEnrolledAndDeployed(pending), false);
    const patch = deploymentPatch({ id: 'hte-1', name: 'Supervisor', companyName: 'Example Co',
      section: 'X', submittedDocuments: {}, documentsPassed: true });
    const placed = { ...pending, ...patch };
    assert.equal(isTraineeEnrolledAndDeployed(placed), true);
    assert.equal(placed.name, 'A');
    assert.equal(placed.section, '4-Z');
    assert.equal(placed.submittedDocuments, submittedDocuments);
    assert.equal(placed.documentsPassed, false);
    assert.equal(placed.hteId, 'hte-1');
    assert.equal(isTraineeEnrolledAndDeployed({ ...placed, approvalStatus: 'pending' }), false);
    assert.equal(isTraineeEnrolledAndDeployed({ ...placed, companyName: '' }), false);
  }
  assert.throws(() => deploymentPatch({ id: '', companyName: '' }), /Choose an HTE/);
});
