import type { RequirementPhase } from '../data/requirementPhases';
export interface TraineeGeofenceOverride {
  lat: number;
  lng: number;
  radius: number;
  address?: string;
  /** HTE identity (hteId or normalized company name) the override was set for */
  hteKey: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface Employee {
  id: string;
  name: string;
  employeeId: string;
  username?: string;
  email: string;
  phone?: string;
  role?: 'employee' | 'trainee' | 'admin' | 'instructor' | 'hte' | 'host';
  department: string;
  position: string;
  companyName: string;
  supervisorName: string;
  schoolName: string;
  campus?: string;
  course: string;
  section?: string;
  startDate: string;
  endDate: string;
  requiredHours: number;
  renderedHours?: number;
  photo?: string;
  schoolLogo?: string;
  faceRegistered: boolean;
  faceDescriptor?: number[] | null;
  createdAt: string;
  active: boolean;
  userId?: string;
  instructorId?: string;
  hteId?: string;
  linkedAt?: string;
  registrationLocation?: { lat: number; lng: number; radius?: number; renderedHours?: number; address?: string };
  registrationRadius?: number;
  registrationAddress?: string;
  /**
   * Instructor-set permanent geofence for a trainee (moved pin / adjusted radius).
   * Takes precedence over the assigned HTE location while `hteKey` still matches
   * the trainee's current HTE assignment.
   */
  geofenceOverride?: TraineeGeofenceOverride | null;
  address?: string;
  residentialAddress?: string;
  telephone?: string;
  street?: string;
  barangay?: string;
  city?: string;
  province?: string;
  region?: string;
  firstName?: string;
  lastName?: string;
  middleInitial?: string;
  companyAddress?: string;
  contactPerson?: string;
  contactPhone?: string;
  academicYear?: string;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  applicationStatus?: 'unregistered' | 'pending' | 'approved' | 'rejected';
  documentsPassed?: boolean;
  documentsStatus?: 'passed' | 'pending' | 'submitted' | 'incomplete' | 'partial' | 'rejected';
  submittedDocuments?: TraineeDocuments;
}

export interface TraineeDocumentFile {
  id: string;
  name: string;
  size?: string | number;
  dataUrl?: string;
  fileUrl?: string;
  fileType?: string;
  uploadedAt?: string;
}

export interface TraineeDocumentItem {
  name: string;
  size?: string | number;
  dataUrl?: string;
  fileUrl?: string;
  fileType?: string;
  uploadedAt: string;
  status: 'passed' | 'pending' | 'rejected' | 'submitted';
  description?: string;
  notes?: string;
  feedback?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  source?: 'registration' | 'portal';
  files?: TraineeDocumentFile[];
  title?: string;
}

export interface TraineeDocuments {
  internshipAgreement?: TraineeDocumentItem;
  moa?: TraineeDocumentItem;
  consent?: TraineeDocumentItem;
  trainingPlan?: TraineeDocumentItem;
  pledgeOfConduct?: TraineeDocumentItem;
  medical?: TraineeDocumentItem;
  application?: TraineeDocumentItem;
  resume?: TraineeDocumentItem;
  enrolmentForm?: TraineeDocumentItem;
  endorsement?: TraineeDocumentItem;
  // Legacy / backward-compatible aliases
  dutiesAndResponsibilities?: TraineeDocumentItem;
  evaluationForm?: TraineeDocumentItem;
  evaluationReport?: TraineeDocumentItem;
  parent_consent?: TraineeDocumentItem;
  [key: string]: TraineeDocumentItem | undefined;
}

export interface TimeRecord {
  id: string;
  employeeId: string;
  date: string;
  timeIn?: string;
  timeOut?: string;
  // Standard Civil Service Form 48 / CHMSU 4-punch daily slots
  amArrival?: string;
  amDeparture?: string;
  pmArrival?: string;
  pmDeparture?: string;
  amArrivalFaceVerified?: boolean;
  amDepartureFaceVerified?: boolean;
  pmArrivalFaceVerified?: boolean;
  pmDepartureFaceVerified?: boolean;
  amArrivalGeofenced?: boolean;
  amDepartureGeofenced?: boolean;
  pmArrivalGeofenced?: boolean;
  pmDepartureGeofenced?: boolean;
  timeInLocation?: { lat: number; lng: number; address?: string };
  timeOutLocation?: { lat: number; lng: number; address?: string };
  timeInGeofenced: boolean;
  timeOutGeofenced: boolean;
  timeInFaceVerified: boolean;
  timeOutFaceVerified: boolean;
  timeInPhoto?: string;
  timeOutPhoto?: string;
  hours?: number;
  totalHours?: number;
  status: 'present' | 'late' | 'absent' | 'half-day' | 'overtime' | 'offsite';
  notes?: string;
  academicYear?: string;
  approvalStatus?: 'approved' | 'disapproved' | 'pending';
  approvalNote?: string;
  approvedBy?: string;
  approvedAt?: string;
}

export interface GeofenceZone {
  id: string;
  name: string;
  companyName?: string;
  hteId?: string;
  address: string;
  lat: number;
  lng: number;
  radius: number;
  active: boolean;
  academicYear?: string;
  employeeId?: string;
  employee_id?: string;
  photo?: string;
  userType?: 'trainee' | 'instructor' | 'hte' | 'institutional';
}

export interface AppSettings {
  workStartTime: string;
  workEndTime: string;
  lateThresholdMinutes: number;
  geofenceEnabled: boolean;
  facialRecognitionEnabled: boolean;
  academicYears: string[];
  activeAcademicYear: string;
  academicYearHours?: Record<string, number>;
  instructorName?: string;
}

export interface User {
  id: string;
  name: string;
  role: 'employee' | 'admin' | 'host' | 'hte';
  position?: string;
  employeeId?: string;
  email?: string;
  photo?: string;
  faceRegistered?: boolean;
  companyName?: string;
  companyAddress?: string;
  supervisorName?: string;
  registrationLocation?: { lat: number; lng: number; radius?: number; address?: string };
  registrationAddress?: string;
  registrationRadius?: number;
}

export interface EvaluationCriterion {
  id: string;
  number: number;
  text: string;
}

export interface EvaluationCategory {
  id: 'workHabits' | 'workSkills' | 'socialSkills';
  title: string;
  items: EvaluationCriterion[];
}

export const CHMSU_RATING_SCALE = [
  { value: 5, label: 'Exceed job requirements', description: "The students' performance was impressive and exceeded what was normally expected of them in this position." },
  { value: 4, label: 'Fully met job requirement', description: 'Performance is what is expected of a person in his/her position.' },
  { value: 3, label: 'Met normal job requirements with few exceptions', description: 'Improvements in performance are needed in one or more elements.' },
  { value: 2, label: 'Met minimum job requirements', description: 'Work improvement plans were needed to bring performance to a satisfactory level.' },
  { value: 1, label: 'Did not meet job requirements', description: 'Significant performance improvement is urgently needed.' },
  { value: 0, label: 'NA', description: 'Not applicable' },
] as const;

export const CHMSU_EVALUATION_CATEGORIES: EvaluationCategory[] = [
  {
    id: 'workHabits',
    title: 'WORK HABITS',
    items: [
      { id: 'wh_1', number: 1, text: 'Punctual' },
      { id: 'wh_2', number: 2, text: 'Reports regularly' },
      { id: 'wh_3', number: 3, text: 'Perform tasks without much supervision.' },
      { id: 'wh_4', number: 4, text: 'Practices self-discipline in his/her work.' },
      { id: 'wh_5', number: 5, text: 'Demonstrate dedication and commitment to the task assigned to him/her.' },
    ],
  },
  {
    id: 'workSkills',
    title: 'WORK SKILLS',
    items: [
      { id: 'ws_1', number: 1, text: 'Demonstrates the ability to operate machines needed on the job.' },
      { id: 'ws_2', number: 2, text: 'Handles the details of the work assigned to him/her.' },
      { id: 'ws_3', number: 3, text: 'Shows flexibility (whenever the need arises) in the process of going through his/her task.' },
      { id: 'ws_4', number: 4, text: 'Manifest thoroughness and precise attention to detail.' },
      { id: 'ws_5', number: 5, text: 'Fully understands the linkage or connection between his/her task to previous, intervening, and subsequent tasks.' },
      { id: 'ws_6', number: 6, text: 'Usually comes up with sound suggestions to problems.' },
    ],
  },
  {
    id: 'socialSkills',
    title: 'SOCIAL SKILLS',
    items: [
      { id: 'ss_1', number: 1, text: 'Shows tact in dealing with different people with whom he/she comes in contact.' },
      { id: 'ss_2', number: 2, text: 'Shows respect and courtesy in dealing with peers and superiors.' },
      { id: 'ss_3', number: 3, text: 'Willingly help others (whenever necessary) in their task performance.' },
      { id: 'ss_4', number: 4, text: 'Is capable of learning from and listening to co-workers.' },
      { id: 'ss_5', number: 5, text: 'Shows appreciation and gratitude for any form of assistance granted to him/her by others.' },
      { id: 'ss_6', number: 6, text: 'Shows poise and self-confidence and is always well-groomed.' },
      { id: 'ss_7', number: 7, text: 'Shows emotional maturity.' },
    ],
  },
];

export type EmployabilityStatus =
  | 'OJT Trainee'
  | 'Contractual'
  | 'Regular'
  | 'Probationary'
  | 'Casual'
  | 'Applicant';

export interface EvaluationQuestionnaire {
  companyAddress?: string;
  contactPerson?: string;
  trainingDateFrom?: string;
  trainingDateTo?: string;
  dateOfEvaluation?: string;
  dateOfLastEvaluation?: string;
  employabilityStatus?: EmployabilityStatus | string;
  employedCompanyName?: string;
  allowanceSalary?: string;
  telephoneNo?: string;
  department?: string;
  position?: string;
  otherDeptAssigned?: string;

  // 9 CHMSU Official Evaluation Questions
  q1_dutiesBriefly?: string;
  q2_strongestPerformanceArea?: string;
  q3_areasImprovedMost?: string;
  q4_areasNeedImprovement?: string;
  q5_situationChallengedMost?: string;
  q6_howOvercameChallenge?: string;
  q7_whatLearnedFromExperience?: string;
  q8_isQualifiedLinkage?: string;
  q9_ojtSuggestionsRecommendations?: string;
}

export function isQuestionnaireAnswered(q?: EvaluationQuestionnaire | null): boolean {
  if (!q) return false;
  const questions = [
    q.q1_dutiesBriefly,
    q.q2_strongestPerformanceArea,
    q.q3_areasImprovedMost,
    q.q4_areasNeedImprovement,
    q.q5_situationChallengedMost,
    q.q6_howOvercameChallenge,
    q.q7_whatLearnedFromExperience,
    q.q8_isQualifiedLinkage,
    q.q9_ojtSuggestionsRecommendations,
  ];
  return questions.some((ans) => typeof ans === 'string' && ans.trim().length > 0);
}

export function countAnsweredQuestions(q?: EvaluationQuestionnaire | null): number {
  if (!q) return 0;
  const questions = [
    q.q1_dutiesBriefly,
    q.q2_strongestPerformanceArea,
    q.q3_areasImprovedMost,
    q.q4_areasNeedImprovement,
    q.q5_situationChallengedMost,
    q.q6_howOvercameChallenge,
    q.q7_whatLearnedFromExperience,
    q.q8_isQualifiedLinkage,
    q.q9_ojtSuggestionsRecommendations,
  ];
  return questions.filter((ans) => typeof ans === 'string' && ans.trim().length > 0).length;
}

export function isQuestionnaireFullyAnswered(q?: EvaluationQuestionnaire | null): boolean {
  return countAnsweredQuestions(q) >= 9;
}

export interface Evaluation {
  id: string;
  employeeId: string;
  evaluatedBy: string;
  evaluatorName?: string;
  evaluatorPosition?: string;
  date?: string;

  // Official CHMSU CCS 1-5 criteria ratings (e.g. { wh_1: 5, wh_2: 4, ... })
  ratings?: Record<string, number>;
  categoryScores?: {
    workHabits: number; // average out of 5
    workSkills: number;
    socialSkills: number;
  };
  ratingComments?: {
    workHabits?: string;
    workSkills?: string;
    socialSkills?: string;
    [key: string]: string | undefined;
  };
  overallRating?: number; // 1.00 to 5.00
  commentsSuggestions?: string;

  // Official CHMSU CCS Page 2 Questionnaire & Training Details
  questionnaire?: EvaluationQuestionnaire;

  // Compatibility & database fields
  totalScore?: number;
  attendanceScore: number; // 0–100
  performanceScore: number; // 0–100
  attitudeScore: number; // 0–100
  punctualityScore: number; // 0–100
  communicationScore: number; // 0–100
  overallScore: number; // average (0–100)
  grade: 'Excellent' | 'Very Good' | 'Good' | 'Satisfactory' | 'Needs Improvement';
  strengths: string;
  areasForImprovement: string;
  recommendations: string;
  evaluatedAt: string;
  status: 'draft' | 'final' | 'submitted_by_trainee' | 'passed_to_hte' | 'submitted_to_instructor' | 'reviewed_by_instructor';
  instructorViewedAt?: string;
  instructorViewedBy?: string;
  academicYear?: string;
}

export interface MonthlyDttrDayEntry {
  day: number;
  amArrival?: string;
  amDeparture?: string;
  pmArrival?: string;
  pmDeparture?: string;
  hours?: number;
  tasks?: string;
}

export interface MonthlyDttrRecord {
  id: string; // e.g. `${employeeId}_${year}_${month}`
  employeeId: string;
  year: number;
  month: number; // 1-12
  academicYear?: string;
  customEntries?: Record<number, MonthlyDttrDayEntry>;
  hteSupervisorName?: string;
  hteSupervisorTitle?: string;
  hteSignedAt?: string;
  hteSignatureStatus?: 'signed' | 'pending';
  hteSignatureNotes?: string;
  studentSignedAt?: string;
  updatedAt?: string;
}

export interface HostSupervisor {
  id: string;
  name: string;
  email: string;
  employeeId?: string;
  companyName: string;
  companyAddress?: string;
  contactPerson?: string;
  phone?: string;
  position?: string;
  active: boolean;
  isApproved?: boolean;
  academicYear?: string;
  registrationLocation?: { lat: number; lng: number; radius?: number };
  registrationRadius?: number;
  registrationAddress?: string;
  photo?: string;
  faceRegistered?: boolean;
  createdAt?: string;
}

export interface HostFeedback {
  id: string;
  employeeId: string;
  hostName: string;
  hostCompany: string;
  hostPosition: string;
  hostEmail?: string;
  attendanceScore: number;
  performanceScore: number;
  attitudeScore: number;
  communicationScore: number;
  teamworkScore: number;
  overallScore: number;
  strengths: string;
  areasForImprovement: string;
  recommendation: 'Highly Recommended' | 'Recommended' | 'For Improvement' | 'Not Recommended';
  submittedAt: string;
  status: 'submitted' | 'reviewed' | 'archived';
  academicYear?: string;
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  photo?: string;
  files?: TraineeDocumentFile[];
  reminder?: string;
  type: 'info' | 'warning' | 'success' | 'urgent';
  targetRole: 'all' | 'employee' | 'admin' | 'hte' | 'host';
  isPinned: boolean;
  requiresSubmission?: boolean;
  deadlineAt?: string;
  comments?: string;
  createdAt: string;
  expiresAt?: string;
  createdBy: string;
  createdByRole?: 'admin' | 'host' | 'employee';
  academicYear?: string;
}

export interface AnnouncementSubmission {
  id: string;
  announcementId: string;
  employeeId: string;
  message: string;
  photo?: string;
  files?: TraineeDocumentFile[];
  submittedAt: string;
}

export interface AnnouncementComment {
  id: string;
  announcementId: string;
  employeeId?: string;
  authorName: string;
  authorRole: 'admin' | 'host' | 'employee' | 'trainee';
  content: string;
  createdAt: string;
}

export interface RequiredDocument {
  id: string;
  employeeId: string;
  title: string;
  description?: string;
  notes?: string;
  dueDate?: string;
  required: boolean;
  academicYear?: string;
  createdAt: string;
  fileUrl?: string;
  dataUrl?: string;
  fileName?: string;
  fileSize?: number | string;
  fileType?: string;
  files?: TraineeDocumentFile[];
  uploadedBy?: string;
  instructorId?: string;
  templateUrl?: string;
  templateName?: string;
  phase?: RequirementPhase;
  targetRequirementKey?: string;
  maxFileSize?: number;
  allowedFileTypes?: string[];
  targetCourse?: string;
  assignedEmployeeIds?: string[];
  submittedBy?: string;
  submittedByRole?: string;
}

export interface RequiredDocumentSubmission {
  id: string;
  documentId: string;
  employeeId: string;
  submittedAt: string;
  note?: string;
  notes?: string;
  fileName?: string;
  fileUrl?: string;
  fileDataUrl?: string;
  fileSize?: number | string;
  fileType?: string;
  files?: TraineeDocumentFile[];
  status: 'pending' | 'submitted' | 'approved' | 'rejected';
  verificationStatus?: 'passed' | 'failed' | 'pending';
}

export type RequirementStatus = 'missing' | 'incomplete' | 'complete';

export type MonitoringPeriodType = 'weekly' | 'monthly' | 'midterm' | 'endterm';

export type MonitoringTermType = 'midterm' | 'endterm';
export type MonitoringFrequencyType = 'weekly' | 'monthly' | 'evaluation';

export type MonitoringVisitType =
  | 'on_site'
  | 'virtual'
  | 'phone'
  | 'midterm'
  | 'final'
  | 'spot_check';

export type MonitoringOverallStatus =
  | 'commendable'
  | 'satisfactory'
  | 'needs_guidance'
  | 'critical';

export interface MonitoringQuestionnaire {
  // Employability & Assignment from CHMSU Official Form
  employabilityStatus?: EmployabilityStatus | string;
  employedCompanyName?: string;
  allowanceSalary?: string;
  telephoneNo?: string;
  department?: string;
  position?: string;
  otherDeptAssigned?: string;
  trainingDateFrom?: string;
  trainingDateTo?: string;
  dateOfEvaluation?: string;
  dateOfLastEvaluation?: string;

  // 9 CHMSU Official Questionnaire (Student Practicum Feedback) Questions
  q1_dutiesBriefly?: string;
  q2_strongestPerformanceArea?: string;
  q3_areasImprovedMost?: string;
  q4_areasNeedImprovement?: string;
  q5_situationChallengedMost?: string;
  q6_howOvercameChallenge?: string;
  q7_whatLearnedFromExperience?: string;
  q8_isQualifiedLinkage?: string;
  q9_ojtSuggestionsRecommendations?: string;

  // Star ratings & scoring (compatible with 5 criteria)
  attendanceScore?: number;     // 1-5 (Work Environment & Safety)
  performanceScore?: number;    // 1-5 (Mentorship & Supervision)
  attitudeScore?: number;       // 1-5 (Learning & Skill Acquisition)
  communicationScore?: number;  // 1-5 (Workplace Culture & Professionalism)
  teamworkScore?: number;       // 1-5 (Resources & Equipment Support)
  overallScore?: number;        // 0-100%
  strengths?: string;           // Key strengths observed in HTE
  areasForImprovement?: string; // Areas for improvement
  recommendation?: 'Highly Recommended' | 'Recommended' | 'For Improvement' | 'Not Recommended' | string;
}

export interface MonitoringReport {
  id: string;
  reportNumber: string;
  reportType: MonitoringPeriodType;
  term?: MonitoringTermType;
  frequency?: MonitoringFrequencyType;
  traineeId: string;
  traineeName: string;
  studentId?: string;
  course?: string;
  department?: string;
  campus?: string;
  academicYear?: string;
  hteCompanyName: string;
  hteAddress?: string;
  supervisorName?: string;
  supervisorContact?: string;
  supervisorDesignation?: string;
  instructorId?: string;
  instructorName?: string;
  periodCovered: string;
  dateSubmitted: string;
  hoursRenderedThisPeriod: number;
  totalCumulativeHours?: number;
  requiredHours?: number;
  remainingHours?: number;
  tasksAccomplished: string;
  skillsApplied?: string;
  challengesEncountered?: string;
  questionnaire: MonitoringQuestionnaire;
  status: 'submitted' | 'reviewed' | 'acknowledged';
  instructorRemarks?: string;
  reviewedByInstructorAt?: string;
  createdAt: string;
  updatedAt?: string;

  // Optional legacy fields for backward compatibility
  visitDate?: string;
  visitTime?: string;
  visitType?: MonitoringVisitType;
  attendanceConsistency?: string;
  ratings?: {
    workQuality: number;
    punctuality: number;
    professionalism: number;
    technicalCompetence: number;
    policyAdherence: number;
  };
  tasksObserved?: string;
  highlights?: string;
  issuesIdentified?: string;
  recommendations?: string;
  actionTaken?: string;
  overallStatus?: MonitoringOverallStatus;
  nextVisitDate?: string;
  instructorSignature?: string;
  isAcknowledgedByTrainee?: boolean;
  traineeAcknowledgedAt?: string;
  traineeFeedback?: string;
  renderedHours?: number;

  // File-based Monitoring Report fields (Mid-Term, End-Term, Monthly, Weekly)
  category?: 'midterm' | 'endterm' | 'monthly' | 'weekly';
  title?: string;
  description?: string;
  createdByRole?: 'instructor' | 'trainee';
  targetTraineeId?: string; // 'all' or specific traineeId
  month?: string; // e.g. "November 2026"
  week?: string;  // e.g. "Week 1", "Week 2", "Week 3", "Week 4", "Week 5"
  instructorFiles?: TraineeDocumentFile[];
  traineeFiles?: TraineeDocumentFile[];
  submissions?: MonitoringReportSubmission[];
}

export type MonitoringReportCategory = 'midterm' | 'endterm' | 'monthly' | 'weekly';

export interface MonitoringReportSubmission {
  id: string;
  reportId: string;
  traineeId: string;
  traineeName: string;
  studentId?: string;
  course?: string;
  hteCompanyName?: string;
  category: MonitoringReportCategory;
  month?: string;
  week?: string;
  files: TraineeDocumentFile[];
  notes?: string;
  submittedAt: string;
  status: 'submitted' | 'reviewed';
  instructorRemarks?: string;
  reviewedAt?: string;
}

export interface TraineeSelfMonitoringReport {
  id: string;
  traineeId: string;
  traineeName: string;
  studentId?: string;
  course?: string;
  academicYear?: string;
  hteCompanyName: string;
  supervisorName?: string;
  periodCovered: string;
  dateSubmitted: string;
  hoursRenderedThisPeriod: number;
  totalCumulativeHours?: number;
  keyAccomplishments: string;
  skillsApplied: string;
  challengesEncountered?: string;
  resolutionOrAction?: string;
  selfRating?: number;
  status: 'submitted' | 'reviewed' | 'acknowledged';
  instructorRemarks?: string;
  reviewedByInstructorAt?: string;
  createdAt: string;
}