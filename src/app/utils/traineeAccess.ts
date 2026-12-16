// Instructor logins use the legacy admin role in AppContext.
export function isInstructorSession(role?: string) {
  return role === 'admin' || role === 'instructor';
}

function denyTraineeWrite(): never {
  throw new Error('Instructors have read-only access to trainee records.');
}

// Replace trainee-only commands at the context boundary, including commands
// rendered by shared forms. Mixed account operations check the target separately.
export function traineeRestrictions(role?: string) {
  return isInstructorSession(role) ? {
    syncAllAccountsAcrossAcademicYears: denyTraineeWrite,
    repairAndPersistDatabase: denyTraineeWrite,
    addTimeRecord: denyTraineeWrite,
    updateTimeRecord: denyTraineeWrite,
    approveTimeRecord: denyTraineeWrite,
    disapproveTimeRecord: denyTraineeWrite,
    saveMonthlyDttr: denyTraineeWrite,
    signMonthlyDttr: denyTraineeWrite,
    addEvaluation: denyTraineeWrite,
    updateEvaluation: denyTraineeWrite,
    deleteEvaluation: denyTraineeWrite,
    addHostFeedback: denyTraineeWrite,
    updateHostFeedback: denyTraineeWrite,
    deleteHostFeedback: denyTraineeWrite,
    submitAnnouncementResponse: denyTraineeWrite,
    deleteAnnouncementSubmission: denyTraineeWrite,
    submitRequiredDocument: denyTraineeWrite,
    reviewMonitoringReport: denyTraineeWrite,
    acknowledgeMonitoringReport: denyTraineeWrite,
    addTraineeSelfMonitoringReport: denyTraineeWrite,
    updateTraineeSelfMonitoringReport: denyTraineeWrite,
    reviewTraineeSelfMonitoringReport: denyTraineeWrite,
    deleteTraineeSelfMonitoringReport: denyTraineeWrite,
  } : {};
}

// Approval and placement are one operation. Never merge caller-supplied
// profile or document fields into this patch.
export function deploymentPatch(host: {
  id: string;
  name: string;
  companyName: string;
  companyAddress?: string;
  lat?: number;
  lng?: number;
  radius?: number;
}) {
  if (!host.id.trim() || !host.companyName.trim()) throw new Error('Choose an HTE.');
  const radius = host.radius || 100;
  const address = host.companyAddress || host.companyName;
  return {
    hteId: host.id,
    companyName: host.companyName,
    supervisorName: host.name,
    companyAddress: address,
    ...(host.lat != null && host.lng != null ? {
      registrationLocation: { lat: host.lat, lng: host.lng, radius, address },
      registrationRadius: radius,
      registrationAddress: address,
    } : {}),
    active: true,
    approvalStatus: 'approved' as const,
    applicationStatus: 'approved' as const,
  };
}
