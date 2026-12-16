import { fetchDtrHistory, withDtrHistory } from '../utils/dtrHistory';
import { deploymentPatch, isInstructorSession, traineeRestrictions } from '../utils/traineeAccess';
import { sameRequirementTitle, type RequirementPhase } from '../data/requirementPhases';
import { sortAnnouncements } from '../utils/announcementHelper';
import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { toast } from 'sonner';
import { authAPI } from '../services/authApi';

import { supabase, isSupabaseConfigured, lookupAccountInPublicStorageIndex } from '../lib/supabase';
import * as supabaseService from '../services/supabaseService';
import { isSecurityApiConfigured, registerFace } from '../services/securityApi';
import { getAbsoluteUrl } from '../services/config';
import { sendAnnouncementNotificationEmail } from '../lib/resend';
import {
  Employee,
  TimeRecord,
  GeofenceZone,
  AppSettings,
  User,
  Evaluation,
  Announcement,
  AnnouncementSubmission,
  AnnouncementComment,
  RequiredDocument,
  RequiredDocumentSubmission,
  RequirementStatus,
  HostFeedback,
  HostSupervisor,
  TraineeDocuments,
  TraineeDocumentItem,
  TraineeDocumentFile,
  MonthlyDttrRecord,
  MonthlyDttrDayEntry,
  EvaluationQuestionnaire,
  MonitoringReport,
  TraineeSelfMonitoringReport,
} from '../types';
import { GEOFENCE_RADIUS_METERS, MAX_DAILY_OJT_HOURS, getDTRSessionDate, calculateTotalHours, calculate4SlotHours } from '../utils/geo';
import { consolidateTraineeAttendance, type ConsolidatedAttendanceRecord } from '../utils/ojtAttendanceSummary';
import { getCampusLocation } from '../utils/campusLocations';
import { resolveHteLocation, isInvalidHteCompany, isTraineeEnrolledAndDeployed, isTraineeRole, getTraineeGeofenceOverride } from '../utils/hteLocation';
import { TRAINEE_REQUIRED_HOURS, getAcademicYearRequiredHours, normalizeTraineeRequiredHours } from '../data/ojtConstants';
import {
  REQUIRED_TRAINEE_DOC_KEYS,
  resolveStandardDocKeyFromId,
  isStandardRequirementItem,
  isAdditionalRequirementAssignedToTrainee,
} from '../data/documentRequirements';
import { buildDefaultReportsForTrainee } from '../utils/monitoringReportGenerator';
import { logActivity } from '../services/activityLogService';

const STORAGE_KEYS = {
  EMPLOYEES: 'ojt_employees',
  TIME_RECORDS: 'ojt_time_records',
  GEOFENCE_ZONES: 'ojt_geofence_zones',
  GEOFENCE_MIGRATION_V1: 'ojt_geofence_migration_v1',
  SETTINGS: 'ojt_settings',
  CURRENT_USER: 'ojt_current_user',
  EVALUATIONS: 'ojt_evaluations',
  ANNOUNCEMENTS: 'ojt_announcements',
  ANNOUNCEMENT_SUBMISSIONS: 'ojt_announcement_submissions',
  ANNOUNCEMENT_COMMENTS: 'ojt_announcement_comments',
  REQUIRED_DOCUMENTS: 'ojt_required_documents',
  REQUIRED_DOCUMENT_SUBMISSIONS: 'ojt_required_document_submissions',
  HOST_FEEDBACK: 'ojt_host_feedback',
  HOST_SUPERVISORS: 'ojt_host_supervisors',
  PASSWORDS: 'ojt_passwords',
  MONTHLY_DTTR: 'ojt_monthly_dttr',
  MONITORING_REPORTS: 'ojt_monitoring_reports',
  TRAINEE_SELF_MONITORING_REPORTS: 'ojt_trainee_self_monitoring_reports',
};

const DEFAULT_SETTINGS: AppSettings = {
  workStartTime: '08:00',
  workEndTime: '17:00',
  lateThresholdMinutes: 15,
  geofenceEnabled: true,
  facialRecognitionEnabled: true,
  academicYears: ['2025-2026', '2026-2027'],
  activeAcademicYear: '2026-2027',
  academicYearHours: {
    '2025-2026': 600,
    '2026-2027': 600,
  },
};

function getCurrentAcademicYear(): string {
  const now = new Date();
  const year = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
  return `${year}-${year + 1}`;
}

const DEFAULT_GEOFENCE: GeofenceZone[] = [];

const MOCK_EMPLOYEES: Employee[] = [];

// Utility to generate stable-ish ids without calling impure APIs in render
function generateId(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const DEFAULT_PASSWORDS: Record<string, string> = {
  'admin@ojt.com': 'admin123',
};

const DEFAULT_ANNOUNCEMENTS: Announcement[] = [
  {
    id: 'ann-1',
    title: 'Welcome to CHMSU OJT Management System!',
    content:
      'Welcome to the Carlos Hilado Memorial State University On-the-Job Training Management System. Please make sure to clock in and out every working day using facial recognition and location verification.',
    type: 'success',
    targetRole: 'all',
    isPinned: false,
    createdAt: '2026-09-07T08:30:00+08:00',
    createdBy: 'OJT Instructor',
  },
  {
    id: 'ann-2',
    title: 'Reminder: Attendance Policy',
    content:
      'Trainees are required to be within the geofenced zone to record attendance. Tardiness of more than 15 minutes will be marked as late. Please arrive on time.',
    type: 'warning',
    targetRole: 'employee',
    isPinned: false,
    createdAt: '2026-10-05T09:00:00+08:00',
    createdBy: 'OJT Instructor',
  },
];

const DEFAULT_HOST_SUPERVISORS: HostSupervisor[] = [];

const DEFAULT_HOST_FEEDBACK: HostFeedback[] = [];

const DEFAULT_MONITORING_REPORTS: MonitoringReport[] = [];

const DEFAULT_TRAINEE_SELF_REPORTS: TraineeSelfMonitoringReport[] = [];

export const DEFAULT_OJT_REQUIRED_DOCUMENTS = [
  {
    docKey: 'internshipAgreement',
    title: 'Internship Agreement',
    description: 'Formal internship training contract detailing internship schedule, duties, workplace guidelines, and competencies.',
    notes: 'Workplace Training Contract & Agreement',
    dueDate: 'Prior to deployment',
    required: true,
  },
  {
    docKey: 'moa',
    title: 'Memorandum of Agreement',
    description: 'Tripartite Memorandum of Agreement executed between CHMSU, the Host Training Establishment (HTE), and the student.',
    notes: 'Institutional Partnership Agreement (MOA)',
    dueDate: 'Prior to starting training',
    required: true,
  },
  {
    docKey: 'consent',
    title: 'Parental Consent',
    description: 'Signed student waiver, assumption of liability, and parent/guardian emergency authorization for off-campus internship.',
    notes: 'Parent / Guardian Waiver & Consent Form',
    dueDate: 'Before starting training hours',
    required: true,
  },
  {
    docKey: 'trainingPlan',
    title: 'Training Plan',
    description: 'Structured curriculum training plan, competency goals, skills matrix, and weekly task schedule for the internship.',
    notes: 'Internship Course Training & Learning Outline',
    dueDate: 'Prior to deployment',
    required: true,
  },
  {
    docKey: 'pledgeOfConduct',
    title: 'Pledge of Conduct',
    description: 'Formal signed commitment acknowledging student ethical standards, university policies, and workplace conduct.',
    notes: 'Student Code of Discipline & Ethics',
    dueDate: 'Before starting training hours',
    required: true,
  },
  {
    docKey: 'medical',
    title: 'Medical Certificate',
    description: 'Official medical examination clearance and physical fitness certification from a licensed physician or university clinic.',
    notes: 'Health Examination & Physical Fitness Clearance',
    dueDate: 'Before deployment to HTE',
    required: true,
  },
  {
    docKey: 'application',
    title: 'Application',
    description: 'Official formal application letter and application form submitted to the Host Training Establishment for OJT placement.',
    notes: 'Student Internship Application Form / Letter',
    dueDate: 'Prior to company placement',
    required: true,
  },
  {
    docKey: 'resume',
    title: 'Resume',
    description: 'Comprehensive student profile, educational background, contact details, technical skill highlights, and 2x2 ID photo.',
    notes: 'Curriculum Vitae / Student Bio-data',
    dueDate: 'Prior to company placement',
    required: true,
  },
  {
    docKey: 'enrolmentForm',
    title: 'Enrolment Form',
    description: 'Official university enrolment assessment form or Certificate of Registration for the active OJT term / semester.',
    notes: 'Certificate of Registration (COR)',
    dueDate: 'Prior to training hours',
    required: true,
  },
  {
    docKey: 'endorsement',
    title: 'Endorsement Letter',
    description: 'Official recommendation and endorsement letter from the college dean or OJT coordinator endorsing the student to the HTE.',
    notes: 'Official University Endorsement Letter',
    dueDate: 'Prior to company placement',
    required: true,
  },
];

function generateMockRecords(): TimeRecord[] {
  const d = new Date();
  const year = d.getFullYear();
  const monthStr = String(d.getMonth() + 1).padStart(2, '0');
  const day = d.getDate();
  const todayStr = `${year}-${monthStr}-${String(day).padStart(2, '0')}`;
  const prevDayStr = `${year}-${monthStr}-${String(Math.max(1, day - 1)).padStart(2, '0')}`;

  return [
    {
      id: 'rec-demo-20231379',
      employeeId: '20231379',
      date: todayStr,
      timeIn: '08:00:00',
      timeOut: '17:00:00',
      totalHours: 8.0,
      status: 'present',
      timeInGeofenced: true,
      timeOutGeofenced: true,
      timeInFaceVerified: true,
      timeOutFaceVerified: true,
      academicYear: '2026-2027',
      approvalStatus: 'pending',
    },
    {
      id: 'rec-demo-emp1',
      employeeId: 'emp-1',
      date: prevDayStr,
      timeIn: '07:55:00',
      timeOut: '17:05:00',
      totalHours: 8.0,
      status: 'present',
      timeInGeofenced: true,
      timeOutGeofenced: true,
      timeInFaceVerified: true,
      timeOutFaceVerified: true,
      academicYear: '2026-2027',
      approvalStatus: 'pending',
    },
  ];
}

type RegisterEmployeeInput = Omit<Employee, 'id' | 'createdAt'> & {
  password?: string;
};

interface AppContextType {
  currentUser: User | null;
  setCurrentUser: (user: User | null | ((prev: User | null) => User | null)) => void;
  employees: Employee[];
  timeRecords: TimeRecord[];
  geofenceZones: GeofenceZone[];
  settings: AppSettings;
  evaluations: Evaluation[];
  announcements: Announcement[];
  announcementSubmissions: AnnouncementSubmission[];
  announcementComments: AnnouncementComment[];
  requiredDocuments: RequiredDocument[];
  requiredDocumentSubmissions: RequiredDocumentSubmission[];
  hostFeedback: HostFeedback[];
  hostSupervisors: HostSupervisor[];
  login: (email: string, password: string) => Promise<User | null>;
  loginWithOAuthUser: (authUser: any, explicitRole?: 'admin' | 'hte' | 'trainee' | null) => Promise<User | null>;
  logout: () => void;
  tokenExpiresAt: number | null;
  tokenSecondsRemaining: number;
  refreshToken: () => void;
  refreshData: (options?: { force?: boolean }) => Promise<void>;
  changeCurrentUserPassword: (currentPassword: string, newPassword: string) => Promise<{ success: boolean; message: string }>;
  registerEmployee: (data: RegisterEmployeeInput) => Promise<{ success: boolean; message?: string; employee?: Employee }>;
  updateEmployee: (id: string, data: Partial<Employee>) => Promise<boolean>;
  batchUpdateEmployees: (ids: string[], data: Partial<Employee>) => Promise<boolean>;
  updateHostSupervisor: (id: string, data: Partial<HostSupervisor>) => void;
  deleteEmployee: (id: string) => void;
  addTimeRecord: (record: Omit<TimeRecord, 'id'>) => TimeRecord;
  updateTimeRecord: (id: string, data: Partial<TimeRecord>) => void;
  approveTimeRecord: (id: string, approvedBy?: string) => void;
  disapproveTimeRecord: (id: string, note?: string) => void;
  getTodayRecord: (employeeId: string) => TimeRecord | null;
  getEmployeeRecords: (employeeId: string) => ConsolidatedAttendanceRecord[];
  updateGeofenceZones: (zones: GeofenceZone[]) => void;
  addGeofenceZone: (zone: Omit<GeofenceZone, 'id'> & { id?: string }) => void;
  updateGeofenceZone: (id: string, data: Partial<GeofenceZone>) => void;
  deleteGeofenceZone: (id: string) => void;
  updateSettings: (settings: Partial<AppSettings>, options?: { syncAcademicYear?: string; syncHours?: number }) => void;
  getCurrentEmployee: () => Employee | null;
  // Evaluations
  addEvaluation: (data: Omit<Evaluation, 'id'>) => Evaluation;
  updateEvaluation: (id: string, data: Partial<Evaluation>) => void;
  deleteEvaluation: (id: string) => void;
  getEmployeeEvaluation: (employeeId: string) => Evaluation | null;
  // Announcements
  addAnnouncement: (data: Omit<Announcement, 'id'>) => Announcement;
  updateAnnouncement: (id: string, data: Partial<Announcement>) => void;
  deleteAnnouncement: (id: string) => void;
  getActiveAnnouncements: (role?: 'employee' | 'admin' | 'hte' | 'host') => Announcement[];
  submitAnnouncementResponse: (
    announcementId: string,
    employeeId: string,
    message: string,
    photo?: string,
    files?: TraineeDocumentFile[]
  ) => AnnouncementSubmission;
  getAnnouncementSubmission: (announcementId: string, employeeId: string) => AnnouncementSubmission | null;
  deleteAnnouncementSubmission: (announcementId: string, employeeId: string) => Promise<boolean>;
  getAnnouncementSubmissionStatus: (announcement: Announcement, employeeId: string) => 'passed' | 'missed' | 'pending';
  addAnnouncementComment: (comment: Omit<AnnouncementComment, 'id'>) => Promise<AnnouncementComment>;
  getAnnouncementComments: (announcementId: string) => AnnouncementComment[];
  deleteAnnouncementComment: (announcementId: string, commentId: string) => Promise<boolean>;
  addRequiredDocument: (
    employeeId: string,
    data: {
      title: string;
      description?: string;
      notes?: string;
      dueDate?: string;
      required?: boolean;
      academicYear?: string;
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
  ) => RequiredDocument;
  updateRequiredDocument: (id: string, data: Partial<RequiredDocument>) => void;
  deleteRequiredDocument: (id: string) => void;
  getEmployeeRequiredDocuments: (employeeId: string) => RequiredDocument[];
  getRequirementStatus: (documentId: string, employeeId: string) => RequirementStatus;
  getEmployeeRequirementSummary: (employeeId: string) => { missing: number; incomplete: number; complete: number };
  submitRequiredDocument: (
    documentId: string,
    employeeId: string,
    payload: {
      note?: string;
      notes?: string;
      fileName?: string;
      fileUrl?: string;
      fileDataUrl?: string;
      fileSize?: number | string;
      fileType?: string;
      files?: TraineeDocumentFile[];
      status?: RequiredDocumentSubmission['status'];
      verificationStatus?: RequiredDocumentSubmission['verificationStatus'];
    }
  ) => RequiredDocumentSubmission;
  getRequiredDocumentSubmission: (documentId: string, employeeId: string) => RequiredDocumentSubmission | null;
  // Host Feedback
  addHostFeedback: (data: Omit<HostFeedback, 'id' | 'overallScore' | 'submittedAt' | 'status'>) => HostFeedback;
  updateHostFeedback: (id: string, data: Partial<HostFeedback>) => void;
  deleteHostFeedback: (id: string) => void;
  getEmployeeHostFeedback: (employeeId: string) => HostFeedback[];
  getLatestHostFeedback: (employeeId: string) => HostFeedback | null;
  approveAndDeployTrainee: (id: string, host: Parameters<typeof deploymentPatch>[0]) => Promise<boolean>;
  approveEmployee: (id: string) => void;
  rejectEmployee: (id: string) => void;
  setPasswordForEmail: (email: string, password: string) => void;
  syncAllAccountsAcrossAcademicYears: (targetAcademicYear?: string) => Promise<{ success: boolean; syncedCount: number; message: string }>;
  repairAndPersistDatabase: () => Promise<{ success: boolean; message: string; repairedCounts: any }>;
  // Monthly DTTR Monitoring
  monthlyDttrs: MonthlyDttrRecord[];
  saveMonthlyDttr: (record: MonthlyDttrRecord) => void;
  getMonthlyDttr: (employeeId: string, year: number, month: number) => MonthlyDttrRecord | null;
  signMonthlyDttr: (employeeId: string, year: number, month: number, supervisorName: string, supervisorTitle?: string) => void;
  // Official OJT Monitoring Reports (Weekly, Monthly, MidTerm, EndTerm)
  monitoringReports: MonitoringReport[];
  addMonitoringReport: (data: Omit<MonitoringReport, 'id' | 'reportNumber' | 'createdAt'>) => Promise<MonitoringReport>;
  updateMonitoringReport: (
    id: string,
    data: Partial<MonitoringReport>,
    mutationOptions?: supabaseService.MonitoringReportMutationOptions
  ) => Promise<void>;
  deleteMonitoringReport: (id: string) => Promise<void>;
  reviewMonitoringReport: (id: string, instructorRemarks: string, status?: 'reviewed' | 'acknowledged') => Promise<void>;
  getTraineeMonitoringReports: (traineeId: string) => MonitoringReport[];
  acknowledgeMonitoringReport: (id: string, feedback?: string) => Promise<void>;
  // Trainee Self-Monitoring Progress Reports
  traineeSelfMonitoringReports: TraineeSelfMonitoringReport[];
  addTraineeSelfMonitoringReport: (data: Omit<TraineeSelfMonitoringReport, 'id' | 'createdAt' | 'status'>) => Promise<TraineeSelfMonitoringReport>;
  updateTraineeSelfMonitoringReport: (id: string, data: Partial<TraineeSelfMonitoringReport>) => Promise<void>;
  reviewTraineeSelfMonitoringReport: (id: string, instructorRemarks: string, status?: 'reviewed' | 'acknowledged') => Promise<void>;
  deleteTraineeSelfMonitoringReport: (id: string) => Promise<void>;
  getTraineeSelfReports: (traineeId: string) => TraineeSelfMonitoringReport[];
}

const AppContext = createContext<AppContextType | null>(null);

const normalizeEmail = (email: string) => email.trim().toLowerCase();

function normalizePasswordMap(map: Record<string, string>): Record<string, string> {
  const normalized: Record<string, string> = {};
  Object.entries(map).forEach(([key, value]) => {
    if (typeof value === 'string' && value.length > 0) {
      normalized[normalizeEmail(key)] = value;
    }
  });
  return normalized;
}

function isFiniteCoord(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sanitizeGeofenceZone(input: unknown): GeofenceZone | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Partial<GeofenceZone>;
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  const radius = GEOFENCE_RADIUS_METERS;
  const valid =
    isFiniteCoord(lat) &&
    isFiniteCoord(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    Number.isFinite(radius) &&
    radius > 0;
  if (!valid) return null;
  const name = typeof raw.name === 'string' ? raw.name : 'Geofence Zone';
  if (name.toLowerCase().includes('main training center') || raw.id === 'zone-1') {
    return null;
  }
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `zone-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    address: typeof raw.address === 'string' ? raw.address : '',
    lat,
    lng,
    radius,
    active: raw.active !== false,
    academicYear: raw.academicYear || (raw as any).academic_year,
    employeeId: raw.employeeId || raw.employee_id,
    employee_id: raw.employee_id || raw.employeeId,
  };
}

function sanitizeGeofenceZones(inputs: unknown): GeofenceZone[] {
  if (!Array.isArray(inputs)) return [];
  const valid = inputs
    .map(sanitizeGeofenceZone)
    .filter((zone): zone is GeofenceZone =>
      zone !== null &&
      Boolean(zone.name) &&
      !String(zone.name).toLowerCase().includes('main training center') &&
      zone.id !== 'zone-1' &&
      !String(zone.id || '').startsWith('personal-')
    );

  // Strict deduplication (Geofence patch): prioritize employee_id and normalized identity to guarantee exactly 1 active zone per workplace/user
  const seen = new Map<string, GeofenceZone>();
  const nameToKey = new Map<string, string>();

  for (const z of valid) {
    const empId = z.employeeId || z.employee_id;
    const rawPerson = z.name.includes(' - ') ? z.name.split(' - ')[0].trim() : z.name.trim();
    const rawCompany = z.name.includes(' - ') ? z.name.split(' - ')[1]?.trim() : '';
    const normPerson = rawPerson
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1)
      .sort()
      .join(' ');
    const normCompany = (rawCompany || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1)
      .sort()
      .join(' ');

    const nameIdentity = normCompany && normPerson ? `${normPerson}__${normCompany}` : normPerson;
    let key = empId ? `emp_${empId}` : (nameIdentity ? `ident_${nameIdentity}` : `${z.lat.toFixed(3)},${z.lng.toFixed(3)}`);

    // Cross-key resolution: If an identity was already recorded under an empId or vice versa, unify them
    if (nameIdentity && nameToKey.has(nameIdentity)) {
      key = nameToKey.get(nameIdentity)!;
    } else if (nameIdentity) {
      nameToKey.set(nameIdentity, key);
    }

    if (!seen.has(key)) {
      seen.set(key, z);
    } else {
      const existing = seen.get(key)!;
      // If existing is default campus coordinates (10.7410, 122.9702) and new has moved custom coordinates, prefer the moved one!
      const isExistingDefault = Math.abs(existing.lat - 10.7410) < 0.0002 && Math.abs(existing.lng - 122.9702) < 0.0002;
      const isNewCustom = Math.abs(z.lat - 10.7410) >= 0.0002 || Math.abs(z.lng - 122.9702) >= 0.0002;

      if (isExistingDefault && isNewCustom) {
        seen.set(key, z);
      } else if (z.address && (!existing.address || existing.address.length < 5 || existing.address === 'Official Workplace GPS')) {
        seen.set(key, z);
      }
    }
  }
  return Array.from(seen.values());
}

function migrateGeofenceStorageOnce(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.GEOFENCE_ZONES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter(
          (z: any) => !z.name?.toLowerCase().includes('rainer') && !z.name?.toLowerCase().includes('dooms')
        );
        if (cleaned.length !== parsed.length) {
          saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, cleaned);
        }
      }
    }

    if (localStorage.getItem(STORAGE_KEYS.GEOFENCE_MIGRATION_V1) === 'done') return;
    const rawOld = localStorage.getItem(STORAGE_KEYS.GEOFENCE_ZONES);
    const parsedOld = rawOld ? JSON.parse(rawOld) : [];
    const sanitized = sanitizeGeofenceZones(parsedOld);
    saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, sanitized.length > 0 ? sanitized : DEFAULT_GEOFENCE);
    localStorage.setItem(STORAGE_KEYS.GEOFENCE_MIGRATION_V1, 'done');
  } catch {
    // Keep app boot resilient even if old storage is malformed.
  }
}

function migrateInstructorPositionOnce(): void {
  try {
    if (isSupabaseConfigured()) {
      localStorage.setItem('ojt_migrated_instructor_positions', 'done');
      return;
    }
    if (localStorage.getItem('ojt_migrated_instructor_positions') === 'done') return;
    const raw = localStorage.getItem(STORAGE_KEYS.EMPLOYEES);
    const parsed = raw ? JSON.parse(raw) : [];
    let changed = false;
    if (Array.isArray(parsed)) {
      parsed.forEach((emp: any) => {
        if (emp && emp.position === 'Administrator') {
          emp.position = 'OJT Instructor';
          if (emp.name === 'Administrator') emp.name = 'OJT Instructor';
          changed = true;
        }
      });
    }
    if (changed) {
      saveToStorage(STORAGE_KEYS.EMPLOYEES, parsed);
    }
    localStorage.setItem('ojt_migrated_instructor_positions', 'done');
  } catch {
    // ignore migration failures
  }
}

function loadFromStorage<T>(key: string, defaultValue: T): T {
  try {
    const stored =
      (typeof window !== 'undefined' && window.localStorage?.getItem(key)) ||
      (typeof window !== 'undefined' && window.sessionStorage?.getItem(key));
    return stored ? JSON.parse(stored) : defaultValue;
  } catch {
    return defaultValue;
  }
}

function sanitizeDocRecordForStorage(docs: any): any {
  if (!docs || typeof docs !== 'object') return {};
  const sanitizedDocs: any = {};
  for (const [docKey, docVal] of Object.entries(docs)) {
    if (docVal && typeof docVal === 'object') {
      const docObj = docVal as any;
      const dUrl = typeof docObj.dataUrl === 'string' ? docObj.dataUrl : '';
      const fUrl = typeof docObj.fileUrl === 'string' ? docObj.fileUrl : '';

      // If large base64 data URL, cache in sessionStorage for current tab preview without exhausting localStorage
      if (dUrl.startsWith('data:') && dUrl.length > 2000) {
        try {
          if (typeof window !== 'undefined' && window.sessionStorage) {
            sessionStorage.setItem(`ojt_doc_data_${docKey}`, dUrl);
          }
        } catch {}
      }

      // Strip large base64 data URLs (> 2KB) entirely from persistent localStorage
      const safeDataUrl = dUrl.startsWith('data:') && dUrl.length > 2000 ? '' : dUrl;
      const safeFileUrl = fUrl.startsWith('data:') && fUrl.length > 2000 ? '' : fUrl;
      const safeFiles = Array.isArray(docObj.files)
        ? docObj.files.map((f: any) => {
            if (!f || typeof f !== 'object') return f;
            const fd = typeof f.dataUrl === 'string' ? f.dataUrl : '';
            const fu = typeof f.fileUrl === 'string' ? f.fileUrl : '';
            const sd = fd.startsWith('data:') && fd.length > 2000 ? '' : fd;
            const su = fu.startsWith('data:') && fu.length > 2000 ? '' : fu;
            return {
              ...f,
              dataUrl: sd,
              fileUrl: su || (sd.startsWith('http') ? sd : fu && !fu.startsWith('data:') ? fu : ''),
            };
          })
        : docObj.files;

      sanitizedDocs[docKey] = {
        ...docObj,
        dataUrl: safeDataUrl,
        fileUrl: safeFileUrl || (safeDataUrl.startsWith('http') ? safeDataUrl : (fUrl && !fUrl.startsWith('data:') ? fUrl : '')),
        ...(safeFiles ? { files: safeFiles } : {}),
      };
    } else {
      sanitizedDocs[docKey] = docVal;
    }
  }
  return sanitizedDocs;
}

function sanitizeValueForStorage(key: string, value: any): any {
  if (key === STORAGE_KEYS.EMPLOYEES && Array.isArray(value)) {
    return value.map((emp) => {
      if (!emp || typeof emp !== 'object') return emp;
      const copy = { ...emp };
      if (copy.submittedDocuments && typeof copy.submittedDocuments === 'object') {
        copy.submittedDocuments = sanitizeDocRecordForStorage(copy.submittedDocuments);
      }
      if (copy.registrationLocation && typeof copy.registrationLocation === 'object' && copy.registrationLocation.documents) {
        copy.registrationLocation = {
          ...copy.registrationLocation,
          documents: sanitizeDocRecordForStorage(copy.registrationLocation.documents),
        };
      }
      // Omit excessive base64 photo strings (> 15KB) from localStorage cache
      if (typeof copy.photo === 'string' && copy.photo.startsWith('data:') && copy.photo.length > 15000) {
        copy.photo = '';
      }
      return copy;
    });
  }
  if (key === STORAGE_KEYS.CURRENT_USER && value && typeof value === 'object') {
    const copy = { ...value };
    if (typeof copy.photo === 'string' && copy.photo.startsWith('data:') && copy.photo.length > 15000) {
      copy.photo = '';
    }
    if (copy.submittedDocuments && typeof copy.submittedDocuments === 'object') {
      copy.submittedDocuments = sanitizeDocRecordForStorage(copy.submittedDocuments);
    }
    if (copy.registrationLocation && typeof copy.registrationLocation === 'object' && copy.registrationLocation.documents) {
      copy.registrationLocation = {
        ...copy.registrationLocation,
        documents: sanitizeDocRecordForStorage(copy.registrationLocation.documents),
      };
    }
    return copy;
  }
  if (key === STORAGE_KEYS.REQUIRED_DOCUMENT_SUBMISSIONS && Array.isArray(value)) {
    return value.map((sub) => {
      if (!sub || typeof sub !== 'object') return sub;
      const copy = { ...sub };
      // Strip large base64 file data from localStorage cache (cache in sessionStorage instead)
      if (typeof copy.fileDataUrl === 'string' && copy.fileDataUrl.startsWith('data:') && copy.fileDataUrl.length > 2000) {
        try {
          if (typeof window !== 'undefined' && window.sessionStorage) {
            sessionStorage.setItem(`ojt_doc_data_${copy.id || copy.documentId}`, copy.fileDataUrl);
          }
        } catch {}
        copy.fileDataUrl = '';
      }
      if (typeof copy.fileUrl === 'string' && copy.fileUrl.startsWith('data:') && copy.fileUrl.length > 2000) {
        copy.fileUrl = '';
      }
      if (Array.isArray(copy.files)) {
        copy.files = copy.files.map((f: any) => {
          if (!f || typeof f !== 'object') return f;
          const fd = typeof f.dataUrl === 'string' ? f.dataUrl : '';
          const fu = typeof f.fileUrl === 'string' ? f.fileUrl : '';
          return {
            ...f,
            dataUrl: fd.startsWith('data:') && fd.length > 2000 ? '' : fd,
            fileUrl: fu.startsWith('data:') && fu.length > 2000 ? '' : fu,
          };
        });
      }
      return copy;
    });
  }
  if (key === STORAGE_KEYS.REQUIRED_DOCUMENTS && Array.isArray(value)) {
    return value.map((doc) => {
      if (!doc || typeof doc !== 'object') return doc;
      const copy = { ...doc };
      if (typeof copy.dataUrl === 'string' && copy.dataUrl.startsWith('data:') && copy.dataUrl.length > 2000) {
        copy.dataUrl = '';
      }
      return copy;
    });
  }
  if (key === STORAGE_KEYS.TIME_RECORDS && Array.isArray(value)) {
    return value.map((rec) => {
      if (!rec || typeof rec !== 'object') return rec;
      const copy = { ...rec };
      // Strip raw webcam base64 images from localStorage cache
      if (typeof copy.timeInPhoto === 'string' && copy.timeInPhoto.startsWith('data:') && copy.timeInPhoto.length > 2000) {
        copy.timeInPhoto = undefined;
      }
      if (typeof copy.timeOutPhoto === 'string' && copy.timeOutPhoto.startsWith('data:') && copy.timeOutPhoto.length > 2000) {
        copy.timeOutPhoto = undefined;
      }
      return copy;
    });
  }
  if (key === STORAGE_KEYS.MONITORING_REPORTS && Array.isArray(value)) {
    return value.map((rep) => {
      if (!rep || typeof rep !== 'object') return rep;
      const copy = { ...rep };
      // Strip large photos or signatures (> 3KB) from localStorage cache to prevent QuotaExceededError
      if (Array.isArray(copy.photos)) {
        copy.photos = copy.photos
          .map((p: string) => (typeof p === 'string' && p.startsWith('data:') ? '' : p))
          .filter(Boolean);
      }
      if (typeof copy.signature === 'string' && copy.signature.startsWith('data:') && copy.signature.length > 3000) {
        copy.signature = '';
      }
      if (typeof copy.supervisorSignature === 'string' && copy.supervisorSignature.startsWith('data:') && copy.supervisorSignature.length > 3000) {
        copy.supervisorSignature = '';
      }
      if (typeof copy.instructorSignature === 'string' && copy.instructorSignature.startsWith('data:') && copy.instructorSignature.length > 3000) {
        copy.instructorSignature = '';
      }
      return copy;
    });
  }
  if (key === STORAGE_KEYS.TRAINEE_SELF_MONITORING_REPORTS && Array.isArray(value)) {
    return value.map((rep) => {
      if (!rep || typeof rep !== 'object') return rep;
      return { ...rep };
    });
  }
  return value;
}

function cleanupStorageQuota(): void {
  try {
    if (isSupabaseConfigured()) {
      localStorage.removeItem(STORAGE_KEYS.PASSWORDS);
      localStorage.removeItem('ojt_passwords');
    }

    // Purge bloated base64 document caches that exhaust browser 5MB localStorage limit
    if (typeof window !== 'undefined' && window.localStorage) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (
          k.startsWith('ojt_doc_base64_') ||
          (k.startsWith('ojt_doc_') && !k.startsWith('ojt_doc_url_') && !k.startsWith('ojt_doc_passed_') && !k.startsWith('ojt_doc_count_'))
        ) {
          const val = localStorage.getItem(k);
          if (val && (val.startsWith('data:') || val.length > 5000)) {
            keysToRemove.push(k);
          }
        }
      }
      keysToRemove.forEach((k) => {
        try { localStorage.removeItem(k); } catch {}
      });
    }

    const sanitizeKey = (k: string) => {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        const sanitized = sanitizeValueForStorage(k, parsed);
        localStorage.setItem(k, JSON.stringify(sanitized));
      } catch {
        // If cannot even re-save after sanitizing, remove non-critical cache
        if (
          k === STORAGE_KEYS.TIME_RECORDS ||
          k === STORAGE_KEYS.REQUIRED_DOCUMENT_SUBMISSIONS ||
          k === STORAGE_KEYS.ANNOUNCEMENT_SUBMISSIONS ||
          k === STORAGE_KEYS.ANNOUNCEMENT_COMMENTS
        ) {
          try { localStorage.removeItem(k); } catch {}
        }
      }
    };

    sanitizeKey(STORAGE_KEYS.EMPLOYEES);
    sanitizeKey(STORAGE_KEYS.CURRENT_USER);
    sanitizeKey(STORAGE_KEYS.REQUIRED_DOCUMENT_SUBMISSIONS);
    sanitizeKey(STORAGE_KEYS.TIME_RECORDS);
    sanitizeKey(STORAGE_KEYS.REQUIRED_DOCUMENTS);
    sanitizeKey(STORAGE_KEYS.MONITORING_REPORTS);
  } catch {
    // Ignore any error during startup cleanup
  }
}

export const TOKEN_LIFETIME_SEC = 20 * 60; // 20 minutes (1,200 seconds)
export const TOKEN_LIFETIME_MS = TOKEN_LIFETIME_SEC * 1000; // 20 minutes of inactivity (1,200,000 ms)

export function issueSessionToken(user?: User | null): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + TOKEN_LIFETIME_MS;
  const header = typeof btoa !== 'undefined' ? btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9';
  const payload = typeof btoa !== 'undefined' ? btoa(JSON.stringify({
    sub: user?.id || user?.employeeId || 'ojt-user',
    email: user?.email,
    role: user?.role,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(expiresAt / 1000),
  })) : 'payload';
  const mockSig = 'chmsu_ojt_token_sig';
  const token = `${header}.${payload}.${mockSig}`;

  try {
    localStorage.setItem('ojt_jwt_access_token', token);
    localStorage.setItem('ojt_token_expires_at', String(expiresAt));
  } catch {}

  return { token, expiresAt };
}

export function clearAuthStorage(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    localStorage.removeItem('ojt_user');
    localStorage.removeItem('ojt_current_user');
    localStorage.removeItem('ojt_hte_user');
    localStorage.removeItem('ojt_hte_company');
    localStorage.removeItem('ojt_jwt_access_token');
    localStorage.removeItem('ojt_jwt_refresh_token');
    localStorage.removeItem('ojt_token_expires_at');
    localStorage.removeItem('sb-access-token');
    localStorage.removeItem('user');
    localStorage.removeItem('pending_oauth_role');
    localStorage.removeItem('oauth_email');
    localStorage.removeItem('oauth_name');
    localStorage.removeItem('oauth_given_name');
    localStorage.removeItem('oauth_family_name');
    localStorage.removeItem('oauth_photo');
    localStorage.removeItem('oauth_user_id');
    localStorage.removeItem('ojt_last_active_timestamp');

    if (typeof window !== 'undefined') {
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith('sb-') && (k.endsWith('-auth-token') || k.includes('-auth-token'))) {
          localStorage.removeItem(k);
        }
      });
      sessionStorage.clear();
    }
  } catch (err) {
    console.warn('Failed to clear auth storage:', err);
  }
}

function saveToStorage<T>(key: string, value: T): void {
  // Passwords MUST NEVER be stored in localStorage
  if (key === STORAGE_KEYS.PASSWORDS || key === 'ojt_passwords') {
    try {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    } catch {}
    return;
  }

  if (value === null || value === undefined) {
    try {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    } catch {}
    return;
  }

  try {
    const payload = sanitizeValueForStorage(key, value);
    const serialized = JSON.stringify(payload);
    try {
      localStorage.setItem(key, serialized);
      try { sessionStorage.removeItem(key); } catch {}
      return;
    } catch {
      // QuotaExceededError: run cleanup and try again or use sessionStorage fallback
      cleanupStorageQuota();
      try {
        localStorage.setItem(key, serialized);
        try { sessionStorage.removeItem(key); } catch {}
        return;
      } catch {
        // Fallback to sessionStorage so state is preserved without throwing errors or spamming console
        try {
          sessionStorage.setItem(key, serialized);
        } catch {}
      }
    }
  } catch {
    // Safe catch: never crash React
  }
}

function cleanRecordPhoto(photo?: string | null): string | undefined {
  if (!photo || typeof photo !== 'string') return undefined;
  const trimmed = photo.trim();
  if (
    !trimmed ||
    trimmed === 'null' ||
    trimmed === 'undefined' ||
    trimmed === 'temp' ||
    trimmed.includes('/face-photos/') ||
    (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('data:image/'))
  ) {
    return undefined;
  }
  return trimmed;
}

function sanitizeTimeRecords(records: TimeRecord[]): TimeRecord[] {
  if (!Array.isArray(records)) return [];
  return records
    .filter((r): r is TimeRecord => Boolean(r && typeof r === 'object'))
    .map((r) => {
      let slots: Record<string, any> = {};
      if (r.notes && typeof r.notes === 'string') {
        const match = r.notes.match(/\[slots:(.*?)\]/);
        if (match) {
          try {
            slots = JSON.parse(match[1]);
          } catch {}
        }
      }
      return {
        ...r,
        amArrival: r.amArrival || slots.amArrival,
        amDeparture: r.amDeparture || slots.amDeparture,
        pmArrival: r.pmArrival || slots.pmArrival,
        pmDeparture: r.pmDeparture || slots.pmDeparture,
        amArrivalFaceVerified: r.amArrivalFaceVerified ?? slots.amArrivalFaceVerified,
        amDepartureFaceVerified: r.amDepartureFaceVerified ?? slots.amDepartureFaceVerified,
        pmArrivalFaceVerified: r.pmArrivalFaceVerified ?? slots.pmArrivalFaceVerified,
        pmDepartureFaceVerified: r.pmDepartureFaceVerified ?? slots.pmDepartureFaceVerified,
        amArrivalGeofenced: r.amArrivalGeofenced ?? slots.amArrivalGeofenced,
        amDepartureGeofenced: r.amDepartureGeofenced ?? slots.amDepartureGeofenced,
        pmArrivalGeofenced: r.pmArrivalGeofenced ?? slots.pmArrivalGeofenced,
        pmDepartureGeofenced: r.pmDepartureGeofenced ?? slots.pmDepartureGeofenced,
        timeInPhoto: cleanRecordPhoto(r.timeInPhoto),
        timeOutPhoto: cleanRecordPhoto(r.timeOutPhoto),
      };
    });
}

// ── Cross-device self-healing sync ─────────────────────────────────────────────
// When a device holds punches that never reached the cloud (flaky mobile data, closed tab, etc.)
// they are re-sent in the background so the timestamps become permanent on every device.
const pendingCloudSyncKeys = new Set<string>();

function queueCloudResync(remoteId: string | undefined, localR: TimeRecord) {
  if (!remoteId || typeof window === 'undefined') return;
  const key = `upd_${remoteId}_${localR.amArrival || ''}_${localR.amDeparture || ''}_${localR.pmArrival || ''}_${localR.pmDeparture || ''}`;
  if (pendingCloudSyncKeys.has(key)) return;
  pendingCloudSyncKeys.add(key);
  setTimeout(() => {
    const payload: Partial<TimeRecord> = {
      employeeId: localR.employeeId,
      date: localR.date,
      amArrival: localR.amArrival,
      amDeparture: localR.amDeparture,
      pmArrival: localR.pmArrival,
      pmDeparture: localR.pmDeparture,
      timeIn: localR.timeIn,
      timeOut: localR.timeOut,
      totalHours: localR.totalHours,
    };
    supabaseService.updateTimeRecord(remoteId, payload).catch(() => pendingCloudSyncKeys.delete(key));
  }, 1500);
}

function queueCloudCreate(localR: TimeRecord) {
  if (typeof window === 'undefined') return;
  const id = String(localR.id || '');
  // Give the original in-flight create request time to finish before retrying
  const createdAt = Number(id.replace('rec-', ''));
  if (!Number.isNaN(createdAt) && Date.now() - createdAt < 60_000) return;
  const key = `new_${(localR.employeeId || '').toLowerCase()}_${String(localR.date || '').split('T')[0]}`;
  if (pendingCloudSyncKeys.has(key)) return;
  pendingCloudSyncKeys.add(key);
  setTimeout(() => {
    const { id: _omit, ...rest } = localR as any;
    supabaseService.createTimeRecord(rest).catch(() => pendingCloudSyncKeys.delete(key));
  }, 2000);
}

function mergeTimeRecords(
  remoteRecords: TimeRecord[],
  currentLocalRecords: TimeRecord[],
  employeesList?: Employee[]
): TimeRecord[] {
  const sanitizedRemote = sanitizeTimeRecords(remoteRecords || []);
  if (sanitizedRemote.length === 0) {
    return sanitizeTimeRecords(currentLocalRecords || []);
  }

  const employees = employeesList || loadFromStorage<Employee[]>(STORAGE_KEYS.EMPLOYEES, []);
  const empIdToCodeMap = new Map<string, string>();
  const empCodeToIdMap = new Map<string, string>();
  employees.forEach((emp) => {
    if (emp.id && emp.employeeId) {
      empIdToCodeMap.set(emp.id.toLowerCase(), emp.employeeId.toLowerCase());
      empCodeToIdMap.set(emp.employeeId.toLowerCase(), emp.id.toLowerCase());
    }
  });

  const remoteIds = new Set(sanitizedRemote.map((r) => r.id));
  const remoteEmpDateMap = new Map<string, TimeRecord>();
  const empsWithRemote = new Set<string>();

  sanitizedRemote.forEach((r) => {
    const rawEmp = (r.employeeId || '').toLowerCase();
    const datePart = (r.date || '').split('T')[0].split(' ')[0];
    empsWithRemote.add(rawEmp);
    const altEmp1 = empIdToCodeMap.get(rawEmp);
    if (altEmp1) empsWithRemote.add(altEmp1);
    const altEmp2 = empCodeToIdMap.get(rawEmp);
    if (altEmp2) empsWithRemote.add(altEmp2);

    remoteEmpDateMap.set(`${rawEmp}_${datePart}`, r);
    if (altEmp1) remoteEmpDateMap.set(`${altEmp1}_${datePart}`, r);
    if (altEmp2) remoteEmpDateMap.set(`${altEmp2}_${datePart}`, r);
  });

  const todayStr = getDTRSessionDate(new Date());

  // Slot "fingerprint" of every remote record so we can detect corrupted local copies
  // (a previous day's punches that were re-dated locally on one device only).
  const slotSig = (r: TimeRecord) =>
    [r.amArrival, r.amDeparture, r.pmArrival, r.timeIn].map((v) => String(v || '').slice(0, 5)).join('|');
  const remoteSigByEmp = new Map<string, Set<string>>();
  sanitizedRemote.forEach((r) => {
    const sig = slotSig(r);
    if (sig.replace(/\|/g, '') === '') return;
    const datePart = (r.date || '').split('T')[0].split(' ')[0];
    const rawEmp = (r.employeeId || '').toLowerCase();
    [rawEmp, empIdToCodeMap.get(rawEmp), empCodeToIdMap.get(rawEmp)].forEach((e) => {
      if (!e) return;
      if (!remoteSigByEmp.has(e)) remoteSigByEmp.set(e, new Set());
      remoteSigByEmp.get(e)!.add(`${sig}@${datePart}`);
    });
  });

  // Keep only legitimate unsynced local records (e.g. today's live offline punch).
  // Purge obsolete past-date mock/seed records for employees who already have authentic database records.
  const localOnly = (currentLocalRecords || [])
    .filter((localR) => {
      if (!localR || typeof localR !== 'object') return false;
      const recId = String(localR.id || '').trim();
      if (recId && remoteIds.has(recId)) return false;
      const rawEmp = String(localR.employeeId || '').toLowerCase().trim();
      const datePart = String(localR.date || '').split('T')[0].split(' ')[0].trim();
      const key = `${rawEmp}_${datePart}`;
      const remoteMatch = remoteEmpDateMap.get(key);

      // Preserve any face-verified biometric punches recorded locally even if datePart < todayStr
      // (e.g. an evening clock-out recorded during a transient network dip and opened the next morning)
      if (remoteMatch && datePart !== todayStr) {
        let localVerifiedExtra = false;
        if (!remoteMatch.amArrival && localR.amArrival && localR.amArrivalFaceVerified) {
          remoteMatch.amArrival = localR.amArrival;
          remoteMatch.amArrivalFaceVerified = true;
          localVerifiedExtra = true;
        }
        if (!remoteMatch.amDeparture && localR.amDeparture && localR.amDepartureFaceVerified) {
          remoteMatch.amDeparture = localR.amDeparture;
          remoteMatch.amDepartureFaceVerified = true;
          localVerifiedExtra = true;
        }
        if (!remoteMatch.pmArrival && localR.pmArrival && localR.pmArrivalFaceVerified) {
          remoteMatch.pmArrival = localR.pmArrival;
          remoteMatch.pmArrivalFaceVerified = true;
          localVerifiedExtra = true;
        }
        if (!remoteMatch.pmDeparture && localR.pmDeparture && localR.pmDepartureFaceVerified) {
          remoteMatch.pmDeparture = localR.pmDeparture;
          remoteMatch.pmDepartureFaceVerified = true;
          if (!remoteMatch.timeOut && localR.timeOut) remoteMatch.timeOut = localR.timeOut;
          if ((localR.totalHours || 0) > (remoteMatch.totalHours || 0)) remoteMatch.totalHours = localR.totalHours;
          localVerifiedExtra = true;
        }
        if (localVerifiedExtra) queueCloudResync(remoteMatch.id, remoteMatch);
        return false;
      }

      if (remoteMatch) {
        let localHasExtra = false;
        (['amArrival', 'amDeparture', 'pmArrival', 'pmDeparture'] as const).forEach((f) => {
          if (!remoteMatch[f] && localR[f]) localHasExtra = true;
        });
        if (localHasExtra) queueCloudResync(remoteMatch.id, localR);
        if (!remoteMatch.amArrival && localR.amArrival) remoteMatch.amArrival = localR.amArrival;
        if (!remoteMatch.amDeparture && localR.amDeparture) remoteMatch.amDeparture = localR.amDeparture;
        if (!remoteMatch.pmArrival && localR.pmArrival) remoteMatch.pmArrival = localR.pmArrival;
        if (!remoteMatch.pmDeparture && localR.pmDeparture) remoteMatch.pmDeparture = localR.pmDeparture;
        if (remoteMatch.amArrivalFaceVerified === undefined && localR.amArrivalFaceVerified !== undefined) remoteMatch.amArrivalFaceVerified = localR.amArrivalFaceVerified;
        if (remoteMatch.amDepartureFaceVerified === undefined && localR.amDepartureFaceVerified !== undefined) remoteMatch.amDepartureFaceVerified = localR.amDepartureFaceVerified;
        if (remoteMatch.pmArrivalFaceVerified === undefined && localR.pmArrivalFaceVerified !== undefined) remoteMatch.pmArrivalFaceVerified = localR.pmArrivalFaceVerified;
        if (remoteMatch.pmDepartureFaceVerified === undefined && localR.pmDepartureFaceVerified !== undefined) remoteMatch.pmDepartureFaceVerified = localR.pmDepartureFaceVerified;
        if (remoteMatch.amArrivalGeofenced === undefined && localR.amArrivalGeofenced !== undefined) remoteMatch.amArrivalGeofenced = localR.amArrivalGeofenced;
        if (remoteMatch.amDepartureGeofenced === undefined && localR.amDepartureGeofenced !== undefined) remoteMatch.amDepartureGeofenced = localR.amDepartureGeofenced;
        if (remoteMatch.pmArrivalGeofenced === undefined && localR.pmArrivalGeofenced !== undefined) remoteMatch.pmArrivalGeofenced = localR.pmArrivalGeofenced;
        if (remoteMatch.pmDepartureGeofenced === undefined && localR.pmDepartureGeofenced !== undefined) remoteMatch.pmDepartureGeofenced = localR.pmDepartureGeofenced;
        if (!remoteMatch.notes && localR.notes) remoteMatch.notes = localR.notes;

        if (!remoteMatch.timeOut && localR.timeOut) {
          remoteMatch.timeOut = localR.timeOut;
          remoteMatch.timeOutPhoto = cleanRecordPhoto(localR.timeOutPhoto) || cleanRecordPhoto(remoteMatch.timeOutPhoto);
          remoteMatch.timeOutFaceVerified = localR.timeOutFaceVerified ?? remoteMatch.timeOutFaceVerified;
          remoteMatch.totalHours = localR.totalHours || remoteMatch.totalHours;
          remoteMatch.timeOutGeofenced = localR.timeOutGeofenced ?? remoteMatch.timeOutGeofenced;
        }
        if (!remoteMatch.timeIn && localR.timeIn) {
          remoteMatch.timeIn = localR.timeIn;
          remoteMatch.timeInPhoto = cleanRecordPhoto(localR.timeInPhoto) || cleanRecordPhoto(remoteMatch.timeInPhoto);
          remoteMatch.timeInFaceVerified = localR.timeInFaceVerified ?? remoteMatch.timeInFaceVerified;
          remoteMatch.timeInGeofenced = localR.timeInGeofenced ?? remoteMatch.timeInGeofenced;
        }
        return false;
      }

      // Drop demo / mock / seed generated records or records without valid ID
      if (
        !recId ||
        !rawEmp ||
        /^(emp-\d+|demo-|mock-|seed-)/i.test(rawEmp) ||
        recId.startsWith('demo-') ||
        recId.startsWith('mock-') ||
        recId.startsWith('seed-') ||
        (localR as any).is_mock
      ) {
        return false;
      }

      // Drop corrupted local copies: same punch times as a cloud record of a DIFFERENT day
      const sigs = remoteSigByEmp.get(rawEmp);
      const localSig = slotSig(localR);
      if (sigs && localSig.replace(/\|/g, '') !== '') {
        for (const s of sigs) {
          const [sig, d] = s.split('@');
          if (sig === localSig && d !== datePart) return false;
        }
      }

      // Unsynced local record: push to cloud only if employee maps to a real database UUID
      if (recId.startsWith('rec-')) {
        const isUuidEmp = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawEmp);
        const mappedUuid = isUuidEmp ? localR.employeeId : empCodeToIdMap.get(rawEmp);
        if (mappedUuid && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(mappedUuid)) {
          queueCloudCreate({ ...localR, employeeId: mappedUuid });
        } else {
          return false;
        }
      }

      return true;
    })
    .map((r) => ({
      ...r,
      timeInPhoto: cleanRecordPhoto(r.timeInPhoto),
      timeOutPhoto: cleanRecordPhoto(r.timeOutPhoto),
    }));

  return [...sanitizedRemote, ...localOnly];
}

function mergeEvaluations(remoteEvaluations: Evaluation[], currentLocalEvaluations: Evaluation[]): Evaluation[] {
  if (!remoteEvaluations || remoteEvaluations.length === 0) {
    return currentLocalEvaluations || [];
  }
  if (!currentLocalEvaluations || currentLocalEvaluations.length === 0) {
    return remoteEvaluations;
  }
  return supabaseService.mergeEvaluationsList(remoteEvaluations, currentLocalEvaluations);
}

function mergeHostSupervisors(
  remoteHosts: HostSupervisor[],
  localHosts: HostSupervisor[]
): HostSupervisor[] {
  if (!remoteHosts || remoteHosts.length === 0) {
    return localHosts || [];
  }
  if (!localHosts || localHosts.length === 0) {
    return remoteHosts;
  }
  const map = new Map<string, HostSupervisor>();
  for (const h of localHosts || []) {
    if (!h) continue;
    if (h.id) map.set(h.id, h);
    if (h.employeeId) map.set(h.employeeId, h);
    if (h.email) map.set(h.email.toLowerCase(), h);
  }
  for (const h of remoteHosts || []) {
    if (!h) continue;
    const key = h.id || h.employeeId || h.email;
    if (!key) continue;
    const existing = (h.id && map.get(h.id)) || (h.employeeId && map.get(h.employeeId)) || (h.email && map.get(h.email.toLowerCase()));
    map.set(key, existing ? { ...existing, ...h } : h);
  }
  return Array.from(map.values());
}

const recentEmployeeMutations = new Map<string, { data: Partial<Employee>; expiresAt: number }>();
const deletedAnnouncementTombstones = new Map<string, number>();
const deletedCommentTombstones = new Map<string, number>();
const deletedSubmissionTombstones = new Map<string, number>();
const deletedRequirementTombstones = new Map<string, number>();
const recentAnnouncementMutations = new Map<string, { data: Partial<Announcement>; expiresAt: number }>();

function markRequirementDeleted(id: string, ttlMs = 45000) {
  if (id) deletedRequirementTombstones.set(id, Date.now() + ttlMs);
}
function isRequirementDeleted(id?: string): boolean {
  if (!id) return false;
  const exp = deletedRequirementTombstones.get(id);
  if (!exp) return false;
  if (exp > Date.now()) return true;
  deletedRequirementTombstones.delete(id);
  return false;
}

function markAnnouncementDeleted(id: string, ttlMs = 35000) {
  if (id) deletedAnnouncementTombstones.set(id, Date.now() + ttlMs);
}
function isAnnouncementDeleted(id?: string): boolean {
  if (!id) return false;
  const exp = deletedAnnouncementTombstones.get(id);
  if (!exp) return false;
  if (exp > Date.now()) return true;
  deletedAnnouncementTombstones.delete(id);
  return false;
}
function markCommentDeleted(id: string, ttlMs = 35000) {
  if (id) deletedCommentTombstones.set(id, Date.now() + ttlMs);
}
function isCommentDeleted(id?: string): boolean {
  if (!id) return false;
  const exp = deletedCommentTombstones.get(id);
  if (!exp) return false;
  if (exp > Date.now()) return true;
  deletedCommentTombstones.delete(id);
  return false;
}
function markSubmissionDeleted(announcementId: string, employeeId: string, ttlMs = 35000) {
  if (announcementId && employeeId) {
    deletedSubmissionTombstones.set(`${announcementId}::${employeeId}`, Date.now() + ttlMs);
  }
}
function isSubmissionDeleted(announcementId?: string, employeeId?: string): boolean {
  if (!announcementId || !employeeId) return false;
  const key = `${announcementId}::${employeeId}`;
  const exp = deletedSubmissionTombstones.get(key);
  if (!exp) return false;
  if (exp > Date.now()) return true;
  deletedSubmissionTombstones.delete(key);
  return false;
}
function recordAnnouncementMutation(id: string, data: Partial<Announcement>, ttlMs = 30000) {
  if (!id) return;
  const prev = recentAnnouncementMutations.get(id);
  recentAnnouncementMutations.set(id, {
    data: prev && prev.expiresAt > Date.now() ? { ...prev.data, ...data } : { ...data },
    expiresAt: Date.now() + ttlMs,
  });
}
function getActiveAnnouncementMutation(id?: string): Partial<Announcement> | null {
  if (!id) return null;
  const entry = recentAnnouncementMutations.get(id);
  if (!entry) return null;
  if (entry.expiresAt > Date.now()) return entry.data;
  recentAnnouncementMutations.delete(id);
  return null;
}

function recordOptimisticEmployeeMutation(keys: (string | undefined)[], data: Partial<Employee>, ttlMs = 25000) {
  const cleanData: Partial<Employee> = { ...data };
  delete (cleanData as any)._skipRemoteSync;
  const expiresAt = Date.now() + ttlMs;
  for (const k of keys) {
    if (!k) continue;
    const prev = recentEmployeeMutations.get(k);
    recentEmployeeMutations.set(k, {
      data: prev && prev.expiresAt > Date.now() ? { ...prev.data, ...cleanData } : cleanData,
      expiresAt,
    });
  }
}

function getActiveOptimisticMutation(emp: Partial<Employee> | undefined): Partial<Employee> | null {
  if (!emp) return null;
  const now = Date.now();
  const candidates = [emp.id, emp.employeeId, emp.email?.toLowerCase()].filter(Boolean) as string[];
  for (const k of candidates) {
    const entry = recentEmployeeMutations.get(k);
    if (entry) {
      if (entry.expiresAt > now) return entry.data;
      recentEmployeeMutations.delete(k);
    }
  }
  return null;
}

function mergeEmployees(
  remoteEmployees: Employee[],
  localEmployees: Employee[]
): Employee[] {
  if (!remoteEmployees || remoteEmployees.length === 0) {
    return localEmployees || [];
  }
  const localMap = new Map<string, Employee>();
  (localEmployees || []).forEach((e) => {
    if (e.id) localMap.set(e.id, e);
    if (e.employeeId) localMap.set(e.employeeId, e);
    if (e.email) localMap.set(e.email.toLowerCase(), e);
  });

  return remoteEmployees.map((remote) => {
    const local = localMap.get(remote.id) || (remote.employeeId ? localMap.get(remote.employeeId) : undefined) || (remote.email ? localMap.get(remote.email.toLowerCase()) : undefined);
    const pendingMut = getActiveOptimisticMutation(remote) || getActiveOptimisticMutation(local);
    if (!local) {
      return pendingMut ? ({ ...remote, ...pendingMut } as Employee) : remote;
    }

    const hasRemoteHte = remote.companyName && !isInvalidHteCompany(remote.companyName);
    const hasLocalHte = local.companyName && !isInvalidHteCompany(local.companyName);

    // Remote submittedDocuments (hydrated from cloud trainee_documents_store / DB) is authoritative
    // unless an optimistic mutation is still in-flight for this employee.
    let mergedDocs: TraineeDocuments = {};
    if (pendingMut?.submittedDocuments !== undefined) {
      mergedDocs = { ...(pendingMut.submittedDocuments || {}) };
    } else if (remote.submittedDocuments !== undefined) {
      Object.entries(remote.submittedDocuments || {}).forEach(([docKey, remoteDocItem]) => {
        if (!remoteDocItem) return;
        const localDocItem = local.submittedDocuments?.[docKey];
        mergedDocs[docKey] = {
          ...(localDocItem || {}),
          ...remoteDocItem,
          dataUrl: remoteDocItem.dataUrl || remoteDocItem.fileUrl || localDocItem?.dataUrl,
          fileUrl: remoteDocItem.fileUrl || remoteDocItem.dataUrl || localDocItem?.fileUrl,
          files: Array.isArray(remoteDocItem.files)
            ? remoteDocItem.files
            : undefined,
          description: remoteDocItem.description !== undefined ? remoteDocItem.description : localDocItem?.description,
          notes: remoteDocItem.notes !== undefined ? remoteDocItem.notes : localDocItem?.notes,
          status: remoteDocItem.status || localDocItem?.status,
        };
      });
    } else if (local.submittedDocuments) {
      mergedDocs = { ...local.submittedDocuments };
    }

    // If local has valid HTE assignment (e.g. just deployed!) but remote does not yet, preserve both HTE AND approval/active status!
    let baseMerged: Employee;
    if (hasLocalHte && !hasRemoteHte) {
      baseMerged = {
        ...local,
        ...remote,
        active: local.active === true ? true : (remote.active ?? local.active),
        approvalStatus: local.approvalStatus === 'approved' ? 'approved' : (remote.approvalStatus || local.approvalStatus),
        applicationStatus: local.applicationStatus === 'approved' ? 'approved' : (remote.applicationStatus || local.applicationStatus),
        submittedDocuments: Object.keys(mergedDocs).length > 0 ? mergedDocs : undefined,
        documentsPassed: remote.documentsPassed !== undefined ? remote.documentsPassed : local.documentsPassed,
        documentsStatus: remote.documentsStatus || local.documentsStatus,
        companyName: local.companyName,
        supervisorName: local.supervisorName || remote.supervisorName,
        hteId: local.hteId || remote.hteId,
        companyAddress: local.companyAddress || remote.companyAddress,
        registrationLocation: local.registrationLocation || remote.registrationLocation,
        registrationAddress: local.registrationAddress || remote.registrationAddress,
        registrationRadius: local.registrationRadius || remote.registrationRadius,
      };
    } else {
      baseMerged = {
        ...local,
        ...remote,
        submittedDocuments: Object.keys(mergedDocs).length > 0 ? mergedDocs : undefined,
        documentsPassed: remote.documentsPassed !== undefined ? remote.documentsPassed : local.documentsPassed,
        documentsStatus: remote.documentsStatus || local.documentsStatus,
        hteId: remote.hteId || local.hteId,
        companyName: remote.companyName || local.companyName,
        supervisorName: remote.supervisorName || local.supervisorName,
        companyAddress: remote.companyAddress || local.companyAddress,
        registrationLocation: remote.registrationLocation || local.registrationLocation,
        registrationAddress: remote.registrationAddress || local.registrationAddress,
        registrationRadius: remote.registrationRadius || local.registrationRadius,
      };
    }

    return pendingMut ? ({ ...baseMerged, ...pendingMut } as Employee) : baseMerged;
  });
}

export function AppProvider({ children }: { children: ReactNode }) {
  cleanupStorageQuota();
  migrateGeofenceStorageOnce();
  migrateInstructorPositionOnce();
  const [isLoading, setIsLoading] = useState(false);
  const [useSupabase, setUseSupabase] = useState(() => isSupabaseConfigured());

  const [currentUser, setRawCurrentUser] = useState<User | null>(() => {
    const expiryStr = typeof window !== 'undefined' ? localStorage.getItem('ojt_token_expires_at') : null;
    if (expiryStr && Date.now() >= Number(expiryStr)) {
      clearAuthStorage();
      return null;
    }
    const primary = loadFromStorage<User | null>(STORAGE_KEYS.CURRENT_USER, null);
    if (primary) {
      if (!expiryStr && typeof window !== 'undefined') {
        issueSessionToken(primary);
      }
      return primary;
    }
    const legacyUser = loadFromStorage<User | null>('ojt_user', null);
    if (legacyUser) {
      if (!expiryStr && typeof window !== 'undefined') {
        issueSessionToken(legacyUser);
      }
      return legacyUser;
    }
    const cur = loadFromStorage<User | null>('ojt_current_user', null);
    if (cur && !expiryStr && typeof window !== 'undefined') {
      issueSessionToken(cur);
    }
    return cur;
  });

  const [tokenExpiresAt, setTokenExpiresAt] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null;
    const stored = localStorage.getItem('ojt_token_expires_at');
    return stored ? Number(stored) : null;
  });

  const [tokenSecondsRemaining, setTokenSecondsRemaining] = useState<number>(() => {
    if (typeof window === 'undefined') return TOKEN_LIFETIME_SEC;
    const stored = localStorage.getItem('ojt_token_expires_at');
    if (!stored) return TOKEN_LIFETIME_SEC;
    return Math.max(0, Math.floor((Number(stored) - Date.now()) / 1000));
  });

  const setCurrentUser = useCallback((userOrUpdater: User | null | ((prev: User | null) => User | null)) => {
    setRawCurrentUser((prev) => {
      const nextUser = typeof userOrUpdater === 'function' ? userOrUpdater(prev) : userOrUpdater;
      if (nextUser) {
        const currentExp = Number(localStorage.getItem('ojt_token_expires_at'));
        if (!prev || prev.id !== nextUser.id || !currentExp || currentExp <= Date.now()) {
          const issued = issueSessionToken(nextUser);
          setTokenExpiresAt(issued.expiresAt);
          setTokenSecondsRemaining(TOKEN_LIFETIME_SEC);
        }
      } else {
        setTokenExpiresAt(null);
        setTokenSecondsRemaining(TOKEN_LIFETIME_SEC);
      }
      return nextUser;
    });
  }, []);
  const [settings, setSettings] = useState<AppSettings>(() => {
    const stored = loadFromStorage<Partial<AppSettings>>(STORAGE_KEYS.SETTINGS, {});
    const currentAcademicYear = '2026-2027';
    const academicYears = Array.from(new Set([
      ...(stored.academicYears || DEFAULT_SETTINGS.academicYears),
      '2025-2026',
      '2026-2027',
    ]));
    const academicYearHours: Record<string, number> = {
      ...(DEFAULT_SETTINGS.academicYearHours || {}),
      ...(stored.academicYearHours || {}),
    };
    for (const yr of academicYears) {
      if (!academicYearHours[yr] || Number(academicYearHours[yr]) <= 0) {
        academicYearHours[yr] = TRAINEE_REQUIRED_HOURS;
      }
    }
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      academicYears,
      activeAcademicYear: stored.activeAcademicYear || currentAcademicYear,
      academicYearHours,
    };
  });
  const settingsRef = useRef<AppSettings>(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const [employees, setEmployeesState] = useState<Employee[]>(() => {
    const stored = loadFromStorage<Employee[]>(STORAGE_KEYS.EMPLOYEES, []);
    const storedSettings = loadFromStorage<Partial<AppSettings>>(STORAGE_KEYS.SETTINGS, {});
    const filtered = stored.filter(
      (e) => !e.name?.toLowerCase().includes('darius') && !e.email?.toLowerCase().includes('benales')
    );
    const normalized = normalizeTraineeRequiredHours(
      filtered,
      storedSettings.academicYearHours,
      storedSettings.activeAcademicYear || '2026-2027'
    );
    if (normalized !== stored) {
      saveToStorage(STORAGE_KEYS.EMPLOYEES, normalized);
    }
    return normalized;
  });
  // Trainee accounts resolve required OJT hours per Academic Year (defaulting to 600 hours).
  const setEmployees = useCallback((action: React.SetStateAction<Employee[]>) => {
    setEmployeesState((prev) =>
      normalizeTraineeRequiredHours(
        typeof action === 'function' ? (action as (p: Employee[]) => Employee[])(prev) : action,
        settingsRef.current?.academicYearHours,
        settingsRef.current?.activeAcademicYear
      )
    );
  }, []);

  useEffect(() => {
    setEmployeesState((prev) => {
      const normalized = normalizeTraineeRequiredHours(
        prev,
        settings.academicYearHours,
        settings.activeAcademicYear
      );
      if (normalized !== prev) {
        saveToStorage(STORAGE_KEYS.EMPLOYEES, normalized);
      }
      return normalized;
    });
  }, [settings.academicYearHours, settings.activeAcademicYear]);

  const [timeRecords, setTimeRecords] = useState<TimeRecord[]>(() => {
    const stored = loadFromStorage<TimeRecord[]>(STORAGE_KEYS.TIME_RECORDS, []);
    return sanitizeTimeRecords(stored);
  });
  const [geofenceZones, setGeofenceZones] = useState<GeofenceZone[]>(() => {
    const stored = loadFromStorage<unknown>(STORAGE_KEYS.GEOFENCE_ZONES, []);
    const sanitized = sanitizeGeofenceZones(stored);
    const filtered = sanitized.filter(
      (z) => !z.name?.toLowerCase().includes('darius') && !z.name?.toLowerCase().includes('benales')
    );
    if (filtered.length !== sanitized.length) {
      saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, filtered);
    }
    return filtered;
  });
  const [evaluations, setEvaluations] = useState<Evaluation[]>(() => loadFromStorage(STORAGE_KEYS.EVALUATIONS, []));
  function deduplicateComments(list: AnnouncementComment[]): AnnouncementComment[] {
    if (!Array.isArray(list)) return [];
    const result: AnnouncementComment[] = [];
    const seenIds = new Set<string>();

    for (const c of list) {
      if (!c || !c.content || !c.announcementId) continue;
      if (c.id && seenIds.has(c.id)) continue;

      const cTime = new Date(c.createdAt || 0).getTime();
      const isDup = result.some((existing) => {
        if (existing.announcementId !== c.announcementId) return false;
        if ((existing.authorName || '').trim().toLowerCase() !== (c.authorName || '').trim().toLowerCase()) return false;
        if (existing.content.trim().toLowerCase() !== c.content.trim().toLowerCase()) return false;
        const existingTime = new Date(existing.createdAt || 0).getTime();
        return Math.abs(cTime - existingTime) < 60000;
      });

      if (isDup) continue;

      if (c.id) seenIds.add(c.id);
      result.push(c);
    }
    return result;
  }

  function extractCommentsFromAnnouncements(announcementsList: Announcement[]): AnnouncementComment[] {
    if (!Array.isArray(announcementsList)) return [];
    const comments: AnnouncementComment[] = [];
    for (const ann of announcementsList) {
      if (ann && ann.comments && typeof ann.comments === 'string') {
        try {
          const parsed = JSON.parse(ann.comments);
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              if (item && item.content) {
                const commentId = item.id || `comm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                comments.push({
                  id: commentId,
                  announcementId: ann.id,
                  employeeId: item.employeeId,
                  authorName: item.authorName || 'User',
                  authorRole: item.authorRole || 'employee',
                  content: item.content,
                  createdAt: item.createdAt || ann.createdAt || new Date().toISOString(),
                });
              }
            }
          }
        } catch {
          // Non-JSON comments string, ignore
        }
      }
    }
    return deduplicateComments(comments);
  }

  const [announcements, setAnnouncements] = useState<Announcement[]>(() => {
    const stored = loadFromStorage<Announcement[]>(STORAGE_KEYS.ANNOUNCEMENTS, []);
    if (stored.length === 0) {
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, DEFAULT_ANNOUNCEMENTS);
      return DEFAULT_ANNOUNCEMENTS;
    }
    return stored;
  });
  const [announcementSubmissions, setAnnouncementSubmissions] = useState<AnnouncementSubmission[]>(() =>
    loadFromStorage<AnnouncementSubmission[]>(STORAGE_KEYS.ANNOUNCEMENT_SUBMISSIONS, [])
  );
  const [announcementComments, setAnnouncementComments] = useState<AnnouncementComment[]>(() => {
    const stored = loadFromStorage<AnnouncementComment[]>(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, []);
    const storedAnn = loadFromStorage<Announcement[]>(STORAGE_KEYS.ANNOUNCEMENTS, []);
    const fromAnn = extractCommentsFromAnnouncements(storedAnn);
    const merged = deduplicateComments([...fromAnn, ...stored]);
    saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, merged);
    return merged;
  });
  const [requiredDocuments, setRequiredDocuments] = useState<RequiredDocument[]>(() => {
    const stored = loadFromStorage<RequiredDocument[]>(STORAGE_KEYS.REQUIRED_DOCUMENTS, []);
    const cleaned = stored.filter(
      (d) => !/^\s*synced from (?:instructor|hte) announcement\b/i.test(String(d?.notes || ''))
    );
    if (cleaned.length !== stored.length) {
      saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENTS, cleaned);
    }
    return cleaned;
  });
  const requiredDocumentsRef = useRef<RequiredDocument[]>(requiredDocuments);
  requiredDocumentsRef.current = requiredDocuments;
  const [requiredDocumentSubmissions, setRequiredDocumentSubmissions] = useState<RequiredDocumentSubmission[]>(() =>
    loadFromStorage<RequiredDocumentSubmission[]>(STORAGE_KEYS.REQUIRED_DOCUMENT_SUBMISSIONS, [])
  );
  const [hostSupervisors, setHostSupervisors] = useState<HostSupervisor[]>(() => {
    const stored = loadFromStorage<HostSupervisor[]>(STORAGE_KEYS.HOST_SUPERVISORS, []);
    const filtered = stored.filter(
      (h) => !h.name?.toLowerCase().includes('darius') && !h.email?.toLowerCase().includes('benales')
    );
    if (filtered.length !== stored.length) {
      saveToStorage(STORAGE_KEYS.HOST_SUPERVISORS, filtered);
    }
    return filtered;
  });
  const [hostFeedback, setHostFeedback] = useState<HostFeedback[]>(() => {
    const stored = loadFromStorage<HostFeedback[]>(STORAGE_KEYS.HOST_FEEDBACK, []);
    if (stored.length === 0) {
      saveToStorage(STORAGE_KEYS.HOST_FEEDBACK, DEFAULT_HOST_FEEDBACK);
      return DEFAULT_HOST_FEEDBACK;
    }
    return stored;
  });
  const [passwords, setPasswords] = useState<Record<string, string>>(() => {
    if (isSupabaseConfigured()) {
      try {
        localStorage.removeItem(STORAGE_KEYS.PASSWORDS);
        localStorage.removeItem('ojt_passwords');
      } catch {}
      return {};
    }
    const stored = loadFromStorage<Record<string, string>>(STORAGE_KEYS.PASSWORDS, {});
    const normalized = normalizePasswordMap(stored);
    if (Object.keys(normalized).length === 0) {
      return normalizePasswordMap(DEFAULT_PASSWORDS);
    }
    const defaults = normalizePasswordMap(DEFAULT_PASSWORDS);
    Object.entries(defaults).forEach(([key, value]) => {
      if (!normalized[key]) normalized[key] = value;
    });
    return normalized;
  });

  const [monthlyDttrs, setMonthlyDttrs] = useState<MonthlyDttrRecord[]>(() =>
    loadFromStorage<MonthlyDttrRecord[]>(STORAGE_KEYS.MONTHLY_DTTR, [])
  );
  const timeRecordsRef = useRef<TimeRecord[]>(timeRecords);
  timeRecordsRef.current = timeRecords;
  const monthlyDttrsRef = useRef<MonthlyDttrRecord[]>(monthlyDttrs);
  monthlyDttrsRef.current = monthlyDttrs;

  const [monitoringReports, setMonitoringReports] = useState<MonitoringReport[]>(() => {
    const stored = loadFromStorage<MonitoringReport[]>(STORAGE_KEYS.MONITORING_REPORTS, []);
    // Keep only file-based Monitoring Reports (Mid-Term, End-Term, Monthly) and remove all legacy auto-generated 9-question cards
    const cleaned = stored.filter(
      (r) =>
        Boolean(r.createdByRole) ||
        (Array.isArray(r.instructorFiles) && r.instructorFiles.length > 0) ||
        (Array.isArray(r.traineeFiles) && r.traineeFiles.length > 0) ||
        (Array.isArray(r.submissions) && r.submissions.length > 0)
    );
    if (cleaned.length !== stored.length) {
      saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, cleaned);
    }
    return cleaned;
  });

  const [traineeSelfMonitoringReports, setTraineeSelfMonitoringReports] = useState<TraineeSelfMonitoringReport[]>(() => {
    const stored = loadFromStorage<TraineeSelfMonitoringReport[]>(STORAGE_KEYS.TRAINEE_SELF_MONITORING_REPORTS, []);
    const cleaned = (stored || []).filter((r) => r && r.id && !String(r.id).startsWith('smr-demo-'));
    if (cleaned.length !== (stored || []).length) {
      saveToStorage(STORAGE_KEYS.TRAINEE_SELF_MONITORING_REPORTS, cleaned);
    }
    return cleaned;
  });

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, monitoringReports);
  }, [monitoringReports]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.TRAINEE_SELF_MONITORING_REPORTS, traineeSelfMonitoringReports);
  }, [traineeSelfMonitoringReports]);

  // Real-time cross-tab synchronization for Monitoring Reports between Instructor and Trainee tabs
  useEffect(() => {
    const handleStorageOrCustom = (e?: Event) => {
      if (e && e.type === 'storage' && (e as StorageEvent).key && (e as StorageEvent).key !== STORAGE_KEYS.MONITORING_REPORTS) {
        return;
      }
      const latest = loadFromStorage<MonitoringReport[]>(STORAGE_KEYS.MONITORING_REPORTS, []).filter(
        (r) =>
          Boolean(r.createdByRole) ||
          (Array.isArray(r.instructorFiles) && r.instructorFiles.length > 0) ||
          (Array.isArray(r.traineeFiles) && r.traineeFiles.length > 0) ||
          (Array.isArray(r.submissions) && r.submissions.length > 0)
      );
      setMonitoringReports(latest);
    };
    window.addEventListener('storage', handleStorageOrCustom);
    window.addEventListener('ojt_monitoring_reports_updated', handleStorageOrCustom);
    return () => {
      window.removeEventListener('storage', handleStorageOrCustom);
      window.removeEventListener('ojt_monitoring_reports_updated', handleStorageOrCustom);
    };
  }, []);

  // Real-time cross-tab synchronization for Geofence Zones, Employees, and HTEs
  useEffect(() => {
    const handleGeofenceStorageOrCustom = (e?: Event) => {
      if (
        e &&
        e.type === 'storage' &&
        (e as StorageEvent).key &&
        (e as StorageEvent).key !== STORAGE_KEYS.GEOFENCE_ZONES &&
        (e as StorageEvent).key !== STORAGE_KEYS.EMPLOYEES &&
        (e as StorageEvent).key !== STORAGE_KEYS.HOST_SUPERVISORS &&
        (e as StorageEvent).key !== STORAGE_KEYS.CURRENT_USER
      ) {
        return;
      }
      try {
        const freshZones = loadFromStorage<GeofenceZone[]>(STORAGE_KEYS.GEOFENCE_ZONES, []);
        if (freshZones.length > 0) {
          setGeofenceZones(sanitizeGeofenceZones(freshZones));
        }
        const freshEmps = loadFromStorage<Employee[]>(STORAGE_KEYS.EMPLOYEES, []);
        if (freshEmps.length > 0) {
          setEmployees(freshEmps);
        }
        const freshHosts = loadFromStorage<HostSupervisor[]>(STORAGE_KEYS.HOST_SUPERVISORS, []);
        if (freshHosts.length > 0) {
          setHostSupervisors(freshHosts);
        }
        const storedUser = loadFromStorage<any>(STORAGE_KEYS.CURRENT_USER, null);
        if (storedUser) {
          setCurrentUser(storedUser);
        }
      } catch (err) {
        console.warn('Cross-tab geofence sync notice:', err);
      }
    };
    window.addEventListener('storage', handleGeofenceStorageOrCustom);
    window.addEventListener('ojt_geofence_updated', handleGeofenceStorageOrCustom);
    return () => {
      window.removeEventListener('storage', handleGeofenceStorageOrCustom);
      window.removeEventListener('ojt_geofence_updated', handleGeofenceStorageOrCustom);
    };
  }, []);

  // Check if Supabase is configured and load initial data
  useEffect(() => {
    let isMounted = true;

    const initializeData = async () => {
      const configured = isSupabaseConfigured();

      if (!isMounted) return;
      setUseSupabase(configured);

      if (configured) {
        try {
          setIsLoading(true);

          // Wait for Supabase Auth session restoration so RLS evaluates with authenticated instructor privileges
          const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
          const isOAuthCallbackRoute = pathname.startsWith('/oauth-callback');
          const isRegisterRoute = pathname.startsWith('/register');
          const isAuthRoute =
            pathname === '/' ||
            pathname.startsWith('/login') ||
            isRegisterRoute ||
            pathname.startsWith('/reset-password') ||
            isOAuthCallbackRoute;

          const isLoginScreenOnly =
            !currentUser && (pathname === '/' || pathname.startsWith('/login'));

          if ((isOAuthCallbackRoute || isLoginScreenOnly) && !currentUser) {
            if (isMounted) {
              setIsLoading(false);
            }
            return;
          }

          try {
            await supabase.auth.getSession();
          } catch {}

          // Run one-time Supabase migration to normalize 'Administrator' → 'OJT Instructor'
          if (!isAuthRoute || currentUser) {
            try {
              if (localStorage.getItem('ojt_migrated_instructor_positions') !== 'done') {
                // import lazily to avoid circular imports at module level
                const { migrateAdministratorPosition } = await import('../services/supabaseService');
                migrateAdministratorPosition().catch(() => { });
                localStorage.setItem('ojt_migrated_instructor_positions', 'done');
              }
            } catch {
              // ignore migration errors
            }
          }

          const shouldFetchFullDashboardData = !isAuthRoute || Boolean(currentUser);
          if (shouldFetchFullDashboardData) {
            lastRefreshTimeRef.current = Date.now();
          }

          // Fetch data from Supabase in parallel without saturating sockets on the unauthenticated login page
          Promise.allSettled([
            supabaseService.fetchEmployees().then((emp) => {
              if (isMounted && emp && emp.length > 0) {
                setEmployees((prev) => {
                  const merged = mergeEmployees(emp, prev);
                  saveToStorage(STORAGE_KEYS.EMPLOYEES, merged);
                  return merged;
                });

                // If the currently stored Trainee account was deleted by an Instructor, revoke session & redirect to /register!
                const curU = currentUserRef.current;
                if (curU && curU.role === 'employee' && !getActiveOptimisticMutation(curU as any)) {
                  const stillExists = emp.some(
                    (e) =>
                      e.id === curU.id ||
                      (e.employeeId && (e.employeeId === curU.employeeId || e.employeeId === curU.id)) ||
                      (curU.email && e.email && normalizeEmail(e.email) === normalizeEmail(curU.email))
                  );
                  if (!stillExists) {
                    clearAuthStorage();
                    setRawCurrentUser(null);
                    supabase.auth.signOut().catch(() => {});
                    toast.error('Your account was removed from the system. Please start a new registration.');
                    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/app')) {
                      window.location.replace('/register?role=trainee');
                    }
                  }
                }

                // Auto-discover academic years from loaded employees (e.g. '2026-2027')
                const employeeAYs = Array.from(new Set(
                  emp.map((e) => e.academicYear).filter((ay): ay is string => Boolean(ay && /^\d{4}-\d{4}$/.test(ay)))
                ));
                if (employeeAYs.length > 0) {
                  setSettings((prev) => {
                    const mergedYears = Array.from(new Set([
                      ...(prev.academicYears || ['2025-2026', '2026-2027']),
                      ...employeeAYs,
                      '2025-2026',
                      '2026-2027',
                    ]));
                    const activeYear = (prev.activeAcademicYear && employeeAYs.includes(prev.activeAcademicYear))
                      ? prev.activeAcademicYear
                      : (employeeAYs.includes('2026-2027') ? '2026-2027' : employeeAYs[0]);
                    const next = {
                      ...prev,
                      academicYears: mergedYears,
                      activeAcademicYear: activeYear,
                    };
                    saveToStorage(STORAGE_KEYS.SETTINGS, next);
                    return next;
                  });
                }
              }
            }),
            (shouldFetchFullDashboardData
              ? (currentUser?.role === 'employee' && currentUser.id
                  ? supabaseService.fetchTimeRecordsForEmployee(
                      currentUser.id,
                      [currentUser.employeeId, currentUser.email].filter(Boolean) as string[],
                      { force: true }
                    )
                  : supabaseService.fetchTimeRecords(true)
                ).then((recs) => {
                  if (isMounted && recs && recs.length > 0) {
                    setTimeRecords((prev) => {
                      const merged = mergeTimeRecords(recs, prev);
                      saveToStorage(STORAGE_KEYS.TIME_RECORDS, merged);
                      return merged;
                    });
                  }
                }).catch(() => {})
              : Promise.resolve()),
            (shouldFetchFullDashboardData || isRegisterRoute
              ? supabaseService.fetchGeofenceZones().then((zones) => {
                  if (isMounted && zones) {
                    const sanitized = sanitizeGeofenceZones(zones);
                    if (sanitized.length > 0) {
                      setGeofenceZones(sanitized);
                      saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, sanitized);
                    }
                  }
                }).catch(() => {})
              : Promise.resolve()),
            (shouldFetchFullDashboardData || isRegisterRoute
              ? supabaseService.fetchSettings(isRegisterRoute).then((st) => {
                  if (isMounted && st) {
                    setSettings((prev) => {
                      const mergedYears = Array.from(new Set([
                        ...(prev.academicYears || ['2025-2026', '2026-2027']),
                        ...(st.academicYears || []),
                        '2025-2026',
                        '2026-2027',
                      ]));
                      const activeYear = st.activeAcademicYear || prev.activeAcademicYear || '2026-2027';
                      const mergedHours: Record<string, number> = {
                        ...(prev.academicYearHours || {}),
                        ...(st.academicYearHours || {}),
                      };
                      for (const yr of mergedYears) {
                        if (!mergedHours[yr] || Number(mergedHours[yr]) <= 0) {
                          mergedHours[yr] = TRAINEE_REQUIRED_HOURS;
                        }
                      }
                      const next = {
                        ...prev,
                        ...st,
                        academicYears: mergedYears,
                        activeAcademicYear: activeYear,
                        academicYearHours: mergedHours,
                      };
                      saveToStorage(STORAGE_KEYS.SETTINGS, next);
                      return next;
                    });
                  }
                }).catch(() => {})
              : Promise.resolve()),
            (shouldFetchFullDashboardData
              ? supabaseService.fetchEvaluations().then((ev) => {
                  if (isMounted && ev && ev.length > 0) {
                    setEvaluations(ev);
                    saveToStorage(STORAGE_KEYS.EVALUATIONS, ev);
                  }
                }).catch(() => {})
              : Promise.resolve()),
            (shouldFetchFullDashboardData
              ? supabaseService.fetchAnnouncements().then((ann) => {
                  if (isMounted && ann && ann.length > 0) {
                    setAnnouncements(ann);
                    saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, ann);
                    const fromAnn = extractCommentsFromAnnouncements(ann);
                    if (fromAnn.length > 0) {
                      setAnnouncementComments((prev) => {
                        const merged = deduplicateComments([...fromAnn, ...prev]);
                        saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, merged);
                        return merged;
                      });
                    }
                  }
                }).catch(() => {})
              : Promise.resolve()),
            (shouldFetchFullDashboardData
              ? supabaseService.fetchAnnouncementSubmissions().then((subs) => {
                  if (isMounted && subs && subs.length > 0) setAnnouncementSubmissions(subs);
                }).catch(() => {})
              : Promise.resolve()),
            (shouldFetchFullDashboardData
              ? supabaseService.fetchAnnouncementComments().then((comms) => {
                  if (isMounted && comms && comms.length > 0) {
                    setAnnouncementComments((prev) => {
                      const merged = deduplicateComments([...comms, ...prev]);
                      saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, merged);
                      return merged;
                    });
                  }
                }).catch(() => {})
              : Promise.resolve()),
            (shouldFetchFullDashboardData
              ? supabaseService.fetchHostFeedback().then((fb) => {
                  if (isMounted && fb && fb.length > 0) setHostFeedback(fb);
                }).catch(() => {})
              : Promise.resolve()),
            supabaseService.fetchHostSupervisors().then((sup) => {
              if (isMounted && Array.isArray(sup)) {
                const filtered = sup.filter(
                  (h) => !h.name?.toLowerCase().includes('darius') && !h.email?.toLowerCase().includes('benales')
                );
                setHostSupervisors(filtered);
                saveToStorage(STORAGE_KEYS.HOST_SUPERVISORS, filtered);
              }
            }),
            (shouldFetchFullDashboardData
              ? supabaseService.fetchRequiredDocumentsFromStorage(true).then((reqDocs) => {
                  if (isMounted && Array.isArray(reqDocs)) {
                    const isAnnDoc = (d: RequiredDocument) =>
                      /^\s*synced from (?:instructor|hte) announcement\b/i.test(String(d?.notes || ''));
                    const cleanedRemote = reqDocs.filter((d) => d && !isAnnDoc(d) && !isRequirementDeleted(d.id));
                    const prev = requiredDocumentsRef.current;
                    const merged = [...cleanedRemote];
                    for (const p of prev) {
                      if (!p || isAnnDoc(p) || isRequirementDeleted(p.id)) continue;
                      const createdMs = new Date(p.createdAt || 0).getTime();
                      const isVeryRecent = !Number.isNaN(createdMs) && Date.now() - createdMs < 15000;
                      if (isVeryRecent && !merged.some((m) => m.id === p.id || m.title.toLowerCase().trim() === p.title.toLowerCase().trim())) {
                        merged.unshift(p);
                      }
                    }
                    requiredDocumentsRef.current = merged;
                    setRequiredDocuments(merged);
                    saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENTS, merged);
                  }
                }).catch(() => {})
              : Promise.resolve()),
            (shouldFetchFullDashboardData
              ? supabaseService.fetchMonitoringReportsFromStorage().then((remoteReports) => {
                  if (isMounted && Array.isArray(remoteReports)) {
                    setMonitoringReports((prev) => {
                      const merged =
                        remoteReports.length > 0
                          ? supabaseService.mergeMonitoringReportsList(remoteReports, [], { authoritativePrimary: true })
                          : prev;
                      saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, merged);
                      return merged;
                    });
                  }
                }).catch(() => {})
              : Promise.resolve()),
            (shouldFetchFullDashboardData
              ? supabaseService.fetchDttrStoreFromStorage().then((dttrStore) => {
                  if (isMounted && dttrStore) {
                    if (Array.isArray(dttrStore.monthlyDttrs) && dttrStore.monthlyDttrs.length > 0) {
                      setMonthlyDttrs((prev) => {
                        const merged = supabaseService.mergeMonthlyDttrsList(dttrStore.monthlyDttrs, prev);
                        saveToStorage(STORAGE_KEYS.MONTHLY_DTTR, merged);
                        return merged;
                      });
                    }
                    if (Array.isArray(dttrStore.timeRecords) && dttrStore.timeRecords.length > 0) {
                      setTimeRecords((prev) => {
                        const merged = mergeTimeRecords(dttrStore.timeRecords, prev);
                        saveToStorage(STORAGE_KEYS.TIME_RECORDS, merged);
                        return merged;
                      });
                    }
                  }
                }).catch(() => {})
              : Promise.resolve()),
          ]).finally(() => {
            if (isMounted) {
              setIsLoading(false);
            }
          });
        } catch (error) {
          console.error('Error loading data from Supabase:', error);
          if (isMounted) {
            setIsLoading(false);
          }
        }
      }
    };

    initializeData();

    return () => {
      isMounted = false;
    };
  }, [currentUser?.id]);

  // Instant <100ms cross-device & cross-tab Realtime Broadcast subscription for Tasks, File Uploads, and Announcements
  useEffect(() => {
    const unsubscribe = supabaseService.subscribeLiveEvents((ev) => {
      const { type, payload } = ev;
      if (!type || !payload) return;

      if (type === 'task_updated' || type === 'attendance_updated') {
        const account = currentUserRef.current?.id;
        if (!account) return;
        void supabaseService.fetchDttrStoreFromStorage(true).then(payload => {
          if (currentUserRef.current?.id !== account) return;
          if (Array.isArray(payload.monthlyDttrs) && payload.monthlyDttrs.length > 0) {
            setMonthlyDttrs((prev) => {
              const merged = supabaseService.mergeMonthlyDttrsList(payload.monthlyDttrs, prev);
              saveToStorage(STORAGE_KEYS.MONTHLY_DTTR, merged);
              return merged;
            });
          }
          if (Array.isArray(payload.timeRecords) && payload.timeRecords.length > 0) {
            setTimeRecords((prev) => {
              const merged = mergeTimeRecords(payload.timeRecords, prev);
              saveToStorage(STORAGE_KEYS.TIME_RECORDS, merged);
              return merged;
            });
          }
          try {
            window.dispatchEvent(new CustomEvent('ojt_live_dttr_updated', { detail: payload }));
          } catch {}
        }).catch(() => {});
      } else if (type === 'announcement_created' && payload.id) {
        setAnnouncements((prev) => {
          const filtered = prev.filter(
            (a) => a.id !== payload.id && !(a.id.startsWith('ann-') && a.title === payload.title && a.createdBy === payload.createdBy)
          );
          const updated = sortAnnouncements([payload as Announcement, ...filtered]);
          saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, updated);
          return updated;
        });
      } else if (type === 'announcement_updated' && payload.id) {
        const inc = payload.updates || {};
        const clearsAttachment =
          inc.photo === '' || inc.photo === null || (Array.isArray(inc.files) && inc.files.length === 0 && !inc.photo);
        if (clearsAttachment) {
          try {
            localStorage.removeItem(`ojt_announcement_files_${payload.id}`);
          } catch {}
        }
        setAnnouncements((prev) => {
          const updated = sortAnnouncements(
            prev.map((a) => {
              if (a.id !== payload.id) return a;
              const next = { ...a, ...inc };
              if (clearsAttachment) {
                delete next.photo;
                delete next.files;
              }
              return next;
            })
          );
          saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, updated);
          return updated;
        });
      } else if (type === 'announcement_deleted' && payload.id) {
        markAnnouncementDeleted(payload.id);
        try {
          localStorage.removeItem(`ojt_announcement_files_${payload.id}`);
        } catch {}
        setAnnouncements((prev) => {
          const updated = prev.filter((a) => a.id !== payload.id);
          saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, updated);
          return updated;
        });
        setAnnouncementComments((prev) => {
          const next = prev.filter((c) => c.announcementId !== payload.id);
          saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, next);
          return next;
        });
        setAnnouncementSubmissions((prev) => {
          const next = prev.filter((s) => s.announcementId !== payload.id);
          saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_SUBMISSIONS, next);
          return next;
        });
      } else if (type === 'announcement_comment' && payload.comment) {
        setAnnouncementComments((prev) => {
          const next = deduplicateComments([...prev, payload.comment]);
          saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, next);
          return next;
        });
      } else if (type === 'announcement_comment_deleted' && payload.announcementId && payload.commentId) {
        markCommentDeleted(payload.commentId);
        setAnnouncementComments((prev) => {
          const next = prev.filter((c) => c.id !== payload.commentId);
          saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, next);
          return next;
        });
        setAnnouncements((prev) => {
          const updated = prev.map((a) => {
            if (a.id !== payload.announcementId || !a.comments || typeof a.comments !== 'string') return a;
            try {
              const parsed = JSON.parse(a.comments);
              if (Array.isArray(parsed)) {
                const filtered = parsed.filter((c: AnnouncementComment) => c.id !== payload.commentId);
                return { ...a, comments: filtered.length > 0 ? JSON.stringify(filtered) : null };
              }
            } catch {}
            return a;
          });
          saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, updated);
          return updated;
        });
      } else if (type === 'announcement_submission' && payload.submission) {
        setAnnouncementSubmissions((prev) => {
          const next = [
            payload.submission,
            ...prev.filter(
              (s) =>
                !(
                  s.announcementId === payload.submission.announcementId &&
                  s.employeeId === payload.submission.employeeId
                )
            ),
          ];
          saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_SUBMISSIONS, next);
          return next;
        });
      } else if (type === 'announcement_submission_deleted' && payload.announcementId && payload.employeeId) {
        markSubmissionDeleted(payload.announcementId, payload.employeeId);
        try {
          localStorage.removeItem(`ojt_ann_sub_files_${payload.announcementId}_${payload.employeeId}`);
        } catch {}
        setAnnouncementSubmissions((prev) => {
          const next = prev.filter(
            (s) => !(s.announcementId === payload.announcementId && s.employeeId === payload.employeeId)
          );
          saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_SUBMISSIONS, next);
          return next;
        });
      } else if (type === 'document_uploaded' && payload.employeeId) {
        setEmployees((prev) => {
          const next = prev.map((emp) => {
            if (emp.id !== payload.employeeId && emp.employeeId !== payload.employeeId) return emp;
            const mergedDocs: Record<string, any> =
              payload.replaceSubmittedDocuments && payload.submittedDocuments && typeof payload.submittedDocuments === 'object'
                ? { ...payload.submittedDocuments }
                : {
                    ...(emp.submittedDocuments || {}),
                    ...(payload.submittedDocuments || {}),
                  };
            if (payload.docKey && payload.documentItem && !payload.removeDocKey) {
              mergedDocs[payload.docKey] = payload.documentItem;
            }
            if (payload.removeDocKey) {
              delete mergedDocs[payload.removeDocKey];
              if (payload.removeDocKey === 'consent') delete mergedDocs.parent_consent;
              if (payload.removeDocKey === 'moa') {
                delete mergedDocs.memorandum;
                delete mergedDocs.endorsement;
              }
              if (payload.removeDocKey === 'medical') delete mergedDocs.clearance;
              const remLower = String(payload.removeDocKey).toLowerCase();
              for (const k of Object.keys(mergedDocs)) {
                if (k.toLowerCase() === remLower) delete mergedDocs[k];
              }
            }
            return {
              ...emp,
              submittedDocuments: mergedDocs,
              documentsPassed: payload.documentsPassed ?? emp.documentsPassed,
              documentsStatus: payload.documentsStatus ?? emp.documentsStatus,
            };
          });
          saveToStorage(STORAGE_KEYS.EMPLOYEES, next);
          return next;
        });

        // Also keep requiredDocumentSubmissions + shared file cache in sync on delete or edit so stale files never reappear
        if (payload.removeDocKey) {
          setRequiredDocumentSubmissions((prev) => {
            const remLower = String(payload.removeDocKey).toLowerCase();
            const next = prev.filter(
              (s) =>
                !(
                  (s.employeeId === payload.employeeId) &&
                  (s.documentId === payload.removeDocKey || String(s.documentId || '').toLowerCase() === remLower)
                )
            );
            saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENT_SUBMISSIONS, next);
            return next;
          });
          try {
            localStorage.removeItem(`ojt_shared_doc_files_${payload.employeeId}_${payload.removeDocKey}`);
            localStorage.removeItem(`ojt_shared_doc_files_${payload.removeDocKey}`);
          } catch {}
        } else if (payload.docKey && payload.documentItem && Array.isArray(payload.documentItem.files)) {
          setRequiredDocumentSubmissions((prev) => {
            const next = prev.map((s) =>
              s.employeeId === payload.employeeId && s.documentId === payload.docKey
                ? {
                    ...s,
                    fileName: payload.documentItem.name || s.fileName,
                    fileUrl: payload.documentItem.fileUrl || payload.documentItem.dataUrl || s.fileUrl,
                    files: payload.documentItem.files,
                    note: payload.documentItem.notes ?? s.note,
                    status: payload.documentItem.status === 'passed' ? ('approved' as const) : ('submitted' as const),
                    verificationStatus: payload.documentItem.status === 'passed' ? ('passed' as const) : ('pending' as const),
                  }
                : s
            );
            saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENT_SUBMISSIONS, next);
            return next;
          });
        }

        try {
          window.dispatchEvent(new CustomEvent('ojt_employee_documents_updated', { detail: payload }));
        } catch {}
      } else if (type === 'requirement_updated' && Array.isArray(payload.docs)) {
        const isAnnDoc = (d: RequiredDocument) =>
          /^\s*synced from (?:instructor|hte) announcement\b/i.test(String(d?.notes || ''));
        if (payload.deletedId) {
          markRequirementDeleted(payload.deletedId);
        }
        const merged = payload.docs.filter((d: RequiredDocument) => d && !isAnnDoc(d) && !isRequirementDeleted(d.id));
        requiredDocumentsRef.current = merged;
        setRequiredDocuments(merged);
        saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENTS, merged);
        try {
          window.dispatchEvent(new CustomEvent('ojt_required_documents_updated'));
        } catch {}
      } else if (type === 'monitoring_updated' && Array.isArray(payload.reports)) {
        setMonitoringReports((prev) => {
          const merged = payload.authoritative
            ? supabaseService.mergeMonitoringReportsList(payload.reports, [], { authoritativePrimary: true })
            : supabaseService.mergeMonitoringReportsList(payload.reports, prev);
          saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, merged);
          return merged;
        });
        try {
          window.dispatchEvent(new CustomEvent('ojt_monitoring_reports_updated'));
        } catch {}
      } else if (type === 'employee_updated' && (payload.id || Array.isArray(payload.ids))) {
        const targetIdSet = new Set<string>(
          [payload.id, ...(Array.isArray(payload.ids) ? payload.ids : [])].filter(Boolean)
        );
        const incUpdates = payload.updates || {};
        recordOptimisticEmployeeMutation(Array.from(targetIdSet), incUpdates, 25000);
        setEmployees((prev) => {
          const next = prev.map((emp) =>
            targetIdSet.has(emp.id) || (emp.employeeId && targetIdSet.has(emp.employeeId))
              ? { ...emp, ...incUpdates }
              : emp
          );
          saveToStorage(STORAGE_KEYS.EMPLOYEES, next);
          return next;
        });
        const curU = currentUserRef.current;
        if (curU && (targetIdSet.has(curU.id) || (curU.employeeId && targetIdSet.has(curU.employeeId)))) {
          setCurrentUser((prev) => {
            if (!prev) return prev;
            const nextU: any = { ...prev, ...incUpdates };
            saveToStorage(STORAGE_KEYS.CURRENT_USER, nextU);
            return nextU;
          });
        }
      } else if (type === 'employee_deleted' && (payload.id || payload.email)) {
        const delId = payload.id;
        const delEmail = payload.email ? normalizeEmail(payload.email) : '';
        setEmployees((prev) => {
          const next = prev.filter(
            (e) =>
              e.id !== delId &&
              e.employeeId !== delId &&
              (!delEmail || !e.email || normalizeEmail(e.email) !== delEmail)
          );
          saveToStorage(STORAGE_KEYS.EMPLOYEES, next);
          return next;
        });
        const curU = currentUserRef.current;
        if (
          curU &&
          (curU.id === delId ||
            curU.employeeId === delId ||
            (delEmail && curU.email && normalizeEmail(curU.email) === delEmail))
        ) {
          clearAuthStorage();
          setRawCurrentUser(null);
          supabase.auth.signOut().catch(() => {});
          toast.error('Your account has been removed from the system. Redirecting to registration...');
          if (typeof window !== 'undefined') {
            window.location.replace('/register?role=trainee');
          }
        }
      } else if (type === 'evaluation_updated' && Array.isArray(payload.evaluations)) {
        setEvaluations((prev) => {
          const merged = mergeEvaluations(payload.evaluations, prev);
          saveToStorage(STORAGE_KEYS.EVALUATIONS, merged);
          return merged;
        });
      } else if (type === 'settings_updated' && payload.settings) {
        setSettings((prev) => {
          const incoming = payload.settings as Partial<AppSettings>;
          const mergedYears = Array.from(new Set([
            ...(prev.academicYears || ['2025-2026', '2026-2027']),
            ...(incoming.academicYears || []),
            '2025-2026',
            '2026-2027',
          ]));
          const mergedHours: Record<string, number> = {
            ...(prev.academicYearHours || {}),
            ...(incoming.academicYearHours || {}),
          };
          for (const yr of mergedYears) {
            if (!mergedHours[yr] || Number(mergedHours[yr]) <= 0) {
              mergedHours[yr] = TRAINEE_REQUIRED_HOURS;
            }
          }
          const next: AppSettings = {
            ...prev,
            ...incoming,
            academicYears: mergedYears,
            activeAcademicYear: incoming.activeAcademicYear || prev.activeAcademicYear || '2026-2027',
            academicYearHours: mergedHours,
          };
          saveToStorage(STORAGE_KEYS.SETTINGS, next);
          return next;
        });
      }
    });

    const handleLocalSettingsHydrated = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<AppSettings>>)?.detail;
      if (!detail || typeof detail !== 'object') return;
      setSettings((prev) => {
        const mergedYears = Array.from(new Set([
          ...(prev.academicYears || ['2025-2026', '2026-2027']),
          ...(detail.academicYears || []),
          '2025-2026',
          '2026-2027',
        ]));
        const mergedHours: Record<string, number> = {
          ...(prev.academicYearHours || {}),
          ...(detail.academicYearHours || {}),
        };
        for (const yr of mergedYears) {
          if (!mergedHours[yr] || Number(mergedHours[yr]) <= 0) {
            mergedHours[yr] = TRAINEE_REQUIRED_HOURS;
          }
        }
        const next: AppSettings = {
          ...prev,
          ...detail,
          academicYears: mergedYears,
          activeAcademicYear: detail.activeAcademicYear || prev.activeAcademicYear || '2026-2027',
          academicYearHours: mergedHours,
        };
        saveToStorage(STORAGE_KEYS.SETTINGS, next);
        return next;
      });
    };
    const handleMonitoringReportsHydrated = (ev: Event) => {
      const detail = (ev as CustomEvent<MonitoringReport[]>)?.detail;
      if (!Array.isArray(detail)) return;
      setMonitoringReports((prev) => {
        const merged = supabaseService.mergeMonitoringReportsList(detail, [], { authoritativePrimary: true });
        if (JSON.stringify(merged) === JSON.stringify(prev)) return prev;
        saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, merged);
        return merged;
      });
    };
    window.addEventListener('ojt_local_settings_hydrated', handleLocalSettingsHydrated);
    window.addEventListener('ojt_monitoring_reports_hydrated', handleMonitoringReportsHydrated);

    return () => {
      unsubscribe();
      window.removeEventListener('ojt_local_settings_hydrated', handleLocalSettingsHydrated);
      window.removeEventListener('ojt_monitoring_reports_hydrated', handleMonitoringReportsHydrated);
    };
  }, [setEmployees]);

  const lastRefreshTimeRef = useRef<number>(0);
  const isRefreshingRef = useRef<boolean>(false);
  const syncedOfflineTimeRecordsRef = useRef<string | null>(null);
  const currentUserRef = useRef<User | null>(currentUser);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  // Consolidated Nano-safe cloud synchronization (2 cached endpoints instead of 14 parallel DB queries; 0 WAL listeners!)
  const refreshData = useCallback(async (options?: { force?: boolean }) => {
    if (!useSupabase && !isSupabaseConfigured()) return;
    const activeUser = currentUserRef.current;
    if (!activeUser && !options?.force) return;
    if (isRefreshingRef.current) return;
    const now = Date.now();
    // 25s dedupe guard on forced page-mount refreshes so navigating tabs fires 0 extra server calls; 180s for idle background sync
    const cooldown = options?.force ? 25000 : 180000;
    if (now - lastRefreshTimeRef.current < cooldown) {
      return;
    }
    isRefreshingRef.current = true;
    lastRefreshTimeRef.current = now;
    try {
      const [coreSettled, storesSettled] = await Promise.allSettled([
        supabaseService.fetchCoreBootstrap(),
        supabaseService.fetchBootstrapStores(),
      ]);

      const core = coreSettled.status === 'fulfilled' ? coreSettled.value : null;
      const stores = storesSettled.status === 'fulfilled' ? storesSettled.value : null;

      const rawSupabaseEmployees = core?.employees || null;
      const supabaseHostSupervisors = core?.hostSupervisors || null;
      const supabaseZones = core?.geofenceZones || null;
      const supabaseSettings = core?.settings || null;

      const traineeDocsStore = stores?.traineeDocuments || {};
      const supabaseEmployees = rawSupabaseEmployees
        ? rawSupabaseEmployees.map((emp) => {
            const storeHit =
              traineeDocsStore[emp.id] ||
              (emp.employeeId ? traineeDocsStore[emp.employeeId] : undefined) ||
              Object.values(traineeDocsStore).find(
                (s: any) =>
                  s &&
                  (s.id === emp.id ||
                    (emp.employeeId && s.employeeId && String(s.employeeId).toLowerCase() === emp.employeeId.toLowerCase()) ||
                    (emp.email && s.email && String(s.email).toLowerCase() === emp.email.toLowerCase()))
              );
            if (!storeHit || typeof storeHit.documents !== 'object') return emp;
            // Authoritative sync from trainee_documents_store.json (supports empty {} when last doc is deleted, and reflects edited file counts/notes/status)
            const combinedDocs: TraineeDocuments = {};
            for (const [dk, dv] of Object.entries((storeHit.documents || {}) as Record<string, any>)) {
              if (!dv || typeof dv !== 'object') continue;
              const prev = emp.submittedDocuments?.[dk];
              combinedDocs[dk] = {
                ...(prev || {}),
                ...dv,
                dataUrl: dv.dataUrl || dv.fileUrl || prev?.dataUrl,
                fileUrl: dv.fileUrl || dv.dataUrl || prev?.fileUrl,
                files: Array.isArray(dv.files) ? dv.files : undefined,
                description: dv.description !== undefined ? dv.description : prev?.description,
                notes: dv.notes !== undefined ? dv.notes : prev?.notes,
                status: dv.status || prev?.status,
              };
            }
            return {
              ...emp,
              submittedDocuments: combinedDocs,
              documentsPassed: storeHit.documentsPassed ?? emp.documentsPassed,
              documentsStatus: storeHit.documentsStatus || emp.documentsStatus,
            };
          })
        : null;

      if (supabaseEmployees && supabaseEmployees.length > 0) {
        setEmployees((prev) => {
          const merged = mergeEmployees(supabaseEmployees, prev);
          saveToStorage(STORAGE_KEYS.EMPLOYEES, merged);

          const curU = currentUserRef.current;
          if (curU) {
            const matchedEmp = merged.find(
              (e) =>
                e.id === curU.id ||
                (e.employeeId && (e.employeeId === curU.employeeId || e.employeeId === curU.id)) ||
                (curU.email && e.email && normalizeEmail(e.email) === normalizeEmail(curU.email))
            );
            if (matchedEmp) {
              setCurrentUser((cUser) => {
                if (!cUser) return cUser;
                const nextName = matchedEmp.name || cUser.name;
                const nextEmail = matchedEmp.email || cUser.email;
                const nextPhoto = matchedEmp.photo || cUser.photo;
                const nextComp = matchedEmp.companyName ?? cUser.companyName;
                const nextSup = matchedEmp.supervisorName ?? cUser.supervisorName;
                const nextCompAddr = matchedEmp.companyAddress ?? (cUser as any).companyAddress;
                const nextRegAddr = matchedEmp.registrationAddress ?? (cUser as any).registrationAddress;
                const nextFaceReg = matchedEmp.faceRegistered ?? cUser.faceRegistered;

                const unchanged =
                  cUser.name === nextName &&
                  cUser.email === nextEmail &&
                  cUser.photo === nextPhoto &&
                  cUser.companyName === nextComp &&
                  cUser.supervisorName === nextSup &&
                  (cUser as any).companyAddress === nextCompAddr &&
                  (cUser as any).registrationAddress === nextRegAddr &&
                  cUser.faceRegistered === nextFaceReg;

                if (unchanged) return cUser;

                const nextUser: any = {
                  ...cUser,
                  ...matchedEmp,
                  name: nextName,
                  email: nextEmail,
                  photo: nextPhoto,
                  companyName: nextComp,
                  supervisorName: nextSup,
                  companyAddress: nextCompAddr,
                  registrationLocation: matchedEmp.registrationLocation ?? (cUser as any).registrationLocation,
                  registrationAddress: nextRegAddr,
                  faceRegistered: nextFaceReg,
                };
                saveToStorage(STORAGE_KEYS.CURRENT_USER, nextUser);
                return nextUser;
              });
            } else if (curU.role === 'employee' && !getActiveOptimisticMutation(curU as any)) {
              // Trainee account no longer exists in database (deleted/declined) -> revoke stale session immediately
              clearAuthStorage();
              setRawCurrentUser(null);
              supabase.auth.signOut().catch(() => {});
              toast.error('Your account is no longer registered in the system.');
            }
          }

          return merged;
        });
      }

      if (supabaseHostSupervisors && supabaseHostSupervisors.length > 0) {
        setHostSupervisors((prev) => {
          const merged = mergeHostSupervisors(supabaseHostSupervisors, prev);
          saveToStorage(STORAGE_KEYS.HOST_SUPERVISORS, merged);
          return merged;
        });
      }

      const sanitizedZones = sanitizeGeofenceZones(supabaseZones);
      if (sanitizedZones && sanitizedZones.length > 0) {
        setGeofenceZones(sanitizedZones);
        saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, sanitizedZones);
      }

      if (supabaseSettings || stores?.academicSettings) {
        const cloudAcad = stores?.academicSettings || null;
        setSettings((prev) => {
          const mergedYears = Array.from(new Set([
            ...(prev.academicYears || ['2025-2026', '2026-2027']),
            ...(supabaseSettings?.academicYears || []),
            ...(Array.isArray(cloudAcad?.academicYears) ? cloudAcad!.academicYears! : []),
            '2025-2026',
            '2026-2027',
          ]));
          const activeYear =
            cloudAcad?.activeAcademicYear ||
            (supabaseSettings?.activeAcademicYear && supabaseSettings.activeAcademicYear !== '2025-2026'
              ? supabaseSettings.activeAcademicYear
              : prev.activeAcademicYear || '2026-2027');
          const mergedHours: Record<string, number> = {
            ...(prev.academicYearHours || {}),
            ...(supabaseSettings?.academicYearHours || {}),
            ...(cloudAcad?.academicYearHours || {}),
          };
          for (const yr of mergedYears) {
            if (!mergedHours[yr] || Number(mergedHours[yr]) <= 0) {
              mergedHours[yr] = TRAINEE_REQUIRED_HOURS;
            }
          }
          const next = {
            ...prev,
            ...(supabaseSettings || {}),
            academicYears: mergedYears,
            activeAcademicYear: activeYear,
            academicYearHours: mergedHours,
          };
          saveToStorage(STORAGE_KEYS.SETTINGS, next);
          return next;
        });
      }

      if (stores) {
        if (Array.isArray(stores.dttr?.monthlyDttrs) && stores.dttr.monthlyDttrs.length > 0) {
          setMonthlyDttrs((prev) => {
            const merged = supabaseService.mergeMonthlyDttrsList(stores.dttr.monthlyDttrs, prev);
            saveToStorage(STORAGE_KEYS.MONTHLY_DTTR, merged);
            return merged;
          });
        }
        if (Array.isArray(stores.dttr?.timeRecords) && stores.dttr.timeRecords.length > 0) {
          setTimeRecords((prev) => {
            const merged = mergeTimeRecords(stores.dttr.timeRecords, prev);
            saveToStorage(STORAGE_KEYS.TIME_RECORDS, merged);
            return merged;
          });
        }
        if (Array.isArray(stores.monitoringReports)) {
          setMonitoringReports((prev) => {
            const merged =
              stores.monitoringReports.length > 0
                ? supabaseService.mergeMonitoringReportsList(stores.monitoringReports, [], { authoritativePrimary: true })
                : prev;
            saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, merged);
            return merged;
          });
        }
        if (Array.isArray(stores.requirements)) {
          const isAnnDoc = (d: RequiredDocument) =>
            /^\s*synced from (?:instructor|hte) announcement\b/i.test(String(d?.notes || ''));
          const prev = requiredDocumentsRef.current;
          const merged = stores.requirements.filter((d: RequiredDocument) => d && !isAnnDoc(d) && !isRequirementDeleted(d.id));
          for (const p of prev) {
            if (!p || isAnnDoc(p) || isRequirementDeleted(p.id)) continue;
            const createdMs = new Date(p.createdAt || 0).getTime();
            const isVeryRecent = !Number.isNaN(createdMs) && Date.now() - createdMs < 15000;
            if (isVeryRecent && !merged.some((m) => m.id === p.id || m.title.toLowerCase().trim() === p.title.toLowerCase().trim())) {
              merged.unshift(p);
            }
          }
          requiredDocumentsRef.current = merged;
          setRequiredDocuments(merged);
          saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENTS, merged);
        }
        if (Array.isArray(stores.evaluations) && stores.evaluations.length > 0) {
          setEvaluations((prev) => {
            const merged = mergeEvaluations(stores.evaluations, prev);
            saveToStorage(STORAGE_KEYS.EVALUATIONS, merged);
            return merged;
          });
        }
        if (Array.isArray(stores.announcements)) {
          setAnnouncements((prev) => {
            const incomingFiltered = stores.announcements
              .filter((a: Announcement) => a && !isAnnouncementDeleted(a.id))
              .map((a: Announcement) => {
                const pendingMut = getActiveAnnouncementMutation(a.id);
                if (!pendingMut) return a;
                const next = { ...a, ...pendingMut };
                if (
                  pendingMut.photo === ('' as any) ||
                  pendingMut.photo === (null as any) ||
                  (Array.isArray(pendingMut.files) && pendingMut.files.length === 0 && !pendingMut.photo)
                ) {
                  delete next.photo;
                  delete next.files;
                }
                return next;
              });
            const merged = [...incomingFiltered];
            for (const p of prev) {
              if (isAnnouncementDeleted(p.id)) continue;
              // Keep only unsynced optimistic local announcements (`ann-*`) while their POST is still in-flight
              if (String(p.id).startsWith('ann-') && !merged.some((m) => m.id === p.id)) {
                merged.push(p);
              }
            }
            const sorted = sortAnnouncements(merged);
            saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, sorted);
            return sorted;
          });
          const fromAnn = extractCommentsFromAnnouncements(stores.announcements).filter(
            (c) => !isCommentDeleted(c.id) && !isAnnouncementDeleted(c.announcementId)
          );
          if (fromAnn.length > 0) {
            setAnnouncementComments((prev) => {
              const merged = deduplicateComments(
                [...fromAnn, ...prev].filter((c) => !isCommentDeleted(c.id) && !isAnnouncementDeleted(c.announcementId))
              );
              saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, merged);
              return merged;
            });
          }
        }
      }
    } catch (err) {
      console.warn('Manual or auto refreshData failed:', err);
    } finally {
      isRefreshingRef.current = false;
    }
  }, [useSupabase, currentUser?.id, currentUser?.role]);

  useEffect(() => {
    if (!useSupabase && !isSupabaseConfigured()) return;
    if (!currentUser?.id) return;

    // Fetch full dashboard data immediately upon sign-in or session restoration
    refreshData({ force: true });

    // Only sync genuinely unsaved offline local punches (`rec-*` IDs belonging to this trainee) once per login
    if (
      typeof window !== 'undefined' &&
      currentUser &&
      isTraineeRole(currentUser) &&
      syncedOfflineTimeRecordsRef.current !== currentUser.id
    ) {
      syncedOfflineTimeRecordsRef.current = currentUser.id;
      try {
        const validIds = new Set(
          [currentUser.id, currentUser.employeeId]
            .filter(Boolean)
            .map((v) => String(v).toLowerCase())
        );
        const storedRecs = loadFromStorage<TimeRecord[]>(STORAGE_KEYS.TIME_RECORDS, []);
        const unsyncedOwnRecs = storedRecs
          .filter(
            (r) =>
              r &&
              String(r.id || '').startsWith('rec-') &&
              r.employeeId &&
              validIds.has(String(r.employeeId).toLowerCase())
          )
          .slice(0, 5);
        if (unsyncedOwnRecs.length > 0) {
          supabaseService.upsertTimeRecords(unsyncedOwnRecs).catch(() => {});
        }
      } catch {}
    }

    const onFocus = () => {
      refreshData();
    };
    window.addEventListener('focus', onFocus);

    // Immediately re-fetch data when Supabase Auth session establishes or changes
    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') supabaseService.clearAttendanceCaches();
      if (event === 'SIGNED_OUT') {
        setTimeRecords([]);
        setMonthlyDttrs([]);
        localStorage.removeItem(STORAGE_KEYS.TIME_RECORDS);
        localStorage.removeItem(STORAGE_KEYS.MONTHLY_DTTR);
      }
      if (session?.user && currentUserRef.current && event === 'SIGNED_IN') {
        refreshData();
      }
    });

    // Periodic fallback sync every 3 minutes (zero-DB Realtime Broadcast handles instant <100ms live updates)
    const syncInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      refreshData();
    }, 180000);

    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(syncInterval);
      authListener?.subscription?.unsubscribe();
    };
  }, [refreshData, useSupabase, currentUser?.id]);

  // Cross-Device Permanent Attendance Synchronization (throttled to avoid duplicate polling on Nano Postgres):
  const lastAttendancePullRef = useRef<number>(0);
  useEffect(() => {
    if (!currentUser?.id && !currentUser?.employeeId) return;
    const lookupId = currentUser.id || currentUser.employeeId || '';
    const altIds = [currentUser.employeeId, currentUser.id, currentUser.email].filter(Boolean) as string[];

    const pullAttendance = (force = false) => {
      const now = Date.now();
      if (!force && now - lastAttendancePullRef.current < 60000) return;
      lastAttendancePullRef.current = now;
      supabaseService.fetchTimeRecordsForEmployee(lookupId, altIds)
        .then((records) => {
          if (Array.isArray(records) && records.length > 0) {
            setTimeRecords((prev) => {
              const merged = mergeTimeRecords(records, prev);
              saveToStorage(STORAGE_KEYS.TIME_RECORDS, merged);
              return merged;
            });
          }
        })
        .catch((err) => console.warn('[AppContext] Cloud attendance sync notice:', err));
    };

    pullAttendance(true);

    const onVisible = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      pullAttendance(false);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [currentUser?.id, currentUser?.employeeId]);

  // Save to localStorage only when not using Supabase
  useEffect(() => {
    if (!useSupabase && employees.length > 0) {
      saveToStorage(STORAGE_KEYS.EMPLOYEES, employees);
    }
  }, [employees, useSupabase]);

  useEffect(() => {
    if (timeRecords.length > 0) {
      saveToStorage(STORAGE_KEYS.TIME_RECORDS, timeRecords);
    }
  }, [timeRecords]);

  useEffect(() => {
    if (!useSupabase && geofenceZones.length > 0) {
      saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, geofenceZones);
    }
  }, [geofenceZones, useSupabase]);

  // Ensure all trainees are strictly geofenced to their assigned HTE establishment location
  useEffect(() => {
    if (employees.length === 0) return;

    let hasEmpUpdates = false;
    const updatedEmployees = employees.map((emp) => {
      if (!isTraineeRole(emp)) return emp;

      const override = getTraineeGeofenceOverride(emp);
      if (override) {
        // Trainee has an instructor-set custom geofence override.
        // Maintain override coordinates & radius permanently without resetting to HTE defaults.
        const needsLocUpdate =
          !emp.registrationLocation ||
          Math.abs((emp.registrationLocation.lat || 0) - override.lat) > 0.0001 ||
          Math.abs((emp.registrationLocation.lng || 0) - override.lng) > 0.0001 ||
          Math.abs(((emp.registrationLocation as any)?.radius || emp.registrationRadius || 0) - override.radius) > 0.5 ||
          !(emp.registrationLocation as any)?.geofenceOverride;

        if (needsLocUpdate) {
          hasEmpUpdates = true;
          return {
            ...emp,
            geofenceOverride: override,
            registrationLocation: {
              lat: override.lat,
              lng: override.lng,
              radius: override.radius,
              geofenceOverride: override,
            },
            registrationRadius: override.radius,
            registrationAddress: override.address || emp.registrationAddress,
          };
        }
        return emp;
      }

      const hteLoc = resolveHteLocation(emp, hostSupervisors, employees, geofenceZones);
      if (!hteLoc) return emp;

      const needsLocUpdate =
        !emp.registrationLocation ||
        Math.abs((emp.registrationLocation.lat || 0) - hteLoc.lat) > 0.0001 ||
        Math.abs((emp.registrationLocation.lng || 0) - hteLoc.lng) > 0.0001;

      if (needsLocUpdate) {
        hasEmpUpdates = true;
        const currentRadius = (emp.registrationLocation as any)?.radius || emp.registrationRadius || hteLoc.radius;
        return {
          ...emp,
          companyAddress: emp.companyAddress || hteLoc.address,
          registrationLocation: {
            lat: hteLoc.lat,
            lng: hteLoc.lng,
            radius: currentRadius,
          },
          registrationRadius: currentRadius,
        };
      }
      return emp;
    });

    if (hasEmpUpdates) {
      setEmployees(updatedEmployees);
      if (!useSupabase) {
        saveToStorage(STORAGE_KEYS.EMPLOYEES, updatedEmployees);
      }
    }
  }, [employees.length, hostSupervisors.length, geofenceZones.length, useSupabase]);

  useEffect(() => {
    if (!useSupabase) {
      saveToStorage(STORAGE_KEYS.SETTINGS, settings);
    }
  }, [settings, useSupabase]);

  useEffect(() => {
    if (currentUser) {
      saveToStorage(STORAGE_KEYS.CURRENT_USER, currentUser);
      try {
        localStorage.setItem('ojt_user', JSON.stringify(currentUser));
        localStorage.setItem('ojt_current_user', JSON.stringify(currentUser));
        if (currentUser.role === 'hte' || currentUser.role === 'host') {
          localStorage.setItem('ojt_hte_user', JSON.stringify(currentUser));
        }
      } catch {}
    } else {
      clearAuthStorage();
    }
  }, [currentUser]);

  const syncedPhotoEmployeeIdsRef = useRef<Set<string>>(new Set());

  // Cross-synchronize photo between employees state and currentUser so avatars always resolve immediately
  useEffect(() => {
    if (!currentUser || employees.length === 0) return;
    const matched = employees.find(
      (e) =>
        e.id === currentUser.employeeId ||
        e.id === currentUser.id ||
        (e.employeeId && (e.employeeId === currentUser.employeeId || e.employeeId === currentUser.id)) ||
        (currentUser.email && e.email ? normalizeEmail(e.email) === normalizeEmail(currentUser.email) : false)
    );
    if (!matched) return;

    // Case 1: Database has photo, currentUser does not -> update currentUser
    if (matched.photo && (!currentUser.photo || currentUser.photo !== matched.photo)) {
      setCurrentUser((prev) => (prev ? { ...prev, photo: matched.photo } : prev));
    }
    // Case 2: currentUser has photo (e.g. from Google OAuth), database does not -> persist to DB once per session
    else if (currentUser.photo && !matched.photo && !syncedPhotoEmployeeIdsRef.current.has(matched.id)) {
      syncedPhotoEmployeeIdsRef.current.add(matched.id);
      matched.photo = currentUser.photo;
      if (useSupabase) {
        supabaseService.updateEmployee(matched.id, { photo: currentUser.photo }).catch(() => {});
      }
    }
  }, [employees, currentUser?.id, currentUser?.employeeId, currentUser?.email, currentUser?.photo, useSupabase]);

  useEffect(() => {
    if (evaluations.length > 0) {
      saveToStorage(STORAGE_KEYS.EVALUATIONS, evaluations);
    }
  }, [evaluations]);

  useEffect(() => {
    if (announcements.length > 0) {
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, announcements);
    }
  }, [announcements]);
  useEffect(() => {
    saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_SUBMISSIONS, announcementSubmissions);
  }, [announcementSubmissions]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, announcementComments);
  }, [announcementComments]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENTS, requiredDocuments);
  }, [requiredDocuments]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENT_SUBMISSIONS, requiredDocumentSubmissions);
  }, [requiredDocumentSubmissions]);

  // Listen for cross-tab / cross-account updates to documents, employees, and announcements
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorageOrDocSync = () => {
      try {
        const latestReqDocs = loadFromStorage<RequiredDocument[]>(STORAGE_KEYS.REQUIRED_DOCUMENTS, []);
        if (latestReqDocs.length > 0) {
          setRequiredDocuments((prev) => {
            if (JSON.stringify(prev.map((d) => d.id)) === JSON.stringify(latestReqDocs.map((d) => d.id)) && prev.length === latestReqDocs.length) {
              return prev;
            }
            return latestReqDocs;
          });
        }
        const latestReqSubs = loadFromStorage<RequiredDocumentSubmission[]>(STORAGE_KEYS.REQUIRED_DOCUMENT_SUBMISSIONS, []);
        if (latestReqSubs.length > 0) {
          setRequiredDocumentSubmissions(latestReqSubs);
        }
        const latestAnns = loadFromStorage<Announcement[]>(STORAGE_KEYS.ANNOUNCEMENTS, []);
        if (latestAnns.length > 0) {
          setAnnouncements((prev) => {
            const byId = new Map<string, Announcement>();
            for (const a of prev) byId.set(a.id, a);
            for (const a of latestAnns) {
              const existing = byId.get(a.id);
              byId.set(a.id, existing ? { ...existing, ...a, files: a.files || existing.files } : a);
            }
            return Array.from(byId.values());
          });
        }
        const latestAnnSubs = loadFromStorage<AnnouncementSubmission[]>(STORAGE_KEYS.ANNOUNCEMENT_SUBMISSIONS, []);
        if (latestAnnSubs.length > 0) {
          setAnnouncementSubmissions(latestAnnSubs);
        }
        const latestEmps = loadFromStorage<Employee[]>(STORAGE_KEYS.EMPLOYEES, []);
        if (latestEmps.length > 0) {
          setEmployees((prev) => mergeEmployees(latestEmps, prev));
        }
      } catch {}
    };

    window.addEventListener('storage', handleStorageOrDocSync);
    window.addEventListener('ojt_required_documents_updated', handleStorageOrDocSync);
    window.addEventListener('ojt_employee_documents_updated', handleStorageOrDocSync);
    return () => {
      window.removeEventListener('storage', handleStorageOrDocSync);
      window.removeEventListener('ojt_required_documents_updated', handleStorageOrDocSync);
      window.removeEventListener('ojt_employee_documents_updated', handleStorageOrDocSync);
    };
  }, [setEmployees]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.MONTHLY_DTTR, monthlyDttrs);
  }, [monthlyDttrs]);

  useEffect(() => {
    if (!useSupabase && hostSupervisors.length > 0) {
      saveToStorage(STORAGE_KEYS.HOST_SUPERVISORS, hostSupervisors);
    }
  }, [hostSupervisors, useSupabase]);

  useEffect(() => {
    if (!useSupabase && hostFeedback.length > 0) {
      saveToStorage(STORAGE_KEYS.HOST_FEEDBACK, hostFeedback);
    }
  }, [hostFeedback, useSupabase]);

  // Passwords are NOT saved to localStorage — only the database stores authentication credentials.
  const setPasswordForEmail = (email: string, password: string) => {
    const norm = normalizeEmail(email);
    setPasswords((prev) => ({ ...prev, [norm]: password }));
    try {
      localStorage.removeItem(STORAGE_KEYS.PASSWORDS);
      localStorage.removeItem('ojt_passwords');
    } catch { }
  };

  const loginInternal = async (identifier: string, password: string): Promise<User | null> => {
    const rawId = (identifier || '').trim();
    const normalizedId = rawId.toLowerCase();
    try {
      sessionStorage.removeItem('ojt_last_login_error');
    } catch {}
    if (!rawId || !password) return null;

    const recordLoginError = (msg: string) => {
      try {
        sessionStorage.setItem('ojt_last_login_error', msg);
      } catch {}
    };

    const finalizeLoggedInUser = (
      emp: Employee | undefined,
      host: HostSupervisor | undefined,
      authUser: any,
      plainPassword: string
    ): User | null => {
      if (emp) {
        const posLower = (emp.position || '').toLowerCase();
        const roleLower = ((emp as any).role || '').toLowerCase();
        const isInstructor =
          roleLower === 'admin' ||
          roleLower === 'instructor' ||
          emp.position === 'OJT Instructor' ||
          emp.position === 'Administrator' ||
          posLower.includes('instructor') ||
          posLower.includes('coordinator');
        const isHTE =
          roleLower === 'hte' ||
          roleLower === 'host' ||
          emp.position === 'HTE Representative' ||
          emp.position === 'Training Supervisor' ||
          posLower.includes('hte') ||
          posLower.includes('supervisor') ||
          posLower.includes('representative');
        const role: User['role'] = isInstructor ? 'admin' : isHTE ? 'hte' : 'employee';
        const authAvatar = authUser?.user_metadata?.avatar_url || authUser?.user_metadata?.picture;
        const resolvedPhoto = emp.photo || authAvatar || '';
        const user: User = {
          id: emp.id,
          name: emp.name,
          role,
          employeeId: emp.employeeId || emp.id,
          email: normalizeEmail(emp.email),
          photo: resolvedPhoto,
          faceRegistered: emp.faceRegistered,
          companyName: emp.companyName,
          supervisorName: emp.supervisorName,
        };
        if (authAvatar && !emp.photo) {
          emp.photo = authAvatar;
          if (useSupabase || isSupabaseConfigured()) {
            supabaseService.updateEmployee(emp.id, { photo: authAvatar }).catch(console.warn);
          }
        }
        setEmployees((prev) => [emp, ...prev.filter((e) => e.id !== emp.id)]);
        setCurrentUser(user);
        saveToStorage(STORAGE_KEYS.CURRENT_USER, user);
        try {
          localStorage.setItem('ojt_user', JSON.stringify(user));
          localStorage.setItem('ojt_current_user', JSON.stringify(user));
          if (role === 'hte') {
            localStorage.setItem('ojt_hte_user', JSON.stringify(user));
            if (emp.companyName) localStorage.setItem('ojt_hte_company', emp.companyName);
          }
        } catch {}
        setPasswordForEmail(emp.email, plainPassword);
        return user;
      }

      if (host) {
        const authAvatar = authUser?.user_metadata?.avatar_url || authUser?.user_metadata?.picture;
        const hostPhoto = host.photo || authAvatar || '';
        const user: User = {
          id: host.id,
          name: host.name,
          role: 'hte',
          email: normalizeEmail(host.email),
          employeeId: host.employeeId || host.id,
          photo: hostPhoto,
          faceRegistered: false,
          companyName: host.companyName,
        };
        setHostSupervisors((prev) => [host, ...prev.filter((h) => h.id !== host.id)]);
        setCurrentUser(user);
        saveToStorage(STORAGE_KEYS.CURRENT_USER, user);
        try {
          localStorage.setItem('ojt_user', JSON.stringify(user));
          localStorage.setItem('ojt_hte_user', JSON.stringify(user));
          localStorage.setItem('ojt_current_user', JSON.stringify(user));
          if (host.companyName) localStorage.setItem('ojt_hte_company', host.companyName);
        } catch {}
        setPasswordForEmail(host.email, plainPassword);
        return user;
      }

      return null;
    };

    const buildHealEmployee = (authUser: any, emailAddr: string): Employee => {
      const userMeta = authUser?.user_metadata || {};
      const userRole = String(userMeta.role || 'employee').toLowerCase();
      const isHostRole = userRole === 'host' || userRole === 'hte';
      const isInstRole = userRole === 'admin' || userRole === 'instructor';
      return {
        id: authUser.id,
        name: userMeta.full_name || userMeta.name || emailAddr.split('@')[0] || 'Trainee',
        email: emailAddr,
        employeeId: isHostRole
          ? `HTE-${new Date().getFullYear()}-${String(Date.now()).slice(-3)}`
          : isInstRole
          ? `ADM-${new Date().getFullYear()}-${String(Date.now()).slice(-3)}`
          : `OJT-${new Date().getFullYear()}-${String(Date.now()).slice(-3)}`,
        department: 'College of Computer Studies',
        position: isInstRole ? 'OJT Instructor' : isHostRole ? 'HTE Representative' : 'OJT Trainee',
        companyName: isHostRole ? 'Host Establishment' : 'N/A',
        supervisorName: 'N/A',
        schoolName: 'Carlos Hilado Memorial State University',
        campus: 'Talisay Campus',
        course: 'Information Systems',
        startDate: new Date().toISOString().split('T')[0],
        endDate: new Date().toISOString().split('T')[0],
        requiredHours: isInstRole || isHostRole ? 0 : 600,
        faceRegistered: false,
        active: true,
        academicYear: settings.activeAcademicYear,
        approvalStatus: 'approved',
        applicationStatus: 'approved',
        createdAt: new Date().toISOString().split('T')[0],
      };
    };

    const mapDbHost = (dbHost: any): HostSupervisor => ({
      id: dbHost.id,
      employeeId: dbHost.employee_id,
      name: dbHost.name,
      email: dbHost.email,
      companyName: dbHost.company_name,
      companyAddress: dbHost.company_address,
      contactPerson: dbHost.contact_person,
      phone: dbHost.phone,
      academicYear: dbHost.academic_year,
      isApproved: dbHost.is_approved ?? true,
      active: dbHost.active ?? true,
      photo: dbHost.photo,
    });

    const cloudEnabled = useSupabase || isSupabaseConfigured();

    // Step 1: Primary server-side authentication via /api/auth-login (works across any device even on fresh load)
    if (cloudEnabled && typeof window !== 'undefined') {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 15000);
        const res = await fetch('/api/auth-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: rawId, password }),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        const data = await res.json().catch(() => null);

        if (res.ok && data?.success && data?.authUser) {
          if (data.session?.access_token && data.session?.refresh_token) {
            await supabase.auth
              .setSession({
                access_token: data.session.access_token,
                refresh_token: data.session.refresh_token,
              })
              .catch(() => {});
          }

          let matchedEmp: Employee | undefined = data.employee
            ? supabaseService.transformSupabaseEmployee(data.employee)
            : undefined;
          let matchedHost: HostSupervisor | undefined = data.hostSupervisor
            ? mapDbHost(data.hostSupervisor)
            : undefined;

          if (!matchedEmp && !matchedHost) {
            if (data.authUser?.user_metadata?.role === 'admin') {
              const authEmail = normalizeEmail(data.authUser.email || rawId);
              matchedEmp = buildHealEmployee(data.authUser, authEmail);
            } else {
              await supabase.auth.signOut().catch(() => {});
              recordLoginError('Account not found or has been removed from the system. Please register a new account.');
              return null;
            }
          }

          return finalizeLoggedInUser(matchedEmp, matchedHost, data.authUser, password);
        }

        if (res.status === 403 && data?.code === 'ACCOUNT_NOT_FOUND') {
          const cleanMissing = normalizeEmail(rawId);
          setEmployees((prev) => {
            const next = prev.filter(
              (e) =>
                normalizeEmail(e.email || '') !== cleanMissing &&
                (e.employeeId || '').toLowerCase() !== cleanMissing
            );
            saveToStorage(STORAGE_KEYS.EMPLOYEES, next);
            return next;
          });
          try {
            sessionStorage.setItem('ojt_account_removed_redirect', '1');
          } catch {}
          recordLoginError(data?.error || 'Account does not exist or was removed. Redirecting to Sign Up...');
          return null;
        }

        if (res.status === 401 || res.status === 403 || res.status === 400) {
          recordLoginError(data?.error || 'Wrong credentials. Invalid email or password. Please try again.');
          return null;
        }
      } catch (apiErr) {
        console.warn('/api/auth-login unavailable, falling back to direct Supabase auth:', apiErr);
      }
    }

    // Step 2: Direct Supabase fallback (for local Vite dev where /api/auth-login is not mounted)
    let matchedEmp: Employee | undefined = employees.find(
      (e) =>
        normalizeEmail(e.email) === normalizedId ||
        (e.employeeId && e.employeeId.toLowerCase() === normalizedId) ||
        (e.id && e.id.toLowerCase() === normalizedId) ||
        (e.username && e.username.toLowerCase() === normalizedId)
    );

    let matchedHost: HostSupervisor | undefined = matchedEmp
      ? undefined
      : hostSupervisors.find(
          (h) =>
            normalizeEmail(h.email) === normalizedId ||
            (h.employeeId && h.employeeId.toLowerCase() === normalizedId) ||
            (h.id && h.id.toLowerCase() === normalizedId)
        );

    let targetEmail = normalizedId;

    const EMP_AUTH_SELECT_COLS =
      'id, employee_id, email, name, department, position, company_name, supervisor_name, school_name, campus, course, section:registration_location->>section, start_date, end_date, required_hours, photo, face_registered, face_descriptor, active, academic_year, instructor_id, hte_id, application_status, created_at';
    const HOST_AUTH_SELECT_COLS =
      'id, name, email, company_name, position, active, is_approved, created_at';

    if (cloudEnabled && !matchedEmp && !matchedHost) {
      try {
        const { data: dbEmp } = await supabase
          .from('employees')
          .select(EMP_AUTH_SELECT_COLS)
          .or(`email.eq.${normalizedId},email.ilike.${normalizedId},employee_id.eq.${normalizedId},employee_id.ilike.${normalizedId}`)
          .limit(1)
          .maybeSingle();

        if (dbEmp) {
          matchedEmp = supabaseService.transformSupabaseEmployee(dbEmp);
          setEmployees((prev) => [matchedEmp!, ...prev.filter((e) => e.id !== matchedEmp!.id)]);
        } else {
          const { data: dbHost } = await supabase
            .from('host_supervisors')
            .select(HOST_AUTH_SELECT_COLS)
            .or(`email_lower.eq.${normalizedId},email.eq.${normalizedId},email.ilike.${normalizedId}`)
            .limit(1)
            .maybeSingle();

          if (dbHost) {
            matchedHost = mapDbHost(dbHost);
            setHostSupervisors((prev) => [matchedHost!, ...prev.filter((h) => h.id !== matchedHost!.id)]);
          }
        }
      } catch (lookupErr) {
        console.warn('Cross-platform account lookup notice:', lookupErr);
      }

      if (!matchedEmp && !matchedHost) {
        const storageLookup = await lookupAccountInPublicStorageIndex(normalizedId, normalizedId);
        if (storageLookup.employee) {
          matchedEmp = supabaseService.transformSupabaseEmployee(storageLookup.employee);
        } else if (storageLookup.hostSupervisor) {
          matchedHost = mapDbHost(storageLookup.hostSupervisor);
        }
      }
    }

    if (matchedEmp?.email) {
      targetEmail = normalizeEmail(matchedEmp.email);
    } else if (matchedHost?.email) {
      targetEmail = normalizeEmail(matchedHost.email);
    }

    if (cloudEnabled) {
      if (!targetEmail.includes('@')) {
        recordLoginError('Wrong credentials. Invalid email or password. Please try again.');
        return null;
      }

      try {
        const authPromise = supabase.auth.signInWithPassword({
          email: targetEmail,
          password,
        });
        const { data: authData, error: authError } = await Promise.race([
          authPromise,
          new Promise<any>((_, rej) => setTimeout(() => rej(new Error('Supabase login timeout')), 15000)),
        ]);

        if (authError || !authData?.user) {
          recordLoginError('Wrong credentials. Invalid email or password. Please try again.');
          return null;
        }

        const userId = authData.user.id;

        if (!matchedEmp && !matchedHost) {
          try {
            const empRes = await fetch(`/api/employees?email=${encodeURIComponent(targetEmail)}`);
            if (empRes.ok) {
              const items = await empRes.json();
              if (Array.isArray(items) && items.length > 0) {
                if (items[0].is_host_supervisor) matchedHost = mapDbHost(items[0]);
                else matchedEmp = supabaseService.transformSupabaseEmployee(items[0]);
              }
            }
          } catch {}
        }

        if (!matchedEmp && !matchedHost) {
          const { data: dbEmp } = await supabase
            .from('employees')
            .select(EMP_AUTH_SELECT_COLS)
            .or(`id.eq.${userId},email.eq.${targetEmail},email.ilike.${targetEmail}`)
            .limit(1)
            .maybeSingle();

          if (dbEmp) {
            matchedEmp = supabaseService.transformSupabaseEmployee(dbEmp);
          } else {
            const { data: dbHost } = await supabase
              .from('host_supervisors')
              .select(HOST_AUTH_SELECT_COLS)
              .or(`id.eq.${userId},email_lower.eq.${targetEmail},email.eq.${targetEmail}`)
              .limit(1)
              .maybeSingle();

            if (dbHost) {
              matchedHost = mapDbHost(dbHost);
            } else {
              const healEmp = buildHealEmployee(authData.user, targetEmail);
              try {
                const saved = await supabaseService.createEmployee(healEmp);
                matchedEmp = saved || healEmp;
              } catch {
                matchedEmp = healEmp;
              }
            }
          }
        }

        return finalizeLoggedInUser(matchedEmp, matchedHost, authData.user, password);
      } catch (err) {
        console.warn('Direct Supabase auth fallback error:', err);
        recordLoginError('Unable to verify credentials right now. Please check your internet connection and try again.');
        return null;
      }
    }

    // Step 3: Offline / Backend API fallback when cloud Supabase is not configured
    if (targetEmail.includes('@')) {
      try {
        const resp = await authAPI.login(targetEmail, password);
        if (resp?.data?.tokens) {
          localStorage.setItem('ojt_jwt_access_token', resp.data.tokens.access);
          localStorage.setItem('ojt_jwt_refresh_token', resp.data.tokens.refresh);
        }

        if (matchedEmp || matchedHost) {
          return finalizeLoggedInUser(matchedEmp, matchedHost, null, password);
        }

        if (resp?.data?.user) {
          const u = resp.data.user;
          const user: User = {
            id: String(u.id),
            name: u.name || targetEmail.split('@')[0],
            role: u.role === 'instructor' ? 'admin' : u.role === 'hte' ? 'hte' : 'employee',
            email: normalizeEmail(u.email || targetEmail),
            photo: u.avatar || undefined,
            faceRegistered: Boolean(u.face_registered),
          };
          setCurrentUser(user);
          return user;
        }
      } catch {
        // Backend DB authentication also rejected credentials
      }
    }

    // Default Administrator fallback (only when Supabase is NOT configured)
    if (!cloudEnabled && normalizedId === 'admin@ojt.com' && (password === 'admin123' || password === 'admin')) {
      const user: User = { id: 'admin', name: 'OJT Instructor', role: 'admin', email: 'admin@ojt.com' };
      setCurrentUser(user);
      return user;
    }

    recordLoginError('Wrong credentials. Invalid email or password. Please try again.');
    return null;
  };

  const login = async (identifier: string, password: string): Promise<User | null> => {
    const user = await loginInternal(identifier, password);
    if (user) {
      logActivity({
        type: 'login',
        title: 'User Logged In',
        description: `Signed in as ${user.name} (${user.role === 'admin' ? 'Instructor' : user.role === 'hte' ? 'HTE' : 'Trainee'})`,
        userId: user.id,
        userName: user.name,
        userRole: user.role,
      });
    }
    return user;
  };

  const loginWithOAuthUserInternal = async (authUser: any, explicitRole?: 'admin' | 'hte' | 'trainee' | null): Promise<User | null> => {
    if (!authUser) return null;
    const authEmail = (authUser.email || '').trim().toLowerCase();
    const authId = authUser.id || '';
    if (!authEmail && !authId) return null;

    let matchedEmp: Employee | undefined = undefined;
    let matchedHost: HostSupervisor | undefined = undefined;
    const cachedEmployees = loadFromStorage<Employee[]>(STORAGE_KEYS.EMPLOYEES, []);
    const cachedHosts = loadFromStorage<HostSupervisor[]>(STORAGE_KEYS.HOST_SUPERVISORS, []);
    const allEmps = employees.length > 0 ? employees : cachedEmployees;
    const allHosts = hostSupervisors.length > 0 ? hostSupervisors : cachedHosts;

    // Step 1: Verify against authoritative cloud DB (/api/auth-login + direct Supabase) FIRST when online
    // so deleted accounts never resurrect from stale localStorage or CDN index!
    const cloudReady = useSupabase || isSupabaseConfigured();
    let dbConfirmedEmpty = false;
    if (cloudReady && (authEmail || authId)) {
      type LookupOutcome = { emp?: Employee; host?: HostSupervisor; authoritativeEmpty?: boolean };

      const mapRawHost = (rawHost: any): HostSupervisor => ({
        id: rawHost.id,
        employeeId: rawHost.employee_id || rawHost.id,
        name: rawHost.name,
        email: rawHost.email,
        companyName: rawHost.company_name,
        companyAddress: rawHost.company_address,
        contactPerson: rawHost.contact_person || rawHost.name,
        phone: rawHost.phone,
        academicYear: rawHost.academic_year,
        isApproved: rawHost.is_approved ?? true,
        active: rawHost.active ?? true,
      });

      const lookupViaStorageIndex = async (): Promise<LookupOutcome> => {
        try {
          const idxRes = await lookupAccountInPublicStorageIndex(authEmail, authId);
          if (idxRes.employee) {
            return { emp: supabaseService.transformSupabaseEmployee(idxRes.employee) };
          }
          if (idxRes.hostSupervisor) {
            return { host: mapRawHost(idxRes.hostSupervisor) };
          }
          return { authoritativeEmpty: false };
        } catch {
          return { authoritativeEmpty: false };
        }
      };

      const lookupViaDirectSupabase = async (): Promise<LookupOutcome> => {
        if (!cloudReady) return { authoritativeEmpty: false };
        try {
          const empCols =
            'id, employee_id, email, name, department, position, company_name, supervisor_name, school_name, campus, course, section:registration_location->>section, start_date, end_date, required_hours, photo, face_registered, face_descriptor, active, academic_year, instructor_id, hte_id, application_status, created_at';
          const hostCols = 'id, name, email, company_name, position, active, is_approved, created_at';

          const [empEmailRes, empIdRes, hostEmailRes, hostIdRes] = await Promise.allSettled([
            authEmail ? supabase.from('employees').select(empCols).eq('email', authEmail).limit(1) : Promise.resolve({ data: [], error: null }),
            authId ? supabase.from('employees').select(empCols).eq('id', authId).limit(1) : Promise.resolve({ data: [], error: null }),
            authEmail ? supabase.from('host_supervisors').select(hostCols).eq('email', authEmail).limit(1) : Promise.resolve({ data: [], error: null }),
            authId ? supabase.from('host_supervisors').select(hostCols).eq('id', authId).limit(1) : Promise.resolve({ data: [], error: null }),
          ]);

          const dbEmp =
            (empEmailRes.status === 'fulfilled' ? empEmailRes.value?.data?.[0] : null) ||
            (empIdRes.status === 'fulfilled' ? empIdRes.value?.data?.[0] : null);
          if (dbEmp) {
            return { emp: supabaseService.transformSupabaseEmployee(dbEmp) };
          }

          const rawHost =
            (hostEmailRes.status === 'fulfilled' ? hostEmailRes.value?.data?.[0] : null) ||
            (hostIdRes.status === 'fulfilled' ? hostIdRes.value?.data?.[0] : null);
          if (rawHost) {
            return { host: mapRawHost(rawHost) };
          }

          const anyFailed = [empEmailRes, empIdRes, hostEmailRes, hostIdRes].some(
            (r) => r.status === 'rejected' || Boolean((r as any).value?.error)
          );
          return { authoritativeEmpty: !anyFailed };
        } catch (lookupErr) {
          console.warn('OAuth direct Supabase lookup notice:', lookupErr);
          return { authoritativeEmpty: false };
        }
      };

      const lookupViaServerApi = async (): Promise<LookupOutcome> => {
        if ((!authEmail && !authId) || typeof window === 'undefined') return { authoritativeEmpty: false };
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 6500);
          const res = await fetch(
            `/api/auth-login?action=lookup-oauth-user&email=${encodeURIComponent(authEmail)}&id=${encodeURIComponent(authId)}`,
            {
              signal: controller.signal,
              headers: { Accept: 'application/json' },
            }
          );
          clearTimeout(timer);
          if (res && res.ok) {
            const apiData = await res.json();
            if (apiData?.employee) {
              return { emp: supabaseService.transformSupabaseEmployee(apiData.employee) };
            }
            if (apiData?.hostSupervisor) {
              return { host: mapRawHost(apiData.hostSupervisor) };
            }
            if (apiData?.success === true) {
              return { authoritativeEmpty: true };
            }
          }
        } catch {}
        return { authoritativeEmpty: false };
      };

      const [apiRes, directRes] = await Promise.all([lookupViaServerApi(), lookupViaDirectSupabase()]);
      const foundAuthoritative = apiRes.emp || directRes.emp ? { emp: apiRes.emp || directRes.emp } : (apiRes.host || directRes.host ? { host: apiRes.host || directRes.host } : null);

      let winner: { emp?: Employee; host?: HostSupervisor } | null = foundAuthoritative;
      if (!winner) {
        if (apiRes.authoritativeEmpty || directRes.authoritativeEmpty) {
          dbConfirmedEmpty = true;
        } else {
          // Only consult Storage index if BOTH server API and direct Supabase were unreachable
          const idxFallback = await lookupViaStorageIndex();
          if (idxFallback.emp || idxFallback.host) winner = idxFallback;
        }
      }

      if (winner?.emp) {
        matchedEmp = winner.emp;
        setEmployees((prev) => [matchedEmp!, ...prev.filter((e) => e.id !== matchedEmp!.id)]);
        saveToStorage(STORAGE_KEYS.EMPLOYEES, [matchedEmp!, ...cachedEmployees.filter((e) => e.id !== matchedEmp!.id)]);
      } else if (winner?.host) {
        matchedHost = winner.host;
        setHostSupervisors((prev) => [matchedHost!, ...prev.filter((h) => h.id !== matchedHost!.id)]);
        saveToStorage(STORAGE_KEYS.HOST_SUPERVISORS, [matchedHost!, ...cachedHosts.filter((h) => h.id !== matchedHost!.id)]);
      }
    }

    // Step 2: Only fall back to local cached records when offline or DB was unreachable (never when DB confirmed deleted/missing!)
    if (!matchedEmp && !matchedHost && !dbConfirmedEmpty) {
      matchedEmp = allEmps.find(
        (e) =>
          (authEmail && e.email && normalizeEmail(e.email) === authEmail) ||
          (authId && (e.id === authId || e.userId === authId))
      );
      if (!matchedEmp) {
        matchedHost = allHosts.find(
          (h) =>
            (authEmail && h.email && normalizeEmail(h.email) === authEmail) ||
            (authId && h.id === authId)
        );
      }
    }

    const pendingRole =
      explicitRole ||
      (typeof window !== 'undefined' ? (localStorage.getItem('pending_oauth_role') as any) : null) ||
      authUser.user_metadata?.role;

    if (matchedEmp) {
      if (authId && matchedEmp.userId !== authId) {
        matchedEmp.userId = authId;
      }

      const isInstructor =
        pendingRole === 'admin' ||
        matchedEmp.role === 'admin' ||
        matchedEmp.position === 'OJT Instructor' ||
        matchedEmp.position === 'Administrator' ||
        (matchedEmp.position && matchedEmp.position.toLowerCase().includes('instructor')) ||
        (matchedEmp.position && matchedEmp.position.toLowerCase().includes('admin'));
      const isHTE =
        pendingRole === 'hte' ||
        matchedEmp.role === 'hte' ||
        matchedEmp.role === 'host' ||
        matchedEmp.position === 'HTE Representative' ||
        matchedEmp.position === 'Training Supervisor' ||
        (matchedEmp.position && matchedEmp.position.toLowerCase().includes('hte'));
      const role: User['role'] = isInstructor ? 'admin' : isHTE ? 'hte' : 'employee';

      // If user specifically signed in as Instructor, ensure their employee record has role admin
      if (pendingRole === 'admin' && (matchedEmp.role !== 'admin' || matchedEmp.position !== 'OJT Instructor')) {
        matchedEmp.role = 'admin';
        matchedEmp.position = 'OJT Instructor';
        if (useSupabase) {
          Promise.resolve(
            supabase.from('employees').update({
              position: 'OJT Instructor',
              application_status: 'approved',
            }).eq('id', matchedEmp.id)
          ).catch((syncErr) => console.warn('Failed syncing instructor role to DB:', syncErr));
        }
      }

      // If user specifically signed in as HTE, ensure their employee record has role hte
      if (pendingRole === 'hte' && matchedEmp.role !== 'hte') {
        matchedEmp.role = 'hte';
        matchedEmp.position = 'HTE Representative';
        if (useSupabase) {
          Promise.resolve(
            supabase.from('employees').update({
              position: 'HTE Representative',
              application_status: 'approved',
            }).eq('id', matchedEmp.id)
          ).catch((syncErr) => console.warn('Failed syncing HTE role to DB:', syncErr));
        }
      }

      const oauthPhoto = authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture;
      if (oauthPhoto && !matchedEmp.photo && !matchedEmp.faceRegistered) {
        matchedEmp.photo = oauthPhoto;
        if (useSupabase) {
          supabaseService.updateEmployee(matchedEmp.id, { photo: oauthPhoto }).catch(console.warn);
        }
      }
      const user: User = {
        id: matchedEmp.id,
        name: matchedEmp.name,
        role,
        employeeId: matchedEmp.employeeId || matchedEmp.id,
        email: normalizeEmail(matchedEmp.email),
        photo: matchedEmp.photo || oauthPhoto,
        faceRegistered: matchedEmp.faceRegistered,
      };
      setCurrentUser(user);
      saveToStorage(STORAGE_KEYS.CURRENT_USER, user);
      try {
        localStorage.setItem('ojt_user', JSON.stringify(user));
        localStorage.setItem('ojt_current_user', JSON.stringify(user));
        if (role === 'hte') {
          localStorage.setItem('ojt_hte_user', JSON.stringify(user));
        }
      } catch {}
      return user;
    }

    if (matchedHost) {
      const oauthPhoto = authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture;
      if (oauthPhoto && !matchedHost.photo) {
        matchedHost.photo = oauthPhoto;
      }
      const user: User = {
        id: matchedHost.id,
        name: matchedHost.name,
        role: 'hte',
        email: normalizeEmail(matchedHost.email),
        employeeId: matchedHost.employeeId || matchedHost.id,
        photo: matchedHost.photo || oauthPhoto,
        faceRegistered: false,
      };
      setCurrentUser(user);
      saveToStorage(STORAGE_KEYS.CURRENT_USER, user);
      try {
        localStorage.setItem('ojt_user', JSON.stringify(user));
        localStorage.setItem('ojt_hte_user', JSON.stringify(user));
        localStorage.setItem('ojt_current_user', JSON.stringify(user));
      } catch {}
      return user;
    }

    // Note: New instructors and HTEs complete their registration details on /register?role=... before account creation

    // Returning null for first-time Google sign-ins so user can complete registration with prefilled details
    return null;
  };

  const loginWithOAuthUser = async (authUser: any, explicitRole?: 'admin' | 'hte' | 'trainee' | null): Promise<User | null> => {
    const user = await loginWithOAuthUserInternal(authUser, explicitRole);
    if (user) {
      logActivity({
        type: 'login',
        title: 'User Logged In via Google',
        description: `Authenticated as ${user.name} (${user.role === 'admin' ? 'Instructor' : user.role === 'hte' ? 'HTE' : 'Trainee'})`,
        userId: user.id,
        userName: user.name,
        userRole: user.role,
      });
    }
    return user;
  };

  const logout = () => {
    if (currentUser) {
      logActivity({
        type: 'logout',
        title: 'User Logged Out',
        description: `${currentUser.name} signed out of session`,
        userId: currentUser.id,
        userName: currentUser.name,
        userRole: currentUser.role,
      });
    }
    clearAuthStorage();
    setCurrentUser(null);
    setTokenExpiresAt(null);
    setTokenSecondsRemaining(TOKEN_LIFETIME_SEC);
    if (useSupabase) {
      supabase.auth.signOut().catch((err) => {
        console.error('Error signing out from Supabase:', err);
      });
    }
  };

  const refreshToken = () => {
    if (!currentUser) return;
    const issued = issueSessionToken(currentUser);
    setTokenExpiresAt(issued.expiresAt);
    setTokenSecondsRemaining(TOKEN_LIFETIME_SEC);
    toast.success('Session Extended', {
      description: 'Your session has been extended by 20 minutes.',
      duration: 3000,
    });
  };

  // ── 20-Minute Inactivity / Token Expiry & Automatic Logout ───────────────────
  // If the system is not controlled or used for 20 minutes by any of the 3 user roles
  // (Instructor, HTE, Trainee), the session expires and the account is logged out automatically.
  // Active user interaction (mousemove, mousedown, keydown, touchstart, scroll, click)
  // refreshes the inactivity timer to prevent disruption while working.
  useEffect(() => {
    if (!currentUser) {
      setTokenExpiresAt(null);
      setTokenSecondsRemaining(TOKEN_LIFETIME_SEC);
      return;
    }
    if (typeof window === 'undefined') return;
    if ((window as any).Cypress) return; // Prevent premature logout during automated tests

    // Initialize or verify token expiry timestamp
    let expTime = Number(localStorage.getItem('ojt_token_expires_at'));
    if (!expTime || isNaN(expTime) || expTime <= Date.now()) {
      const issued = issueSessionToken(currentUser);
      expTime = issued.expiresAt;
      setTokenExpiresAt(expTime);
      setTokenSecondsRemaining(TOKEN_LIFETIME_SEC);
    } else {
      setTokenExpiresAt(expTime);
      setTokenSecondsRemaining(Math.max(0, Math.floor((expTime - Date.now()) / 1000)));
    }

    let hasWarned30Sec = false;
    let lastActivityTime = Date.now();

    // Reset inactivity timer whenever system is controlled or used by the user
    const resetActivity = () => {
      const now = Date.now();
      // Throttle activity resets to at most once every 1.5 seconds to conserve performance
      if (now - lastActivityTime > 1500) {
        lastActivityTime = now;
        const newExpiry = now + TOKEN_LIFETIME_MS;
        try {
          localStorage.setItem('ojt_token_expires_at', String(newExpiry));
        } catch {}
        setTokenExpiresAt(newExpiry);
        hasWarned30Sec = false;
      }
    };

    // User activity listeners: triggers when user controls or interacts with system
    const activityEvents = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    activityEvents.forEach((ev) => {
      window.addEventListener(ev, resetActivity, { passive: true });
    });

    const checkTokenExpiry = () => {
      const currentExpiry = Number(localStorage.getItem('ojt_token_expires_at')) || (Date.now() + TOKEN_LIFETIME_MS);
      const now = Date.now();
      const remainingMs = currentExpiry - now;
      const remainingSec = Math.max(0, Math.floor(remainingMs / 1000));
      setTokenSecondsRemaining(remainingSec);

      // 30-second warning before auto-logout
      if (remainingSec <= 30 && remainingSec > 20 && !hasWarned30Sec) {
        hasWarned30Sec = true;
        toast.warning('Inactivity Warning', {
          description: 'No activity detected. You will be logged out in 30 seconds due to inactivity. Move your mouse or press any key to stay logged in.',
          duration: 6000,
        });
      }

      // Automatically log out when 20 minutes of inactivity have elapsed
      if (remainingMs <= 0) {
        logout();
        toast.error('Session Expired', {
          description: 'You have been automatically logged out because the system was not used for 20 minutes.',
          duration: 8000,
        });
      }
    };

    // Check immediately on mount/focus
    checkTokenExpiry();

    // 1-second interval for countdown and auto-logout
    const timerInterval = setInterval(checkTokenExpiry, 1000);

    const handleVisibilityOrFocus = () => {
      if (!document.hidden) {
        checkTokenExpiry();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      clearInterval(timerInterval);
      activityEvents.forEach((ev) => {
        window.removeEventListener(ev, resetActivity);
      });
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [currentUser]);

  const getCurrentUserEmail = (): string | null => {
    if (!currentUser) return null;
    if (currentUser.email) return normalizeEmail(currentUser.email);
    if (currentUser.role === 'host') {
      const host = hostSupervisors.find((h) => h.id === currentUser.id);
      return host ? normalizeEmail(host.email) : null;
    }
    const employee = employees.find(
      (e) =>
        e.id === currentUser.employeeId ||
        e.id === currentUser.id ||
        normalizeEmail(e.email) === normalizeEmail(currentUser.email || '')
    );
    return employee ? normalizeEmail(employee.email) : null;
  };

  const changeCurrentUserPassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<{ success: boolean; message: string }> => {
    const email = getCurrentUserEmail();
    if (!email) return { success: false, message: 'Current account not found.' };

    const checkLocalFallback = () => {
      const account = employees.find((e) => normalizeEmail(e.email) === email);
      const host = hostSupervisors.find((h) => normalizeEmail(h.email) === email);
      const position = account?.position || (host ? 'HTE Representative' : '');
      const fallbackPassword = position === 'OJT Instructor' ? 'admin123' : position === 'HTE Representative' ? 'hte123' : 'ojt2024';
      const existingPassword = passwords[email] || fallbackPassword;

      if (currentPassword !== existingPassword) {
        return { success: false, message: 'Current password is incorrect.' };
      }
      if (!newPassword || newPassword.length < 6) {
        return { success: false, message: 'New password must be at least 6 characters.' };
      }
      if (newPassword === existingPassword) {
        return { success: false, message: 'New password must be different from current password.' };
      }
      setPasswordForEmail(email, newPassword);
      return { success: true, message: 'Password updated successfully (local mode).' };
    };

    if (useSupabase || isSupabaseConfigured()) {
      try {
        if (!newPassword || newPassword.length < 6) {
          return { success: false, message: 'New password must be at least 6 characters.' };
        }

        const { data: userData } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
        const authUser = userData?.user;
        const providers: string[] = Array.isArray(authUser?.app_metadata?.providers)
          ? authUser.app_metadata.providers.map((p: any) => String(p).toLowerCase())
          : [];
        const hasEmailPassword = !authUser || providers.includes('email');

        // 1. Verify the current password against Supabase Auth when password login is enabled
        if (hasEmailPassword) {
          const { error: verifyError } = await supabase.auth.signInWithPassword({
            email: email,
            password: currentPassword,
          });

          if (verifyError) {
            return { success: false, message: 'Current password is incorrect.' };
          }
          if (currentPassword === newPassword) {
            return { success: false, message: 'New password must be different from current password.' };
          }
        }

        // 2. Update / attach the new password in Supabase Auth so it works across all devices
        const { error: updateError } = await supabase.auth.updateUser({
          password: newPassword,
        });

        if (updateError) {
          return {
            success: false,
            message: updateError.message || 'Failed to update password in authentication service.',
          };
        }

        setPasswordForEmail(email, newPassword);
        return {
          success: true,
          message: 'Password updated successfully! You can now sign in with your email and password on any device.',
        };
      } catch (err: any) {
        console.error('changeCurrentUserPassword exception:', err);
        return {
          success: false,
          message: err?.message || 'Unable to verify or update password right now. Please try again.',
        };
      }
    }

    return checkLocalFallback();
  };

  const registerEmployee = async (data: RegisterEmployeeInput): Promise<{ success: boolean; message?: string; employee?: Employee }> => {
    if (isInstructorSession(currentUserRef.current?.role) && isTraineeRole(data)) return { success: false, message: 'Trainees must register their own accounts.' };
    const { password, ...employeeData } = data;
    const isCloud = isSupabaseConfigured() || useSupabase;

    // Set robust default values for non-trainee roles to avoid violating NOT NULL database constraints
    const isHTE = employeeData.position === 'HTE Representative' || employeeData.position === 'Training Supervisor' || (employeeData.position && employeeData.position.toLowerCase().includes('hte'));
    const isInstructor = employeeData.position === 'OJT Instructor' || (employeeData.position && employeeData.position.toLowerCase().includes('instructor'));
    const rolePrefix = isHTE ? 'HTE' : isInstructor ? 'ADM' : 'OJT';

    let resolvedEmployeeId = employeeData.employeeId;
    if (!resolvedEmployeeId || (isHTE && resolvedEmployeeId.startsWith('OJT-')) || (isInstructor && resolvedEmployeeId.startsWith('OJT-'))) {
      if (resolvedEmployeeId && (isHTE || isInstructor) && resolvedEmployeeId.startsWith('OJT-')) {
        resolvedEmployeeId = resolvedEmployeeId.replace(/^OJT-/, `${rolePrefix}-`);
      } else {
        resolvedEmployeeId = `${rolePrefix}-${new Date().getFullYear()}-${String(Date.now()).slice(-3)}`;
      }
    }

    const phoneVal = employeeData.contactPhone || employeeData.phone || (employeeData as any).telephone;
    const resAddrVal = employeeData.residentialAddress || employeeData.address;

    const cleanData = {
      ...employeeData,
      employeeId: resolvedEmployeeId,
      companyName: employeeData.companyName || (isHTE ? 'HTE Partner' : 'N/A'),
      supervisorName: employeeData.supervisorName || 'N/A',
      schoolName: employeeData.schoolName || 'Carlos Hilado Memorial State University',
      campus: employeeData.campus || (isInstructor || isHTE ? 'Talisay (Main Campus)' : ''),
      contactPhone: phoneVal,
      phone: phoneVal,
      telephone: phoneVal,
      residentialAddress: resAddrVal,
      address: resAddrVal,
      course: isInstructor || isHTE ? '' : employeeData.course || 'N/A',
      startDate: employeeData.startDate || new Date().toISOString().split('T')[0],
      endDate: employeeData.endDate || new Date().toISOString().split('T')[0],
      requiredHours:
        isInstructor || isHTE
          ? (employeeData.requiredHours ?? 0)
          : getAcademicYearRequiredHours(
              employeeData.academicYear || settingsRef.current?.activeAcademicYear || settings.activeAcademicYear,
              settingsRef.current?.academicYearHours || settings.academicYearHours
            ),
    };

    const newEmp: Employee = {
      ...cleanData,
      academicYear: cleanData.academicYear || settings.activeAcademicYear,
      id: generateId('emp'),
      createdAt: new Date().toISOString(),
    };

    if (isCloud) {
      try {
        // Compress and upload face photo if base64
        if (cleanData.photo && typeof cleanData.photo === 'string' && !cleanData.photo.startsWith('http')) {
          try {
            cleanData.photo = await supabaseService.compressBase64Image(cleanData.photo, 600, 0.82);
            const uploadedUrl = await supabaseService.uploadFacePhoto(resolvedEmployeeId || 'unassigned', cleanData.photo, 'profile');
            if (uploadedUrl && uploadedUrl.startsWith('http')) {
              cleanData.photo = uploadedUrl;
            }
          } catch (uploadErr) {
            console.warn('Face photo upload warning during registerEmployee:', uploadErr);
          }
        }

        let authId: string | undefined;

        // Attempt Supabase Auth account creation / linking if a real password is provided
        if (password && !String(password).startsWith('GoogleOAuth_')) {
          try {
            const cleanRegEmail = cleanData.email.trim().toLowerCase();
            const metaPayload = {
              full_name: cleanData.name,
              role: isInstructor ? 'admin' : isHTE ? 'host' : 'employee',
            };
            const { data: userRes } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
            const activeAuthUser = userRes?.user;

            if (activeAuthUser && (activeAuthUser.email || '').trim().toLowerCase() === cleanRegEmail) {
              const { error: linkErr } = await supabase.auth.updateUser({
                password: password,
                data: metaPayload,
              });
              if (linkErr) {
                console.warn('Supabase auth.updateUser password link note:', linkErr.message);
              }
              authId = activeAuthUser.id;
            } else {
              const { data: authData, error: authError } = await supabase.auth.signUp({
                email: cleanRegEmail,
                password: password,
                options: {
                  data: metaPayload,
                }
              });

              if (authError) {
                console.warn('Supabase auth.signUp note (proceeding to ensure employees row is saved):', authError.message);
              } else if (authData?.user?.id) {
                authId = authData.user.id;
              }
            }
          } catch (authCatchErr) {
            console.warn('Supabase auth.signUp exception (proceeding to save database record):', authCatchErr);
          }
        }

        if (!authId && cleanData.userId) {
          authId = cleanData.userId;
        }

        // Auto-link trainees to an instructor and HTE supervisor for the active academic year
        let autoInstructorId: string | undefined;
        let autoHteId: string | undefined;
        const targetAcademicYear = cleanData.academicYear || newEmp.academicYear || settings.activeAcademicYear;
        const defaultAY = settings.academicYears?.[0] || '2025-2026';

        if (!isInstructor && !isHTE) {
          try {
            const { data: matchingInstructor } = await supabase
              .from('employees')
              .select('id')
              .eq('position', 'OJT Instructor')
              .eq('academic_year', targetAcademicYear)
              .limit(1)
              .maybeSingle();
            if (matchingInstructor) {
              autoInstructorId = matchingInstructor.id;
            } else {
              const { data: anyInstructor } = await supabase
                .from('employees')
                .select('id')
                .eq('position', 'OJT Instructor')
                .limit(1)
                .maybeSingle();
              if (anyInstructor) autoInstructorId = anyInstructor.id;
            }
          } catch (e) {
            console.warn('Auto instructor linking lookup failed:', e);
          }

          if (!autoInstructorId) {
            const localInst = employees.find(
              (e) => (e.position === 'OJT Instructor' || (e.position && e.position.toLowerCase().includes('instructor'))) &&
                     (e.academicYear === targetAcademicYear || (!e.academicYear && targetAcademicYear === defaultAY))
            ) || employees.find((e) => e.position === 'OJT Instructor');
            if (localInst) autoInstructorId = localInst.id;
          }

          // Auto-link trainee to matching HTE supervisor by company name or any active HTE supervisor
          try {
            if (cleanData.companyName && cleanData.companyName.trim() !== '' && cleanData.companyName.toLowerCase() !== 'n/a') {
              const { data: matchingHte } = await supabase
                .from('employees')
                .select('id')
                .eq('position', 'HTE Representative')
                .ilike('company_name', `%${cleanData.companyName.trim()}%`)
                .limit(1)
                .maybeSingle();
              if (matchingHte?.id) {
                autoHteId = matchingHte.id;
              } else {
                const { data: matchingHost } = await supabase
                  .from('host_supervisors')
                  .select('id')
                  .ilike('company_name', `%${cleanData.companyName.trim()}%`)
                  .limit(1)
                  .maybeSingle();
                if (matchingHost?.id) autoHteId = matchingHost.id;
              }
            }

          } catch (hteErr) {
            console.warn('Auto HTE linking lookup failed:', hteErr);
          }

          if (!autoHteId && cleanData.companyName && cleanData.companyName.trim() !== '' && cleanData.companyName.toLowerCase() !== 'n/a') {
            const comp = cleanData.companyName.trim().toLowerCase();
            const localHte = employees.find(
              (e) => (e.position === 'HTE Representative' || (e.position && e.position.toLowerCase().includes('hte'))) &&
                     e.companyName && e.companyName.trim().toLowerCase() === comp
            ) || hostSupervisors.find(
              (h) => h.companyName && h.companyName.trim().toLowerCase() === comp
            );
            if (localHte?.id) autoHteId = localHte.id;
          }
        }

        const isUuid = (val?: string) => Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

        const isTrainee = !isInstructor && !isHTE;
        const employeePayload = {
          ...cleanData,
          academicYear: targetAcademicYear,
          instructorId: isUuid(autoInstructorId) ? autoInstructorId : undefined,
          hteId: isTrainee ? undefined : (isUuid(autoHteId) ? autoHteId : undefined),
          companyName: isTrainee
            ? (cleanData.companyName && !isInvalidHteCompany(cleanData.companyName) ? cleanData.companyName : 'Pending Admin Assignment')
            : cleanData.companyName,
          supervisorName: isTrainee
            ? (cleanData.supervisorName || 'Pending Admin Assignment')
            : cleanData.supervisorName,
          applicationStatus: isTrainee ? ('pending' as const) : ('approved' as const),
          approvalStatus: isTrainee ? ('pending' as const) : ('approved' as const),
          active: isTrainee ? false : true,
          ...(isUuid(authId) ? { id: authId } : {}),
        };

        let created: Employee | null = null;
        try {
          created = await supabaseService.createEmployee(employeePayload);
        } catch (createErr: any) {
          console.error('createEmployee failed:', createErr);
          const errMsg = String(createErr?.message || createErr || '').toLowerCase();
          const isNetworkError =
            errMsg.includes('failed to fetch') ||
            errMsg.includes('network') ||
            errMsg.includes('timeout') ||
            errMsg.includes('connection') ||
            (typeof navigator !== 'undefined' && !navigator.onLine);

          console.warn('[Resilient Registration] Cloud write notice during registration, ensuring profile is preserved locally:', createErr);
          created = {
            ...newEmp,
            ...employeePayload,
            id: employeePayload.id || newEmp.id,
          };
        }

        if (!created) {
          created = {
            ...newEmp,
            ...employeePayload,
            id: employeePayload.id || newEmp.id,
          };
        }

        if (password) {
          setPasswordForEmail(cleanData.email, password);
        }

        // Update local React state and storage with newly registered profile (guarantees offline availability)
        const finalPhone = created.contactPhone || created.phone || cleanData.contactPhone || cleanData.phone;
        const finalResidential = created.residentialAddress || created.address || cleanData.residentialAddress || cleanData.address;
        const mergedCreated: Employee = {
          ...cleanData,
          ...created,
          contactPhone: finalPhone,
          phone: finalPhone,
          telephone: finalPhone,
          residentialAddress: finalResidential,
          address: finalResidential,
          street: created.street || cleanData.street,
          barangay: created.barangay || cleanData.barangay,
          city: created.city || cleanData.city,
          province: created.province || cleanData.province,
        };
        setEmployees((prev) => [mergedCreated, ...prev.filter((e) => e.email.toLowerCase() !== cleanData.email.toLowerCase() && e.id !== mergedCreated.id)]);
        saveToStorage(STORAGE_KEYS.EMPLOYEES, [mergedCreated, ...employees.filter((e) => e.email.toLowerCase() !== cleanData.email.toLowerCase() && e.id !== mergedCreated.id)]);

        // Cross-role sync: If registering an HTE supervisor, persist host supervisor and auto-link matching trainees in this academic year
        if (isHTE) {
          const hostPayload: HostSupervisor = {
            id: created.id,
            employeeId: created.employeeId || cleanData.employeeId,
            name: created.name,
            email: created.email,
            companyName: created.companyName || cleanData.companyName || 'Host Training Establishment',
            companyAddress: cleanData.companyAddress || cleanData.registrationAddress || '',
            contactPerson: created.name,
            phone: created.phone || cleanData.phone || '',
            academicYear: created.academicYear || cleanData.academicYear || settings.activeAcademicYear,
            isApproved: true,
            active: true,
            registrationLocation: cleanData.registrationLocation,
            registrationAddress: cleanData.registrationAddress,
            photo: cleanData.photo || created.photo,
            createdAt: created.createdAt || new Date().toISOString(),
          };
          setHostSupervisors((prev) => [hostPayload, ...prev.filter((h) => h.id !== hostPayload.id && h.email !== hostPayload.email)]);
          supabaseService.createHostSupervisor(hostPayload).catch((hErr) => {
            console.debug('HostSupervisor creation notice:', hErr);
          });
        }

        // Cross-role sync: If registering an Instructor, auto-link unassigned Trainees in this academic year
        if (isInstructor) {
          const traineesToLink = employees.filter(
            (e) =>
              e.position !== 'OJT Instructor' &&
              e.position !== 'HTE Representative' &&
              (e.academicYear === targetAcademicYear || (!e.academicYear && targetAcademicYear === defaultAY)) &&
              !e.instructorId
          );

          if (traineesToLink.length > 0) {
            traineesToLink.forEach((t) => {
              t.instructorId = created!.id;
              supabase.from('employees').update({ instructor_id: created!.id }).eq('id', t.id).then(undefined, () => {});
            });
            setEmployees((prev) =>
              prev.map((e) => (traineesToLink.some((t) => t.id === e.id) ? { ...e, instructorId: created!.id } : e))
            );
          }
        }

        // Auto-create/upsert station geofence zone in database and local state for all registered accounts
        const campusInfo = getCampusLocation(cleanData.campus || created.campus);
        const hteLoc = (!isInstructor && !isHTE)
          ? resolveHteLocation(cleanData, hostSupervisors, employees, geofenceZones)
          : null;
        const hasCoords = (cleanData.registrationLocation?.lat && cleanData.registrationLocation?.lng) || isInstructor || Boolean(hteLoc);

        if (hasCoords) {
          const isCreatedUuid = created.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(created.id);
          const zoneName = isInstructor
            ? `${created.name} - Official Station`
            : isHTE
            ? `${created.name} - ${cleanData.companyName || 'HTE Workplace'}`
            : `${created.name} - Trainee Geofence (${hteLoc?.companyName || cleanData.companyName || 'Assigned Workplace'})`;
          const zoneAddr = isInstructor
            ? campusInfo.address
            : hteLoc
            ? hteLoc.address
            : cleanData.companyAddress || cleanData.registrationAddress || `${Number(cleanData.registrationLocation?.lat).toFixed(6)}, ${Number(cleanData.registrationLocation?.lng).toFixed(6)}`;

          const zoneLat = isInstructor ? campusInfo.lat : hteLoc ? hteLoc.lat : Number(cleanData.registrationLocation?.lat);
          const zoneLng = isInstructor ? campusInfo.lng : hteLoc ? hteLoc.lng : Number(cleanData.registrationLocation?.lng);
          const zoneRadius = isInstructor ? campusInfo.radius : hteLoc ? hteLoc.radius : 40;

          const stationZone: GeofenceZone = {
            id: isCreatedUuid ? created.id : `station-${created.id}`,
            name: zoneName,
            address: zoneAddr,
            lat: zoneLat,
            lng: zoneLng,
            radius: zoneRadius,
            active: true,
            userType: isInstructor ? 'instructor' : isHTE ? 'hte' : 'trainee',
            academicYear: cleanData.academicYear || settings.activeAcademicYear,
          };
          supabaseService.createGeofenceZone(stationZone).then((saved) => {
            const zoneToUse = saved || stationZone;
            setGeofenceZones((prev) => [zoneToUse, ...prev.filter((z) => z.id !== zoneToUse.id && z.id !== stationZone.id && z.id !== `station-${created!.id}`)]);
          }).catch((err) => {
            console.debug('Station geofence zone auto-sync notice:', err);
          });
        }

        return { success: true, employee: created };
      } catch (err: any) {
        console.error('registerEmployee Supabase path error:', err);
        const errMsg = err?.message || (typeof err === 'string' ? err : JSON.stringify(err)) || 'Unknown error during Supabase registration.';
        return { success: false, message: errMsg };
      }
    } else {
      if (password) {
        setPasswordForEmail(employeeData.email, password);
      }
      setEmployees((prev) => [...prev, newEmp]);

      // Local storage station geofence auto-creation
      const campusInfo = getCampusLocation(cleanData.campus || newEmp.campus);
      const localHteLoc = (!isInstructor && !isHTE)
        ? resolveHteLocation(cleanData, hostSupervisors, employees, geofenceZones)
        : null;
      const hasCoords = (cleanData.registrationLocation?.lat && cleanData.registrationLocation?.lng) || isInstructor || Boolean(localHteLoc);
      if (hasCoords) {
        const zoneName = isInstructor
          ? `${newEmp.name} - Official Station`
          : isHTE
          ? `${newEmp.name} - ${cleanData.companyName || 'HTE Workplace'}`
          : `${newEmp.name} - Trainee Geofence (${localHteLoc?.companyName || cleanData.companyName || 'Assigned Workplace'})`;
        const zoneAddr = isInstructor
          ? campusInfo.address
          : localHteLoc
          ? localHteLoc.address
          : cleanData.companyAddress || cleanData.registrationAddress || `${Number(cleanData.registrationLocation?.lat).toFixed(6)}, ${Number(cleanData.registrationLocation?.lng).toFixed(6)}`;

        const localZone: GeofenceZone = {
          id: `station-${newEmp.id}`,
          name: zoneName,
          address: zoneAddr,
          lat: isInstructor ? campusInfo.lat : localHteLoc ? localHteLoc.lat : Number(cleanData.registrationLocation?.lat),
          lng: isInstructor ? campusInfo.lng : localHteLoc ? localHteLoc.lng : Number(cleanData.registrationLocation?.lng),
          radius: isInstructor ? campusInfo.radius : localHteLoc ? localHteLoc.radius : 40,
          active: true,
          userType: isInstructor ? 'instructor' : isHTE ? 'hte' : 'trainee',
          academicYear: cleanData.academicYear || settings.activeAcademicYear,
        };
        setGeofenceZones((prev) => {
          const next = [localZone, ...prev.filter((z) => z.id !== localZone.id)];
          saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, next);
          return next;
        });
      }

      // Local storage face enrollment fallback
      if (
        cleanData.photo &&
        isSecurityApiConfigured() &&
        cleanData.position !== 'OJT Instructor' &&
        cleanData.position !== 'HTE Representative'
      ) {
        try {
          const response = await registerFace({
            employee_id: newEmp.id,
            image: cleanData.photo,
          });
          if (response.success && response.image_url) {
            updateEmployee(newEmp.id, { photo: response.image_url, faceRegistered: true });
            const updatedNewEmp = { ...newEmp, photo: response.image_url, faceRegistered: true };
            return { success: true, employee: updatedNewEmp } as any;
          }
        } catch (err) {
          console.error('Local face registration failed:', err);
        }
      }
      return { success: true, employee: newEmp };
    }
  };

  const updateEmployee = (id: string, data: Partial<Employee>) => persistEmployee(id, data);

  const approveAndDeployTrainee = async (id: string, host: Parameters<typeof deploymentPatch>[0]) => {
    const target = employees.find(e => e.id === id);
    if (!isInstructorSession(currentUserRef.current?.role) || !target || !isTraineeRole(target) ||
        isTraineeEnrolledAndDeployed(target) || isInvalidHteCompany(host.companyName)) return false;
    return persistEmployee(id, deploymentPatch(host), true);
  };

  const persistEmployee = async (id: string, data: Partial<Employee>, deploying = false): Promise<boolean> => {
    if (currentUser?.role === 'employee' && 'section' in data) {
      data = { ...data };
      delete data.section;
    }
    // 1. AUTO-RESOLVE PERMANENT HTE WORKPLACE COORDINATES FOR TRAINEES
    const targetEmp = employees.find((e) => e.id === id || e.employeeId === id);
    const isStudent = targetEmp
      ? isTraineeRole(targetEmp)
      : (!data.position?.toLowerCase().includes('instructor') && !data.position?.toLowerCase().includes('hte') && !data.position?.toLowerCase().includes('admin'));
    if (isInstructorSession(currentUserRef.current?.role) && (!targetEmp || (isStudent && !deploying))) return false;

    if (isStudent && (data.companyName || data.hteId || data.companyAddress)) {
      const candidateHte = {
        ...targetEmp,
        ...data,
        id,
      };
      if ((candidateHte.companyName && !isInvalidHteCompany(candidateHte.companyName)) || candidateHte.hteId) {
        const hteLoc = resolveHteLocation(candidateHte, hostSupervisors, employees, geofenceZones);
        if (hteLoc) {
          data.companyName = hteLoc.companyName || data.companyName;
          data.companyAddress = hteLoc.address;
          if (!data.supervisorName && (hteLoc as any).supervisorName) {
            data.supervisorName = (hteLoc as any).supervisorName;
          }
          if (!data.hteId && (hteLoc as any).id) {
            data.hteId = (hteLoc as any).id;
          }
          const chosenRadius =
            (data.registrationLocation as any)?.radius ||
            (data as any)?.registrationRadius ||
            hteLoc.radius;
          data.registrationLocation = {
            lat: Number(hteLoc.lat),
            lng: Number(hteLoc.lng),
            radius: Math.max(20, Number(chosenRadius)),
            address: hteLoc.address,
          };
          data.registrationAddress = hteLoc.address;
          data.registrationRadius = Math.max(20, Number(chosenRadius));
        }
      }
    }

    // Save only the placement fields. A concurrent trainee upload must survive deployment.
    if (deploying && useSupabase && !(await supabaseService.updateEmployee(id, data))) return false;

    let updatedEmployee: Employee | undefined;
    setEmployees((prev) => {
      const updatedEmployees = prev.map((e) => {
        if (e.id === id || e.employeeId === id) {
          const next: any = { ...e, ...data };
          if (data.contactPhone !== undefined || data.phone !== undefined || (data as any).telephone !== undefined) {
            const pVal = data.contactPhone ?? data.phone ?? (data as any).telephone;
            next.contactPhone = pVal;
            next.phone = pVal;
            next.telephone = pVal;
          }
          if (data.residentialAddress !== undefined || data.address !== undefined) {
            const aVal = data.residentialAddress ?? data.address;
            next.residentialAddress = aVal;
            next.address = aVal;
          }
          if ('registrationLocation' in data && !data.registrationLocation) {
            delete next.registrationLocation;
            delete next.registration_lat;
            delete next.registration_lng;
          }
          if ('registrationAddress' in data && !data.registrationAddress) {
            delete next.registrationAddress;
            delete next.registration_address;
          }
          if (data.documentsPassed !== undefined && !data.submittedDocuments && next.submittedDocuments) {
            const targetDocStatus = data.documentsPassed ? 'passed' : 'pending';
            const syncedDocs: any = { ...next.submittedDocuments };
            for (const k of Object.keys(syncedDocs)) {
              if (syncedDocs[k] && typeof syncedDocs[k] === 'object') {
                syncedDocs[k] = { ...syncedDocs[k], status: targetDocStatus };
              }
            }
            next.submittedDocuments = syncedDocs;
          }
          delete next._skipRemoteSync;
          updatedEmployee = next as Employee;
          return next as Employee;
        }
        return e;
      });
      saveToStorage(STORAGE_KEYS.EMPLOYEES, updatedEmployees);
      return updatedEmployees;
    });

    const skipRemoteSync = Boolean((data as any)._skipRemoteSync);
    recordOptimisticEmployeeMutation(
      [id, updatedEmployee?.id, updatedEmployee?.employeeId, updatedEmployee?.email?.toLowerCase()],
      data,
      25000
    );

    if (
      updatedEmployee &&
      currentUser &&
      (currentUser.employeeId === id ||
        currentUser.id === id ||
        (currentUser.email && updatedEmployee.email && normalizeEmail(currentUser.email) === normalizeEmail(updatedEmployee.email)))
    ) {
      setCurrentUser((prev) => {
        if (!prev) return prev;
        const nextUser: any = {
          ...prev,
          ...updatedEmployee,
          name: updatedEmployee.name || prev.name,
          email: updatedEmployee.email || prev.email,
          photo: updatedEmployee.photo || prev.photo,
          faceRegistered: updatedEmployee.faceRegistered ?? prev.faceRegistered ?? false,
          companyName: updatedEmployee.companyName ?? prev.companyName,
          supervisorName: updatedEmployee.supervisorName ?? prev.supervisorName,
          companyAddress: updatedEmployee.companyAddress ?? (prev as any).companyAddress,
          registrationLocation: updatedEmployee.registrationLocation ?? (prev as any).registrationLocation,
          registrationAddress: updatedEmployee.registrationAddress ?? (prev as any).registrationAddress,
        };
        saveToStorage(STORAGE_KEYS.CURRENT_USER, nextUser);
        return nextUser;
      });
    }

    // Auto-sync trainee geofence zone when HTE or company is updated
    if (isStudent && updatedEmployee && (data.companyName || data.hteId || data.registrationLocation)) {
      const reg = (updatedEmployee.registrationLocation || data.registrationLocation) as any;
      if (reg && reg.lat && reg.lng) {
        const comp = updatedEmployee.companyName || data.companyName || 'Assigned Workplace';
        const zonePayload: GeofenceZone = {
          id: `station-${updatedEmployee.id}`,
          name: `${updatedEmployee.name} - Trainee Geofence (${comp})`,
          address: updatedEmployee.registrationAddress || updatedEmployee.companyAddress || reg.address || '',
          lat: Number(reg.lat),
          lng: Number(reg.lng),
          radius: Number(reg.radius || 40),
          active: true,
          academicYear: updatedEmployee.academicYear || settings?.activeAcademicYear,
          employeeId: updatedEmployee.id,
          userType: 'trainee',
        };
        setGeofenceZones((prev) => {
          const remaining = prev.filter((z) => z.id !== zonePayload.id && (z as any).employeeId !== updatedEmployee.id && (z as any).employee_id !== updatedEmployee.id);
          const combined = [...remaining, zonePayload];
          saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, combined);
          return combined;
        });
        if (useSupabase) {
          supabaseService.createGeofenceZone(zonePayload).catch(() => {});
        }
      }
    }

    let dbSuccess = true;
    if (useSupabase && !skipRemoteSync && !deploying) {
      try {
        dbSuccess = await supabaseService.updateEmployee(id, {
          ...data,
          employeeId: updatedEmployee?.employeeId || data.employeeId,
          email: updatedEmployee?.email || data.email,
          companyName: updatedEmployee?.companyName ?? data.companyName,
          hteId: updatedEmployee?.hteId ?? data.hteId,
          supervisorName: updatedEmployee?.supervisorName ?? data.supervisorName,
          companyAddress: updatedEmployee?.companyAddress ?? data.companyAddress,
          phone: updatedEmployee?.phone || data.phone,
          contactPhone: updatedEmployee?.contactPhone || data.contactPhone,
          telephone: (updatedEmployee as any)?.telephone || (data as any)?.telephone,
          residentialAddress: updatedEmployee?.residentialAddress || data.residentialAddress,
          address: updatedEmployee?.address || data.address,
          street: updatedEmployee?.street || data.street,
          barangay: updatedEmployee?.barangay || data.barangay,
          city: updatedEmployee?.city || data.city,
          province: updatedEmployee?.province || data.province,
          registrationLocation: updatedEmployee?.registrationLocation || data.registrationLocation,
          registrationAddress: updatedEmployee?.registrationAddress || data.registrationAddress,
          submittedDocuments: updatedEmployee?.submittedDocuments,
          documentsPassed: updatedEmployee?.documentsPassed,
          documentsStatus: updatedEmployee?.documentsStatus,
        });

        if (
          data.submittedDocuments !== undefined ||
          data.documentsPassed !== undefined ||
          data.documentsStatus !== undefined ||
          updatedEmployee?.submittedDocuments !== undefined
        ) {
          supabaseService.saveDocumentPassStatus(id, {
            allPassed: updatedEmployee?.documentsPassed ?? data.documentsPassed,
            documentsStatus: (updatedEmployee?.documentsStatus ?? data.documentsStatus) as any,
            submittedDocuments: updatedEmployee?.submittedDocuments ?? data.submittedDocuments,
          }).catch((err) => console.warn('AppContext saveDocumentPassStatus notice:', err));
        }
      } catch (dbErr) {
        console.error('Error saving employee update to Supabase:', dbErr);
        dbSuccess = false;
      }
    }

    // If location is cleared, remove personal geofence zone
    if ('registrationLocation' in data && !data.registrationLocation) {
      setGeofenceZones((prev) => {
        const filtered = prev.filter((z) => z.id !== `personal-${id}` && z.id !== id);
        saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, filtered);
        return filtered;
      });
      if (useSupabase) {
        supabaseService.deleteGeofenceZone(`personal-${id}`);
      }
    }

    // Ensure no personal geofence zones are created for trainees
    setGeofenceZones((prev) => {
      const filtered = prev.filter((z) => z.id !== `personal-${id}`);
      if (filtered.length !== prev.length) {
        saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, filtered);
        if (useSupabase) {
          supabaseService.deleteGeofenceZone(`personal-${id}`).catch(() => {});
        }
      }
      return filtered;
    });

    // AUTO-SYNC TRAINEE GEOFENCE ZONE WITH HTE WORKPLACE
    if (updatedEmployee && (data.companyName || data.hteId || data.companyAddress || data.registrationLocation || (data as any).geofenceOverride)) {
      const isStudentRole = isTraineeRole(updatedEmployee);

      if (isStudentRole && updatedEmployee.companyName && !isInvalidHteCompany(updatedEmployee.companyName)) {
        const override = getTraineeGeofenceOverride(updatedEmployee);
        const hteLoc = resolveHteLocation(updatedEmployee, hostSupervisors, employees, geofenceZones);

        if (override || hteLoc) {
          const effectiveLoc = override || hteLoc!;
          const customRadius =
            override?.radius ||
            (data.registrationLocation as any)?.radius ||
            (data as any)?.registrationRadius ||
            (updatedEmployee.registrationLocation as any)?.radius ||
            (updatedEmployee as any)?.registrationRadius ||
            effectiveLoc.radius;
          const targetRadius = Math.max(20, Number(customRadius));

          const targetLat = override?.lat ?? (data.registrationLocation as any)?.lat ?? updatedEmployee.registrationLocation?.lat ?? effectiveLoc.lat;
          const targetLng = override?.lng ?? (data.registrationLocation as any)?.lng ?? updatedEmployee.registrationLocation?.lng ?? effectiveLoc.lng;
          const targetAddress = override?.address || (data as any)?.registrationAddress || (data.registrationLocation as any)?.address || updatedEmployee.registrationAddress || effectiveLoc.address;
          const compName = override ? (updatedEmployee.companyName || 'Assigned Workplace') : (hteLoc?.companyName || updatedEmployee.companyName);

          const stationZoneId = `station-${id}`;
          const stationZone: GeofenceZone = {
            id: stationZoneId,
            name: `${updatedEmployee.name} - Trainee Geofence (${compName})`,
            address: targetAddress,
            lat: Number(targetLat),
            lng: Number(targetLng),
            radius: targetRadius,
            active: true,
            userType: 'trainee',
            academicYear: updatedEmployee.academicYear || settings?.activeAcademicYear,
            employeeId: id,
          };

          setGeofenceZones((prev) => {
            const exists = prev.some((z) => z.id === stationZoneId || (z as any).employeeId === id || (z as any).employee_id === id);
            const updated = exists
              ? prev.map((z) => (z.id === stationZoneId || (z as any).employeeId === id || (z as any).employee_id === id ? { ...z, ...stationZone } : z))
              : [...prev, stationZone];
            saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, updated);
            return updated;
          });

          if (useSupabase) {
            supabaseService
              .createGeofenceZone({
                ...stationZone,
                employeeId: id,
              })
              .catch((err) => {
                console.warn('[AppContext] Auto-sync trainee geofence zone notice:', err);
              });
          }
        }
      }
    }
    return dbSuccess;
  };

  const batchUpdateEmployees = async (ids: string[], data: Partial<Employee>): Promise<boolean> => {
    if (!ids || ids.length === 0) return true;
    const idSet = new Set(ids);
    if (isInstructorSession(currentUserRef.current?.role) && ids.some(id => {
      const target = employees.find(e => e.id === id || e.employeeId === id);
      return !target || isTraineeRole(target);
    })) return false;

    // Auto-resolve HTE coordinates if HTE company or ID was specified
    if (data.companyName || data.hteId || data.companyAddress) {
      const sampleTrainee = employees.find((e) => idSet.has(e.id) || (e.employeeId && idSet.has(e.employeeId)));
      const candidateHte = {
        ...sampleTrainee,
        ...data,
      };
      if (candidateHte.companyName && !isInvalidHteCompany(candidateHte.companyName)) {
        const hteLoc = resolveHteLocation(candidateHte, hostSupervisors, employees, geofenceZones);
        if (hteLoc) {
          data.companyName = hteLoc.companyName || data.companyName;
          data.companyAddress = hteLoc.address;
          if (!data.supervisorName && (hteLoc as any).supervisorName) {
            data.supervisorName = (hteLoc as any).supervisorName;
          }
          if (!data.hteId && (hteLoc as any).id) {
            data.hteId = (hteLoc as any).id;
          }
          data.registrationLocation = {
            lat: Number(hteLoc.lat),
            lng: Number(hteLoc.lng),
            radius: hteLoc.radius,
            address: hteLoc.address,
          };
          data.registrationAddress = hteLoc.address;
          data.registrationRadius = hteLoc.radius;
        }
      }
    }

    let updatedTrainees: Employee[] = [];
    setEmployees((prev) => {
      const updatedList = prev.map((e) => {
        if (idSet.has(e.id) || idSet.has(e.employeeId)) {
          const next: any = {
            ...e,
            ...data,
            ...(data.companyName !== undefined ? { companyName: data.companyName } : {}),
            ...(data.hteId !== undefined ? { hteId: data.hteId } : {}),
            ...(data.supervisorName !== undefined ? { supervisorName: data.supervisorName } : {}),
            ...(data.companyAddress !== undefined ? { companyAddress: data.companyAddress } : {}),
            ...(data.registrationLocation !== undefined ? { registrationLocation: data.registrationLocation } : {}),
            ...(data.registrationAddress !== undefined ? { registrationAddress: data.registrationAddress } : {}),
            ...(data.registrationRadius !== undefined ? { registrationRadius: data.registrationRadius } : {}),
            ...(data.active !== undefined ? { active: data.active } : {}),
            ...(data.approvalStatus !== undefined ? { approvalStatus: data.approvalStatus } : {}),
            ...(data.applicationStatus !== undefined ? { applicationStatus: data.applicationStatus } : {}),
          };
          updatedTrainees.push(next);
          return next as Employee;
        }
        return e;
      });
      saveToStorage(STORAGE_KEYS.EMPLOYEES, updatedList);
      return updatedList;
    });

    recordOptimisticEmployeeMutation(
      [
        ...ids,
        ...updatedTrainees.flatMap((t) => [t.id, t.employeeId, t.email?.toLowerCase()]),
      ],
      data,
      30000
    );

    // Auto-sync geofences for all updated trainees if workplace is provided
    if (data.companyName || data.hteId || data.registrationLocation) {
      const newZones: GeofenceZone[] = [];
      for (const trainee of updatedTrainees) {
        if (trainee.companyName && !isInvalidHteCompany(trainee.companyName)) {
          const hteLoc = resolveHteLocation(trainee, hostSupervisors, employees, geofenceZones);
          if (hteLoc) {
            const customRadius =
              (data.registrationLocation as any)?.radius ||
              (data as any)?.registrationRadius ||
              trainee.registrationLocation?.radius ||
              trainee.registrationRadius ||
              hteLoc.radius;
            const targetRadius = customRadius ? Math.max(20, Number(customRadius)) : hteLoc.radius;
            const targetLat = (data.registrationLocation as any)?.lat ?? trainee.registrationLocation?.lat ?? hteLoc.lat;
            const targetLng = (data.registrationLocation as any)?.lng ?? trainee.registrationLocation?.lng ?? hteLoc.lng;
            const targetAddress = (data as any)?.registrationAddress || trainee.registrationAddress || hteLoc.address;

            const stationZoneId = `station-${trainee.id}`;
            const zonePayload: GeofenceZone = {
              id: stationZoneId,
              name: `${trainee.name} - Trainee Geofence (${hteLoc.companyName})`,
              address: targetAddress,
              lat: Number(targetLat),
              lng: Number(targetLng),
              radius: targetRadius,
              active: true,
              userType: 'trainee',
              academicYear: trainee.academicYear || settings?.activeAcademicYear,
              employeeId: trainee.id,
            };
            newZones.push(zonePayload);

            if (useSupabase) {
              supabaseService.createGeofenceZone(zonePayload).catch(() => {});
            }
          }
        }
      }

      if (newZones.length > 0) {
        setGeofenceZones((prev) => {
          const zoneIdMap = new Set(newZones.map((z) => z.id));
          const empIdMap = new Set(newZones.map((z) => z.employeeId));
          const remaining = prev.filter((z) => !zoneIdMap.has(z.id) && !empIdMap.has((z as any).employeeId));
          const combined = [...remaining, ...newZones];
          saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, combined);
          return combined;
        });
      }
    }

    if (useSupabase) {
      return await supabaseService.batchUpdateEmployees(ids, data);
    }
    return true;
  };

  const updateHostSupervisor = (id: string, data: Partial<HostSupervisor>) => {
    const updatedHosts = hostSupervisors.map((h) => (h.id === id || h.employeeId === id ? { ...h, ...data } : h));
    setHostSupervisors(updatedHosts);
    saveToStorage(STORAGE_KEYS.HOST_SUPERVISORS, updatedHosts);

    const updatedHost = updatedHosts.find((h) => h.id === id || h.employeeId === id);
    if (
      updatedHost &&
      currentUser &&
      (currentUser.employeeId === id ||
        currentUser.id === id ||
        (currentUser.email && updatedHost.email && currentUser.email.toLowerCase() === updatedHost.email.toLowerCase()))
    ) {
      setCurrentUser((prev) => {
        if (!prev) return prev;
        const nextUser = {
          ...prev,
          name: updatedHost.name || prev.name,
          email: updatedHost.email || prev.email,
          photo: updatedHost.photo || prev.photo,
          companyName: updatedHost.companyName || prev.companyName,
          companyAddress: updatedHost.companyAddress || (prev as any).companyAddress,
          registrationLocation: (updatedHost as any).registrationLocation || (prev as any).registrationLocation,
        };
        saveToStorage(STORAGE_KEYS.CURRENT_USER, nextUser);
        try {
          localStorage.setItem('ojt_user', JSON.stringify(nextUser));
        } catch {}
        if (nextUser.companyName) {
          localStorage.setItem('ojt_hte_company', nextUser.companyName);
        }
        return nextUser;
      });
    }

    if (data.companyName) {
      localStorage.setItem('ojt_hte_company', data.companyName);
      setEmployees((prev) =>
        prev.map((e) => {
          if (e.id === id || e.employeeId === id || e.hteId === id) {
            return {
              ...e,
              companyName: data.companyName!,
              ...(data.name ? { supervisorName: data.name } : {}),
            };
          }
          return e;
        })
      );
    }

    // If registrationLocation is provided, also sync geofenceZones state directly
    const regLoc = (data as any).registrationLocation;
    if (regLoc && regLoc.lat && regLoc.lng && updatedHost) {
      const zoneId = `station-${id}`;
      const targetName = `${updatedHost.name} - ${updatedHost.companyName || 'HTE Workplace'}`;
      const targetAddress = updatedHost.companyAddress || (updatedHost as any).registrationAddress || `${updatedHost.companyName} Workplace Premises`;
      const targetRadius = Math.max(20, Number(regLoc.radius || (data as any).registrationRadius || 40));

      setGeofenceZones((prev) => {
        const cleanRawId = id.replace(/^(station|personal|trainee|inst|hte)-/, '');
        const exists = prev.some(
          (z) => z.id === id || z.id === zoneId || z.employeeId === id || z.employeeId === cleanRawId ||
                 (z.name && updatedHost.companyName && z.name.toLowerCase().includes(updatedHost.companyName.toLowerCase()))
        );

        let updated: GeofenceZone[];
        if (exists) {
          updated = prev.map((z) => {
            if (
              z.id === id || z.id === zoneId || z.employeeId === id || z.employeeId === cleanRawId ||
              (z.name && updatedHost.companyName && z.name.toLowerCase().includes(updatedHost.companyName.toLowerCase()))
            ) {
              return {
                ...z,
                lat: Number(regLoc.lat),
                lng: Number(regLoc.lng),
                radius: targetRadius,
                address: targetAddress,
                name: targetName,
                employeeId: id,
                employee_id: id,
              };
            }
            return z;
          });
        } else {
          updated = [
            ...prev,
            {
              id: zoneId,
              name: targetName,
              address: targetAddress,
              lat: Number(regLoc.lat),
              lng: Number(regLoc.lng),
              radius: targetRadius,
              active: true,
              academicYear: updatedHost.academicYear || settings?.activeAcademicYear,
              employeeId: id,
              employee_id: id,
            },
          ];
        }
        saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, updated);
        return updated;
      });
    }

    if (useSupabase) {
      supabaseService.updateHostSupervisor(id, data).catch((err) => {
        console.warn('[AppContext] updateHostSupervisor notice:', err);
      });
    }
  };

  const deleteEmployee = (id: string) => {
    const targetEmp = employees.find((e) => e.id === id || e.employeeId === id);
    if (isInstructorSession(currentUserRef.current?.role) && (!targetEmp || isTraineeRole(targetEmp))) return;
    const targetHost = hostSupervisors.find((h) => h.id === id || h.employeeId === id);
    const targetEmail = targetEmp?.email || targetHost?.email;

    // Remove from in-memory state and localStorage (always persist so deleted accounts never resurrect from localStorage!)
    const updatedEmployees = employees.filter((e) => e.id !== id && e.employeeId !== id);
    const updatedHosts = hostSupervisors.filter((h) => h.id !== id && h.employeeId !== id);
    setEmployees(updatedEmployees);
    setHostSupervisors(updatedHosts);
    saveToStorage(STORAGE_KEYS.EMPLOYEES, updatedEmployees);
    saveToStorage(STORAGE_KEYS.HOST_SUPERVISORS, updatedHosts);

    // Erase credentials from storage
    if (targetEmail) {
      const normEmail = normalizeEmail(targetEmail);
      setPasswords((prev) => {
        const next = { ...prev };
        delete next[normEmail];
        delete next[targetEmail.toLowerCase()];
        if (!useSupabase) {
          saveToStorage(STORAGE_KEYS.PASSWORDS, next);
        }
        return next;
      });
    }

    // Force logout if deleted account is currently logged in
    if (
      currentUser &&
      (currentUser.id === id ||
        currentUser.employeeId === id ||
        (targetEmail && normalizeEmail(currentUser.email || '') === normalizeEmail(targetEmail)))
    ) {
      clearAuthStorage();
      setCurrentUser(null);
      if (useSupabase) {
        supabase.auth.signOut().catch(() => {});
      }
    }

    // Delete permanently from Supabase database + Supabase Auth + Storage index
    if (useSupabase) {
      supabaseService.deleteEmployee(id, targetEmail);
      supabaseService.deleteHostSupervisor(id);
    }
  };

  const formatTimeForDttr12h = (raw?: string): string => {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/\b(AM|PM)\b/i.test(trimmed)) return trimmed.toUpperCase();
    const parts = trimmed.split(':').map((p) => parseInt(p, 10));
    if (parts.length < 2 || isNaN(parts[0]) || isNaN(parts[1])) return trimmed;
    const h = parts[0];
    const m = parts[1];
    const ampm = h >= 12 ? 'PM' : 'AM';
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${hh}:${String(m).padStart(2, '0')} ${ampm}`;
  };

  const syncTimeRecordToMonthlyDttr = (rec: TimeRecord) => {
    if (!rec || !rec.employeeId || !rec.date) return;
    const cleanDate = String(rec.date).split('T')[0].split(' ')[0].trim();
    const dateParts = cleanDate.split('-').map((p) => parseInt(p, 10));
    if (dateParts.length !== 3 || dateParts.some((n) => isNaN(n))) return;
    const [yearNum, monthNum, dayNum] = dateParts;

    const safeTimeOut = rec.timeOut && rec.timeOut !== rec.timeIn ? rec.timeOut : undefined;
    const inH = rec.timeIn ? parseInt(rec.timeIn, 10) : NaN;
    const outH = safeTimeOut ? parseInt(safeTimeOut, 10) : NaN;
    const isInPm = Boolean(rec.timeIn && (/pm/i.test(rec.timeIn) || (inH >= 12 && !/am/i.test(rec.timeIn))));
    const isOutAfternoon = Boolean(safeTimeOut && ((/pm/i.test(safeTimeOut) && outH !== 12) || (!/am/i.test(safeTimeOut) && outH >= 13)));

    let rawAmIn = rec.amArrival || (!rec.pmArrival && rec.timeIn && !isInPm ? rec.timeIn : undefined);
    let rawAmOut = rec.amDeparture || (!rec.pmArrival && safeTimeOut && !isOutAfternoon && rawAmIn && safeTimeOut !== rec.pmDeparture ? safeTimeOut : undefined);
    let rawPmIn = rec.pmArrival || (!rawAmIn && rec.timeIn && isInPm ? rec.timeIn : undefined);
    let rawPmOut = rec.pmDeparture || (safeTimeOut && safeTimeOut !== rawAmOut && (isOutAfternoon || Boolean(rawPmIn)) ? safeTimeOut : undefined);

    const amInCheck = rawAmIn ? parseInt(rawAmIn, 10) : NaN;
    const pmOutCheck = rawPmOut ? parseInt(rawPmOut, 10) : NaN;
    if (
      rawAmIn &&
      rawPmOut &&
      !rawAmOut && !rawPmIn &&
      !isNaN(amInCheck) &&
      !isNaN(pmOutCheck) &&
      amInCheck < 12 &&
      pmOutCheck >= 13
    ) {
      if (!rawAmOut) rawAmOut = '12:00:00';
      if (!rawPmIn) rawPmIn = '13:00:00';
    }

    const dttrAmIn = formatTimeForDttr12h(rawAmIn);
    const dttrAmOut = formatTimeForDttr12h(rawAmOut);
    const dttrPmIn = formatTimeForDttr12h(rawPmIn);
    const dttrPmOut = formatTimeForDttr12h(rawPmOut);
    const cleanTasks = (rec.notes || '').replace(/\s*\[slots:.*?\]/g, '').trim();

    if (!dttrAmIn && !dttrAmOut && !dttrPmIn && !dttrPmOut && !cleanTasks && !(rec.totalHours && rec.totalHours > 0)) {
      supabaseService.saveDttrStoreToStorage({ timeRecords: [rec] }).catch(() => {});
      return;
    }

    const targetEmpRaw = String(rec.employeeId).trim();
    const matchedEmp = employees.find(
      (e) =>
        e.id.toLowerCase() === targetEmpRaw.toLowerCase() ||
        (e.employeeId && e.employeeId.toLowerCase() === targetEmpRaw.toLowerCase()) ||
        (e.email && normalizeEmail(e.email) === normalizeEmail(targetEmpRaw))
    );
    const canonicalEmpId = matchedEmp?.id || targetEmpRaw;
    const validIds = new Set<string>([targetEmpRaw.toLowerCase(), canonicalEmpId.toLowerCase()]);
    if (matchedEmp?.employeeId) validIds.add(matchedEmp.employeeId.toLowerCase());

    const prev = monthlyDttrsRef.current;
    const existingIdx = prev.findIndex(
      (r) =>
        validIds.has(String(r.employeeId || '').toLowerCase()) &&
        Number(r.year) === yearNum &&
        Number(r.month) === monthNum
    );
    const prevDttr = existingIdx >= 0 ? prev[existingIdx] : null;
    const prevCustom = prevDttr?.customEntries || {};
    const prevDay = prevCustom[dayNum];

    const pickPermanentSlot = (incoming: string, prevVal?: string, bridgeVal?: string) => {
      if (prevVal && prevVal !== bridgeVal && (!incoming || incoming === bridgeVal)) return prevVal;
      return incoming || prevVal || '';
    };

    const mergedDayAmIn = pickPermanentSlot(dttrAmIn, prevDay?.amArrival);
    const mergedDayAmOut = pickPermanentSlot(dttrAmOut, prevDay?.amDeparture, '12:00 PM');
    const mergedDayPmIn = pickPermanentSlot(dttrPmIn, prevDay?.pmArrival, '1:00 PM');
    const mergedDayPmOut = pickPermanentSlot(dttrPmOut, prevDay?.pmDeparture);
    const computedHrs = calculate4SlotHours(
      rawAmIn || mergedDayAmIn || undefined,
      rawAmOut || mergedDayAmOut || undefined,
      rawPmIn || mergedDayPmIn || undefined,
      rawPmOut || mergedDayPmOut || undefined,
      rec.timeIn,
      safeTimeOut,
      settings.workStartTime,
      settings.workEndTime
    );
    const hasDayPunch = Boolean(rawAmIn || rawAmOut || rawPmIn || rawPmOut ||
      mergedDayAmIn || mergedDayAmOut || mergedDayPmIn || mergedDayPmOut || rec.timeIn || safeTimeOut);
    const mergedHours = Math.min(
      MAX_DAILY_OJT_HOURS,
      hasDayPunch
        ? computedHrs
        : Math.max(
            rec.totalHours && rec.totalHours > 0 && rec.totalHours <= 16 ? Math.min(MAX_DAILY_OJT_HOURS, rec.totalHours) : 0,
            prevDay?.hours && prevDay.hours > 0 ? Math.min(MAX_DAILY_OJT_HOURS, prevDay.hours) : 0
          )
    );
    const mergedTasks = cleanTasks || prevDay?.tasks || '';

    const nextDayEntry: MonthlyDttrDayEntry = {
      day: dayNum,
      amArrival: mergedDayAmIn,
      amDeparture: mergedDayAmOut,
      pmArrival: mergedDayPmIn,
      pmDeparture: mergedDayPmOut,
      hours: mergedHours,
      tasks: mergedTasks,
    };

    const updatedDttr: MonthlyDttrRecord = {
      ...(prevDttr || {}),
      id: prevDttr?.id || `${canonicalEmpId}_${yearNum}_${monthNum}`,
      employeeId: canonicalEmpId,
      year: yearNum,
      month: monthNum,
      customEntries: {
        ...prevCustom,
        [dayNum]: nextDayEntry,
      },
      hteSignatureStatus: prevDttr?.hteSignatureStatus || 'pending',
      updatedAt: new Date().toISOString(),
    };

    const nextList: MonthlyDttrRecord[] =
      existingIdx >= 0
        ? prev.map((item, idx) => (idx === existingIdx ? updatedDttr : item))
        : [...prev, updatedDttr];

    monthlyDttrsRef.current = nextList;
    setMonthlyDttrs(nextList);
    saveToStorage(STORAGE_KEYS.MONTHLY_DTTR, nextList);
    try {
      window.dispatchEvent(
        new CustomEvent('ojt_live_dttr_updated', {
          detail: {
            timeRecords: [{ ...rec, totalHours: mergedHours }],
            monthlyDttrs: [updatedDttr],
          },
        })
      );
    } catch {}
    supabaseService
      .saveDttrStoreToStorage({
        timeRecords: [{ ...rec, totalHours: mergedHours }],
        monthlyDttrs: [updatedDttr],
      })
      .catch(() => {});
  };

  const addTimeRecord = (record: Omit<TimeRecord, 'id'>): TimeRecord => {
    const recordWithAY = { ...record, academicYear: record.academicYear || settings.activeAcademicYear };
    const cleanRecordDate = (recordWithAY.date || getDTRSessionDate(new Date())).split('T')[0].split(' ')[0].trim();
    recordWithAY.date = cleanRecordDate;
    
    // Check if an existing record for this employee and date already exists to preserve permanent timestamps
    const empIdentifier = (recordWithAY.employeeId || '').trim();
    const emp = employees.find(
      (e) =>
        e.id === empIdentifier ||
        e.employeeId === empIdentifier ||
        (e.email && empIdentifier && normalizeEmail(e.email) === normalizeEmail(empIdentifier))
    );
    const validIds = new Set<string>();
    if (empIdentifier) {
      validIds.add(empIdentifier);
      validIds.add(empIdentifier.toLowerCase());
    }
    if (emp) {
      if (emp.id) { validIds.add(emp.id); validIds.add(emp.id.toLowerCase()); }
      if (emp.employeeId) { validIds.add(emp.employeeId); validIds.add(emp.employeeId.toLowerCase()); }
      if (emp.email) validIds.add(emp.email.toLowerCase());
    }
    const isTargetingCurrentUser = !!(currentUser && (
      (currentUser.id && (empIdentifier === currentUser.id || empIdentifier.toLowerCase() === currentUser.id.toLowerCase())) ||
      (currentUser.employeeId && (empIdentifier === currentUser.employeeId || empIdentifier.toLowerCase() === currentUser.employeeId.toLowerCase())) ||
      (currentUser.email && empIdentifier && currentUser.email.toLowerCase() === empIdentifier.toLowerCase())
    ));
    if (isTargetingCurrentUser && currentUser) {
      if (currentUser.id) { validIds.add(currentUser.id); validIds.add(currentUser.id.toLowerCase()); }
      if (currentUser.employeeId) { validIds.add(currentUser.employeeId); validIds.add(currentUser.employeeId.toLowerCase()); }
      if (currentUser.email) validIds.add(currentUser.email.toLowerCase());
    }

    // Ensure record has canonical UUID if known
    if (emp?.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(emp.id)) {
      recordWithAY.employeeId = emp.id;
    }

    const existing = timeRecordsRef.current.find(
      (r) => {
        const rDate = (r.date || '').split('T')[0].split(' ')[0].trim();
        if (rDate !== cleanRecordDate) return false;
        const rEmpId = (r.employeeId || '').trim();
        return validIds.has(rEmpId) || validIds.has(rEmpId.toLowerCase());
      }
    );

    // Guard: Prevent Instructor / Admin from overriding trainee records
    const isInstructor = !!(currentUser && (currentUser.role === 'admin' || (currentUser.position && currentUser.position.toLowerCase().includes('instructor'))));
    if (isInstructor && !isTargetingCurrentUser && existing) {
      console.warn('[AppContext] Prevented override of existing trainee time record from Instructor account:', existing.id);
      return existing;
    }

    if (existing) {
      const existingSafeOut = existing.timeOut && existing.timeOut !== existing.timeIn ? existing.timeOut : undefined;
      const incomingSafeOut = recordWithAY.timeOut && recordWithAY.timeOut !== (existing.timeIn || recordWithAY.timeIn) ? recordWithAY.timeOut : undefined;
      // If an existing record exists, keep permanent timeIn and lock face-verified slots across AM/PM shifts
      const updated: TimeRecord = {
        ...existing,
        ...recordWithAY,
        timeIn: existing.timeIn || recordWithAY.timeIn,
        timeOut: incomingSafeOut || existingSafeOut,
        amArrival: (existing.amArrivalFaceVerified && existing.amArrival) ? existing.amArrival : (recordWithAY.amArrival || existing.amArrival),
        amDeparture: (existing.amDepartureFaceVerified && existing.amDeparture) ? existing.amDeparture : (recordWithAY.amDeparture || existing.amDeparture),
        pmArrival: (existing.pmArrivalFaceVerified && existing.pmArrival) ? existing.pmArrival : (recordWithAY.pmArrival || existing.pmArrival),
        pmDeparture: (existing.pmDepartureFaceVerified && existing.pmDeparture) ? existing.pmDeparture : (recordWithAY.pmDeparture || existing.pmDeparture),
        amArrivalFaceVerified: Boolean(existing.amArrivalFaceVerified || recordWithAY.amArrivalFaceVerified),
        amDepartureFaceVerified: Boolean(existing.amDepartureFaceVerified || recordWithAY.amDepartureFaceVerified),
        pmArrivalFaceVerified: Boolean(existing.pmArrivalFaceVerified || recordWithAY.pmArrivalFaceVerified),
        pmDepartureFaceVerified: Boolean(existing.pmDepartureFaceVerified || recordWithAY.pmDepartureFaceVerified),
        amArrivalGeofenced: Boolean(existing.amArrivalGeofenced || recordWithAY.amArrivalGeofenced),
        amDepartureGeofenced: Boolean(existing.amDepartureGeofenced || recordWithAY.amDepartureGeofenced),
        pmArrivalGeofenced: Boolean(existing.pmArrivalGeofenced || recordWithAY.pmArrivalGeofenced),
        pmDepartureGeofenced: Boolean(existing.pmDepartureGeofenced || recordWithAY.pmDepartureGeofenced),
        timeInFaceVerified: Boolean(existing.timeInFaceVerified || recordWithAY.timeInFaceVerified),
        timeInGeofenced: Boolean(existing.timeInGeofenced || recordWithAY.timeInGeofenced),
        timeOutFaceVerified: Boolean(existing.timeOutFaceVerified || recordWithAY.timeOutFaceVerified),
        timeOutGeofenced: Boolean(existing.timeOutGeofenced || recordWithAY.timeOutGeofenced),
        timeInPhoto: existing.timeInPhoto || recordWithAY.timeInPhoto,
        timeOutPhoto: recordWithAY.timeOutPhoto || existing.timeOutPhoto,
        totalHours: Math.min(MAX_DAILY_OJT_HOURS, Math.max(recordWithAY.totalHours || 0, existing.totalHours || 0)),
        notes: recordWithAY.notes !== undefined ? recordWithAY.notes : existing.notes,
        academicYear: existing.academicYear || recordWithAY.academicYear,
      };
      updateTimeRecord(existing.id, updated);
      return updated;
    }

    const newRecord: TimeRecord = { ...recordWithAY, id: `rec-${Date.now()}` };

    // Synchronously place newRecord into ref, local state, and storage so UI and subsequent calls have it immediately
    const nextImmediate = [newRecord, ...timeRecordsRef.current.filter((r) => r.id !== newRecord.id)];
    timeRecordsRef.current = nextImmediate;
    setTimeRecords(nextImmediate);
    saveToStorage(STORAGE_KEYS.TIME_RECORDS, nextImmediate);
    syncTimeRecordToMonthlyDttr(newRecord);

    if (useSupabase) {
      supabaseService
        .createTimeRecord(recordWithAY)
        .then((created) => {
          if (created) {
            const curList = timeRecordsRef.current;
            const latestLocal = curList.find((r) => r.id === newRecord.id || r.id === created.id) || newRecord;
            const mergedCreated: TimeRecord = {
              ...latestLocal,
              ...created,
              timeIn: latestLocal.timeIn || created.timeIn,
              timeOut:
                (latestLocal.timeOut && latestLocal.timeOut !== latestLocal.timeIn ? latestLocal.timeOut : undefined) ||
                (created.timeOut && created.timeOut !== created.timeIn ? created.timeOut : undefined),
              amArrival: latestLocal.amArrival || created.amArrival,
              amDeparture: latestLocal.amDeparture || created.amDeparture,
              pmArrival: latestLocal.pmArrival || created.pmArrival,
              pmDeparture: latestLocal.pmDeparture || created.pmDeparture,
              totalHours: Math.min(MAX_DAILY_OJT_HOURS, Math.max(latestLocal.totalHours || 0, created.totalHours || 0)),
              amArrivalFaceVerified: Boolean(latestLocal.amArrivalFaceVerified || created.amArrivalFaceVerified),
              amDepartureFaceVerified: Boolean(latestLocal.amDepartureFaceVerified || created.amDepartureFaceVerified),
              pmArrivalFaceVerified: Boolean(latestLocal.pmArrivalFaceVerified || created.pmArrivalFaceVerified),
              pmDepartureFaceVerified: Boolean(latestLocal.pmDepartureFaceVerified || created.pmDepartureFaceVerified),
              amArrivalGeofenced: Boolean(latestLocal.amArrivalGeofenced || created.amArrivalGeofenced),
              amDepartureGeofenced: Boolean(latestLocal.amDepartureGeofenced || created.amDepartureGeofenced),
              pmArrivalGeofenced: Boolean(latestLocal.pmArrivalGeofenced || created.pmArrivalGeofenced),
              pmDepartureGeofenced: Boolean(latestLocal.pmDepartureGeofenced || created.pmDepartureGeofenced),
            };
            const updated = [mergedCreated, ...curList.filter((r) => r.id !== newRecord.id && r.id !== created.id)];
            timeRecordsRef.current = updated;
            setTimeRecords(updated);
            saveToStorage(STORAGE_KEYS.TIME_RECORDS, updated);
            syncTimeRecordToMonthlyDttr(mergedCreated);
          }
        })
        .catch((err) => {
          console.warn('[AppContext] Supabase createTimeRecord notice:', err);
        });
    }

    return newRecord;
  };

  const updateTimeRecord = (id: string, data: Partial<TimeRecord>) => {
    const cleanInputDate = data.date ? String(data.date).split('T')[0].split(' ')[0].trim() : '';
    const rawLookupEmp = String(data.employeeId || '').trim();
    const lookupEmpObj = rawLookupEmp
      ? employees.find(
          (e) =>
            e.id === rawLookupEmp ||
            e.employeeId === rawLookupEmp ||
            (e.email && normalizeEmail(e.email) === normalizeEmail(rawLookupEmp))
        )
      : undefined;
    const lookupValidIds = new Set<string>();
    if (rawLookupEmp) {
      lookupValidIds.add(rawLookupEmp);
      lookupValidIds.add(rawLookupEmp.toLowerCase());
    }
    if (lookupEmpObj) {
      if (lookupEmpObj.id) { lookupValidIds.add(lookupEmpObj.id); lookupValidIds.add(lookupEmpObj.id.toLowerCase()); }
      if (lookupEmpObj.employeeId) { lookupValidIds.add(lookupEmpObj.employeeId); lookupValidIds.add(lookupEmpObj.employeeId.toLowerCase()); }
    }

    // Look up existing record synchronously from timeRecordsRef (never misses rapid punches or rec-<ts> -> UUID transitions)
    const currentList = timeRecordsRef.current;
    const existing =
      currentList.find((r) => r.id === id) ||
      (cleanInputDate && lookupValidIds.size > 0
        ? currentList.find((r) => {
            const rDate = String(r.date || '').split('T')[0].split(' ')[0].trim();
            const rEmp = String(r.employeeId || '').trim().toLowerCase();
            return rDate === cleanInputDate && lookupValidIds.has(rEmp);
          })
        : undefined);

    // Safety guard: never move an existing day's record to another date (e.g. a stale tab punching
    // today's time into yesterday's record). Save it as that date's own record instead.
    if (existing && data.date) {
      const cleanExistingDate = String(existing.date || '').split('T')[0].split(' ')[0].trim();
      const cleanNewDate = String(data.date).split('T')[0].split(' ')[0].trim();
      if (cleanExistingDate && cleanNewDate && cleanExistingDate !== cleanNewDate) {
        console.warn('[AppContext] Prevented moving time record', id, 'from', cleanExistingDate, 'to', cleanNewDate);
        addTimeRecord({ ...(data as any), employeeId: data.employeeId || existing.employeeId, date: cleanNewDate });
        return;
      }
    }

    // Safety guard: If an Instructor is logged in, do not allow overriding biometric punch times or hours of a trainee
    const isInstructor = !!(currentUser && (currentUser.role === 'admin' || (currentUser.position && currentUser.position.toLowerCase().includes('instructor'))));
    if (isInstructor && existing) {
      const isTargetingSelf = (currentUser.id && (existing.employeeId === currentUser.id || existing.employeeId.toLowerCase() === currentUser.id.toLowerCase())) ||
        (currentUser.employeeId && (existing.employeeId === currentUser.employeeId || existing.employeeId.toLowerCase() === currentUser.employeeId.toLowerCase())) ||
        (currentUser.email && existing.employeeId && currentUser.email.toLowerCase() === existing.employeeId.toLowerCase());
      if (!isTargetingSelf) {
        const forbiddenKeys = ['amArrival', 'amDeparture', 'pmArrival', 'pmDeparture', 'timeIn', 'timeOut', 'totalHours', 'hours', 'date', 'employeeId'];
        const hasForbidden = forbiddenKeys.some((k) => k in data);
        if (hasForbidden) {
          console.warn('[AppContext] Trainee time record punch hours/times cannot be overridden in Instructor account:', id);
          const safeData: Partial<TimeRecord> = { ...data };
          forbiddenKeys.forEach((k) => delete (safeData as any)[k]);
          data = safeData;
        }
      }
    }

    const enrichedEmpId = data.employeeId || existing?.employeeId;
    const matchedCanonicalEmp = employees.find(
      (e) =>
        e.id === enrichedEmpId ||
        e.employeeId === enrichedEmpId ||
        (e.email && enrichedEmpId && normalizeEmail(e.email) === normalizeEmail(enrichedEmpId))
    );
    const finalEmpId = (matchedCanonicalEmp?.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(matchedCanonicalEmp.id))
      ? matchedCanonicalEmp.id
      : enrichedEmpId;

    const enrichedData: Partial<TimeRecord> = {
      ...(existing ? { employeeId: existing.employeeId, date: existing.date } : {}),
      ...data,
      ...(finalEmpId ? { employeeId: finalEmpId } : {}),
    };

    let modifiedRec: TimeRecord | null = null;
    const updatedList = timeRecordsRef.current.map((r) => {
      const rDate = String(r.date || '').split('T')[0].split(' ')[0].trim();
      const rEmp = String(r.employeeId || '').trim().toLowerCase();
      const matchesFallback =
        !modifiedRec &&
        !timeRecordsRef.current.some((x) => x.id === id) &&
        Boolean(cleanInputDate && rDate === cleanInputDate && lookupValidIds.has(rEmp));

      if (r.id === id || (existing && r.id === existing.id) || matchesFallback) {
        const prevSafeOut = r.timeOut && r.timeOut !== r.timeIn ? r.timeOut : undefined;
        const nextSafeOut =
          enrichedData.timeOut && enrichedData.timeOut !== (r.timeIn || enrichedData.timeIn)
            ? enrichedData.timeOut
            : undefined;
        const next: TimeRecord = {
          ...r,
          ...enrichedData,
          timeIn: r.timeIn || enrichedData.timeIn,
          timeOut: nextSafeOut || prevSafeOut,
          amArrival: (r.amArrivalFaceVerified && r.amArrival) ? r.amArrival : (enrichedData.amArrival || r.amArrival),
          amDeparture: (r.amDepartureFaceVerified && r.amDeparture) ? r.amDeparture : (enrichedData.amDeparture || r.amDeparture),
          pmArrival: (r.pmArrivalFaceVerified && r.pmArrival) ? r.pmArrival : (enrichedData.pmArrival || r.pmArrival),
          pmDeparture: (r.pmDepartureFaceVerified && r.pmDeparture) ? r.pmDeparture : (enrichedData.pmDeparture || r.pmDeparture),
          amArrivalFaceVerified: Boolean(r.amArrivalFaceVerified || enrichedData.amArrivalFaceVerified),
          amDepartureFaceVerified: Boolean(r.amDepartureFaceVerified || enrichedData.amDepartureFaceVerified),
          pmArrivalFaceVerified: Boolean(r.pmArrivalFaceVerified || enrichedData.pmArrivalFaceVerified),
          pmDepartureFaceVerified: Boolean(r.pmDepartureFaceVerified || enrichedData.pmDepartureFaceVerified),
          amArrivalGeofenced: Boolean(r.amArrivalGeofenced || enrichedData.amArrivalGeofenced),
          amDepartureGeofenced: Boolean(r.amDepartureGeofenced || enrichedData.amDepartureGeofenced),
          pmArrivalGeofenced: Boolean(r.pmArrivalGeofenced || enrichedData.pmArrivalGeofenced),
          pmDepartureGeofenced: Boolean(r.pmDepartureGeofenced || enrichedData.pmDepartureGeofenced),
          totalHours: Math.min(MAX_DAILY_OJT_HOURS, Math.max(enrichedData.totalHours || 0, r.totalHours || 0)),
        };
        if ('timeInPhoto' in data && !data.timeInPhoto) {
          delete (next as any).timeInPhoto;
        }
        if ('timeOutPhoto' in data && !data.timeOutPhoto) {
          delete (next as any).timeOutPhoto;
        }
        modifiedRec = next;
        return next;
      }
      return r;
    });

    // If the record wasn't in local state yet (e.g. punched right after page load), synthesize and prepend it
    if (!modifiedRec && finalEmpId && cleanInputDate) {
      modifiedRec = {
        id: id || `rec-${Date.now()}`,
        employeeId: finalEmpId,
        date: cleanInputDate,
        status: enrichedData.status || 'present',
        timeInGeofenced: Boolean(enrichedData.timeInGeofenced),
        timeOutGeofenced: Boolean(enrichedData.timeOutGeofenced),
        timeInFaceVerified: Boolean(enrichedData.timeInFaceVerified),
        timeOutFaceVerified: Boolean(enrichedData.timeOutFaceVerified),
        ...enrichedData,
      } as TimeRecord;
      updatedList.unshift(modifiedRec);
    }

    timeRecordsRef.current = updatedList;
    setTimeRecords(updatedList);
    saveToStorage(STORAGE_KEYS.TIME_RECORDS, updatedList);

    const effectiveSnapshot: TimeRecord | null = modifiedRec;
    if (effectiveSnapshot) {
      syncTimeRecordToMonthlyDttr(effectiveSnapshot);
    }

    if (useSupabase) {
      const targetId = effectiveSnapshot?.id || existing?.id || id;
      const cloudUpdatePayload: Partial<TimeRecord> = effectiveSnapshot
        ? {
            ...enrichedData,
            employeeId: effectiveSnapshot.employeeId,
            date: effectiveSnapshot.date,
            timeIn: effectiveSnapshot.timeIn,
            timeOut: effectiveSnapshot.timeOut,
            amArrival: effectiveSnapshot.amArrival,
            amDeparture: effectiveSnapshot.amDeparture,
            pmArrival: effectiveSnapshot.pmArrival,
            pmDeparture: effectiveSnapshot.pmDeparture,
            amArrivalFaceVerified: effectiveSnapshot.amArrivalFaceVerified,
            amDepartureFaceVerified: effectiveSnapshot.amDepartureFaceVerified,
            pmArrivalFaceVerified: effectiveSnapshot.pmArrivalFaceVerified,
            pmDepartureFaceVerified: effectiveSnapshot.pmDepartureFaceVerified,
            amArrivalGeofenced: effectiveSnapshot.amArrivalGeofenced,
            amDepartureGeofenced: effectiveSnapshot.amDepartureGeofenced,
            pmArrivalGeofenced: effectiveSnapshot.pmArrivalGeofenced,
            pmDepartureGeofenced: effectiveSnapshot.pmDepartureGeofenced,
            totalHours: effectiveSnapshot.totalHours,
            status: effectiveSnapshot.status,
          }
        : enrichedData;
      supabaseService.updateTimeRecord(targetId, cloudUpdatePayload).catch((err) => {
        console.error('[AppContext] Failed to update time record in Supabase:', err);
      });
    }
  };

  const approveTimeRecord = (id: string, approvedBy?: string) => {
    const previous = timeRecords.find((r) => r.id === id);
    const now = new Date().toISOString();
    const update: Partial<TimeRecord> = {
      employeeId: previous?.employeeId,
      date: previous?.date,
      approvalStatus: 'approved',
      approvedBy: approvedBy || 'Instructor',
      approvedAt: now,
      approvalNote: '',
    };
    setTimeRecords((prev) => {
      const updated = prev.map((r) => (r.id === id ? { ...r, ...update } : r));
      saveToStorage(STORAGE_KEYS.TIME_RECORDS, updated);
      return updated;
    });
    if (useSupabase) {
      supabaseService.updateTimeRecord(id, update).catch((err) => {
        console.warn('[AppContext] Supabase approve sync notice:', err);
      });
    }
  };

  const disapproveTimeRecord = (id: string, note?: string) => {
    const previous = timeRecords.find((r) => r.id === id);
    const now = new Date().toISOString();
    const update: Partial<TimeRecord> = {
      employeeId: previous?.employeeId,
      date: previous?.date,
      approvalStatus: 'disapproved',
      approvalNote: note || '',
      approvedAt: now,
    };
    setTimeRecords((prev) => {
      const updated = prev.map((r) => (r.id === id ? { ...r, ...update } : r));
      saveToStorage(STORAGE_KEYS.TIME_RECORDS, updated);
      return updated;
    });
    if (useSupabase) {
      supabaseService.updateTimeRecord(id, update).catch((err) => {
        console.warn('[AppContext] Supabase disapprove sync notice:', err);
      });
    }
  };


  const getTodayRecord = (empIdentifier: string): TimeRecord | null => {
    if (!empIdentifier) return null;
    const rawToday = getDTRSessionDate(new Date());
    const today = rawToday.split('T')[0].split(' ')[0].trim();
    // NOTE: only the local DTR session date is used. The UTC date (toISOString) is intentionally NOT
    // accepted because between 6:00–8:00 AM (UTC+8) it still points to yesterday, which previously
    // caused yesterday's record to be treated (and punched into) as today's.
    const todayIso = today;
    const cleanEmpId = (empIdentifier || '').trim();

    // Find associated employee to resolve all possible IDs (UUID, student ID, email, name)
    const emp = employees.find(
      (e) =>
        e.id === cleanEmpId ||
        e.employeeId === cleanEmpId ||
        (cleanEmpId && e.employeeId && cleanEmpId.replace(/[-\s]/g, '').toLowerCase() === e.employeeId.replace(/[-\s]/g, '').toLowerCase()) ||
        (e.email && cleanEmpId && normalizeEmail(e.email) === normalizeEmail(cleanEmpId)) ||
        (currentUser?.email && e.email && normalizeEmail(e.email) === normalizeEmail(currentUser.email)) ||
        (currentUser?.employeeId && e.employeeId && currentUser.employeeId.replace(/[-\s]/g, '').toLowerCase() === e.employeeId.replace(/[-\s]/g, '').toLowerCase()) ||
        (currentUser?.name && e.name && currentUser.name.trim().toLowerCase() === e.name.trim().toLowerCase())
    );

    const validIds = new Set<string>();
    if (cleanEmpId) {
      validIds.add(cleanEmpId);
      validIds.add(cleanEmpId.toLowerCase());
      validIds.add(cleanEmpId.replace(/[-\s]/g, '').toLowerCase());
    }
    if (emp) {
      if (emp.id) { validIds.add(emp.id); validIds.add(emp.id.toLowerCase()); }
      if (emp.employeeId) {
        validIds.add(emp.employeeId);
        validIds.add(emp.employeeId.toLowerCase());
        validIds.add(emp.employeeId.replace(/[-\s]/g, '').toLowerCase());
      }
      if (emp.email) validIds.add(emp.email.toLowerCase());
    }
    if (currentUser) {
      if (currentUser.id) { validIds.add(currentUser.id); validIds.add(currentUser.id.toLowerCase()); }
      if (currentUser.employeeId) {
        validIds.add(currentUser.employeeId);
        validIds.add(currentUser.employeeId.toLowerCase());
        validIds.add(currentUser.employeeId.replace(/[-\s]/g, '').toLowerCase());
      }
      if (currentUser.email) validIds.add(currentUser.email.toLowerCase());
    }

    const todayRecords = timeRecords.filter((r) => {
      const rDate = (r.date || '').split('T')[0].split(' ')[0].trim();
      if (rDate !== today && rDate !== todayIso) return false;
      const rEmpId = (r.employeeId || '').trim();
      const rEmpClean = rEmpId.replace(/[-\s]/g, '').toLowerCase();
      if (validIds.has(rEmpId) || validIds.has(rEmpId.toLowerCase()) || validIds.has(rEmpClean)) return true;
      return false;
    });

    // Merge all records of today into a unified record so morning & afternoon punches are unified
    let baseRecord: TimeRecord | null = null;
    if (todayRecords.length > 0) {
      baseRecord = {
        ...todayRecords.sort((a, b) => {
          const aComplete = a.timeIn && a.timeOut ? 2 : a.timeIn ? 1 : 0;
          const bComplete = b.timeIn && b.timeOut ? 2 : b.timeIn ? 1 : 0;
          if (bComplete !== aComplete) return bComplete - aComplete;
          return (b.id || '').localeCompare(a.id || '');
        })[0]
      };

      for (const r of todayRecords) {
        let slotNotes: any = {};
        if (r.notes && typeof r.notes === 'string') {
          const match = r.notes.match(/\[slots:(.*?)\]/);
          if (match) {
            try { slotNotes = JSON.parse(match[1]); } catch {}
          }
        }
        const effAmIn = r.amArrival || slotNotes.amArrival;
        const effAmOut = r.amDeparture || slotNotes.amDeparture;
        const effPmIn = r.pmArrival || slotNotes.pmArrival;
        const effPmOut = r.pmDeparture || slotNotes.pmDeparture;

        if (!baseRecord.amArrival && effAmIn) baseRecord.amArrival = effAmIn;
        if (!baseRecord.amDeparture && effAmOut) baseRecord.amDeparture = effAmOut;
        if (!baseRecord.pmArrival && effPmIn) baseRecord.pmArrival = effPmIn;
        if (!baseRecord.pmDeparture && effPmOut) baseRecord.pmDeparture = effPmOut;
        if (!baseRecord.timeIn && r.timeIn) baseRecord.timeIn = r.timeIn;
        if (!baseRecord.timeOut && r.timeOut) baseRecord.timeOut = r.timeOut;
        if (r.totalHours && r.totalHours > (baseRecord.totalHours || 0)) baseRecord.totalHours = r.totalHours;
        if (baseRecord.status === 'absent' && r.status && r.status !== 'absent') baseRecord.status = r.status;
        if (r.notes && (!baseRecord.notes || !baseRecord.notes.includes('[slots:'))) baseRecord.notes = r.notes;
        if (r.amArrivalFaceVerified || slotNotes.amArrivalFaceVerified) baseRecord.amArrivalFaceVerified = true;
        if (r.amDepartureFaceVerified || slotNotes.amDepartureFaceVerified) baseRecord.amDepartureFaceVerified = true;
        if (r.pmArrivalFaceVerified || slotNotes.pmArrivalFaceVerified) baseRecord.pmArrivalFaceVerified = true;
        if (r.pmDepartureFaceVerified || slotNotes.pmDepartureFaceVerified) baseRecord.pmDepartureFaceVerified = true;
        if (r.amArrivalGeofenced || slotNotes.amArrivalGeofenced) baseRecord.amArrivalGeofenced = true;
        if (r.amDepartureGeofenced || slotNotes.amDepartureGeofenced) baseRecord.amDepartureGeofenced = true;
        if (r.pmArrivalGeofenced || slotNotes.pmArrivalGeofenced) baseRecord.pmArrivalGeofenced = true;
        if (r.pmDepartureGeofenced || slotNotes.pmDepartureGeofenced) baseRecord.pmDepartureGeofenced = true;
      }
    }

    // Check localStorage fast punch cache for any immediate local punch
    if (typeof window !== 'undefined') {
      try {
        const idList = Array.from(validIds);
        const cacheKeys = [
          ...idList.map((id) => `ojt_today_punch_${id}_${today}`),
          ...idList.map((id) => `ojt_today_punch_${id}_${todayIso}`),
        ];

        for (const key of cacheKeys) {
          const cachedRaw = localStorage.getItem(key);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            // Keep today's session-scoped punch cache alive for the full current DTR day (up to 18 hours)
            // so a facial-recognition punch never disappears on reload during transient network delays.
            const savedAt = Number(cached?.savedAt || 0);
            if (!savedAt || Date.now() - savedAt > 18 * 60 * 60 * 1000) {
              try { localStorage.removeItem(key); } catch {}
              continue;
            }
            const cachedSafeOut = cached.timeOut && cached.timeOut !== cached.timeIn ? cached.timeOut : undefined;
            if (!baseRecord) {
              baseRecord = {
                id: `local-${cleanEmpId}-${today}`,
                employeeId: cleanEmpId,
                date: today,
                status: 'present',
                ...cached,
                timeOut: cachedSafeOut,
              };
            } else {
              if (!baseRecord.amArrival && cached.amArrival) baseRecord.amArrival = cached.amArrival;
              if (!baseRecord.amDeparture && cached.amDeparture) baseRecord.amDeparture = cached.amDeparture;
              if (!baseRecord.pmArrival && cached.pmArrival) baseRecord.pmArrival = cached.pmArrival;
              if (!baseRecord.pmDeparture && cached.pmDeparture) baseRecord.pmDeparture = cached.pmDeparture;
              if (!baseRecord.timeIn && cached.timeIn) baseRecord.timeIn = cached.timeIn;
              if (!baseRecord.timeOut && cachedSafeOut) baseRecord.timeOut = cachedSafeOut;
              if (cached.amArrivalFaceVerified) baseRecord.amArrivalFaceVerified = true;
              if (cached.amDepartureFaceVerified) baseRecord.amDepartureFaceVerified = true;
              if (cached.pmArrivalFaceVerified) baseRecord.pmArrivalFaceVerified = true;
              if (cached.pmDepartureFaceVerified) baseRecord.pmDepartureFaceVerified = true;
            }
            break;
          }
        }
      } catch {}
    }

    // Auto-infer slots if record has timeIn or timeOut but slots are missing (never infer from a duplicate timeOut === timeIn)
    if (baseRecord) {
      if (baseRecord.timeOut && baseRecord.timeOut === baseRecord.timeIn && !baseRecord.amDeparture && !baseRecord.pmDeparture) {
        baseRecord.timeOut = undefined;
      }
      if (!baseRecord.amArrival && !baseRecord.pmArrival && baseRecord.timeIn) {
        const match = baseRecord.timeIn.match(/^(\d{1,2}):(\d{2})/);
        if (match) {
          const h = parseInt(match[1], 10);
          const isPm = /pm/i.test(baseRecord.timeIn) || (h >= 12 && !/am/i.test(baseRecord.timeIn));
          if (isPm) {
            baseRecord.pmArrival = baseRecord.timeIn;
          } else {
            baseRecord.amArrival = baseRecord.timeIn;
          }
        }
      }
      if (!baseRecord.amDeparture && !baseRecord.pmDeparture && baseRecord.timeOut && baseRecord.timeOut !== baseRecord.timeIn) {
        const match = baseRecord.timeOut.match(/^(\d{1,2}):(\d{2})/);
        if (match) {
          let h = parseInt(match[1], 10);
          if (/pm/i.test(baseRecord.timeOut) && h !== 12) h += 12;
          if (/am/i.test(baseRecord.timeOut) && h === 12) h = 0;
          if (h < 13 && !baseRecord.amDeparture && baseRecord.amArrival && !baseRecord.pmArrival) {
            baseRecord.amDeparture = baseRecord.timeOut;
          } else if (h >= 13 || (h >= 12 && baseRecord.pmArrival)) {
            baseRecord.pmDeparture = baseRecord.timeOut;
            if (baseRecord.amArrival && !baseRecord.amDeparture && !baseRecord.pmArrival) {
              baseRecord.amDeparture = '12:00:00';
              baseRecord.pmArrival = '13:00:00';
            }
          }
        }
      }
    }

    return baseRecord;
  };

  const getEmployeeRecords = (empIdentifier: string): ConsolidatedAttendanceRecord[] => {
    if (!empIdentifier) return [];
    const cleanEmpId = (empIdentifier || '').trim();
    const emp = employees.find(
      (e) =>
        e.id === cleanEmpId ||
        e.employeeId === cleanEmpId ||
        (e.email && cleanEmpId && normalizeEmail(e.email) === normalizeEmail(cleanEmpId))
    );

    const validIds = new Set<string>();
    validIds.add(cleanEmpId);
    validIds.add(cleanEmpId.toLowerCase());
    if (emp) {
      if (emp.id) { validIds.add(emp.id); validIds.add(emp.id.toLowerCase()); }
      if (emp.employeeId) { validIds.add(emp.employeeId); validIds.add(emp.employeeId.toLowerCase()); }
      if (emp.email) validIds.add(emp.email.toLowerCase());
    }
    const isTargetingUserInRecords = !!(currentUser && (
      (currentUser.id && (cleanEmpId === currentUser.id || cleanEmpId.toLowerCase() === currentUser.id.toLowerCase())) ||
      (currentUser.employeeId && (cleanEmpId === currentUser.employeeId || cleanEmpId.toLowerCase() === currentUser.employeeId.toLowerCase())) ||
      (currentUser.email && cleanEmpId && currentUser.email.toLowerCase() === cleanEmpId.toLowerCase())
    ));
    if (isTargetingUserInRecords && currentUser) {
      if (currentUser.id) { validIds.add(currentUser.id); validIds.add(currentUser.id.toLowerCase()); }
      if (currentUser.employeeId) { validIds.add(currentUser.employeeId); validIds.add(currentUser.employeeId.toLowerCase()); }
      if (currentUser.email) validIds.add(currentUser.email.toLowerCase());
    }

    return consolidateTraineeAttendance({
      timeRecords: filteredTimeRecords,
      monthlyDttrs,
      employeeIds: Array.from(validIds),
      workStartTime: settings.workStartTime,
      workEndTime: settings.workEndTime,
      lateThresholdMinutes: settings.lateThresholdMinutes,
      includeLocalBackups: isTargetingUserInRecords,
    }).records;
  };

  const updateGeofenceZones = (zones: GeofenceZone[]) => {
    const sanitized = sanitizeGeofenceZones(zones);
    setGeofenceZones(sanitized);
  };

  const addGeofenceZone = (zone: Omit<GeofenceZone, 'id'> & { id?: string }) => {
    const zoneWithAY = { ...zone, academicYear: (zone as any).academicYear || settings.activeAcademicYear };
    const tempId = zone.id || `zone-${Date.now()}`;
    const newZone = sanitizeGeofenceZone({ ...zoneWithAY, id: tempId });
    if (!newZone) return;

    setGeofenceZones((prev) => {
      const updated = [
        ...prev.filter(
          (z) =>
            z.id !== newZone.id &&
            z.id !== `station-${newZone.id}` &&
            z.id !== `trainee-${newZone.id}` &&
            (!newZone.employeeId || ((z as any).employeeId !== newZone.employeeId && (z as any).employee_id !== newZone.employeeId))
        ),
        newZone,
      ];
      saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, updated);
      return updated;
    });

    if (useSupabase) {
      supabaseService
        .createGeofenceZone({ ...zoneWithAY, id: newZone.id })
        .then((created) => {
          const sanitizedCreated = sanitizeGeofenceZone(created || newZone);
          if (sanitizedCreated) {
            setGeofenceZones((prev) => {
              const updated = [
                ...prev.filter(
                  (z) =>
                    z.id !== tempId &&
                    z.id !== sanitizedCreated.id &&
                    z.id !== `station-${tempId}` &&
                    (!sanitizedCreated.employeeId || ((z as any).employeeId !== sanitizedCreated.employeeId && (z as any).employee_id !== sanitizedCreated.employeeId))
                ),
                sanitizedCreated,
              ];
              saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, updated);
              return updated;
            });
          }
        })
        .catch((err) => {
          console.warn('[AppContext] Failed to create geofence zone in Supabase, saved locally:', err);
          // Never pop up a blocking browser alert during registration or background operations
        });
    }
  };

  const updateGeofenceZone = (id: string, data: Partial<GeofenceZone>) => {
    setGeofenceZones((prev) => {
      const next = prev.map((z) => {
        if (z.id !== id) return z;
        const merged = sanitizeGeofenceZone({ ...z, ...data });
        return merged || z;
      });
      saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, next);
      return next;
    });

    if (useSupabase) {
      supabaseService.updateGeofenceZone(id, data).catch((err) => {
        console.warn('[AppContext] Geofence zone cloud sync notice (saved locally):', err);
      });
    }
  };

  const deleteGeofenceZone = (id: string) => {
    const previousZones = geofenceZones;
    // 1. Remove from local geofenceZones state and storage
    setGeofenceZones((prev) => {
      const filtered = prev.filter((z) => z.id !== id && z.id !== `personal-${id}`);
      saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, filtered);
      return filtered;
    });

    // 2. Identify associated employee and clear their registration coordinates
    let matchedEmpId = (typeof id === 'string' && id.startsWith('personal-')) ? id.replace('personal-', '') : (id || '');
    const targetZone = geofenceZones.find((z) => z.id === id);
    if (targetZone) {
      const personPrefix = targetZone.name?.includes(' - ')
        ? targetZone.name.split(' - ')[0].trim().toLowerCase()
        : targetZone.name.toLowerCase();
      const matchedEmp = employees.find(
        (e) => e.id === matchedEmpId || (e.name && e.name.toLowerCase() === personPrefix)
      );
      if (matchedEmp) {
        matchedEmpId = matchedEmp.id;
      }
    }

    const empToUpdate = employees.find((e) => e.id === matchedEmpId || e.id === id || `personal-${e.id}` === id);
    if (empToUpdate) {
      updateEmployee(empToUpdate.id, {
        registrationLocation: null as any,
        registrationAddress: null as any,
      });
    }

    // 3. Always delete from Supabase database
    if (useSupabase) {
      supabaseService.deleteGeofenceZone(id).catch((err) => {
        console.error('[AppContext] Failed to delete geofence zone in Supabase:', err);
        setGeofenceZones(previousZones);
        saveToStorage(STORAGE_KEYS.GEOFENCE_ZONES, previousZones);
        toast.error('Failed to delete geofence zone from cloud. Item has been restored.');
      });
      if (matchedEmpId && matchedEmpId !== id) {
        supabaseService.deleteGeofenceZone(matchedEmpId).catch(() => {});
      }
    }
  };

  const updateSettings = (
    newSettings: Partial<AppSettings>,
    options?: { syncAcademicYear?: string; syncHours?: number }
  ) => {
    const previous = settings;
    const updated: AppSettings = {
      ...settings,
      ...newSettings,
      academicYearHours: {
        ...(settings.academicYearHours || {}),
        ...(newSettings.academicYearHours || {}),
      },
    };
    setSettings(updated);
    saveToStorage(STORAGE_KEYS.SETTINGS, updated);

    if (useSupabase) {
      supabaseService.updateSettings(updated, isInstructorSession(currentUserRef.current?.role) ? undefined : options).catch((err) => {
        console.error('[AppContext] Failed to update settings in Supabase:', err);
        setSettings(previous);
        saveToStorage(STORAGE_KEYS.SETTINGS, previous);
        toast.error('Failed to save settings to cloud. Changes have been rolled back.');
      });
    }
  };

  const getCurrentEmployee = (): Employee | null => {
    if (!currentUser) return null;
    let employee = employees.find(
      (e) =>
        e.id === currentUser.employeeId ||
        e.id === currentUser.id ||
        (e.employeeId && (e.employeeId === currentUser.employeeId || e.employeeId === currentUser.id)) ||
        (currentUser.email && e.email ? normalizeEmail(e.email) === normalizeEmail(currentUser.email) : false)
    );

    if (employee) {
      if (!employee.photo && currentUser.photo) {
        employee = { ...employee, photo: currentUser.photo };
      }
      return employee;
    }

    // Check host supervisors if current user is an HTE supervisor
    const host = hostSupervisors.find(
      (h) =>
        h.id === currentUser.id ||
        (h.employeeId && (h.employeeId === currentUser.employeeId || h.employeeId === currentUser.id)) ||
        (currentUser.email && h.email ? normalizeEmail(h.email) === normalizeEmail(currentUser.email) : false)
    );

    if (host) {
      const fallbackHostPhoto = host.photo || currentUser.photo || (employees.find(e => e.email && normalizeEmail(e.email) === normalizeEmail(currentUser.email))?.photo) || '';
      const hostEmp: Employee = {
        id: host.id,
        employeeId: host.employeeId || host.id,
        name: host.name,
        email: host.email,
        department: 'Host Training Establishment',
        position: 'HTE Representative',
        companyName: host.companyName || 'Host Training Establishment',
        companyAddress: host.companyAddress || '',
        supervisorName: host.contactPerson || host.name,
        schoolName: 'Carlos Hilado Memorial State University',
        campus: 'Talisay Campus',
        course: 'N/A',
        startDate: new Date().toISOString().split('T')[0],
        endDate: new Date().toISOString().split('T')[0],
        requiredHours: 0,
        photo: fallbackHostPhoto,
        faceRegistered: host.faceRegistered ?? false,
        registrationLocation: host.registrationLocation,
        registrationAddress: host.registrationAddress || host.companyAddress,
        active: host.active ?? true,
        academicYear: host.academicYear || settings.activeAcademicYear,
        approvalStatus: 'approved',
        createdAt: host.createdAt || new Date().toISOString().split('T')[0],
      };
      return hostEmp;
    }

    if (currentUser.id === 'admin' || currentUser.role === 'admin') {
      const fallbackAdminPhoto = currentUser.photo || (employees.find(e => e.email && normalizeEmail(e.email) === normalizeEmail(currentUser.email))?.photo) || '';
      const adminEmp: Employee = {
        id: currentUser.id,
        employeeId: currentUser.employeeId || 'ADM-2026-001',
        name: currentUser.name || 'OJT Instructor',
        email: currentUser.email || 'admin@ojt.com',
        department: 'College of Computer Studies',
        position: 'OJT Instructor',
        companyName: 'Carlos Hilado Memorial State University',
        supervisorName: 'Administrator',
        schoolName: 'Carlos Hilado Memorial State University',
        campus: 'Talisay Campus',
        course: 'Information Systems',
        startDate: new Date().toISOString().split('T')[0],
        endDate: new Date().toISOString().split('T')[0],
        requiredHours: 0,
        photo: fallbackAdminPhoto,
        faceRegistered: false,
        active: true,
        academicYear: settings.activeAcademicYear,
        approvalStatus: 'approved',
        createdAt: new Date().toISOString().split('T')[0],
      };
      return adminEmp;
    }

    return null;
  };

  // ─── Evaluations ─────────────────────────────────────────────────────────────
  const addEvaluation = (data: Omit<Evaluation, 'id'>): Evaluation => {
    const tempId = `eval-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const newEval: Evaluation = { ...data, id: tempId, evaluatedAt: data.evaluatedAt || nowIso, ...( { updatedAt: nowIso } as any ) };

    setEvaluations((prev) => {
      const existingIdx = prev.findIndex(
        (e) => (data.employeeId && e.employeeId === data.employeeId) || e.id === tempId
      );
      let updated: Evaluation[];
      if (existingIdx >= 0) {
        updated = prev.map((e, idx) => (idx === existingIdx ? { ...e, ...data, evaluatedAt: nowIso, ...( { updatedAt: nowIso } as any ) } : e));
      } else {
        updated = [newEval, ...prev];
      }
      saveToStorage(STORAGE_KEYS.EVALUATIONS, updated);
      supabaseService.saveEvaluationsToStorage(updated).catch(() => {});
      return updated;
    });

    if (useSupabase) {
      supabaseService
        .createEvaluation(data)
        .then((created) => {
          if (created) {
            setEvaluations((prev) => {
              const updated = [
                { ...created, ...( { updatedAt: nowIso } as any ) },
                ...prev.filter((e) => e.id !== tempId && e.id !== created.id && (data.employeeId ? e.employeeId !== data.employeeId : true)),
              ];
              saveToStorage(STORAGE_KEYS.EVALUATIONS, updated);
              supabaseService.saveEvaluationsToStorage(updated).catch(() => {});
              return updated;
            });
          }
        })
        .catch((err) => {
          console.warn('[AppContext] Supabase table createEvaluation notice (saved via cloud storage):', err);
        });
    }

    return newEval;
  };

  const updateEvaluation = (id: string, data: Partial<Evaluation>) => {
    const previous = evaluations.find((e) => e.id === id || (data.employeeId && e.employeeId === data.employeeId));
    const targetId = previous ? previous.id : id;
    const nowIso = new Date().toISOString();

    setEvaluations((prev) => {
      const updated = prev.map((e) =>
        e.id === targetId || (data.employeeId && e.employeeId === data.employeeId)
          ? { ...e, ...data, evaluatedAt: nowIso, ...( { updatedAt: nowIso } as any ) }
          : e
      );
      saveToStorage(STORAGE_KEYS.EVALUATIONS, updated);
      supabaseService.saveEvaluationsToStorage(updated).catch(() => {});
      return updated;
    });

    if (useSupabase) {
      const resolvedEmployeeId = data.employeeId || previous?.employeeId;
      supabaseService.updateEvaluation(targetId, { ...data, employeeId: resolvedEmployeeId }).catch((err) => {
        console.warn('[AppContext] Supabase table updateEvaluation notice (saved via cloud storage):', err);
      });
    }
  };

  const deleteEvaluation = (id: string) => {
    const previous = evaluations.find((e) => e.id === id);
    setEvaluations((prev) => {
      const updated = prev.filter((e) => e.id !== id);
      saveToStorage(STORAGE_KEYS.EVALUATIONS, updated);
      return updated;
    });

    if (useSupabase) {
      supabaseService.deleteEvaluation(id).catch((err) => {
        console.error('[AppContext] Failed to delete evaluation in Supabase:', err);
        if (previous) {
          setEvaluations((prev) => {
            const rolledBack = [previous, ...prev];
            saveToStorage(STORAGE_KEYS.EVALUATIONS, rolledBack);
            return rolledBack;
          });
        }
        toast.error('Failed to delete evaluation from cloud. Item has been restored.');
      });
    }
  };

  const getEmployeeEvaluation = (employeeId: string): Evaluation | null => {
    return evaluations.find((e) => e.employeeId === employeeId) || null;
  };

  // ─── Announcements ────────────────────────────────────────────────────────────
  const addAnnouncement = (data: Omit<Announcement, 'id'>): Announcement => {
    const dataWithAY = { ...data, academicYear: data.academicYear || settings.activeAcademicYear };
    const newAnn: Announcement = { ...dataWithAY, id: `ann-${Date.now()}` };

    if (newAnn.files && newAnn.files.length > 0) {
      try {
        localStorage.setItem(`ojt_announcement_files_${newAnn.id}`, JSON.stringify(newAnn.files));
      } catch {}
    }

    // Optimistically show it right away and broadcast live so Trainees, HTEs & Instructors see it immediately
    setAnnouncements((prev) => {
      const updated = sortAnnouncements([newAnn, ...prev.filter((a) => a.id !== newAnn.id)]);
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, updated);
      try {
        window.dispatchEvent(new Event('storage'));
      } catch {}
      return updated;
    });

    supabaseService.broadcastLiveEvent('announcement_created', newAnn);

    if (useSupabase) {
      supabaseService
        .createAnnouncement(dataWithAY)
        .then((created) => {
          if (created) {
            // If Instructor deleted this announcement while POST was in-flight, immediately delete the created DB row and do NOT resurrect it!
            if (isAnnouncementDeleted(newAnn.id)) {
              markAnnouncementDeleted(created.id);
              try {
                localStorage.removeItem(`ojt_announcement_files_${newAnn.id}`);
                localStorage.removeItem(`ojt_announcement_files_${created.id}`);
              } catch {}
              supabaseService.broadcastLiveEvent('announcement_deleted', { id: created.id });
              supabaseService.deleteAnnouncement(created.id).catch(() => {});
              return;
            }
            const pendingMut = getActiveAnnouncementMutation(newAnn.id);
            const clearsAttachment =
              pendingMut &&
              (pendingMut.photo === ('' as any) ||
                pendingMut.photo === (null as any) ||
                (Array.isArray(pendingMut.files) && pendingMut.files.length === 0 && !pendingMut.photo));

            const enrichedCreated: Announcement = {
              ...created,
              ...(pendingMut || {}),
              files: clearsAttachment ? undefined : (pendingMut?.files ?? created.files ?? newAnn.files),
              photo: clearsAttachment ? undefined : (pendingMut?.photo ?? created.photo),
            };
            if (clearsAttachment) {
              delete enrichedCreated.photo;
              delete enrichedCreated.files;
              try {
                localStorage.removeItem(`ojt_announcement_files_${newAnn.id}`);
                localStorage.removeItem(`ojt_announcement_files_${enrichedCreated.id}`);
              } catch {}
              if (pendingMut) {
                recordAnnouncementMutation(created.id, pendingMut);
                supabaseService.updateAnnouncement(created.id, pendingMut).catch(() => {});
              }
            } else if (enrichedCreated.files && enrichedCreated.files.length > 0) {
              try {
                localStorage.setItem(`ojt_announcement_files_${enrichedCreated.id}`, JSON.stringify(enrichedCreated.files));
              } catch {}
            }
            // Swap the optimistic local copy for the real DB row (preserving multi-file attachments)
            setAnnouncements((prev) => {
              const updated = sortAnnouncements(prev.map((a) => (a.id === newAnn.id ? enrichedCreated : a)));
              saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, updated);
              try {
                window.dispatchEvent(new Event('storage'));
              } catch {}
              return updated;
            });

            // Background Fire-and-Forget Email Notification
            (async () => {
              try {
                const target = created.targetRole || 'all';
                const recipientEmails = employees
                  .filter((emp) => {
                    if (!emp.email || !emp.email.includes('@')) return false;
                    if (target === 'all') return true;
                    const isInst = emp.position === 'OJT Instructor' || emp.role === 'admin';
                    const isHte = emp.position === 'HTE Representative' || emp.role === 'host' || emp.role === 'hte';
                    const isTrainee = !isInst && !isHte;
                    if (target === 'employee') return isTrainee;
                    if (target === 'hte' || target === 'host') return isHte;
                    if (target === 'admin') return isInst;
                    return false;
                  })
                  .map((emp) => emp.email.trim().toLowerCase());

                const uniqueEmails = Array.from(new Set(recipientEmails));
                if (uniqueEmails.length === 0) return;

                const appUrl = typeof window !== 'undefined' ? window.location.origin : '';
                const snippet = created.content.length > 180
                  ? `${created.content.slice(0, 180)}...`
                  : created.content;

                const emailHtml = `
                  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1e293b; line-height: 1.6;">
                    <div style="background: #2563eb; padding: 18px 24px; border-radius: 12px 12px 0 0; color: white;">
                      <h2 style="margin: 0; font-size: 20px;">New System Announcement</h2>
                      <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">OJT Management System</p>
                    </div>
                    <div style="border: 1px solid #e2e8f0; border-top: none; border-radius: 0 0 12px 12px; padding: 24px; background: #ffffff;">
                      <h3 style="margin-top: 0; color: #0f172a; font-size: 18px;">${created.title}</h3>
                      <p style="color: #475569; font-size: 15px; margin-bottom: 24px;">${snippet}</p>
                      ${appUrl ? `<a href="${appUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-weight: bold; font-size: 14px;">View Announcement in App &rarr;</a>` : ''}
                      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0 16px;" />
                      <p style="font-size: 12px; color: #94a3b8; margin: 0;">This is an automated notification. Please do not reply directly to this email.</p>
                    </div>
                  </div>
                `;

                await sendAnnouncementNotificationEmail(uniqueEmails, created.title, emailHtml);
              } catch (emailErr) {
                // Silent fail for non-critical background email notifications
              }
            })();
          }
        })
        .catch((err) => {
          console.warn('Supabase createAnnouncement notice (kept locally):', err);
        });
    }

    return newAnn;
  };

  const updateAnnouncement = (id: string, data: Partial<Announcement>) => {
    const clearsAttachment =
      data.photo === '' ||
      data.photo === (null as any) ||
      (Array.isArray(data.files) && data.files.length === 0 && !data.photo);

    if (clearsAttachment) {
      try {
        localStorage.removeItem(`ojt_announcement_files_${id}`);
      } catch {}
    } else if (data.files && data.files.length > 0) {
      try {
        localStorage.setItem(`ojt_announcement_files_${id}`, JSON.stringify(data.files));
      } catch {}
    }

    recordAnnouncementMutation(id, data, 30000);

    setAnnouncements((prev) => {
      const updated = prev.map((a) => {
        if (a.id !== id) return a;
        const next: Announcement = { ...a, ...data };
        if (clearsAttachment) {
          delete next.photo;
          delete next.files;
        }
        return next;
      });
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, updated);
      return updated;
    });

    supabaseService.broadcastLiveEvent('announcement_updated', { id, updates: data });

    if (useSupabase && !String(id).startsWith('ann-')) {
      void supabaseService.updateAnnouncement(id, data);
    }
  };

  const deleteAnnouncement = (id: string) => {
    if (isInstructorSession(currentUserRef.current?.role) && (announcementSubmissions.some(s => s.announcementId === id) || getAnnouncementComments(id).some(c => c.authorRole !== 'admin'))) return;
    markAnnouncementDeleted(id);
    try {
      localStorage.removeItem(`ojt_announcement_files_${id}`);
    } catch {}
    setAnnouncements((prev) => {
      const updated = prev.filter((a) => a.id !== id);
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, updated);
      return updated;
    });
    setAnnouncementComments((prev) => {
      const next = prev.filter((c) => c.announcementId !== id);
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, next);
      return next;
    });
    setAnnouncementSubmissions((prev) => {
      const next = prev.filter((s) => s.announcementId !== id);
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_SUBMISSIONS, next);
      return next;
    });

    supabaseService.broadcastLiveEvent('announcement_deleted', { id });

    if (useSupabase && !String(id).startsWith('ann-')) {
      void supabaseService.deleteAnnouncement(id);
    }
  };

  const getActiveAnnouncements = (role?: 'employee' | 'admin' | 'hte' | 'host'): Announcement[] => {
    const now = new Date();
    const matchesAudience = (announcementRole: Announcement['targetRole'], requestedRole?: typeof role) => {
      if (!requestedRole) return true;
      if (!announcementRole || announcementRole === 'all') return true;
      if (requestedRole === 'admin') return true; // Admins / Instructors supervise everything and see all notices
      const target = String(announcementRole).toLowerCase();
      if (requestedRole === 'employee') {
        return ['employee', 'trainee', 'trainees', 'student', 'students', 'admin', 'all', ''].includes(target);
      }
      if (requestedRole === 'hte' || requestedRole === 'host') {
        return ['hte', 'host', 'employee', 'all', ''].includes(target);
      }
      return false;
    };

    const processed = announcements
      .filter((a) => {
        if (a.expiresAt && new Date(a.expiresAt) < now) return false;
        if (!matchesAudience(a.targetRole, role)) return false;
        return true;
      })
      .map((a) => {
        if (!a.files || a.files.length === 0) {
          if (a.photo && typeof a.photo === 'string' && a.photo.startsWith('{') && a.photo.includes('"url"')) {
            try {
              const parsed = JSON.parse(a.photo);
              if (Array.isArray(parsed.files) && parsed.files.length > 0) {
                return { ...a, files: parsed };
              } else if (parsed.url) {
                return {
                  ...a,
                  files: [{
                    id: `file-${a.id}-0`,
                    name: parsed.name || 'Attachment',
                    fileType: parsed.type === 'image' ? 'image/jpeg' : parsed.type === 'pdf' ? 'application/pdf' : 'application/octet-stream',
                    size: parsed.size || '',
                    dataUrl: parsed.url,
                    fileUrl: parsed.url,
                    uploadedAt: a.createdAt,
                  }],
                };
              }
            } catch {}
          }
          try {
            const cached = localStorage.getItem(`ojt_announcement_files_${a.id}`);
            if (cached) {
              const parsed = JSON.parse(cached);
              if (Array.isArray(parsed) && parsed.length > 0) {
                return { ...a, files: parsed };
              }
            }
          } catch {}
        }
        return a;
      });

    return sortAnnouncements(processed);
  };

  const submitAnnouncementResponse = (
    announcementId: string,
    employeeId: string,
    message: string,
    photo?: string,
    files?: TraineeDocumentFile[]
  ): AnnouncementSubmission => {
    const now = new Date().toISOString();
    const resolvedPhoto = photo || files?.[0]?.fileUrl || files?.[0]?.dataUrl || undefined;
    let saved: AnnouncementSubmission = {
      id: `ann-sub-${Date.now()}`,
      announcementId,
      employeeId,
      message,
      photo: resolvedPhoto,
      files,
      submittedAt: now,
    };
    if (files && files.length > 0) {
      try {
        localStorage.setItem(`ojt_ann_sub_files_${announcementId}_${employeeId}`, JSON.stringify(files));
      } catch {}
    }
    setAnnouncementSubmissions((prev) => {
      const existing = prev.find((s) => s.announcementId === announcementId && s.employeeId === employeeId);
      let updated: AnnouncementSubmission[];
      if (existing) {
        saved = { ...existing, message, photo: resolvedPhoto ?? existing.photo, files: files ?? existing.files, submittedAt: now };
        updated = prev.map((s) => (s.id === existing.id ? saved : s));
      } else {
        updated = [saved, ...prev];
      }
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_SUBMISSIONS, updated);
      try {
        window.dispatchEvent(new Event('storage'));
      } catch {}
      return updated;
    });

    supabaseService.broadcastLiveEvent('announcement_submission', { submission: saved });

    if (useSupabase) {
      supabaseService.createAnnouncementSubmission({
        announcementId,
        employeeId,
        message,
        photo: resolvedPhoto,
        files,
        submittedAt: now,
      }).catch((err) => console.warn('Supabase create submission error:', err));
    }

    return saved;
  };

  const deleteAnnouncementSubmission = async (announcementId: string, employeeId: string): Promise<boolean> => {
    markSubmissionDeleted(announcementId, employeeId);
    try {
      localStorage.removeItem(`ojt_ann_sub_files_${announcementId}_${employeeId}`);
    } catch {}
    setAnnouncementSubmissions((prev) => {
      const next = prev.filter((s) => !(s.announcementId === announcementId && s.employeeId === employeeId));
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_SUBMISSIONS, next);
      return next;
    });

    supabaseService.broadcastLiveEvent('announcement_submission_deleted', { announcementId, employeeId });

    if (useSupabase) {
      void supabaseService.deleteAnnouncementSubmission(announcementId, employeeId);
    }

    return true;
  };

  const getAnnouncementSubmission = (announcementId: string, employeeId: string): AnnouncementSubmission | null => {
    if (isSubmissionDeleted(announcementId, employeeId)) return null;
    const sub =
      announcementSubmissions.find((s) => s.announcementId === announcementId && s.employeeId === employeeId) || null;
    if (!sub) return null;
    if (!sub.files || sub.files.length === 0) {
      try {
        const cached = localStorage.getItem(`ojt_ann_sub_files_${announcementId}_${employeeId}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return { ...sub, files: parsed };
          }
        }
      } catch {}
    }
    return sub;
  };

  const getAnnouncementSubmissionStatus = (
    announcement: Announcement,
    employeeId: string
  ): 'passed' | 'missed' | 'pending' => {
    if (!announcement.requiresSubmission) return 'passed';
    const submission = getAnnouncementSubmission(announcement.id, employeeId);
    if (submission) return 'passed';
    if (announcement.deadlineAt && new Date(announcement.deadlineAt) < new Date()) return 'missed';
    return 'pending';
  };

  const addAnnouncementComment = async (comment: Omit<AnnouncementComment, 'id'>): Promise<AnnouncementComment> => {
    const trimmedContent = (comment.content || '').trim();
    if (!trimmedContent) return {} as AnnouncementComment;

    // 1. Debounce / duplicate prevention guard:
    // If the exact same comment was posted on this announcement in the last 4 seconds, ignore it
    const now = Date.now();
    const isRecentDuplicate = announcementComments.some(
      (c) =>
        c.announcementId === comment.announcementId &&
        (c.authorName || '').trim() === (comment.authorName || '').trim() &&
        c.content.trim().toLowerCase() === trimmedContent.toLowerCase() &&
        now - new Date(c.createdAt).getTime() < 4000
    );
    if (isRecentDuplicate) {
      console.warn('Duplicate comment prevented:', trimmedContent);
      return (
        announcementComments.find(
          (c) =>
            c.announcementId === comment.announcementId &&
            c.content.trim().toLowerCase() === trimmedContent.toLowerCase()
        ) || ({} as AnnouncementComment)
      );
    }

    const newComm: AnnouncementComment = {
      ...comment,
      content: trimmedContent,
      id: `comm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: comment.createdAt || new Date().toISOString(),
    };

    // 2. Immediately update local state, localStorage, and broadcast live across accounts
    setAnnouncementComments((prev) => {
      const next = deduplicateComments([...prev, newComm]);
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, next);
      return next;
    });
    supabaseService.broadcastLiveEvent('announcement_comment', { comment: newComm });

    // 3. Sync to the announcement's comments column in Supabase:
    //    a) Persists in Supabase announcements table (which already exists and works)
    //    b) All roles (HTE, Trainee, Instructor) see the comment immediately on reload
    const currentAnn = announcements.find((a) => a.id === comment.announcementId);
    let existingComments: AnnouncementComment[] = [];
    if (currentAnn?.comments && typeof currentAnn.comments === 'string') {
      try {
        const parsed = JSON.parse(currentAnn.comments);
        if (Array.isArray(parsed)) existingComments = parsed;
      } catch {
        // Non-JSON comment string
      }
    }

    const mergedForThisAnn = deduplicateComments([
      ...existingComments,
      ...announcementComments.filter((a) => a.announcementId === comment.announcementId),
      newComm,
    ]);
    const commentsJson = JSON.stringify(mergedForThisAnn);

    setAnnouncements((prev) => {
      const updated = prev.map((a) => (a.id === comment.announcementId ? { ...a, comments: commentsJson } : a));
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, updated);
      return updated;
    });

    if (useSupabase) {
      try {
        // Save to announcements table in Supabase
        await supabaseService.updateAnnouncement(comment.announcementId, { comments: commentsJson });
      } catch (err) {
        console.warn('Syncing comment to announcement error:', err);
      }
    }

    return newComm;
  };

  const getAnnouncementComments = (announcementId: string): AnnouncementComment[] => {
    return deduplicateComments(
      announcementComments.filter((c) => c.announcementId === announcementId && !isCommentDeleted(c.id))
    );
  };

  const deleteAnnouncementComment = async (announcementId: string, commentId: string): Promise<boolean> => {
    if (isInstructorSession(currentUserRef.current?.role) && !getAnnouncementComments(announcementId).some(c => c.id === commentId && c.authorRole === 'admin')) return false;
    markCommentDeleted(commentId);
    // 1. Instant synchronous local state removal (< 5ms)
    setAnnouncementComments((prev) => {
      const next = prev.filter((c) => c.id !== commentId);
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENT_COMMENTS, next);
      return next;
    });

    // 2. Remove from announcement.comments JSON in local state
    const currentAnn = announcements.find((a) => a.id === announcementId);
    let updatedComments: AnnouncementComment[] = [];
    if (currentAnn?.comments && typeof currentAnn.comments === 'string') {
      try {
        const parsed = JSON.parse(currentAnn.comments);
        if (Array.isArray(parsed)) {
          updatedComments = parsed.filter((c: AnnouncementComment) => c.id !== commentId);
        }
      } catch {}
    } else {
      updatedComments = announcementComments.filter((c) => c.announcementId === announcementId && c.id !== commentId);
    }

    const commentsJson = updatedComments.length > 0 ? JSON.stringify(updatedComments) : null;

    setAnnouncements((prev) => {
      const updated = prev.map((a) => (a.id === announcementId ? { ...a, comments: commentsJson } : a));
      saveToStorage(STORAGE_KEYS.ANNOUNCEMENTS, updated);
      return updated;
    });

    supabaseService.broadcastLiveEvent('announcement_comment_deleted', { announcementId, commentId });

    if (useSupabase) {
      void supabaseService.deleteAnnouncementCommentRemote(announcementId, commentId);
    }

    return true;
  };

  const addRequiredDocument = (
    employeeId: string,
    data: {
      title: string;
      description?: string;
      notes?: string;
      dueDate?: string;
      required?: boolean;
      academicYear?: string;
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
  ): RequiredDocument => {
    const notes = (data.notes ?? data.description ?? '').trim();
    const isStandardTpl = Boolean(
      data.targetRequirementKey ||
        DEFAULT_OJT_REQUIRED_DOCUMENTS.some(
          (std) => sameRequirementTitle(std, data)
        )
    );
    const isInstructorAdded = Boolean(
      !data.submittedByRole || data.submittedByRole !== 'employee'
    ) && Boolean(
      data.uploadedBy === 'Instructor' ||
        currentUser?.role === 'admin' ||
        currentUser?.position?.toLowerCase().includes('instructor') ||
        employeeId === 'all'
    );

    // Snapshot currently registered trainees into assignedEmployeeIds so existing trainees receive
    // the Additional Document immediately while future newly registered accounts only get the 10 pre-requirements!
    let resolvedAssignedEmployeeIds: string[] | undefined = Array.isArray(data.assignedEmployeeIds) && data.assignedEmployeeIds.length > 0
      ? data.assignedEmployeeIds
      : undefined;

    if (!resolvedAssignedEmployeeIds && !isStandardTpl && isInstructorAdded) {
      const targetYear = data.academicYear || settings.activeAcademicYear;
      if (employeeId && employeeId !== 'all') {
        const matchedTarget = employees.find((e) => e.id === employeeId || e.employeeId === employeeId);
        resolvedAssignedEmployeeIds = Array.from(
          new Set([employeeId, matchedTarget?.id, matchedTarget?.employeeId].filter(Boolean) as string[])
        );
      } else {
        const currentTraineeIds = new Set<string>();
        for (const emp of employees) {
          const role = (emp.role || '').toLowerCase();
          const pos = (emp.position || '').toLowerCase();
          if (
            role === 'admin' ||
            role === 'instructor' ||
            role === 'hte' ||
            pos.includes('instructor') ||
            pos.includes('admin') ||
            pos.includes('representative') ||
            pos.includes('supervisor')
          ) {
            continue;
          }
          if (data.targetCourse && data.targetCourse !== 'all' && emp.course && emp.course !== data.targetCourse) {
            continue;
          }
          if (targetYear && targetYear !== 'all' && emp.academicYear && emp.academicYear !== targetYear) {
            continue;
          }
          if (emp.id) currentTraineeIds.add(emp.id);
          if (emp.employeeId) currentTraineeIds.add(emp.employeeId);
        }
        resolvedAssignedEmployeeIds = Array.from(currentTraineeIds);
      }
    }

    const newDoc: RequiredDocument = {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      employeeId,
      title: data.title.trim(),
      description: data.description ? data.description.trim() : notes,
      notes,
      dueDate: data.dueDate || '',
      required: data.required ?? true,
      academicYear: data.academicYear || settings.activeAcademicYear,
      createdAt: new Date().toISOString(),
      fileUrl: data.fileUrl,
      dataUrl: data.dataUrl,
      fileName: data.fileName,
      fileSize: data.fileSize,
      fileType: data.fileType,
      files: data.files,
      uploadedBy: data.uploadedBy,
      instructorId: data.instructorId,
      templateUrl: data.templateUrl || data.fileUrl || data.dataUrl,
      templateName: data.templateName || data.fileName,
      phase: isStandardTpl ? 'pre' : data.phase ?? 'pre',
      targetRequirementKey: data.targetRequirementKey,
      maxFileSize: data.maxFileSize,
      allowedFileTypes: data.allowedFileTypes,
      targetCourse: data.targetCourse,
      ...(resolvedAssignedEmployeeIds ? { assignedEmployeeIds: resolvedAssignedEmployeeIds } : {}),
    };

    try {
      if (typeof window !== 'undefined' && (newDoc.files?.length || newDoc.dataUrl || newDoc.fileUrl)) {
        const cachePayload = JSON.stringify({
          fileUrl: newDoc.fileUrl || newDoc.dataUrl,
          dataUrl: newDoc.dataUrl || newDoc.fileUrl,
          fileName: newDoc.fileName,
          files: newDoc.files,
        });
        window.localStorage.setItem(`ojt_instructor_doc_files_${newDoc.id}`, cachePayload);
        if (newDoc.targetRequirementKey) {
          window.localStorage.setItem(`ojt_instructor_doc_files_${newDoc.targetRequirementKey}`, cachePayload);
        }
      }
    } catch {}

    const prevList = requiredDocumentsRef.current;
    const updatedList = [
      newDoc,
      ...prevList.filter(
        (d) =>
          d.id !== newDoc.id &&
          !(
            sameRequirementTitle(d, newDoc) &&
            (d.employeeId || 'all') === (newDoc.employeeId || 'all')
          )
      ),
    ];
    requiredDocumentsRef.current = updatedList;
    setRequiredDocuments(updatedList);
    saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENTS, updatedList);
    supabaseService.saveRequiredDocumentsToStorage(updatedList).catch(console.warn);
    try {
      window.dispatchEvent(new CustomEvent('ojt_required_documents_updated'));
      window.dispatchEvent(new Event('storage'));
    } catch {}
    return newDoc;
  };

  const updateRequiredDocument = (id: string, data: Partial<RequiredDocument>) => {
    const updatedList = requiredDocumentsRef.current.map((doc) => (doc.id === id ? { ...doc, ...data } : doc));
    requiredDocumentsRef.current = updatedList;
    setRequiredDocuments(updatedList);
    saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENTS, updatedList);
    supabaseService.saveRequiredDocumentsToStorage(updatedList).catch(console.warn);
    try {
      window.dispatchEvent(new CustomEvent('ojt_required_documents_updated'));
      window.dispatchEvent(new Event('storage'));
    } catch {}
  };

  const deleteRequiredDocument = (id: string) => {
    markRequirementDeleted(id);
    const updatedList = requiredDocumentsRef.current.filter((doc) => doc.id !== id);
    requiredDocumentsRef.current = updatedList;
    setRequiredDocuments(updatedList);
    saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENTS, updatedList);
    supabaseService.saveRequiredDocumentsToStorage(updatedList, id).catch(console.warn);
    try {
      window.dispatchEvent(new CustomEvent('ojt_required_documents_updated'));
      window.dispatchEvent(new Event('storage'));
    } catch {}
    if (!isInstructorSession(currentUserRef.current?.role)) {
      setRequiredDocumentSubmissions(prev => prev.filter(submission => submission.documentId !== id));
    }
  };

  const getEmployeeRequiredDocuments = (employeeId: string): RequiredDocument[] => {
    // 1. Fetch any specific custom documents or standard templates assigned to this employee
    const emp = employees.find((e) => e.id === employeeId || e.employeeId === employeeId);

    const assignedDocs = requiredDocuments.filter((doc) => {
      if (!doc || isRequirementDeleted(doc.id)) return false;
      if (/^\s*synced from (?:instructor|hte) announcement\b/i.test(String(doc?.notes || ''))) {
        return false;
      }
      // Standard templates enrich the 10 required OJT pre-requirements for all trainees
      if (isStandardRequirementItem(doc, employeeId)) {
        const matchesStdTarget =
          !doc.employeeId ||
          doc.employeeId === 'all' ||
          doc.employeeId === employeeId ||
          Boolean(emp && (doc.employeeId === emp.id || doc.employeeId === emp.employeeId)) ||
          Boolean(emp?.course && doc.targetCourse && (doc.targetCourse === 'all' || doc.targetCourse === emp.course));
        return matchesStdTarget;
      }
      if (emp) {
        return isAdditionalRequirementAssignedToTrainee(doc, emp);
      }
      return Boolean(doc.employeeId === employeeId);
    }).map((doc) => {
      if (typeof window !== 'undefined' && (!doc.files || doc.files.length === 0 || (!doc.dataUrl && !doc.fileUrl))) {
        try {
          const cachedStr =
            window.localStorage.getItem(`ojt_instructor_doc_files_${doc.id}`) ||
            (doc.targetRequirementKey ? window.localStorage.getItem(`ojt_instructor_doc_files_${doc.targetRequirementKey}`) : null);
          if (cachedStr) {
            const parsed = JSON.parse(cachedStr);
            return {
              ...doc,
              fileUrl: doc.fileUrl || parsed.fileUrl || parsed.dataUrl,
              dataUrl: doc.dataUrl || parsed.dataUrl || parsed.fileUrl,
              fileName: doc.fileName || parsed.fileName,
              files: doc.files && doc.files.length > 0 ? doc.files : parsed.files,
            };
          }
        } catch {}
      }
      return doc;
    });

    // 2. Standard mandatory institutional OJT checklist documents
    const standardDocs: RequiredDocument[] = DEFAULT_OJT_REQUIRED_DOCUMENTS.map((d, index) => ({
      id: `req-${d.docKey || index + 1}-${employeeId}`,
      employeeId,
      title: d.title,
      description: d.description,
      notes: d.notes,
      dueDate: d.dueDate,
      required: d.required,
      academicYear: settings.activeAcademicYear,
      createdAt: new Date().toISOString(),
    }));

    // Merge: custom assigned documents take priority over duplicate titles
    const combined = [...assignedDocs];
    for (const std of standardDocs) {
      const alreadyExists = combined.some(
        (c) => sameRequirementTitle(c, std)
      );
      if (!alreadyExists) {
        combined.push(std);
      }
    }

    return combined;
  };

  const getRequirementStatus = (documentId: string, employeeId: string): RequirementStatus => {
    const submission = getRequiredDocumentSubmission(documentId, employeeId);
    if (!submission) return 'missing';
    return submission.fileUrl ? 'complete' : 'incomplete';
  };

  const getEmployeeRequirementSummary = (employeeId: string) => {
    return getEmployeeRequiredDocuments(employeeId).reduce(
      (summary, document) => {
        summary[getRequirementStatus(document.id, employeeId)] += 1;
        return summary;
      },
      { missing: 0, incomplete: 0, complete: 0 }
    );
  };

  const submitRequiredDocument = (
    documentId: string,
    employeeId: string,
    payload: {
      note?: string;
      notes?: string;
      fileName?: string;
      fileUrl?: string;
      fileDataUrl?: string;
      fileSize?: number | string;
      fileType?: string;
      files?: TraineeDocumentFile[];
      status?: RequiredDocumentSubmission['status'];
      verificationStatus?: RequiredDocumentSubmission['verificationStatus'];
    }
  ): RequiredDocumentSubmission => {
    const notes = (payload.notes ?? payload.note ?? '').trim();
    const now = new Date().toISOString();
    const nextStatus: RequiredDocumentSubmission['status'] = payload.status || 'submitted';
    let saved: RequiredDocumentSubmission = {
      id: `doc-sub-${Date.now()}`,
      documentId,
      employeeId,
      submittedAt: now,
      note: notes,
      notes,
      fileName: payload.fileName || '',
      fileUrl: payload.fileUrl || '',
      fileDataUrl: payload.fileDataUrl || '',
      fileSize: payload.fileSize,
      fileType: payload.fileType,
      files: payload.files,
      status: nextStatus,
      ...(payload.verificationStatus ? { verificationStatus: payload.verificationStatus } : {}),
    };

    setRequiredDocumentSubmissions((prev) => {
      const existing = prev.find((s) => s.documentId === documentId && s.employeeId === employeeId);
      let updated: RequiredDocumentSubmission[];
      if (existing) {
        saved = {
          ...existing,
          note: notes || existing.note,
          notes: notes || existing.notes,
          fileName: payload.fileName || existing.fileName || '',
          fileUrl: payload.fileUrl || existing.fileUrl || '',
          fileDataUrl: payload.fileDataUrl || existing.fileDataUrl || '',
          fileSize: payload.fileSize ?? existing.fileSize,
          fileType: payload.fileType ?? existing.fileType,
          files: payload.files ?? existing.files,
          submittedAt: now,
          status: nextStatus,
          verificationStatus: payload.verificationStatus ?? existing.verificationStatus,
        };
        updated = prev.map((s) => (s.id === existing.id ? saved : s));
      } else {
        updated = [saved, ...prev];
      }
      saveToStorage(STORAGE_KEYS.REQUIRED_DOCUMENT_SUBMISSIONS, updated);
      return updated;
    });

    // Also sync to employee.submittedDocuments (never match timestamped doc-17... IDs against standard 'doc-1'!)
    const resolvedStdKey = resolveStandardDocKeyFromId(documentId);
    const finalKey = (resolvedStdKey || documentId) as keyof TraineeDocuments;
    const isStandardKey = REQUIRED_TRAINEE_DOC_KEYS.includes(finalKey as any);
    const matchingReq = !isStandardKey
      ? requiredDocumentsRef.current.find((r) => r.id === documentId || r.id === String(finalKey))
      : undefined;
    const skipRemoteSync = Boolean((payload as any)?.skipRemoteEmployeeSync);
    let targetEmpForRemote: string | null = null;
    let updatedDocsForRemote: TraineeDocuments | null = null;
    let savedDocItemForEvent: TraineeDocumentItem | null = null;
    let savedDocStatusForEvent: Employee['documentsStatus'] | undefined = undefined;
    let savedDocsPassedForEvent: boolean | undefined = undefined;

    setEmployees((prev) => {
      let matched = false;
      const next = prev.map((emp) => {
        if (emp.id !== employeeId && emp.employeeId !== employeeId) return emp;
        matched = true;
        targetEmpForRemote = emp.id;
        const prevDoc = emp.submittedDocuments?.[finalKey];
        const newStatus: 'passed' | 'submitted' =
          payload.verificationStatus === 'passed' || payload.status === 'approved'
            ? 'passed'
            : payload.verificationStatus === 'pending'
            ? 'submitted'
            : prevDoc?.status === 'passed'
            ? 'passed'
            : 'submitted';
        const docItem: TraineeDocumentItem = {
          ...(prevDoc || {}),
          name: payload.fileName || prevDoc?.name || 'Uploaded Document.pdf',
          ...(matchingReq?.title || (prevDoc as any)?.title ? { title: (prevDoc as any)?.title || matchingReq?.title } : {}),
          dataUrl: payload.fileDataUrl || payload.fileUrl || prevDoc?.dataUrl || '',
          fileUrl: payload.fileUrl || payload.fileDataUrl || prevDoc?.fileUrl || '',
          size: payload.fileSize || prevDoc?.size || 0,
          fileType: payload.fileType || prevDoc?.fileType || 'application/pdf',
          uploadedAt: now,
          status: newStatus,
          description: payload.notes || payload.note || prevDoc?.description || '',
          notes: notes || prevDoc?.notes || '',
          source: 'portal' as const,
          files: payload.files && payload.files.length > 0 ? payload.files : prevDoc?.files,
        } as TraineeDocumentItem;
        savedDocItemForEvent = docItem;

        const updatedDocs = {
          ...(emp.submittedDocuments || {}),
          [finalKey]: docItem,
        } as TraineeDocuments;
        updatedDocsForRemote = updatedDocs;

        // Compute compliance strictly from the 10 required pre-requirements
        const stdUploadedCount = REQUIRED_TRAINEE_DOC_KEYS.filter((k) => {
          const item = (updatedDocs as any)[k];
          return Boolean(item?.fileUrl || item?.dataUrl || item?.name || (Array.isArray(item?.files) && item.files.length > 0));
        }).length;
        const stdPassedCount = REQUIRED_TRAINEE_DOC_KEYS.filter((k) => (updatedDocs as any)[k]?.status === 'passed').length;
        const allStdPassed = stdUploadedCount === REQUIRED_TRAINEE_DOC_KEYS.length && stdPassedCount === REQUIRED_TRAINEE_DOC_KEYS.length;
        const nextOverallStatus: Employee['documentsStatus'] = allStdPassed
          ? 'passed'
          : stdUploadedCount === REQUIRED_TRAINEE_DOC_KEYS.length
          ? 'submitted'
          : stdUploadedCount > 0
          ? 'partial'
          : (emp.documentsStatus || 'pending');
        savedDocsPassedForEvent = isStandardKey ? allStdPassed : emp.documentsPassed;
        savedDocStatusForEvent = isStandardKey ? nextOverallStatus : emp.documentsStatus;

        return {
          ...emp,
          submittedDocuments: updatedDocs,
          documentsPassed: savedDocsPassedForEvent,
          documentsStatus: savedDocStatusForEvent === 'rejected' ? 'pending' : savedDocStatusForEvent,
        };
      });
      if (matched) {
        saveToStorage(STORAGE_KEYS.EMPLOYEES, next);
      }
      return matched ? next : prev;
    });

    if (!skipRemoteSync && targetEmpForRemote && updatedDocsForRemote && useSupabase) {
      supabaseService
        .saveDocumentPassStatus(targetEmpForRemote, {
          docKey: String(finalKey),
          status: savedDocItemForEvent?.status === 'passed' ? 'passed' : 'submitted',
          allPassed: savedDocsPassedForEvent,
          documentsStatus: savedDocStatusForEvent === 'rejected' ? 'pending' : savedDocStatusForEvent,
          submittedDocuments: updatedDocsForRemote,
          documentItem: savedDocItemForEvent || undefined,
        })
        .catch(() => {});
    }
    try {
      window.dispatchEvent(
        new CustomEvent('ojt_employee_documents_updated', {
          detail: savedDocItemForEvent
            ? {
                employeeId: targetEmpForRemote || employeeId,
                docKey: String(finalKey),
                documentItem: savedDocItemForEvent,
                submittedDocuments: updatedDocsForRemote,
                documentsPassed: savedDocsPassedForEvent,
                documentsStatus: savedDocStatusForEvent === 'rejected' ? 'pending' : savedDocStatusForEvent,
              }
            : undefined,
        })
      );
    } catch {}

    return saved;
  };

  const getRequiredDocumentSubmission = (documentId: string, employeeId: string): RequiredDocumentSubmission | null => {
    // 1. Exact or explicit match in requiredDocumentSubmissions (never substring-match 'doc-1' against 'doc-17...')
    const isCustomTimestampDoc = /^doc-\d{10,}/i.test(String(documentId || '').trim());
    const existing = requiredDocumentSubmissions.find((s) => {
      if (s.employeeId !== employeeId) return false;
      if (s.documentId === documentId) return true;
      if (isCustomTimestampDoc || /^doc-\d{10,}/i.test(String(s.documentId || ''))) {
        return false;
      }
      const sStd = resolveStandardDocKeyFromId(s.documentId);
      const dStd = resolveStandardDocKeyFromId(documentId);
      return Boolean(sStd && dStd && sStd === dStd);
    });
    if (existing) {
      if (!existing.fileDataUrl && typeof window !== 'undefined') {
        const cached = window.sessionStorage?.getItem(`ojt_doc_data_${existing.id || existing.documentId}`);
        if (cached) {
          return { ...existing, fileDataUrl: cached };
        }
      }
      return existing;
    }

    // 2. Trainee submittedDocuments fallback
    const emp =
      employees.find((e) => e.id === employeeId) ||
      (getCurrentEmployee()?.id === employeeId ? getCurrentEmployee() : null);
    if (emp?.submittedDocuments) {
      const lowerDoc = (documentId || '').toLowerCase();
      const stdKey = resolveStandardDocKeyFromId(documentId);
      let matchedDocItem: TraineeDocumentItem | undefined = undefined;
      if (stdKey) {
        matchedDocItem =
          emp.submittedDocuments[stdKey] ||
          (stdKey === 'consent' ? emp.submittedDocuments.parent_consent : undefined) ||
          (stdKey === 'trainingPlan' ? (emp.submittedDocuments as any)?.training_plan : undefined) ||
          (stdKey === 'application' ? ((emp.submittedDocuments as any)?.applicationForm || (emp.submittedDocuments as any)?.application_letter) : undefined);
      } else if (lowerDoc.includes('duties') || lowerDoc.includes('responsibilities')) {
        matchedDocItem = emp.submittedDocuments.dutiesAndResponsibilities;
      } else if (lowerDoc.includes('evaluation') && lowerDoc.includes('report')) {
        matchedDocItem = emp.submittedDocuments.evaluationReport;
      } else if (lowerDoc.includes('evaluation')) {
        matchedDocItem = emp.submittedDocuments.evaluationForm;
      } else {
        matchedDocItem = (emp.submittedDocuments as any)[documentId];
      }

      if (matchedDocItem && (matchedDocItem.fileUrl || matchedDocItem.dataUrl || matchedDocItem.name || (matchedDocItem.files && matchedDocItem.files.length > 0))) {
        const sessionCached = typeof window !== 'undefined' ? (window.sessionStorage?.getItem(`ojt_doc_data_${documentId}`) || window.localStorage?.getItem(`ojt_doc_data_${employeeId}_${documentId}`)) : '';
        const isPassed = matchedDocItem.status === 'passed';
        return {
          id: `sub-auto-${documentId}`,
          documentId,
          employeeId,
          submittedAt: matchedDocItem.uploadedAt || new Date().toISOString(),
          fileName: matchedDocItem.name || 'Submitted Document.pdf',
          fileUrl: matchedDocItem.fileUrl || matchedDocItem.dataUrl || matchedDocItem.files?.[0]?.fileUrl || matchedDocItem.files?.[0]?.dataUrl || '',
          fileDataUrl: matchedDocItem.dataUrl || matchedDocItem.files?.[0]?.dataUrl || sessionCached || '',
          files: matchedDocItem.files,
          note: matchedDocItem.notes || (matchedDocItem as any).note || (isPassed ? 'Verified (passed)' : 'Submitted for review'),
          status: isPassed ? 'approved' : 'submitted',
          verificationStatus: isPassed ? 'passed' : 'pending',
        };
      }
    }

    return null;
  };

  // ── Host Feedback ─────────────────────────────────────────────────────────────
  const addHostFeedback = (
    data: Omit<HostFeedback, 'id' | 'overallScore' | 'submittedAt' | 'status'>
  ): HostFeedback => {
    const totalScore =
      data.attendanceScore + data.performanceScore + data.attitudeScore + data.communicationScore + data.teamworkScore;
    const overallScore = Math.round(totalScore / 5);
    const tempId = `hf-${Date.now()}`;

    const newFeedback: HostFeedback = {
      ...data,
      hostEmail: data.hostEmail || 'hte@chmsu.edu.ph',
      academicYear: (data as any).academicYear || settings.activeAcademicYear,
      id: tempId,
      overallScore,
      submittedAt: new Date().toISOString(),
      status: 'submitted',
    };

    setHostFeedback((prev) => [newFeedback, ...prev]);

    if (useSupabase) {
      supabaseService
        .createHostFeedback(newFeedback)
        .then((created) => {
          if (created) {
            setHostFeedback((prev) => [created, ...prev.filter((f) => f.id !== tempId && f.id !== created.id)]);
          }
        })
        .catch((err) => {
          console.error('[AppContext] Failed to save host feedback to Supabase:', err);
          setHostFeedback((prev) => prev.filter((f) => f.id !== tempId));
        });
    }

    // Auto-sync into evaluations table so Instructor and Trainee see the evaluation in real-time
    const existingEval = evaluations.find((e) => e.employeeId === data.employeeId);
    const grade: 'Excellent' | 'Very Good' | 'Good' | 'Satisfactory' | 'Needs Improvement' =
      overallScore >= 90 ? 'Excellent' :
        overallScore >= 80 ? 'Very Good' :
          overallScore >= 70 ? 'Good' :
            overallScore >= 60 ? 'Satisfactory' : 'Needs Improvement';

    if (existingEval) {
      updateEvaluation(existingEval.id, {
        evaluatedBy: data.hostName + (data.hostCompany ? ` (${data.hostCompany})` : ' [HTE Supervisor]'),
        attendanceScore: data.attendanceScore,
        performanceScore: data.performanceScore,
        attitudeScore: data.attitudeScore,
        punctualityScore: data.teamworkScore || data.attendanceScore,
        communicationScore: data.communicationScore,
        overallScore: overallScore,
        grade: grade,
        strengths: data.strengths || existingEval.strengths,
        areasForImprovement: data.areasForImprovement || existingEval.areasForImprovement,
        recommendations: data.recommendation || existingEval.recommendations,
      });
    } else {
      addEvaluation({
        employeeId: data.employeeId,
        evaluatedBy: data.hostName + (data.hostCompany ? ` (${data.hostCompany})` : ' [HTE Supervisor]'),
        attendanceScore: data.attendanceScore,
        performanceScore: data.performanceScore,
        attitudeScore: data.attitudeScore,
        punctualityScore: data.teamworkScore || data.attendanceScore,
        communicationScore: data.communicationScore,
        overallScore: overallScore,
        grade: grade,
        strengths: data.strengths || 'Consistent performance and dedicated engagement.',
        areasForImprovement: data.areasForImprovement || 'Continue developing technical problem-solving skills.',
        recommendations: data.recommendation || 'Recommended for completion.',
        evaluatedAt: new Date().toISOString(),
        status: 'submitted_to_instructor',
        academicYear: (data as any).academicYear || settings.activeAcademicYear,
      });
    }

    return newFeedback;
  };

  const updateHostFeedback = (id: string, updates: Partial<HostFeedback>) => {
    const previous = hostFeedback.find((f) => f.id === id);
    setHostFeedback((prev) => prev.map((f) => (f.id === id ? { ...f, ...updates } : f)));
    if (useSupabase) {
      supabaseService.updateHostFeedback(id, updates).catch((err) => {
        console.error('[AppContext] Failed to update host feedback in Supabase:', err);
        if (previous) {
          setHostFeedback((prev) => prev.map((f) => (f.id === id ? previous : f)));
        }
        toast.error('Failed to save host feedback update to cloud. Changes have been rolled back.');
      });
    }
  };

  const deleteHostFeedback = (id: string) => {
    const previous = hostFeedback.find((f) => f.id === id);
    setHostFeedback((prev) => prev.filter((f) => f.id !== id));
    if (useSupabase) {
      supabaseService.deleteHostFeedback(id).catch((err) => {
        console.error('[AppContext] Failed to delete host feedback in Supabase:', err);
        if (previous) {
          setHostFeedback((prev) => [previous, ...prev]);
        }
        toast.error('Failed to delete host feedback from cloud. Item has been restored.');
      });
    }
  };

  const getEmployeeHostFeedback = (employeeId: string): HostFeedback[] => {
    return hostFeedback
      .filter((f) => f.employeeId === employeeId)
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  };

  const getLatestHostFeedback = (employeeId: string): HostFeedback | null => {
    const list = getEmployeeHostFeedback(employeeId);
    return list.length > 0 ? list[0] : null;
  };

  const syncAllAccountsAcrossAcademicYears = async (
    targetAcademicYear?: string
  ): Promise<{ success: boolean; syncedCount: number; message: string }> => {
    const ay = targetAcademicYear || settings.activeAcademicYear;
    const defaultAY = settings.academicYears?.[0] || '2025-2026';

    // 1. Locate Instructor for this academic year (or system administrator)
    const inst = employees.find(
      (e) =>
        (e.position === 'OJT Instructor' || (e.position && e.position.toLowerCase().includes('instructor'))) &&
        (e.academicYear === ay || (!e.academicYear && ay === defaultAY))
    ) || employees.find((e) => e.position === 'OJT Instructor');

    // 2. Locate HTE partners registered for this academic year
    const htePartners = employees.filter(
      (e) =>
        (e.position === 'HTE Representative' || (e.position && e.position.toLowerCase().includes('hte'))) &&
        (e.academicYear === ay || (!e.academicYear && ay === defaultAY))
    );

    // 3. Bidirectionally synchronize Trainees, Instructor, and HTE partners within target academic year
    // CRITICAL: Preserve each Trainee and HTE's registered academic year; accounts stay in their own academic year!
    let updatedLinkages = 0;
    const updatedEmployees = employees.map((emp) => {
      const empAY = emp.academicYear || defaultAY;
      // Only link trainees within this target academic year
      if (empAY !== ay) {
        return emp;
      }

      const isTrainee = emp.position !== 'OJT Instructor' && emp.position !== 'HTE Representative';
      if (!isTrainee) return emp;

      let newInstructorId = emp.instructorId;
      let newHteId = emp.hteId;

      if (!newInstructorId && inst) {
        newInstructorId = inst.id;
      }

      if (!newHteId && emp.companyName && emp.companyName.trim() !== '' && emp.companyName.toLowerCase() !== 'n/a') {
        const comp = emp.companyName.trim().toLowerCase();
        const matchedHte = htePartners.find((h) => h.companyName && h.companyName.trim().toLowerCase() === comp);
        if (matchedHte) {
          newHteId = matchedHte.id;
        }
      }

      if (newInstructorId !== emp.instructorId || newHteId !== emp.hteId) {
        updatedLinkages++;
        return {
          ...emp,
          instructorId: newInstructorId,
          hteId: newHteId,
        };
      }

      return emp;
    });

    setEmployees(updatedEmployees);
    if (!useSupabase) {
      saveToStorage(STORAGE_KEYS.EMPLOYEES, updatedEmployees);
    } else {
      const affected = updatedEmployees.filter((e) => (e.academicYear || defaultAY) === ay);
      if (affected.length > 0) {
        await supabaseService.upsertEmployees(affected).catch(() => {});
      }
    }

    return {
      success: true,
      syncedCount: updatedLinkages,
      message: `Synchronized accounts for Academic Year ${ay}: ${updatedLinkages} trainee linkages established across Instructor and HTE partners. Accounts in other academic years remain safely preserved.`,
    };
  };

  const repairAndPersistDatabase = async (): Promise<{ success: boolean; message: string; repairedCounts: any }> => {
    const activeAY = settings.activeAcademicYear;
    const defaultAY = settings.academicYears?.[0] || '2025-2026';

    // 1. Ensure all employees keep their academicYear and normalized positions
    const fixedEmployees = employees.map((e) => {
      const isHTE = e.position === 'HTE Representative' || e.position === 'Training Supervisor' || (e.position && e.position.toLowerCase().includes('hte'));
      const isInstructor = e.position === 'Administrator' || e.position === 'OJT Instructor' || (e.position && e.position.toLowerCase().includes('instructor'));
      let employeeId = e.employeeId;
      if (isHTE && employeeId && employeeId.startsWith('OJT-')) {
        employeeId = employeeId.replace(/^OJT-/, 'HTE-');
      } else if (isInstructor && employeeId && employeeId.startsWith('OJT-')) {
        employeeId = employeeId.replace(/^OJT-/, 'ADM-');
      }
      return {
        ...e,
        position: e.position === 'Administrator' ? 'OJT Instructor' : e.position,
        academicYear: e.academicYear || activeAY || defaultAY,
        employeeId,
      };
    });
    setEmployees(fixedEmployees);
    if (!useSupabase) {
      saveToStorage(STORAGE_KEYS.EMPLOYEES, fixedEmployees);
    }

    // 2. Ensure time records have academicYear matching their trainee or active academic year
    const fixedRecords = timeRecords.map((r) => {
      const emp = fixedEmployees.find(
        (e) =>
          e.id === r.employeeId ||
          e.employeeId === r.employeeId ||
          (e.email && r.employeeId && e.email.toLowerCase() === r.employeeId.toLowerCase())
      );
      return {
        ...r,
        academicYear: r.academicYear || emp?.academicYear || activeAY || defaultAY,
      };
    });
    setTimeRecords(fixedRecords);
    if (!useSupabase) {
      saveToStorage(STORAGE_KEYS.TIME_RECORDS, fixedRecords);
    }

    // 3. Ensure evaluations have academicYear and official HTE supervisor name (Jhey Ree for Printing Services, Jhey Ree C Ebro for Concentrix)
    const fixedEvals = evaluations.map((ev) => {
      const emp = fixedEmployees.find(
        (e) =>
          e.id === ev.employeeId ||
          e.employeeId === ev.employeeId ||
          (e.email && ev.employeeId && e.email.toLowerCase() === ev.employeeId.toLowerCase())
      );
      const comp = (emp?.companyName || '').toLowerCase();
      const officialSup = comp.includes('printing')
        ? 'Jhey Ree'
        : 'Jhey Ree C Ebro';

      return {
        ...ev,
        evaluatedBy: officialSup,
        academicYear: ev.academicYear || emp?.academicYear || activeAY || defaultAY,
      };
    });
    setEvaluations(fixedEvals);
    if (!useSupabase) {
      saveToStorage(STORAGE_KEYS.EVALUATIONS, fixedEvals);
    }

    // 4. Ensure host feedback has academicYear and official supervisor
    const fixedFeedback = hostFeedback.map((hf) => {
      const emp = fixedEmployees.find(
        (e) =>
          e.id === hf.employeeId ||
          e.employeeId === hf.employeeId ||
          (e.email && hf.employeeId && e.email.toLowerCase() === hf.employeeId.toLowerCase())
      );
      const comp = (hf.hostCompany || emp?.companyName || '').toLowerCase();
      const isPrinting = comp.includes('printing');
      const officialSup = isPrinting ? 'Jhey Ree' : 'Jhey Ree C Ebro';

      return {
        ...hf,
        hostName: officialSup,
        hostCompany: isPrinting ? 'Printing Services' : 'Concentrix',
        academicYear: hf.academicYear || emp?.academicYear || activeAY || defaultAY,
      };
    });
    setHostFeedback(fixedFeedback);
    if (!useSupabase) {
      saveToStorage(STORAGE_KEYS.HOST_FEEDBACK, fixedFeedback);
    }

    // 5. Ensure host supervisors preserve their academicYear
    const fixedHosts = hostSupervisors.map((h) => ({
      ...h,
      academicYear: h.academicYear || activeAY || defaultAY,
      active: true,
    }));
    setHostSupervisors(fixedHosts);
    if (!useSupabase) {
      saveToStorage(STORAGE_KEYS.HOST_SUPERVISORS, fixedHosts);
    }

    let supabaseResult = { repairedEmployees: 0, repairedRecords: 0 };
    if (useSupabase) {
      await supabaseService.upsertEmployees(fixedEmployees);
      await supabaseService.upsertHostSupervisors(fixedHosts);
      await supabaseService.upsertTimeRecords(fixedRecords);
      supabaseResult = await supabaseService.repairDatabaseData(activeAY);
    }

    return {
      success: true,
      message: 'All data, photos, records, and accounts successfully verified and saved in database for Academic Year ' + activeAY + '.',
      repairedCounts: supabaseResult,
    };
  };

  const approveEmployee = (id: string) => {
    updateEmployee(id, { active: true, approvalStatus: 'approved', applicationStatus: 'approved' });
  };

  const rejectEmployee = (id: string) => {
    deleteEmployee(id);
  };

  const saveMonthlyDttr = useCallback((record: MonthlyDttrRecord) => {
    setMonthlyDttrs((prev) => {
      const targetEmp = (record.employeeId || '').trim().toLowerCase();
      const matchedEmp = employees.find(
        (e) => e.id.toLowerCase() === targetEmp || (e.employeeId && e.employeeId.toLowerCase() === targetEmp)
      );
      const validIds = new Set<string>([targetEmp]);
      if (matchedEmp) {
        if (matchedEmp.id) validIds.add(matchedEmp.id.toLowerCase());
        if (matchedEmp.employeeId) validIds.add(matchedEmp.employeeId.toLowerCase());
      }

      const existingIndex = prev.findIndex(
        (r) =>
          (r.id === record.id || validIds.has((r.employeeId || '').toLowerCase())) &&
          Number(r.year) === Number(record.year) &&
          Number(r.month) === Number(record.month)
      );
      const id = record.id || `${record.employeeId}_${record.year}_${record.month}`;
      const updatedRecord = { ...record, id, updatedAt: new Date().toISOString() };
      let next: MonthlyDttrRecord[];
      if (existingIndex >= 0) {
        next = [...prev];
        next[existingIndex] = { ...next[existingIndex], ...updatedRecord };
      } else {
        next = [...prev, updatedRecord];
      }
      saveToStorage(STORAGE_KEYS.MONTHLY_DTTR, next);
      // Only the monthly DTTR sheet is pushed here. Time records sync through their own
      // authoritative endpoints – pushing this device's whole local cache could spread stale,
      // device-only punches to every other device.
      supabaseService.saveDttrStoreToStorage({
        monthlyDttrs: [updatedRecord],
      }).catch(() => {});
      return next;
    });
  }, [employees]);

  const getMonthlyDttr = useCallback((employeeId: string, year: number, month: number): MonthlyDttrRecord | null => {
    if (!employeeId) return null;
    const targetEmp = employeeId.trim().toLowerCase();
    const matchedEmp = employees.find(
      (e) => e.id.toLowerCase() === targetEmp || (e.employeeId && e.employeeId.toLowerCase() === targetEmp)
    );
    const validIds = new Set<string>([targetEmp]);
    if (matchedEmp) {
      if (matchedEmp.id) validIds.add(matchedEmp.id.toLowerCase());
      if (matchedEmp.employeeId) validIds.add(matchedEmp.employeeId.toLowerCase());
    }

    const found = monthlyDttrs.find(
      (r) =>
        (validIds.has((r.employeeId || '').toLowerCase()) || r.id === `${employeeId}_${year}_${month}`) &&
        Number(r.year) === Number(year) &&
        Number(r.month) === Number(month)
    );
    return found || null;
  }, [monthlyDttrs, employees]);

  const signMonthlyDttr = useCallback((employeeId: string, year: number, month: number, supervisorName: string, supervisorTitle?: string) => {
    setMonthlyDttrs((prev) => {
      const targetEmp = (employeeId || '').trim().toLowerCase();
      const matchedEmp = employees.find(
        (e) => e.id.toLowerCase() === targetEmp || (e.employeeId && e.employeeId.toLowerCase() === targetEmp)
      );
      const validIds = new Set<string>([targetEmp]);
      if (matchedEmp) {
        if (matchedEmp.id) validIds.add(matchedEmp.id.toLowerCase());
        if (matchedEmp.employeeId) validIds.add(matchedEmp.employeeId.toLowerCase());
      }

      const existingIndex = prev.findIndex(
        (r) =>
          (validIds.has((r.employeeId || '').toLowerCase()) || r.id === `${employeeId}_${year}_${month}`) &&
          Number(r.year) === Number(year) &&
          Number(r.month) === Number(month)
      );
      const id = `${employeeId}_${year}_${month}`;
      const updated: MonthlyDttrRecord = {
        id,
        employeeId,
        year: Number(year),
        month: Number(month),
        ...(existingIndex >= 0 ? prev[existingIndex] : {}),
        hteSupervisorName: supervisorName,
        hteSupervisorTitle: supervisorTitle || 'HTE Supervisor',
        hteSignedAt: new Date().toISOString(),
        hteSignatureStatus: 'signed',
        updatedAt: new Date().toISOString(),
      };
      let next: MonthlyDttrRecord[];
      if (existingIndex >= 0) {
        next = [...prev];
        next[existingIndex] = updated;
      } else {
        next = [...prev, updated];
      }
      saveToStorage(STORAGE_KEYS.MONTHLY_DTTR, next);
      // Only the monthly DTTR sheet is pushed here. Time records sync through their own
      // authoritative endpoints – pushing this device's whole local cache could spread stale,
      // device-only punches to every other device.
      supabaseService.saveDttrStoreToStorage({
        monthlyDttrs: [updated],
      }).catch(() => {});
      return next;
    });
  }, [employees]);

  // Official OJT Monitoring Reports handlers
  const addMonitoringReport = useCallback(
    async (data: Omit<MonitoringReport, 'id' | 'reportNumber' | 'createdAt'>): Promise<MonitoringReport> => {
      const year = new Date().getFullYear();
      const count = monitoringReports.length + 1;
      const reportNumber = `CHMSU-MR-${year}-${String(count).padStart(3, '0')}`;
      const category = data.category || (data.reportType === 'endterm' ? 'endterm' : data.reportType === 'monthly' ? 'monthly' : data.reportType === 'weekly' ? 'weekly' : 'midterm');
      const term = data.term || (category === 'endterm' ? 'endterm' : 'midterm');
      const frequency = data.frequency || (category === 'monthly' ? 'monthly' : category === 'weekly' ? 'weekly' : 'evaluation');
      const newReport: MonitoringReport = {
        ...data,
        category,
        term,
        frequency,
        createdByRole: data.createdByRole || 'instructor',
        id: `mr-file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        reportNumber,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setMonitoringReports((prev) => {
        const next = [newReport, ...prev];
        saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, next);
        supabaseService
          .saveMonitoringReportsToStorage(next, {
            actorRole: 'instructor',
            newReport,
          })
          .then((canonical) => {
            if (Array.isArray(canonical)) {
              setMonitoringReports(canonical);
              saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, canonical);
            }
          })
          .catch(() => {});
        try {
          window.dispatchEvent(new CustomEvent('ojt_monitoring_reports_updated'));
        } catch {}
        return next;
      });
      return newReport;
    },
    [monitoringReports.length]
  );

  const updateMonitoringReport = useCallback(
    async (
      id: string,
      data: Partial<MonitoringReport>,
      mutationOptions?: supabaseService.MonitoringReportMutationOptions
    ) => {
      if (isInstructorSession(currentUserRef.current?.role)) {
        const report = monitoringReports.find(item => item.id === id);
        if (report?.createdByRole !== 'instructor' || mutationOptions?.reviewSubmission || Object.keys(data).some(key => key !== 'instructorFiles')) return;
      }
      const nowIso = new Date().toISOString();
      let snapshotToSave: MonitoringReport[] = [];
      setMonitoringReports((prev) => {
        const next = prev.map((r) => (r.id === id ? { ...r, ...data, updatedAt: nowIso } : r));
        snapshotToSave = next;
        saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, next);
        try {
          window.dispatchEvent(new CustomEvent('ojt_monitoring_reports_updated'));
        } catch {}
        return next;
      });
      const canonical = await supabaseService
        .saveMonitoringReportsToStorage(snapshotToSave, {
          reportId: id,
          ...(mutationOptions || {}),
        })
        .catch(() => null);
      if (Array.isArray(canonical)) {
        setMonitoringReports(canonical);
        saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, canonical);
      }
    },
    [monitoringReports]
  );

  const deleteMonitoringReport = useCallback(async (id: string) => {
    if (isInstructorSession(currentUserRef.current?.role)) {
      const report = monitoringReports.find(item => item.id === id);
      if (report?.createdByRole !== 'instructor' || report.submissions?.length) return;
    }
    let snapshotToSave: MonitoringReport[] = [];
    setMonitoringReports((prev) => {
      const next = prev.filter((r) => r.id !== id);
      snapshotToSave = next;
      saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, next);
      try {
        window.dispatchEvent(new CustomEvent('ojt_monitoring_reports_updated'));
      } catch {}
      return next;
    });
    const canonical = await supabaseService
      .saveMonitoringReportsToStorage(snapshotToSave, {
        actorRole: 'instructor',
        deleteReportId: id,
      })
      .catch(() => null);
    if (Array.isArray(canonical)) {
      setMonitoringReports(canonical);
      saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, canonical);
    }
  }, [monitoringReports]);

  const reviewMonitoringReport = useCallback(
    async (id: string, instructorRemarks: string, status: 'reviewed' | 'acknowledged' = 'reviewed') => {
      setMonitoringReports((prev) => {
        const next = prev.map((r) =>
          r.id === id
            ? {
                ...r,
                instructorRemarks,
                status,
                reviewedByInstructorAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              }
            : r
        );
        saveToStorage(STORAGE_KEYS.MONITORING_REPORTS, next);
        supabaseService.saveMonitoringReportsToStorage(next).catch(() => {});
        try {
          window.dispatchEvent(new CustomEvent('ojt_monitoring_reports_updated'));
        } catch {}
        return next;
      });
    },
    []
  );

  const getTraineeMonitoringReports = useCallback(
    (traineeId: string) => {
      const cleanId = (traineeId || '').toLowerCase();
      return monitoringReports.filter(
        (r) =>
          r.targetTraineeId === 'all' ||
          r.traineeId === 'all' ||
          (r.traineeId && r.traineeId.toLowerCase() === cleanId) ||
          (r.studentId && r.studentId.toLowerCase() === cleanId) ||
          (r.targetTraineeId && r.targetTraineeId.toLowerCase() === cleanId)
      );
    },
    [monitoringReports]
  );

  const acknowledgeMonitoringReport = useCallback(async (id: string, feedback?: string) => {
    setMonitoringReports((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              isAcknowledgedByTrainee: true,
              traineeAcknowledgedAt: new Date().toISOString(),
              traineeFeedback: feedback || r.traineeFeedback,
              updatedAt: new Date().toISOString(),
            }
          : r
      )
    );
  }, []);

  // Trainee Self-Monitoring Reports handlers
  const addTraineeSelfMonitoringReport = useCallback(
    async (data: Omit<TraineeSelfMonitoringReport, 'id' | 'createdAt' | 'status'>): Promise<TraineeSelfMonitoringReport> => {
      const newSelfReport: TraineeSelfMonitoringReport = {
        ...data,
        id: `smr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        status: 'submitted',
        createdAt: new Date().toISOString(),
      };
      setTraineeSelfMonitoringReports((prev) => [newSelfReport, ...prev]);
      return newSelfReport;
    },
    []
  );

  const updateTraineeSelfMonitoringReport = useCallback(
    async (id: string, data: Partial<TraineeSelfMonitoringReport>) => {
      setTraineeSelfMonitoringReports((prev) =>
        prev.map((r) => (r.id === id ? { ...r, ...data } : r))
      );
    },
    []
  );

  const reviewTraineeSelfMonitoringReport = useCallback(
    async (id: string, instructorRemarks: string, status: 'reviewed' | 'acknowledged' = 'reviewed') => {
      setTraineeSelfMonitoringReports((prev) =>
        prev.map((r) =>
          r.id === id
            ? {
                ...r,
                instructorRemarks,
                status,
                reviewedByInstructorAt: new Date().toISOString(),
              }
            : r
        )
      );
    },
    []
  );

  const deleteTraineeSelfMonitoringReport = useCallback(async (id: string) => {
    setTraineeSelfMonitoringReports((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const getTraineeSelfReports = useCallback(
    (traineeId: string) => {
      return traineeSelfMonitoringReports.filter(
        (r) => r.traineeId === traineeId || r.studentId === traineeId
      );
    },
    [traineeSelfMonitoringReports]
  );

  // Accounts are global across academic years; records retain their own academic-year metadata.
  const filteredEmployees = React.useMemo(() => {
    if (currentUser?.role !== 'hte' && currentUser?.role !== 'host') return employees;
    return employees.map((employee) => ({ ...employee, course: '', section: undefined }));
  }, [employees, currentUser?.role]);
  // Keep historical report data in memory only, outside the offline punch sync.
  const [history, setHistory] = useState<{ key: string; rows: TimeRecord[] } | null>(null);
  const historyKey = currentUser?.role + '/' + currentUser?.id;
  const today = getDTRSessionDate();
  useEffect(() => {
    setHistory(null);
    if (!useSupabase || !currentUser?.id) return;
    const instructor = isInstructorSession(currentUser.role);
    if (!instructor && currentUser.role !== 'employee') return;
    const controller = new AbortController();
    fetchDtrHistory(supabase, today, instructor ? undefined : currentUser.id,
      supabaseService.transformSupabaseTimeRecord, controller.signal)
      .then(rows => {
        if (!controller.signal.aborted) setHistory({ key: historyKey, rows });
      })
      .catch(() => {
        if (!controller.signal.aborted) toast.warning('DTR history could not be loaded. Totals may be incomplete.');
      });
    return () => controller.abort();
  }, [useSupabase, currentUser?.id, currentUser?.role, historyKey, today]);
  const filteredTimeRecords = React.useMemo(() =>
    history?.key === historyKey ? withDtrHistory(timeRecords, history.rows) : timeRecords,
    [history, historyKey, timeRecords]);
  const filteredGeofenceZones = geofenceZones;
  const filteredEvaluations = evaluations;
  const filteredAnnouncements = announcements;
  const filteredHostFeedback = hostFeedback;

  return (
    <AppContext.Provider
      value={{
        currentUser,
        setCurrentUser,
        employees: filteredEmployees,
        timeRecords: filteredTimeRecords,
        geofenceZones: filteredGeofenceZones,
        settings,
        evaluations: filteredEvaluations,
        announcements: filteredAnnouncements,
        announcementSubmissions,
        announcementComments,
        requiredDocuments,
        requiredDocumentSubmissions,
        hostFeedback: filteredHostFeedback,
        hostSupervisors,
        login,
        loginWithOAuthUser,
        logout,
        tokenExpiresAt,
        tokenSecondsRemaining,
        refreshToken,
        refreshData,
        changeCurrentUserPassword,
        registerEmployee,
        updateEmployee,
        batchUpdateEmployees,
        updateHostSupervisor,
        deleteEmployee,
        approveAndDeployTrainee,
        approveEmployee,
        rejectEmployee,
        addTimeRecord,
        updateTimeRecord,
        approveTimeRecord,
        disapproveTimeRecord,
        getTodayRecord,
        getEmployeeRecords,
        updateGeofenceZones,
        addGeofenceZone,
        updateGeofenceZone,
        deleteGeofenceZone,
        updateSettings,
        getCurrentEmployee,
        addEvaluation,
        updateEvaluation,
        deleteEvaluation,
        getEmployeeEvaluation,
        addAnnouncement,
        updateAnnouncement,
        deleteAnnouncement,
        getActiveAnnouncements,
        submitAnnouncementResponse,
        getAnnouncementSubmission,
        deleteAnnouncementSubmission,
        getAnnouncementSubmissionStatus,
        addAnnouncementComment,
        getAnnouncementComments,
        deleteAnnouncementComment,
        addRequiredDocument,
        updateRequiredDocument,
        deleteRequiredDocument,
        getEmployeeRequiredDocuments,
        getRequirementStatus,
        getEmployeeRequirementSummary,
        submitRequiredDocument,
        getRequiredDocumentSubmission,
        addHostFeedback,
        updateHostFeedback,
        deleteHostFeedback,
        getEmployeeHostFeedback,
        getLatestHostFeedback,
        // Expose password helper so UI can set passwords when updating existing accounts
        setPasswordForEmail,
        syncAllAccountsAcrossAcademicYears,
        repairAndPersistDatabase,
        monthlyDttrs,
        saveMonthlyDttr,
        getMonthlyDttr,
        signMonthlyDttr,
        // Monitoring Reports
        monitoringReports,
        addMonitoringReport,
        updateMonitoringReport,
        deleteMonitoringReport,
        reviewMonitoringReport,
        getTraineeMonitoringReports,
        acknowledgeMonitoringReport,
        traineeSelfMonitoringReports,
        addTraineeSelfMonitoringReport,
        updateTraineeSelfMonitoringReport,
        reviewTraineeSelfMonitoringReport,
        deleteTraineeSelfMonitoringReport,
        getTraineeSelfReports,
        ...traineeRestrictions(currentUser?.role),
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}