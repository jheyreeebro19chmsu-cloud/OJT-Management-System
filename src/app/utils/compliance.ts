import type { Employee, RequiredDocument, TraineeDocumentItem } from '../types';
import { REQUIRED_TRAINEE_DOCUMENTS, getTraineeDocItem, isAdditionalRequirementAssignedToTrainee } from '../data/documentRequirements';
import { requirementPhase, type RequirementPhase } from '../data/requirementPhases';
import { hasRealUploadedDocFile } from './hteLocation';

type Item = { id: string; title: string; phase: RequirementPhase; status: 'missing' | 'rejected' | 'pending' | 'passed' };

function status(doc?: TraineeDocumentItem): Item['status'] {
  if (!hasRealUploadedDocFile(doc)) return 'missing';
  return doc?.status === 'passed' || doc?.status === 'rejected' ? doc.status : 'pending';
}

export function complianceFor(emp: Employee, additional: RequiredDocument[],
  resolve: (emp: Employee, req: RequiredDocument) => { hasFile: boolean; isPassed: boolean; doc?: TraineeDocumentItem }) {
  const items: Item[] = REQUIRED_TRAINEE_DOCUMENTS.map(({ key, title }) => ({
    id: key, title, phase: 'pre', status: status(getTraineeDocItem(emp.submittedDocuments || {}, key)),
  }));
  for (const req of additional) {
    if (!req.required || !isAdditionalRequirementAssignedToTrainee(req, emp)) continue;
    const file = resolve(emp, req);
    items.push({ id: req.id, title: req.title, phase: requirementPhase(req),
      status: !file.hasFile ? 'missing' : file.doc?.status === 'rejected' ? 'rejected' : file.isPassed ? 'passed' : 'pending' });
  }
  const gaps = items.filter(item => item.status === 'missing' || item.status === 'rejected');
  const passedCount = items.filter(item => item.status === 'passed').length;
  const uploadedCount = items.filter(item => item.status !== 'missing').length;
  const state = gaps.length ? 'incomplete' : passedCount === items.length ? 'compliant' : 'pending';
  return { emp, items, gaps, state, passedCount, uploadedCount };
}

export type Compliance = ReturnType<typeof complianceFor>;
