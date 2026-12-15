export const requirementPhases = [
  { id: 'pre', label: 'Pre-Requirements', description: 'Before OJT deployment' },
  { id: 'during', label: 'During Requirements', description: 'Throughout the internship' },
  { id: 'post', label: 'Post-Requirements', description: 'After OJT completion' },
] as const;

export type RequirementPhase = (typeof requirementPhases)[number]['id'];

export function requirementPhase(doc: { phase?: RequirementPhase; targetRequirementKey?: string }): RequirementPhase {
  if (doc.targetRequirementKey) return 'pre';
  return doc.phase === 'during' || doc.phase === 'post' ? doc.phase : 'pre';
}

export function sameRequirementTitle(a: { title: string; phase?: RequirementPhase }, b: { title: string; phase?: RequirementPhase }) {
  return requirementPhase(a) === requirementPhase(b) && a.title.trim().toLowerCase() === b.title.trim().toLowerCase();
}
