import React, { useState, useMemo, useEffect } from 'react';
import {
  FileText,
  FileCheck,
  Shield,
  User,
  Upload,
  Trash2,
  Eye,
  Check,
  Clock,
  AlertTriangle,
  Download,
  Printer,
  X,
  ArrowLeft,
  CheckCircle2,
  RefreshCw,
  Info,
  Image as ImageIcon,
  File as FileGeneric,
  Paperclip,
  Search,
  Send,
  Files,
  Plus,
  Edit2,
  Sparkles,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useNavigate, Link } from 'react-router-dom';
import { toast } from 'sonner';

import { useApp } from '../store/AppContext';
import { TraineeDocuments, TraineeDocumentItem, TraineeDocumentFile } from '../types';
import { uploadDocumentToStorage, saveDocumentPassStatus, fetchEmployeeDocuments } from '../services/supabaseService';
import { REQUIRED_TRAINEE_DOCUMENTS, REQUIRED_TRAINEE_DOC_KEYS } from '../data/documentRequirements';
import { downloadDocument, getFileCategory, resolveSafeDocumentViewUrl } from '../utils/attachmentHelper';
import { logActivity } from '../services/activityLogService';
import { isTraineeEnrolledAndDeployed, hasRealUploadedDocFile } from '../utils/hteLocation';
import { getPaginationWindow } from '../utils/pagination';

export const STANDARD_REQUIRED_DOCS = REQUIRED_TRAINEE_DOCUMENTS;

export const COMMON_DOCUMENT_SUGGESTIONS = [
  { title: 'Barangay Clearance', desc: 'Official Barangay Clearance certificate for OJT internship deployment' },
  { title: 'Police Clearance', desc: 'National Police Clearance certificate' },
  { title: 'COVID-19 Vaccination Card', desc: 'Proof of COVID-19 vaccination / DOH VaxCert record' },
  { title: 'Certificate of Registration (COR)', desc: 'Official student Certificate of Registration for the current academic term' },
  { title: 'Good Moral Certificate', desc: 'Certificate of Good Moral Character from the Office of Student Affairs' },
  { title: 'Medical / Health Clearance', desc: 'Fit to Work / Medical Examination Clearance certificate' },
  { title: 'Student Accident Insurance', desc: 'Official student accident insurance policy or certificate of coverage' },
  { title: 'Special Order / Endorsement Memo', desc: 'College endorsement letter or departmental special order' },
];

export interface SubmitDialogFile {
  id: string;
  file?: File;
  name: string;
  size: number | string;
  previewUrl?: string;
  dataUrl?: string;
  fileUrl?: string;
  fileType?: string;
}

interface PreviewModalState {
  key?: string;
  title: string;
  subtitle?: string;
  fileName: string;
  dataUrl?: string;
  uploadedAt?: string;
  fileSize?: string | number;
  status: 'passed' | 'pending';
  description?: string;
  notes?: string;
  files?: TraineeDocumentFile[];
  activeFileIndex?: number;
}

interface SubmitDialogState {
  docKey: string;
  title: string;
  files: SubmitDialogFile[];
  description: string;
  notes: string;
  instructorDocName?: string;
  markAsPassed?: boolean;
}

export function Documents() {
  const navigate = useNavigate();
  const {
    currentUser,
    getCurrentEmployee,
    updateEmployee,
    getEmployeeRequiredDocuments,
    addRequiredDocument,
    updateRequiredDocument,
    deleteRequiredDocument,
    submitRequiredDocument,
    getRequiredDocumentSubmission,
    refreshData,
    settings,
  } = useApp();
  const employee = getCurrentEmployee();

  const [previewDoc, setPreviewDoc] = useState<PreviewModalState | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [submitDialog, setSubmitDialog] = useState<SubmitDialogState | null>(null);
  const [databaseDocs, setDatabaseDocs] = useState<TraineeDocuments | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'attached' | 'missing'>('all');
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [docPage, setDocPage] = useState(1);
  const [docPerPage, setDocPerPage] = useState(10);

  // Trainee can add more custom documents
  const [addDocDialog, setAddDocDialog] = useState<{
    title: string;
    description: string;
    notes: string;
    files: SubmitDialogFile[];
  } | null>(null);
  const [isAddingDoc, setIsAddingDoc] = useState(false);

  // Trainee can edit and update existing documents
  const [editDocDialog, setEditDocDialog] = useState<{
    docKey: string;
    title: string;
    description: string;
    notes: string;
    files: SubmitDialogFile[];
    isCustom: boolean;
  } | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const hasLocalDocMutationRef = React.useRef(false);

  // Proactively fetch latest institutional & departmental requirements posted by instructor on mount
  useEffect(() => {
    refreshData?.({ force: true } as any)?.catch?.(() => {});
  }, []);

  // Listen for real-time document requirements updates from instructor
  useEffect(() => {
    const handleUpdate = () => {
      refreshData?.({ force: true } as any)?.catch?.(() => {});
    };
    window.addEventListener('ojt_required_documents_updated', handleUpdate);
    window.addEventListener('ojt_template_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('ojt_required_documents_updated', handleUpdate);
      window.removeEventListener('ojt_template_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  // Sync authoritative documents from server on mount or user change (respecting edits & deletions without resurrecting old files!)
  useEffect(() => {
    const empId = employee?.id || employee?.employeeId || currentUser?.employeeId || currentUser?.id;
    if (!empId) return;

    fetchEmployeeDocuments(empId, true)
      .then((res) => {
        if (hasLocalDocMutationRef.current) return;
        if (res && typeof res.documents === 'object') {
          const authoritativeDocs: TraineeDocuments = { ...(res.documents || {}) };
          setDatabaseDocs(authoritativeDocs);
          if (employee) {
            updateEmployee(employee.id, {
              submittedDocuments: authoritativeDocs,
              documentsPassed: res.documentsPassed ?? employee.documentsPassed,
              documentsStatus: res.documentsStatus ?? employee.documentsStatus,
            });
          }
        }
      })
      .catch((err) => console.warn('Failed to fetch documents from database on load:', err));
  }, [employee?.id, currentUser?.employeeId, currentUser?.id]);

  const submittedDocs: TraineeDocuments = useMemo(() => {
    // Once databaseDocs is hydrated or mutated locally (upload/edit/replace/delete), databaseDocs is authoritative
    // so deleted keys or removed sub-files in employee.submittedDocuments never reappear!
    if (databaseDocs !== null) {
      return databaseDocs;
    }
    return employee?.submittedDocuments || {};
  }, [employee?.submittedDocuments, databaseDocs]);

  // Helper to safely get document item supporting legacy aliases
  const getDocItem = (key: string): TraineeDocumentItem | undefined => {
    if (submittedDocs[key]) return submittedDocs[key];
    if (key === 'consent' && submittedDocs.parent_consent) return submittedDocs.parent_consent;
    if (key === 'moa' && (submittedDocs.memorandum || submittedDocs.moa)) return submittedDocs.memorandum || submittedDocs.moa;
    if (key === 'medical' && submittedDocs.clearance) return submittedDocs.clearance;
    if (key === 'endorsement' && (submittedDocs.endorsement_letter || submittedDocs.endorsementLetter)) return submittedDocs.endorsement_letter || submittedDocs.endorsementLetter;
    if (key === 'application' && (submittedDocs.applicationForm || submittedDocs.application_letter || submittedDocs.applicationLetter)) return submittedDocs.applicationForm || submittedDocs.application_letter || submittedDocs.applicationLetter;
    if (key === 'trainingPlan' && submittedDocs.training_plan) return submittedDocs.training_plan;
    if (key === 'internshipAgreement' && submittedDocs.agreement) return submittedDocs.agreement;
    // Check case-insensitive key
    const foundKey = Object.keys(submittedDocs).find((k) => k.toLowerCase() === key.toLowerCase());
    return foundKey ? submittedDocs[foundKey] : undefined;
  };

  const targetEmpLookup = employee?.id || currentUser?.employeeId || currentUser?.id || 'all';
  const customRequiredDocs = getEmployeeRequiredDocuments(targetEmpLookup);
  const allDocRequirements = useMemo(() => {
    // 1. Process standard 10 documents and enrich with any instructor-uploaded template
    const list: any[] = STANDARD_REQUIRED_DOCS.map((std) => {
      // Find matching instructor template from customRequiredDocs
      const customMatch = customRequiredDocs.find((c) =>
        c.targetRequirementKey === std.key ||
        c.id === std.id ||
        c.id === `req-${std.key}-${employee?.id}` ||
        c.title.toLowerCase().trim() === std.title.toLowerCase().trim()
      );

      // Check localStorage for template cached by instructor
      let cachedTemplateUrl = '';
      let cachedTemplateName = '';
      let cachedTemplateSize: number | string = 0;
      let cachedTemplateNotes = '';
      let cachedTemplateFiles: TraineeDocumentFile[] | undefined = undefined;
      try {
        const storedStr = localStorage.getItem(`ojt_template_${std.key}`) || localStorage.getItem(`ojt_instructor_doc_files_${std.key}`);
        if (storedStr) {
          const stored = JSON.parse(storedStr);
          cachedTemplateUrl = stored.url || stored.fileUrl || stored.dataUrl || '';
          cachedTemplateName = stored.name || stored.fileName || '';
          cachedTemplateSize = stored.size || 0;
          cachedTemplateNotes = stored.notes || '';
          if (Array.isArray(stored.files) && stored.files.length > 0) {
            cachedTemplateFiles = stored.files;
          }
        }
      } catch {}

      const instructorFiles =
        customMatch?.files && customMatch.files.length > 0
          ? customMatch.files
          : cachedTemplateFiles;
      const fileUrl =
        customMatch?.fileUrl ||
        customMatch?.dataUrl ||
        customMatch?.templateUrl ||
        instructorFiles?.[0]?.fileUrl ||
        instructorFiles?.[0]?.dataUrl ||
        cachedTemplateUrl;
      const fileName =
        customMatch?.fileName ||
        customMatch?.templateName ||
        instructorFiles?.[0]?.name ||
        cachedTemplateName;
      const fileSize = customMatch?.fileSize || instructorFiles?.[0]?.size || cachedTemplateSize;
      const notes = customMatch?.notes || customMatch?.description || cachedTemplateNotes;

      return {
        ...std,
        custom: false,
        maxFileSize: customMatch?.maxFileSize,
        allowedFileTypes: customMatch?.allowedFileTypes,
        instructorDoc: fileUrl || (instructorFiles && instructorFiles.length > 0)
          ? {
              fileName: fileName || `${std.title}_Template.pdf`,
              fileUrl: fileUrl || '',
              dataUrl: customMatch?.dataUrl || fileUrl || '',
              fileSize,
              notes,
              uploadedAt: customMatch?.createdAt,
              files: instructorFiles,
            }
          : undefined,
      };
    });

    // 2. Add custom requirements added by the instructor or trainee
    for (const custom of customRequiredDocs) {
      const isAlreadyCovered = list.some((d) => {
        return (
          d.key === custom.id ||
          d.id === custom.id ||
          custom.targetRequirementKey === d.key ||
          d.title.toLowerCase().trim() === custom.title.toLowerCase().trim()
        );
      });

      if (!isAlreadyCovered) {
        let customFiles = custom.files;
        let customFileUrl = custom.fileUrl || custom.dataUrl || custom.templateUrl;
        let customFileName = custom.fileName || custom.templateName;
        if ((!customFiles || customFiles.length === 0 || !customFileUrl) && typeof window !== 'undefined') {
          try {
            const cachedStr =
              localStorage.getItem(`ojt_instructor_doc_files_${custom.id}`) ||
              localStorage.getItem(`ojt_template_${custom.id}`);
            if (cachedStr) {
              const parsed = JSON.parse(cachedStr);
              if (!customFileUrl) customFileUrl = parsed.fileUrl || parsed.dataUrl || parsed.url;
              if (!customFileName) customFileName = parsed.fileName || parsed.name;
              if ((!customFiles || customFiles.length === 0) && Array.isArray(parsed.files)) {
                customFiles = parsed.files;
              }
            }
          } catch {}
        }
        list.push({
          key: custom.id as any,
          id: custom.id,
          num: String(list.length + 1),
          title: custom.title,
          subtitle: custom.notes || 'Additional Document',
          desc: custom.description || 'Departmental or student uploaded credential for OJT compliance.',
          icon: FileText,
          color: 'from-violet-600 to-indigo-700',
          badgeColor: 'bg-violet-100 text-violet-800 border-violet-200',
          custom: true,
          dueDate: custom.dueDate,
          maxFileSize: custom.maxFileSize,
          allowedFileTypes: custom.allowedFileTypes,
          targetCourse: custom.targetCourse,
          traineeAdded: Boolean(custom.employeeId && custom.employeeId !== 'all' && custom.uploadedBy !== 'Instructor'),
          instructorDoc:
            customFileUrl || (customFiles && customFiles.length > 0)
              ? {
                  fileName: customFileName || customFiles?.[0]?.name || `${custom.title}.pdf`,
                  fileUrl: (customFileUrl || customFiles?.[0]?.fileUrl || customFiles?.[0]?.dataUrl || '')!,
                  dataUrl: custom.dataUrl || customFileUrl || customFiles?.[0]?.dataUrl,
                  fileSize: custom.fileSize || customFiles?.[0]?.size,
                  notes: custom.notes,
                  uploadedAt: custom.createdAt,
                  files: customFiles,
                }
              : undefined,
        });
      }
    }

    // 3. Also include any extra custom documents present in submittedDocs that are not in list
    for (const [key, docItem] of Object.entries(submittedDocs)) {
      if (!docItem || typeof docItem !== 'object') continue;
      const itemTitle = String((docItem as any).title || '').toLowerCase().trim();
      const isCovered = list.some(
        (d) =>
          d.key === key ||
          d.id === key ||
          (itemTitle && d.title.toLowerCase().trim() === itemTitle)
      );
      const isAlias = [
        'parent_consent',
        'memorandum',
        'clearance',
        'endorsement_letter',
        'endorsementLetter',
        'applicationForm',
        'application_letter',
        'applicationLetter',
        'training_plan',
        'agreement',
      ].includes(key);
      if (!isCovered && !isAlias) {
        list.push({
          key: key as any,
          id: key,
          num: String(list.length + 1),
          title: (docItem as any).title || docItem.name || 'Additional Document',
          subtitle: docItem.notes || 'Additional Document',
          desc: docItem.description || 'Additional submitted compliance document.',
          icon: FileText,
          color: 'from-emerald-600 to-teal-700',
          badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200',
          custom: true,
          traineeAdded: true,
        });
      }
    }

    return list;
  }, [customRequiredDocs, employee?.id, submittedDocs]);

  const standardDocRequirements = useMemo(
    () => allDocRequirements.filter((item) => !item.custom && !item.traineeAdded),
    [allDocRequirements]
  );

  const totalRequired = standardDocRequirements.length;
  const uploadedCount = standardDocRequirements.filter((k) => {
    const doc = getDocItem(k.key);
    return Boolean(doc?.dataUrl || doc?.name || doc?.fileUrl);
  }).length;
  const passedCount = standardDocRequirements.filter((k) => {
    const doc = getDocItem(k.key);
    return doc?.status === 'passed' && Boolean(doc?.dataUrl || doc?.name || doc?.fileUrl);
  }).length;
  const isAllPassed =
    uploadedCount === totalRequired &&
    (passedCount === totalRequired || (employee?.documentsPassed === true && employee?.documentsStatus === 'passed'));
  const isPendingVerification =
    !isAllPassed &&
    (employee?.documentsPassed === false ||
      employee?.documentsStatus === 'pending' ||
      employee?.documentsStatus === 'partial' ||
      employee?.documentsStatus === 'incomplete' ||
      uploadedCount < totalRequired);
  const isSubmittedAwaitingReview = uploadedCount === totalRequired && !isAllPassed;
  const missingDocs = useMemo(() => {
    return standardDocRequirements.filter((item) => {
      const doc = getDocItem(item.key);
      return !doc?.dataUrl && !doc?.name && !doc?.fileUrl;
    });
  }, [standardDocRequirements, submittedDocs]);
  const missingCount = missingDocs.length;
  const progressPercent = totalRequired > 0 ? Math.round((uploadedCount / totalRequired) * 100) : 100;

  const filteredDocRequirements = useMemo(() => {
    return allDocRequirements.filter((item) => {
      const doc = getDocItem(item.key);
      const hasFile = Boolean(doc?.dataUrl || doc?.name || doc?.fileUrl);

      // Status filter
      if (statusFilter === 'attached' && !hasFile) return false;
      if (statusFilter === 'missing' && hasFile) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchTitle = item.title?.toLowerCase().includes(q);
        const matchDesc = item.desc?.toLowerCase().includes(q);
        const matchNum = String(item.num || '').includes(q);
        const matchFile = doc?.name?.toLowerCase().includes(q);
        const matchInstructor = (item as any).instructorDoc?.fileName?.toLowerCase().includes(q);
        return Boolean(matchTitle || matchDesc || matchNum || matchFile || matchInstructor);
      }

      return true;
    });
  }, [allDocRequirements, submittedDocs, statusFilter, searchQuery]);

  useEffect(() => {
    setDocPage(1);
  }, [statusFilter, searchQuery, docPerPage]);

  const totalDocPages = Math.max(1, Math.ceil(filteredDocRequirements.length / docPerPage));
  const safeDocPage = Math.min(docPage, totalDocPages);
  const paginatedDocRequirements = useMemo(() => {
    const start = (safeDocPage - 1) * docPerPage;
    return filteredDocRequirements.slice(start, start + docPerPage);
  }, [filteredDocRequirements, safeDocPage, docPerPage]);

  const resolveDocDataUrl = (docKey: string, docItem?: TraineeDocumentItem): string => {
    const isBadUrl = (u?: string) =>
      !u ||
      typeof u !== 'string' ||
      u.includes('NoSuchKey') ||
      u.includes('NoSuchBucket') ||
      u.includes('Bucket not found') ||
      u.includes('statusCode') ||
      u.includes('documents/unassigned/moa_');
    const empId = employee?.id || employee?.employeeId || currentUser?.employeeId || '';

    // 1. If docItem has valid base64 dataUrl, use it immediately (zero network failure)
    if (docItem?.dataUrl && !isBadUrl(docItem.dataUrl)) {
      if (docItem.dataUrl.startsWith('data:') || docItem.dataUrl.startsWith('blob:')) {
        return docItem.dataUrl;
      }
    }

    // 2. Check dedicated base64 cache in sessionStorage or localStorage
    try {
      const b64 =
        sessionStorage.getItem(`ojt_doc_base64_${empId}_${docKey}`) ||
        sessionStorage.getItem(`ojt_doc_base64_${docKey}`) ||
        localStorage.getItem(`ojt_doc_base64_${empId}_${docKey}`) ||
        localStorage.getItem(`ojt_doc_base64_${docKey}`);
      if (b64 && (b64.startsWith('data:') || b64.startsWith('blob:'))) {
        return b64;
      }
    } catch {}

    // 3. If docItem has a working remote URL (fileUrl or dataUrl), use it
    if ((docItem as any)?.fileUrl && !isBadUrl((docItem as any).fileUrl)) return (docItem as any).fileUrl;
    if (docItem?.dataUrl && !isBadUrl(docItem.dataUrl)) return docItem.dataUrl;

    // 4. Check dedicated URL cache in localStorage
    try {
      const storedUrl =
        localStorage.getItem(`ojt_doc_url_${empId}_${docKey}`) ||
        localStorage.getItem(`ojt_doc_url_${docKey}`);
      if (storedUrl && !isBadUrl(storedUrl)) return storedUrl;
    } catch {}

    // 5. Check general localStorage cache
    try {
      const cached =
        localStorage.getItem(`ojt_doc_${empId}_${docKey}`) ||
        localStorage.getItem(`ojt_doc_${docKey}`) ||
        localStorage.getItem(`ojt_doc_current_${docKey}`);
      if (cached && !isBadUrl(cached)) return cached;
    } catch {}

    return '';
  };

  /**
   * Resolves all attached files/images for a document from `doc.files`,
   * local shared cache, and `getRequiredDocumentSubmission` so multi-file
   * uploads are always visible and individually viewable.
   */
  const resolveDocFiles = (docKey: string, docItem?: TraineeDocumentItem): TraineeDocumentFile[] => {
    if (!docItem) return [];
    const empId = employee?.id || employee?.employeeId || currentUser?.employeeId || currentUser?.id || '';

    let cachedFiles: TraineeDocumentFile[] | null = null;
    try {
      const raw =
        localStorage.getItem(`ojt_shared_doc_files_${empId}_${docKey}`) ||
        (employee?.employeeId ? localStorage.getItem(`ojt_shared_doc_files_${employee.employeeId}_${docKey}`) : null) ||
        localStorage.getItem(`ojt_shared_doc_files_${docKey}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          cachedFiles = parsed;
        }
      }
    } catch {}

    const sub = empId ? getRequiredDocumentSubmission?.(docKey, empId) : null;
    const subFiles = sub?.files && Array.isArray(sub.files) && sub.files.length > 0 ? sub.files : null;

    // `docItem.files` (from authoritative submittedDocuments) always takes precedence so edited/removed files reflect immediately!
    let baseFiles: TraineeDocumentFile[] | null =
      Array.isArray(docItem.files) && docItem.files.length > 0
        ? docItem.files
        : cachedFiles && cachedFiles.length > 0
        ? cachedFiles
        : subFiles;

    if (!baseFiles || baseFiles.length === 0) {
      const fallbackUrl = resolveDocDataUrl(docKey, docItem);
      if (!docItem.name && !fallbackUrl) return [];
      baseFiles = [
        {
          id: 'file-0',
          name: docItem.name || `${docKey}_document.pdf`,
          size: docItem.size,
          dataUrl: fallbackUrl,
          fileUrl: resolveSafeDocumentViewUrl(fallbackUrl),
          fileType: docItem.fileType,
          uploadedAt: docItem.uploadedAt,
        },
      ];
    }

    return baseFiles.map((f, idx) => {
      const cachedMatch = cachedFiles?.[idx] || cachedFiles?.find((cf) => cf.name === f.name);
      const subMatch = subFiles?.[idx] || subFiles?.find((sf) => sf.name === f.name);
      let fileDataUrl =
        f.fileUrl ||
        f.dataUrl ||
        cachedMatch?.fileUrl ||
        cachedMatch?.dataUrl ||
        subMatch?.fileUrl ||
        subMatch?.dataUrl ||
        '';
      if (!fileDataUrl) {
        try {
          fileDataUrl =
            sessionStorage.getItem(`ojt_doc_base64_${empId}_${docKey}_${idx}`) ||
            localStorage.getItem(`ojt_doc_base64_${empId}_${docKey}_${idx}`) ||
            (idx === 0 ? resolveDocDataUrl(docKey, docItem) : '');
        } catch {}
      }
      const safeViewUrl = resolveSafeDocumentViewUrl(fileDataUrl);
      return {
        ...f,
        id: f.id || `file-${idx}`,
        name: f.name || `Attachment ${idx + 1}`,
        dataUrl: fileDataUrl || safeViewUrl,
        fileUrl: safeViewUrl || fileDataUrl,
      };
    });
  };

  const ALLOWED_MIME = [
    'application/pdf',
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/jfif',
    'image/pjpeg',
    'image/bmp',
    'image/heic',
    'image/heif',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/octet-stream',
    'application/x-zip-compressed',
    'application/vnd.ms-word',
  ];
  const ALLOWED_EXT = /\.(pdf|jpg|jpeg|jfif|png|webp|heic|heif|bmp|doc|docx|docs|odt|rtf|txt)$/i;

  const isFileTypeAllowed = (file: File, allowedTypes?: string[]): { allowed: boolean; reason?: string } => {
    const ext = '.' + (file.name.split('.').pop() || '').toLowerCase();
    const mime = (file.type || '').toLowerCase();

    // Check if it's an image (JPG, JPEG, PNG, WEBP, JFIF, BMP, HEIC, HEIF, IMG, image/*)
    const isImage =
      mime.startsWith('image/') ||
      /\.(jpg|jpeg|jfif|png|webp|bmp|heic|heif|img|gif)$/i.test(file.name);

    // Check if it's a PDF
    const isPdf =
      mime === 'application/pdf' ||
      /\.pdf$/i.test(file.name);

    // Check if it's a Word document or document file (DOC, DOCX, DOCS, RTF, ODT, TXT)
    const isDoc =
      mime.includes('word') ||
      mime.includes('officedocument') ||
      mime === 'application/msword' ||
      /\.(doc|docx|docs|dot|dotx|rtf|odt|txt)$/i.test(file.name);

    // Baseline validation: must be an image, PDF, or Word/office document
    if (!isImage && !isPdf && !isDoc && !ALLOWED_MIME.includes(file.type) && !ALLOWED_EXT.test(file.name)) {
      return {
        allowed: false,
        reason: `Unsupported file type: "${file.name.split('.').pop()?.toUpperCase() || 'Unknown'}". Accepted formats: Pictures (JPG, PNG, WEBP), PDF, and Word documents (DOC, DOCX).`,
      };
    }

    // If no specific restrictions were set by the instructor, allow any valid image, PDF, or Word doc
    if (!allowedTypes || allowedTypes.length === 0) {
      return { allowed: true };
    }

    // Normalize instructor allowed types (e.g. ['.pdf', '.docx', '.png', '.jpg'] -> ['pdf', 'docx', 'png', 'jpg'])
    const normTypes = allowedTypes.map((t) => t.replace(/^\./, '').toLowerCase().trim());

    const allowsAnyImage = normTypes.some((t) => ['jpg', 'jpeg', 'png', 'webp', 'image', 'images', 'img', 'picture', 'pictures', 'bmp', 'heic'].includes(t));
    const allowsAnyPdf = normTypes.some((t) => t === 'pdf');
    const allowsAnyDoc = normTypes.some((t) => ['doc', 'docx', 'docs', 'word'].includes(t));

    if (isImage && allowsAnyImage) return { allowed: true };
    if (isPdf && allowsAnyPdf) return { allowed: true };
    if (isDoc && allowsAnyDoc) return { allowed: true };

    const directMatch = normTypes.some((t) => ext === `.${t}` || mime.includes(t));
    if (directMatch) return { allowed: true };

    return {
      allowed: false,
      reason: `Unsupported format: "${file.name.split('.').pop()?.toUpperCase()}". The instructor requires this document to be: ${allowedTypes.join(', ').toUpperCase()}`,
    };
  };

  // Eager background upload map: starts uploading to Supabase Storage the instant a file is selected in any dialog
  const inflightDocUploadsRef = React.useRef<Map<string, Promise<string>>>(new Map());

  const preuploadSelectedFile = (docKey: string, item: SubmitDialogFile) => {
    if (!item.file || !item.id || inflightDocUploadsRef.current.has(item.id)) return;
    const empId = employee?.id || employee?.employeeId || currentUser?.employeeId || currentUser?.id || 'trainee';
    const promise = Promise.race([
      uploadDocumentToStorage(empId, `${docKey}_${Date.now()}`, item.file, item.file.name),
      new Promise<string>((_, reject) => setTimeout(() => reject(new Error('Storage upload timed out')), 30000)),
    ])
      .then((url) => (url && url.startsWith('http') && !url.includes('NoSuchKey') ? url : ''))
      .catch(() => '');
    inflightDocUploadsRef.current.set(item.id, promise);
  };

  const onSelectFiles = (
    docKey: string,
    title: string,
    fileList: FileList | File[] | null,
    instructorDocName?: string,
    isAppending: boolean = false
  ) => {
    if (!fileList || fileList.length === 0) return;
    const rawFiles = Array.from(fileList);

    const targetReq = allDocRequirements.find((d) => d.key === docKey || d.id === docKey);
    const maxBytes = targetReq?.maxFileSize || 10 * 1024 * 1024;
    const maxMB = Math.round(maxBytes / (1024 * 1024)) || 10;

    const validFiles: SubmitDialogFile[] = [];
    for (const file of rawFiles) {
      const check = isFileTypeAllowed(file, targetReq?.allowedFileTypes);
      if (!check.allowed) {
        toast.error(`"${file.name}": ${check.reason || 'Unsupported format'}`);
        continue;
      }
      if (file.size < 200) {
        toast.error(`"${file.name}": File is empty or corrupted (under 200 bytes).`);
        continue;
      }
      if (file.size > maxBytes) {
        toast.error(`"${file.name}": File size (${(file.size / (1024 * 1024)).toFixed(1)}MB) exceeds limit of ${maxMB}MB.`);
        continue;
      }

      const fileObj: SubmitDialogFile = {
        id: `file-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        file,
        name: file.name,
        size: file.size,
        fileType: file.type || 'application/octet-stream',
      };
      preuploadSelectedFile(docKey, fileObj);
      validFiles.push(fileObj);
    }

    if (validFiles.length === 0) return;

    let baseFiles: SubmitDialogFile[] = [];
    const existingDoc = getDocItem(docKey) || submittedDocs[docKey];
    if (isAppending && existingDoc) {
      const existingResolved = resolveDocFiles(docKey, existingDoc);
      if (existingResolved.length > 0) {
        baseFiles = existingResolved.map((f, i) => ({
          id: f.id || `prev-${i}`,
          name: f.name,
          size: f.size || 0,
          dataUrl: f.dataUrl,
          fileUrl: f.fileUrl,
          fileType: f.fileType,
        }));
      }
    }

    const allFiles = [...baseFiles, ...validFiles];

    setSubmitDialog({
      docKey,
      title,
      files: allFiles,
      description:
        submittedDocs[docKey]?.description ||
        (instructorDocName ? `Submitted compliance for ${title} based on instructor requirement.` : ''),
      notes: submittedDocs[docKey]?.notes || '',
      instructorDocName,
      markAsPassed: false,
    });
  };

  const handleDialogAddMoreFiles = (fileList: FileList | null) => {
    if (!fileList || !submitDialog) return;
    const targetReq = allDocRequirements.find(
      (d) => d.key === submitDialog.docKey || d.id === submitDialog.docKey
    );
    const maxBytes = targetReq?.maxFileSize || 10 * 1024 * 1024;
    const maxMB = Math.round(maxBytes / (1024 * 1024)) || 10;

    const validFiles: SubmitDialogFile[] = [];
    for (const file of Array.from(fileList)) {
      const check = isFileTypeAllowed(file, targetReq?.allowedFileTypes);
      if (!check.allowed) {
        toast.error(`"${file.name}": ${check.reason || 'Unsupported format'}`);
        continue;
      }
      if (file.size < 200) {
        toast.error(`"${file.name}": File is empty or corrupted.`);
        continue;
      }
      if (file.size > maxBytes) {
        toast.error(`"${file.name}": File exceeds ${maxMB}MB limit.`);
        continue;
      }
      const fileObj: SubmitDialogFile = {
        id: `add-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        file,
        name: file.name,
        size: file.size,
        fileType: file.type || 'application/octet-stream',
      };
      preuploadSelectedFile(submitDialog?.docKey || 'custom_doc', fileObj);
      validFiles.push(fileObj);
    }

    if (validFiles.length > 0) {
      setSubmitDialog({
        ...submitDialog,
        files: [...submitDialog.files, ...validFiles],
      });
      toast.success(`Added ${validFiles.length} file${validFiles.length > 1 ? 's' : ''} to upload list.`);
    }
  };

  const handleDialogRemoveFile = (index: number) => {
    if (!submitDialog) return;
    const updated = submitDialog.files.filter((_, i) => i !== index);
    if (updated.length === 0) {
      setSubmitDialog(null);
    } else {
      setSubmitDialog({
        ...submitDialog,
        files: updated,
      });
    }
  };

  const handlePreviewDoc = (docKey: string, doc: TraineeDocumentItem, item: any, initialActiveIndex: number = 0) => {
    const resolved = resolveDocFiles(docKey, doc);
    const filesList: TraineeDocumentFile[] =
      resolved.length > 0
        ? resolved
        : [
            {
              id: 'file-1',
              name: doc.name || `${item.key}_document.pdf`,
              size: doc.size,
              dataUrl: resolveDocDataUrl(docKey, doc),
              fileUrl: resolveSafeDocumentViewUrl(resolveDocDataUrl(docKey, doc)),
              fileType: doc.fileType,
              uploadedAt: doc.uploadedAt,
            },
          ];

    const safeIndex = Math.min(Math.max(0, initialActiveIndex), filesList.length - 1);
    const activeFile = filesList[safeIndex] || filesList[0];
    const initialUrl = resolveSafeDocumentViewUrl(activeFile.fileUrl || activeFile.dataUrl || resolveDocDataUrl(docKey, doc));

    setPreviewDoc({
      key: docKey,
      title: item.title,
      subtitle: item.subtitle,
      fileName: activeFile.name,
      dataUrl: initialUrl,
      uploadedAt: doc.uploadedAt,
      fileSize: activeFile.size || doc.size,
      status: doc.status === 'passed' ? 'passed' : 'pending',
      description: doc.description,
      notes: doc.notes,
      files: filesList,
      activeFileIndex: safeIndex,
    });
  };

  const handleDragOver = (e: React.DragEvent, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverKey(key);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverKey(null);
  };

  const handleDrop = (e: React.DragEvent, item: any) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverKey(null);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onSelectFiles(item.key, item.title, e.dataTransfer.files, item.instructorDoc?.fileName);
    }
  };

  const handleFileUpload = async (
    docKey: string,
    dialogFiles: SubmitDialogFile[],
    customDescription?: string,
    customNotes?: string,
    markAsPassed: boolean = false
  ) => {
    if (!dialogFiles || dialogFiles.length === 0) {
      toast.error('Please select at least one file to upload.');
      return;
    }

    hasLocalDocMutationRef.current = true;
    setUploadingKey(docKey);
    const meta = allDocRequirements.find((d) => d.key === docKey || d.id === docKey);
    const empId = employee?.id || employee?.employeeId || currentUser?.employeeId || currentUser?.id || '';
    const targetEmpId = employee?.id || employee?.employeeId || currentUser?.employeeId || currentUser?.id || '';
    const uploadedAtIso = new Date().toISOString();
    const passStatus: 'passed' | 'submitted' = markAsPassed ? 'passed' : 'submitted';
    const cleanDescription = (customDescription ?? submittedDocs[docKey]?.description ?? '').trim();
    const cleanNotes = (customNotes ?? submittedDocs[docKey]?.notes ?? '').trim();
    const baseSubmittedDocs = { ...submittedDocs };
    const isReplacingExisting = Boolean(baseSubmittedDocs[docKey]);

    try {
      // 1. Instant optimistic UI update (< 20ms) using local object URLs so modal closes with zero delay
      const optimisticFiles: TraineeDocumentFile[] = dialogFiles.map((item, idx) => {
        const previewUrl = item.file ? URL.createObjectURL(item.file) : item.fileUrl || item.dataUrl || '';
        return {
          id: item.id || `file-${Date.now()}-${idx}`,
          name: item.name,
          size: item.size,
          dataUrl: item.dataUrl || previewUrl,
          fileUrl: item.fileUrl || previewUrl,
          fileType: item.fileType || item.file?.type || 'application/octet-stream',
          uploadedAt: uploadedAtIso,
        };
      });

      const applyDocState = (filesToApply: TraineeDocumentFile[], persistRemote: boolean) => {
        const primaryFile = filesToApply[0];
        const count = filesToApply.length;
        const displayName = count > 1 ? `${count} Files (${primaryFile.name})` : primaryFile.name;
        const totalBytes = filesToApply.reduce((sum, f) => sum + (Number(f.size) || 0), 0);

        const docItem: TraineeDocumentItem = {
          name: displayName,
          size: totalBytes,
          dataUrl: primaryFile.dataUrl,
          fileUrl: primaryFile.fileUrl,
          fileType: primaryFile.fileType,
          uploadedAt: uploadedAtIso,
          status: passStatus,
          description: cleanDescription,
          notes: cleanNotes,
          source: 'portal',
          files: filesToApply,
        };

        const updatedDocs: TraineeDocuments = {
          ...baseSubmittedDocs,
          [docKey]: docItem,
        };

        const newUploadedCount = standardDocRequirements.filter((k) => {
          const item = k.key === docKey ? docItem : updatedDocs[k.key];
          return Boolean(item?.dataUrl || item?.name || item?.fileUrl);
        }).length;
        const allDocsPassed =
          newUploadedCount === totalRequired &&
          standardDocRequirements.every((k) => (k.key === docKey ? docItem : updatedDocs[k.key])?.status === 'passed');
        const finalDocStatus = allDocsPassed ? 'passed' : 'submitted';

        try {
          const serializedFiles = JSON.stringify(filesToApply);
          localStorage.setItem(`ojt_shared_doc_files_${targetEmpId}_${docKey}`, serializedFiles);
          localStorage.setItem(`ojt_shared_doc_files_${docKey}`, serializedFiles);
          if (employee?.employeeId) {
            localStorage.setItem(`ojt_shared_doc_files_${employee.employeeId}_${docKey}`, serializedFiles);
          }
        } catch {}

        setDatabaseDocs({ ...updatedDocs });

        // Persist to BOTH local employee context AND /api/documents (+ live Realtime broadcast to Instructor)
        if (persistRemote) {
          const canonicalEmpId = employee?.id || targetEmpId;
          if (employee) {
            updateEmployee(employee.id, {
              submittedDocuments: updatedDocs,
              documentsPassed: allDocsPassed,
              documentsStatus: finalDocStatus,
            });
          }

          if (canonicalEmpId) {
            submitRequiredDocument(meta?.id || docKey, canonicalEmpId, {
              fileName: displayName,
              fileUrl: primaryFile.fileUrl || primaryFile.dataUrl,
              fileDataUrl: primaryFile.dataUrl,
              fileSize: totalBytes,
              fileType: primaryFile.fileType,
              files: filesToApply,
              note: (customNotes ?? '').trim(),
              notes: (customDescription ?? '').trim(),
              skipRemoteEmployeeSync: true,
            } as any);

            // Always persist via dedicated /api/documents endpoint + trainee_documents_store.json + live broadcast so Instructor sees it immediately
            saveDocumentPassStatus(canonicalEmpId, {
              docKey,
              isEdit: isReplacingExisting,
              replaceSubmittedDocuments: true,
              status: passStatus,
              allPassed: allDocsPassed,
              documentsStatus: finalDocStatus,
              submittedDocuments: updatedDocs,
              documentItem: docItem,
            }).catch(console.warn);
          }
        }

        if (targetEmpId) {
          try {
            window.dispatchEvent(
              new CustomEvent('ojt_document_submitted', {
                detail: {
                  employeeId: targetEmpId,
                  studentName: employee?.name || currentUser?.name || '',
                  action: isReplacingExisting ? 'edited' : 'uploaded',
                  docKey,
                  docTitle: meta?.title || docKey,
                  replaceSubmittedDocuments: true,
                  submittedDocuments: updatedDocs,
                  documentItem: docItem,
                  documentsPassed: allDocsPassed,
                  documentsStatus: finalDocStatus,
                  submittedAt: docItem.uploadedAt,
                  filesCount: count,
                },
              })
            );
          } catch {}
        }

        return { count };
      };

      const { count } = applyDocState(optimisticFiles, !dialogFiles.some((d) => Boolean(d.file)));

      logActivity({
        type: 'document_upload',
        title: `Document Uploaded: ${meta?.title || docKey}`,
        description: `Submitted ${count} file${count > 1 ? 's' : ''} [${optimisticFiles.map((f) => f.name).join(', ')}] for compliance verification`,
        userId: targetEmpId,
        userName: employee?.name || currentUser?.name || 'Trainee',
        userRole: 'employee',
      });

      // Immediately close dialog & unblock UI while parallel cloud upload finishes in background
      setUploadingKey(null);
      setSubmitDialog(null);

      toast.success(
        markAsPassed
          ? `${meta?.title || 'Document'} (${count} file${count > 1 ? 's' : ''}) recorded!`
          : `✓ "${meta?.title || 'Document'}" (${count} file${count > 1 ? 's' : ''}) submitted to your Instructor for review!`
      );

      // 2. Parallel background upload + compression for all selected files
      if (dialogFiles.some((d) => Boolean(d.file))) {
        void Promise.all(
          dialogFiles.map(async (item, idx): Promise<TraineeDocumentFile> => {
            if (!item.file) {
              return optimisticFiles[idx];
            }

            // Only read small files (< 350KB) as base64 fallback; large PDFs/DOCX use native blob: + Storage HTTP URLs (zero main-thread freeze!)
            const readDataUrlPromise =
              item.file.size <= 350 * 1024
                ? new Promise<string>((resolve) => {
                    const reader = new FileReader();
                    reader.onload = (e) => resolve((e.target?.result as string) || '');
                    reader.onerror = () => resolve('');
                    reader.readAsDataURL(item.file!);
                  })
                : Promise.resolve('');

            const prestarted = item.id ? inflightDocUploadsRef.current.get(item.id) : undefined;
            const uploadRemotePromise =
              prestarted ||
              Promise.race([
                uploadDocumentToStorage(empId, `${docKey}_${idx}_${Date.now()}`, item.file, item.file.name),
                new Promise<string>((_, reject) =>
                  setTimeout(() => reject(new Error('Storage upload timed out')), 30000)
                ),
              ]).catch((uploadErr) => {
                console.warn('Document storage upload notice (using local fallback):', uploadErr);
                return '';
              });

            const [dataUrl, storedUrl] = await Promise.all([readDataUrlPromise, uploadRemotePromise]);
            if (item.id) inflightDocUploadsRef.current.delete(item.id);
            const remoteUrl =
              storedUrl && storedUrl.startsWith('http') && !storedUrl.includes('NoSuchKey') ? storedUrl : '';

            try {
              if (dataUrl) {
                sessionStorage.setItem(`ojt_doc_base64_${empId}_${docKey}_${idx}`, dataUrl);
                if (idx === 0) {
                  sessionStorage.setItem(`ojt_doc_base64_${empId}_${docKey}`, dataUrl);
                  sessionStorage.setItem(`ojt_doc_base64_${docKey}`, dataUrl);
                  sessionStorage.setItem(`ojt_doc_data_${docKey}`, dataUrl);
                  if (meta?.id) sessionStorage.setItem(`ojt_doc_data_${meta.id}`, dataUrl);
                }
              }
              if (remoteUrl && idx === 0) {
                localStorage.setItem(`ojt_doc_url_${empId}_${docKey}`, remoteUrl);
              }
              const bestUrl = remoteUrl || dataUrl;
              if (bestUrl) {
                localStorage.setItem(`ojt_doc_base64_${empId}_${docKey}_${idx}`, bestUrl);
                if (idx === 0) {
                  localStorage.setItem(`ojt_doc_base64_${empId}_${docKey}`, bestUrl);
                  localStorage.setItem(`ojt_doc_base64_${docKey}`, bestUrl);
                }
              }
            } catch {}

            const finalUrl = remoteUrl || dataUrl || optimisticFiles[idx].fileUrl || '';
            return {
              id: optimisticFiles[idx].id,
              name: item.name,
              size: item.size,
              dataUrl: finalUrl,
              fileUrl: finalUrl,
              fileType: item.fileType || item.file.type || 'application/octet-stream',
              uploadedAt: uploadedAtIso,
            };
          })
        )
          .then((processedFiles) => {
            try {
              const serializedFiles = JSON.stringify(processedFiles);
              localStorage.setItem(`ojt_shared_doc_files_${empId}_${docKey}`, serializedFiles);
              localStorage.setItem(`ojt_shared_doc_files_${docKey}`, serializedFiles);
              if (employee?.employeeId) {
                localStorage.setItem(`ojt_shared_doc_files_${employee.employeeId}_${docKey}`, serializedFiles);
              }
            } catch {}

            applyDocState(processedFiles, true);
          })
          .catch((bgErr) => {
            console.warn('Background document sync notice:', bgErr);
          });
      }
    } catch (err) {
      console.error('Document submission error:', err);
      toast.error('Could not complete submission. Please try again.');
      setUploadingKey(null);
      setSubmitDialog(null);
    }
  };

  const handleRemoveDoc = (docKey: string) => {
    const meta = allDocRequirements.find((d) => d.key === docKey || d.id === docKey);
    const isCustom = meta?.custom || meta?.traineeAdded;

    if (isCustom) {
      if (!window.confirm(`Are you sure you want to remove the document "${meta?.title || docKey}"?`)) {
        return;
      }
    }

    hasLocalDocMutationRef.current = true;
    const updatedDocs: TraineeDocuments = { ...submittedDocs };
    delete (updatedDocs as any)[docKey];
    if (docKey === 'consent') delete (updatedDocs as any).parent_consent;
    if (docKey === 'moa') {
      delete (updatedDocs as any).endorsement;
      delete (updatedDocs as any).memorandum;
    }
    if (docKey === 'medical') delete (updatedDocs as any).clearance;
    for (const k of Object.keys(updatedDocs)) {
      if (k.toLowerCase() === docKey.toLowerCase()) {
        delete (updatedDocs as any)[k];
      }
    }

    setDatabaseDocs({ ...updatedDocs });

    const empId = employee?.id || employee?.employeeId || currentUser?.employeeId || '';
    try {
      const keysToClear = [
        `ojt_doc_${empId}_${docKey}`,
        `ojt_doc_${docKey}`,
        `ojt_doc_base64_${empId}_${docKey}`,
        `ojt_doc_base64_${docKey}`,
        `ojt_doc_url_${empId}_${docKey}`,
        `ojt_doc_current_${docKey}`,
        `ojt_shared_doc_files_${empId}_${docKey}`,
        `ojt_shared_doc_files_${docKey}`,
        ...(employee?.employeeId ? [`ojt_shared_doc_files_${employee.employeeId}_${docKey}`] : []),
      ];
      for (const k of keysToClear) {
        localStorage.removeItem(k);
        sessionStorage.removeItem(k);
      }
      for (let idx = 0; idx < 10; idx++) {
        localStorage.removeItem(`ojt_doc_base64_${empId}_${docKey}_${idx}`);
        sessionStorage.removeItem(`ojt_doc_base64_${empId}_${docKey}_${idx}`);
      }
    } catch {}

    const remainingCount = standardDocRequirements.filter((req) => {
      if (req.key === docKey) return false;
      const doc =
        updatedDocs[req.key as keyof TraineeDocuments] ||
        (req.key === 'consent' ? (updatedDocs as any).parent_consent : undefined) ||
        (req.key === 'moa' ? (updatedDocs as any).endorsement : undefined) ||
        (req.key === 'medical' ? (updatedDocs as any).clearance : undefined);
      return Boolean(doc?.dataUrl || doc?.name || doc?.fileUrl);
    }).length;
    const isStandardDoc = standardDocRequirements.some((req) => req.key === docKey);
    const remainingPassedCount = standardDocRequirements.filter((req) => {
      if (req.key === docKey) return false;
      const doc =
        updatedDocs[req.key as keyof TraineeDocuments] ||
        (req.key === 'consent' ? (updatedDocs as any).parent_consent : undefined) ||
        (req.key === 'moa' ? (updatedDocs as any).endorsement : undefined) ||
        (req.key === 'medical' ? (updatedDocs as any).clearance : undefined);
      return doc?.status === 'passed' && Boolean(doc?.dataUrl || doc?.name || doc?.fileUrl);
    }).length;
    const allStandardPassed = remainingCount === totalRequired && remainingPassedCount === totalRequired;

    const targetEmpId = employee?.id || employee?.employeeId || currentUser?.employeeId || currentUser?.id || '';
    const removalStatus = allStandardPassed ? 'passed' : remainingCount > 0 ? 'partial' : 'pending';
    if (employee) {
      updateEmployee(employee.id, {
        submittedDocuments: updatedDocs,
        documentsPassed: isStandardDoc ? false : allStandardPassed,
        documentsStatus: isStandardDoc ? (remainingCount > 0 ? 'partial' : 'pending') : removalStatus,
      });
    }
    if (targetEmpId) {
      saveDocumentPassStatus(targetEmpId, {
        removeDocKey: docKey,
        replaceSubmittedDocuments: true,
        allPassed: false,
        documentsStatus: removalStatus,
        submittedDocuments: updatedDocs,
      }).catch(console.warn);

      try {
        window.dispatchEvent(
          new CustomEvent('ojt_document_submitted', {
            detail: {
              employeeId: targetEmpId,
              studentName: employee?.name || currentUser?.name || '',
              action: 'deleted',
              removeDocKey: docKey,
              docTitle: meta?.title || docKey,
              replaceSubmittedDocuments: true,
              submittedDocuments: updatedDocs,
              documentsPassed: false,
              documentsStatus: removalStatus,
            },
          })
        );
      } catch {}
    }

    if (isCustom && deleteRequiredDocument) {
      deleteRequiredDocument(docKey);
    }

    toast.info(`${meta?.title || 'Document'} removed.`);
  };

  const handleAddDialogAddFiles = (fileList: FileList | null) => {
    if (!fileList || !addDocDialog) return;
    const rawFiles = Array.from(fileList);
    const validFiles: SubmitDialogFile[] = [];

    for (const file of rawFiles) {
      const check = isFileTypeAllowed(file);
      if (!check.allowed) {
        toast.error(`"${file.name}": ${check.reason || 'Unsupported format'}`);
        continue;
      }
      if (file.size < 200) {
        toast.error(`"${file.name}": File is empty or corrupted.`);
        continue;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error(`"${file.name}": File exceeds 10MB limit.`);
        continue;
      }
      const fileObj: SubmitDialogFile = {
        id: `add-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        file,
        name: file.name,
        size: file.size,
        fileType: file.type || 'application/octet-stream',
      };
      preuploadSelectedFile(submitDialog?.docKey || 'custom_doc', fileObj);
      validFiles.push(fileObj);
    }

    if (validFiles.length > 0) {
      setAddDocDialog({
        ...addDocDialog,
        files: [...addDocDialog.files, ...validFiles],
      });
      toast.success(`Added ${validFiles.length} file${validFiles.length > 1 ? 's' : ''}.`);
    }
  };

  const handleAddDialogRemoveFile = (index: number) => {
    if (!addDocDialog) return;
    setAddDocDialog({
      ...addDocDialog,
      files: addDocDialog.files.filter((_, i) => i !== index),
    });
  };

  const handleAddDocumentSubmit = async () => {
    if (!addDocDialog) return;
    const title = addDocDialog.title.trim();
    if (!title) {
      toast.error('Please enter a document title or pick a suggestion.');
      return;
    }

    const targetEmpId = employee?.id || employee?.employeeId || currentUser?.employeeId || currentUser?.id || '';
    if (!targetEmpId) {
      toast.error('User profile not found. Please log in again.');
      return;
    }

    setIsAddingDoc(true);
    try {
      const dialogSnapshot = { ...addDocDialog, files: [...addDocDialog.files] };
      // Close dialog immediately so UI never blocks
      setAddDocDialog(null);
      setIsAddingDoc(false);

      // 1. Add requirement to AppContext / storage
      const createdReq = addRequiredDocument(targetEmpId, {
        title,
        description: dialogSnapshot.description.trim() || 'Custom OJT document submitted by trainee.',
        notes: dialogSnapshot.notes.trim() || '',
        required: false,
        academicYear: settings?.activeAcademicYear,
      });
      const docKey = createdReq?.id || `doc-custom-${Date.now()}`;

      // 2. If files were selected, attach optimistically & finish upload in background
      if (dialogSnapshot.files.length > 0) {
        void handleFileUpload(
          docKey,
          dialogSnapshot.files,
          dialogSnapshot.description.trim(),
          dialogSnapshot.notes.trim(),
          false
        );
      } else {
        toast.success(`Document requirement "${title}" added! You can attach files anytime.`);
      }
    } catch (err: any) {
      console.error('Failed to add document:', err);
      toast.error('Failed to add document: ' + (err?.message || 'Error occurred'));
    } finally {
      setIsAddingDoc(false);
    }
  };

  const openEditDocDialog = (item: any) => {
    const doc = getDocItem(item.key);
    const resolved = doc ? resolveDocFiles(item.key, doc) : [];
    const existingFiles: SubmitDialogFile[] = resolved.map((f, i) => ({
      id: f.id || `file-${i}`,
      name: f.name,
      size: f.size || 0,
      dataUrl: f.dataUrl,
      fileUrl: f.fileUrl,
      fileType: f.fileType,
    }));

    setEditDocDialog({
      docKey: item.key,
      title: (doc as any)?.title || item.title,
      description: doc?.description || (item.custom ? '' : item.desc) || '',
      notes: doc?.notes || '',
      files: existingFiles,
      isCustom: Boolean(item.custom || item.traineeAdded),
    });
  };

  const handleEditDialogAddFiles = (fileList: FileList | null) => {
    if (!fileList || !editDocDialog) return;
    const rawFiles = Array.from(fileList);
    const validFiles: SubmitDialogFile[] = [];

    for (const file of rawFiles) {
      const check = isFileTypeAllowed(file);
      if (!check.allowed) {
        toast.error(`"${file.name}": ${check.reason || 'Unsupported format'}`);
        continue;
      }
      if (file.size < 200) {
        toast.error(`"${file.name}": File is empty or corrupted.`);
        continue;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error(`"${file.name}": File exceeds 10MB limit.`);
        continue;
      }
      const fileObj: SubmitDialogFile = {
        id: `edit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        file,
        name: file.name,
        size: file.size,
        fileType: file.type || 'application/octet-stream',
      };
      preuploadSelectedFile(editDocDialog.docKey, fileObj);
      validFiles.push(fileObj);
    }

    if (validFiles.length > 0) {
      setEditDocDialog({
        ...editDocDialog,
        files: [...editDocDialog.files, ...validFiles],
      });
      toast.success(`Added ${validFiles.length} file${validFiles.length > 1 ? 's' : ''}.`);
    }
  };

  const handleEditDialogRemoveFile = (index: number) => {
    if (!editDocDialog) return;
    setEditDocDialog({
      ...editDocDialog,
      files: editDocDialog.files.filter((_, i) => i !== index),
    });
  };

  const handleEditDocumentSubmit = async () => {
    if (!editDocDialog) return;
    const { docKey, title, description, notes, files, isCustom } = editDocDialog;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast.error('Document title cannot be empty.');
      return;
    }

    hasLocalDocMutationRef.current = true;
    // If the trainee removed all attached files in the Edit dialog, delete the document cleanly so Instructor sees it removed!
    if (files.length === 0) {
      setIsSavingEdit(false);
      setEditDocDialog(null);
      handleRemoveDoc(docKey);
      return;
    }

    const targetEmpId = employee?.id || employee?.employeeId || currentUser?.employeeId || currentUser?.id || '';
    const uploadedAtIso = new Date().toISOString();
    const existingDoc = submittedDocs[docKey];
    const baseSubmittedDocs = { ...submittedDocs };
    const hasNewFiles = files.some((f) => Boolean(f.file));
    const prevFileCount = Array.isArray(existingDoc?.files) ? existingDoc.files.length : existingDoc?.name ? 1 : 0;
    const filesWereChanged = hasNewFiles || files.length !== prevFileCount;

    // 1. Instant optimistic UI update (< 15ms) + immediate modal close
    const optimisticFiles: TraineeDocumentFile[] = files.map((item, idx) => {
      const previewUrl = item.file ? URL.createObjectURL(item.file) : item.fileUrl || item.dataUrl || '';
      return {
        id: item.id || `file-${Date.now()}-${idx}`,
        name: item.name,
        size: item.size,
        dataUrl: item.dataUrl || previewUrl,
        fileUrl: item.fileUrl || previewUrl,
        fileType: item.fileType || item.file?.type || 'application/octet-stream',
        uploadedAt: uploadedAtIso,
      };
    });

    const applyEditedState = (filesToApply: TraineeDocumentFile[], persistRemote: boolean) => {
      const hasFiles = filesToApply.length > 0;
      const primaryFile = filesToApply[0];
      const count = filesToApply.length;
      const displayName = hasFiles
        ? count > 1
          ? `${count} Files (${primaryFile.name})`
          : primaryFile.name
        : existingDoc?.name || '';
      const totalBytes = filesToApply.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
      // If files changed, reset status to 'submitted' so Instructor re-reviews the edited/replaced attachment
      const nextItemStatus = filesWereChanged
        ? 'submitted'
        : existingDoc?.status || (hasFiles ? 'submitted' : 'pending');

      const updatedDocItem: TraineeDocumentItem = {
        name: displayName,
        size: totalBytes || existingDoc?.size || 0,
        dataUrl: primaryFile?.dataUrl || existingDoc?.dataUrl,
        fileUrl: primaryFile?.fileUrl || existingDoc?.fileUrl,
        fileType: primaryFile?.fileType || existingDoc?.fileType,
        uploadedAt: uploadedAtIso,
        status: nextItemStatus,
        description: description.trim(),
        notes: notes.trim(),
        source: 'portal',
        files: filesToApply,
        title: isCustom ? cleanTitle : undefined,
      };

      const updatedDocs: TraineeDocuments = {
        ...baseSubmittedDocs,
        [docKey]: updatedDocItem,
      };

      const newUploadedCount = standardDocRequirements.filter((k) => {
        const item = k.key === docKey ? updatedDocItem : updatedDocs[k.key];
        return Boolean(item?.dataUrl || item?.name || item?.fileUrl);
      }).length;
      const allDocsPassed =
        newUploadedCount === totalRequired &&
        standardDocRequirements.every((k) => (k.key === docKey ? updatedDocItem : updatedDocs[k.key])?.status === 'passed');
      const finalDocStatus = allDocsPassed ? 'passed' : 'submitted';

      try {
        const serializedFiles = JSON.stringify(filesToApply);
        localStorage.setItem(`ojt_shared_doc_files_${targetEmpId}_${docKey}`, serializedFiles);
        localStorage.setItem(`ojt_shared_doc_files_${docKey}`, serializedFiles);
        if (employee?.employeeId) {
          localStorage.setItem(`ojt_shared_doc_files_${employee.employeeId}_${docKey}`, serializedFiles);
        }
      } catch {}

      setDatabaseDocs({ ...updatedDocs });

      if (persistRemote) {
        const canonicalEmpId = employee?.id || targetEmpId;
        if (employee) {
          updateEmployee(employee.id, {
            submittedDocuments: updatedDocs,
            documentsPassed: allDocsPassed,
            documentsStatus: finalDocStatus,
          });
        }
        if (canonicalEmpId) {
          saveDocumentPassStatus(canonicalEmpId, {
            docKey,
            isEdit: true,
            replaceSubmittedDocuments: true,
            status: nextItemStatus,
            allPassed: allDocsPassed,
            documentsStatus: finalDocStatus,
            submittedDocuments: updatedDocs,
            documentItem: updatedDocItem,
          }).catch(console.warn);

          try {
            window.dispatchEvent(
              new CustomEvent('ojt_document_submitted', {
                detail: {
                  employeeId: canonicalEmpId,
                  studentName: employee?.name || currentUser?.name || '',
                  action: 'edited',
                  docKey,
                  docTitle: cleanTitle,
                  replaceSubmittedDocuments: true,
                  documentItem: updatedDocItem,
                  submittedDocuments: updatedDocs,
                  documentsPassed: allDocsPassed,
                  documentsStatus: finalDocStatus,
                },
              })
            );
          } catch {}
        }

        if (canonicalEmpId && hasFiles) {
          submitRequiredDocument(docKey, canonicalEmpId, {
            fileName: displayName,
            fileUrl: primaryFile?.fileUrl || primaryFile?.dataUrl,
            fileDataUrl: primaryFile?.dataUrl,
            fileSize: totalBytes,
            fileType: primaryFile?.fileType,
            files: filesToApply,
            note: notes.trim(),
            notes: description.trim(),
            skipRemoteEmployeeSync: true,
          } as any);
        }
      }
    };

    applyEditedState(optimisticFiles, !hasNewFiles);

    if (isCustom && updateRequiredDocument) {
      updateRequiredDocument(docKey, {
        title: cleanTitle,
        description: description.trim(),
        notes: notes.trim(),
      });
    }

    setIsSavingEdit(false);
    setEditDocDialog(null);
    toast.success(`Document "${cleanTitle}" updated successfully!`);

    // 2. Parallel background cloud upload for any newly added files (reuses pre-started upload promises!)
    if (hasNewFiles) {
      void Promise.all(
        files.map(async (item, idx): Promise<TraineeDocumentFile> => {
          if (!item.file) return optimisticFiles[idx];

          const prestarted = item.id ? inflightDocUploadsRef.current.get(item.id) : undefined;
          const storedUrl = await (prestarted ||
            Promise.race([
              uploadDocumentToStorage(targetEmpId, `${docKey}_${idx}_${Date.now()}`, item.file, item.file.name),
              new Promise<string>((_, reject) =>
                setTimeout(() => reject(new Error('Storage upload timed out')), 30000)
              ),
            ]).catch(() => ''));
          if (item.id) inflightDocUploadsRef.current.delete(item.id);

          const remoteUrl = storedUrl && storedUrl.startsWith('http') ? storedUrl : '';
          let fallbackDataUrl = '';
          if (!remoteUrl && item.file.size <= 350 * 1024) {
            fallbackDataUrl = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = (e) => resolve((e.target?.result as string) || '');
              reader.onerror = () => resolve('');
              reader.readAsDataURL(item.file!);
            });
          }

          const finalUrl = remoteUrl || fallbackDataUrl || optimisticFiles[idx].fileUrl || '';
          try {
            if (finalUrl) {
              localStorage.setItem(`ojt_doc_base64_${targetEmpId}_${docKey}_${idx}`, finalUrl);
              if (idx === 0) {
                localStorage.setItem(`ojt_doc_base64_${targetEmpId}_${docKey}`, finalUrl);
                localStorage.setItem(`ojt_doc_base64_${docKey}`, finalUrl);
              }
            }
          } catch {}

          return {
            id: optimisticFiles[idx].id,
            name: item.name,
            size: item.size,
            dataUrl: finalUrl,
            fileUrl: finalUrl,
            fileType: item.fileType || item.file.type || 'application/octet-stream',
            uploadedAt: uploadedAtIso,
          };
        })
      )
        .then((processedFiles) => {
          try {
            const serializedFiles = JSON.stringify(processedFiles);
            localStorage.setItem(`ojt_shared_doc_files_${targetEmpId}_${docKey}`, serializedFiles);
            localStorage.setItem(`ojt_shared_doc_files_${docKey}`, serializedFiles);
            if (employee?.employeeId) {
              localStorage.setItem(`ojt_shared_doc_files_${employee.employeeId}_${docKey}`, serializedFiles);
            }
          } catch {}

          applyEditedState(processedFiles, true);
        })
        .catch((err) => console.warn('Background edit document sync notice:', err));
    }
  };

  const formatFileSize = (bytes?: string | number) => {
    if (!bytes) return '';
    const num = Number(bytes);
    if (isNaN(num)) return '';
    if (num < 1024) return `${num} B`;
    if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
    return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="space-y-6 pb-12 max-w-6xl mx-auto">
      {/* Pre-Enrollment & Pre-Deployment Onboarding Step Banner for Pending Trainees */}
      {!isTraineeEnrolledAndDeployed(employee) && (
        <div
          className={`rounded-3xl border p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            missingCount > 0
              ? 'bg-amber-50/90 border-amber-200 text-amber-950'
              : 'bg-blue-50/90 border-blue-200 text-blue-950'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 font-bold shadow-xs ${
                missingCount > 0 ? 'bg-amber-500 text-white' : 'bg-blue-600 text-white'
              }`}
            >
              {missingCount > 0 ? <Upload size={20} /> : <CheckCircle2 size={20} />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
                    missingCount > 0
                      ? 'bg-amber-200 text-amber-900 border border-amber-300'
                      : 'bg-blue-200 text-blue-900 border border-blue-300'
                  }`}
                >
                  {missingCount > 0 ? 'Required Before HTE Deployment' : 'Submitted • Awaiting Instructor Review'}
                </span>
                <span className="text-xs font-bold opacity-80">
                  {uploadedCount}/{totalRequired} Documents Uploaded
                </span>
              </div>
              <h2 className="text-sm sm:text-base font-extrabold mt-1">
                {missingCount > 0
                  ? `Upload All ${totalRequired} Required OJT Documents to Qualify for HTE Enrollment`
                  : 'All Required Documents Uploaded — Awaiting Instructor Check & HTE Deployment'}
              </h2>
              <p className="text-xs opacity-90 mt-0.5 leading-relaxed max-w-3xl">
                {missingCount > 0
                  ? `Time In / Attendance is currently locked because you are not yet deployed to a designated Host Training Establishment (HTE). Upload the remaining ${missingCount} document${missingCount === 1 ? '' : 's'} below so your OJT Instructor can inspect them in Pending Approvals and enroll & deploy you to your HTE.`
                  : 'Your uploaded documents have been synced to your OJT Instructor. Once your Instructor checks and approves them in Pending Approvals and deploys you to your designated HTE, Time In / Attendance will unlock automatically.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Link
              to="/app"
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 transition-colors"
            >
              <ArrowLeft size={14} /> Back to Dashboard
            </Link>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <FileCheck className="text-blue-600" size={26} /> OJT Documents
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Manage, review, and submit the {totalRequired} mandatory OJT compliance documents required for your internship program.
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-center shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() =>
              setAddDocDialog({
                title: '',
                description: '',
                notes: '',
                files: [],
              })
            }
            className="px-4 py-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold inline-flex items-center gap-2 shadow-md shadow-blue-200 transition-all cursor-pointer hover:shadow-lg hover:scale-[1.02] active:scale-[0.98]"
            title="Add another document to your records"
          >
            <Plus size={16} /> Add Document
          </button>

          <span
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold border flex items-center gap-1.5 shadow-sm ${
              isAllPassed
                ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                : isSubmittedAwaitingReview
                ? 'bg-blue-50 text-blue-700 border-blue-300'
                : 'bg-amber-50 text-amber-800 border-amber-300'
            }`}
          >
            {isAllPassed ? (
              <>
                <CheckCircle2 size={15} className="text-emerald-600 stroke-[2.5]" />
                {totalRequired}/{totalRequired} Completed (Compliant)
              </>
            ) : isSubmittedAwaitingReview ? (
              <>
                <CheckCircle2 size={15} className="text-blue-600 stroke-[2.5]" />
                {totalRequired}/{totalRequired} Submitted (Under Review)
              </>
            ) : isPendingVerification && missingCount === 0 ? (
              <>
                <Clock size={15} className="text-amber-600 animate-pulse" />
                Action Required (Pending Review)
              </>
            ) : (
              <>
                <Clock size={15} className="text-amber-600 animate-pulse" />
                {missingCount === 1 ? '1 Document Left' : `${missingCount} Documents Left`}
              </>
            )}
          </span>
        </div>
      </div>

      {/* Progress & Compliance Alert Card */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className={`p-5 rounded-3xl border transition-all ${
          isAllPassed
            ? 'bg-gradient-to-br from-emerald-500/10 via-emerald-50 to-white border-emerald-200'
            : isSubmittedAwaitingReview
            ? 'bg-gradient-to-br from-blue-500/10 via-blue-50 to-white border-blue-200'
            : 'bg-gradient-to-br from-amber-500/10 via-amber-50 to-white border-amber-200'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              {isAllPassed
                ? '🎉 All OJT Documents Submitted & Verified'
                : isSubmittedAwaitingReview
                ? '✓ All OJT Documents Submitted (Under Review)'
                : isPendingVerification && missingCount === 0
                ? '⚠️ Action Required: OJT Documents Pending Instructor Review'
                : '⚠️ Action Required: Submit Missing OJT Documents'}
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              {isAllPassed
                ? `Congratulations! You have fulfilled all ${totalRequired} OJT compliance documents. All documents have been verified and approved by your OJT Instructor.`
                : isSubmittedAwaitingReview
                ? `You have submitted all ${totalRequired} mandatory OJT documents (${progressPercent}%). They are currently queued for OJT Instructor review.`
                : isPendingVerification && missingCount === 0
                ? `All ${totalRequired} OJT documents are uploaded. Your OJT Instructor has requested verification or revisions. Please check document feedback.`
                : `You have submitted ${uploadedCount} of ${totalRequired} documents (${progressPercent}%). Please upload the remaining ${missingCount} document${missingCount > 1 ? 's' : ''} to maintain full compliance.`}
            </p>
          </div>
          <div className="text-right shrink-0">
            <span className="text-xs font-extrabold text-slate-700">{uploadedCount}/{totalRequired} Completed</span>
          </div>
        </div>

        {/* Visual Progress Bar */}
        <div className="h-3 w-full bg-slate-200/80 rounded-full overflow-hidden p-0.5">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${progressPercent}%` }}
            transition={{ duration: 0.8, ease: 'easeOut' }}
            className={`h-full rounded-full transition-all ${
              isAllPassed
                ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                : 'bg-gradient-to-r from-amber-500 to-orange-500'
            }`}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
          <div className="flex items-center gap-1.5">
            <Info size={13} className="shrink-0 text-blue-500" />
            <span>Accepted formats: <strong>Pictures (JPG, PNG, WEBP)</strong>, <strong>PDF</strong>, and <strong>Word (DOC, DOCX)</strong></span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>File size: <strong>Supports 5–10MB</strong> per file (high-res pictures supported)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
            <span>All submitted documents can be downloaded anytime</span>
          </div>
        </div>
      </motion.div>

      {/* Missing or Incomplete Requirements Alert Banner */}
      {missingDocs.length > 0 ? (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-5 rounded-3xl bg-amber-500/10 border-2 border-amber-300/80 shadow-sm"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-md">
              <Clock size={22} className="animate-pulse" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-sm sm:text-base font-extrabold text-amber-950 flex items-center gap-2">
                  Missing or Incomplete OJT Documents ({missingDocs.length} remaining)
                </h3>
                <span className="text-xs font-bold text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full border border-amber-200">
                  Pre-Deployment Requirement
                </span>
              </div>
              <p className="text-xs text-amber-900/80 mt-1 leading-relaxed">
                The following documents are mandatory for Carlos Hilado Memorial State University OJT internship compliance. Please upload all required files with descriptions and notes.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {missingDocs.map((m) => (
                  <span
                    key={m.key}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-semibold shadow-xs"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    {m.title}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </motion.div>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className={`p-4 rounded-3xl border flex items-center gap-3 shadow-xs ${
            isAllPassed
              ? 'bg-emerald-500/10 border-emerald-300 text-emerald-950'
              : 'bg-blue-500/10 border-blue-300 text-blue-950'
          }`}
        >
          <div className={`w-9 h-9 rounded-2xl text-white flex items-center justify-center shrink-0 shadow-sm ${
            isAllPassed ? 'bg-emerald-600' : 'bg-blue-600'
          }`}>
            <CheckCircle2 size={20} />
          </div>
          <div>
            <h4 className={`text-xs sm:text-sm font-bold ${
              isAllPassed ? 'text-emerald-900' : 'text-blue-900'
            }`}>
              {isAllPassed ? 'All OJT Documents Complete & Verified' : 'All OJT Documents Uploaded (Pending Coordinator Review)'}
            </h4>
            <p className={`text-[11px] ${
              isAllPassed ? 'text-emerald-800' : 'text-blue-800'
            }`}>
              {isAllPassed
                ? 'You have fulfilled all OJT documentary compliance. Your coordinator has approved your credentials.'
                : `All ${totalRequired} OJT documents are safely in file. Your OJT Instructor will verify and certify your submissions.`}
            </p>
          </div>
        </motion.div>
      )}

      {/* Document Attachments Manager (File Checklist & Attach Interface) */}
      <div className="space-y-4">
        {/* Attachment Filter & Search Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-blue-600 text-white shadow-xs shadow-blue-200'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              All Requirements ({totalRequired})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('attached')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                statusFilter === 'attached'
                  ? 'bg-emerald-600 text-white shadow-xs shadow-emerald-200'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Paperclip size={13} />
              Attached ({uploadedCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('missing')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                statusFilter === 'missing'
                  ? 'bg-amber-600 text-white shadow-xs shadow-amber-200'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Clock size={13} />
              Action Needed ({missingCount})
            </button>

            <button
              type="button"
              onClick={() =>
                setAddDocDialog({
                  title: '',
                  description: '',
                  notes: '',
                  files: [],
                })
              }
              className="px-3.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ml-auto sm:ml-0"
              title="Add a custom document to your list"
            >
              <Plus size={13} /> Add Document
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Search document or file name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-1.5 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-slate-50/50"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Attachment Rows List */}
        {filteredDocRequirements.length === 0 ? (
          <div className="p-8 text-center bg-white rounded-2xl border border-dashed border-slate-200">
            <FileGeneric size={32} className="mx-auto text-slate-300 mb-2" />
            <p className="text-sm font-semibold text-slate-700">No documents found matching your filter</p>
            <p className="text-xs text-slate-400 mt-1">Try clearing your search query or selecting "All Requirements".</p>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setSearchQuery('');
              }}
              className="mt-3 px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs divide-y divide-slate-100 overflow-hidden">
            {paginatedDocRequirements.map((item) => {
              const doc = getDocItem(item.key);
              const resolvedFiles = doc ? resolveDocFiles(item.key, doc) : [];
              const hasFile = Boolean(resolvedFiles.length > 0 || doc?.dataUrl || doc?.name || doc?.fileUrl);
              const isPassed = doc?.status === 'passed' && hasFile;
              const isPending = (doc?.status === 'pending' || doc?.status === 'submitted' || !doc?.status) && hasFile && !isPassed;
              const isUploading = uploadingKey === item.key;
              const Icon = item.icon || FileText;
              const docCategory = doc ? getFileCategory(resolvedFiles[0]?.name || doc.name || doc.fileType || '') : 'other';
              const isDragTarget = dragOverKey === item.key;

              return (
                <div
                  key={item.key}
                  onDragOver={(e) => handleDragOver(e, item.key)}
                  onDragLeave={handleDragLeave}
                  onDrop={(e) => handleDrop(e, item)}
                  className={`p-4 sm:p-5 transition-colors ${
                    isDragTarget
                      ? 'bg-blue-50/70 border-2 border-dashed border-blue-400'
                      : isPassed
                      ? 'hover:bg-emerald-50/20'
                      : hasFile
                      ? 'hover:bg-blue-50/20'
                      : 'hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex flex-col gap-3.5">
                    {/* Top Row: Requirement Information & Status Badge */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      {/* Left: Requirement Information */}
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 shadow-xs bg-gradient-to-br ${
                            item.color || 'from-blue-600 to-indigo-600'
                          }`}
                        >
                          <Icon size={18} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                              DOC #{item.num}
                            </span>
                            {item.custom && (
                              <span className="text-[9px] font-bold bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded border border-purple-200">
                                Additional • Optional
                              </span>
                            )}
                            <span className="text-[10px] text-slate-400 font-medium">
                              • {item.allowedFileTypes?.length
                                  ? item.allowedFileTypes.map((t: string) => t.replace('.', '').toUpperCase()).join(', ')
                                  : 'PDF, DOCX, Pictures'} (Max {item.maxFileSize ? Math.round(item.maxFileSize / (1024 * 1024)) : 10}MB)
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 leading-snug mt-0.5">{item.title}</h3>
                          <p className="text-xs text-slate-500 leading-relaxed mt-0.5" title={item.desc}>
                            {item.desc}
                          </p>

                          {/* Instructor Template Chip if provided */}
                          {(item as any).instructorDoc && (
                            <div className="mt-2 flex flex-col gap-1">
                              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-violet-50 border border-violet-200/80 text-violet-900 text-[11px] w-fit max-w-full flex-wrap">
                                <FileText size={13} className="text-violet-600 shrink-0" />
                                <span className="font-semibold truncate max-w-[220px]" title={(item as any).instructorDoc.fileName}>
                                  Template: {(item as any).instructorDoc.fileName}
                                </span>
                                {(item as any).instructorDoc.files && (item as any).instructorDoc.files.length > 1 && (
                                  <span className="px-1.5 py-0.5 rounded bg-violet-200/80 text-violet-900 font-extrabold text-[9px] shrink-0">
                                    {(item as any).instructorDoc.files.length} Files
                                  </span>
                                )}
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const docInfo = (item as any).instructorDoc;
                                      const instFiles: TraineeDocumentFile[] =
                                        docInfo.files && docInfo.files.length > 0
                                          ? docInfo.files.map((f: TraineeDocumentFile) => ({
                                              ...f,
                                              dataUrl: resolveSafeDocumentViewUrl(f.fileUrl || f.dataUrl || ''),
                                              fileUrl: resolveSafeDocumentViewUrl(f.fileUrl || f.dataUrl || ''),
                                            }))
                                          : [
                                              {
                                                id: 'inst-file-0',
                                                name: docInfo.fileName || `${item.key}_template.pdf`,
                                                size: docInfo.fileSize,
                                                dataUrl: resolveSafeDocumentViewUrl(docInfo.fileUrl || docInfo.dataUrl || ''),
                                                fileUrl: resolveSafeDocumentViewUrl(docInfo.fileUrl || docInfo.dataUrl || ''),
                                              },
                                            ];
                                      const firstInst = instFiles[0];
                                      setPreviewDoc({
                                        key: item.key,
                                        title: `Instructor Document: ${item.title}`,
                                        subtitle: firstInst.name,
                                        fileName: firstInst.name || `${item.key}_template.pdf`,
                                        dataUrl: firstInst.fileUrl || firstInst.dataUrl || '',
                                        fileSize: firstInst.size || docInfo.fileSize,
                                        status: 'passed',
                                        description: item.desc,
                                        notes: docInfo.notes,
                                        files: instFiles,
                                        activeFileIndex: 0,
                                      });
                                    }}
                                    className="text-violet-700 hover:text-violet-900 font-bold hover:underline cursor-pointer"
                                  >
                                    View{(item as any).instructorDoc.files?.length > 1 ? ` (${(item as any).instructorDoc.files.length})` : ''}
                                  </button>
                                  <span>•</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const docInfo = (item as any).instructorDoc;
                                      if (docInfo.files && docInfo.files.length > 1) {
                                        docInfo.files.forEach((f: TraineeDocumentFile) => {
                                          const u = resolveSafeDocumentViewUrl(f.fileUrl || f.dataUrl || '');
                                          if (u) downloadDocument(u, f.name);
                                        });
                                      } else {
                                        const url = resolveSafeDocumentViewUrl(docInfo.fileUrl || docInfo.dataUrl || '');
                                        downloadDocument(url, docInfo.fileName || `${item.key}_instructor_doc`);
                                      }
                                    }}
                                    className="text-violet-700 hover:text-violet-900 font-bold hover:underline cursor-pointer"
                                  >
                                    Download{(item as any).instructorDoc.files?.length > 1 ? ' All' : ''}
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Clean Status Badge & Empty-State Actions */}
                      <div className="flex items-center gap-2 flex-wrap sm:justify-end shrink-0 self-start">
                        <span
                          className={`h-7 text-[11px] font-extrabold px-3 rounded-full border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                            isPassed
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : isPending
                              ? 'bg-blue-100 text-blue-800 border-blue-300'
                              : 'bg-amber-100 text-amber-800 border-amber-300'
                          }`}
                        >
                          {isPassed ? (
                            <>
                              <Check size={12} className="stroke-[3]" /> APPROVED BY INSTRUCTOR
                            </>
                          ) : isPending ? (
                            <>
                              <Clock size={11} className="animate-pulse" /> SUBMITTED TO INSTRUCTOR
                            </>
                          ) : (
                            <>
                              <AlertTriangle size={11} /> PENDING SUBMISSION
                            </>
                          )}
                        </span>

                        {!hasFile && (
                          <div className="flex items-center gap-1.5">
                            {(item.custom || item.traineeAdded) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditDocDialog(item)}
                                  className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer border border-slate-200 whitespace-nowrap"
                                  title="Edit document title or description"
                                >
                                  <Edit2 size={12} /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDoc(item.key)}
                                  className="h-8 w-8 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 inline-flex items-center justify-center transition-colors cursor-pointer border border-slate-200"
                                  title="Delete this document requirement"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                            <label
                              htmlFor={`attach-doc-btn-${item.key}`}
                              className={`h-8 px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer shadow-xs whitespace-nowrap ${
                                isUploading
                                  ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                                  : 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-200'
                              }`}
                            >
                              <Paperclip size={13} className={isUploading ? 'animate-spin' : ''} />
                              {isUploading ? 'Uploading...' : 'Attach File(s)'}
                              <input
                                type="file"
                                multiple
                                id={`attach-doc-btn-${item.key}`}
                                accept=".pdf,.doc,.docx,.docs,.jpg,.jpeg,.jfif,.png,.webp,.heic,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream"
                                onChange={(e) => {
                                  onSelectFiles(item.key, item.title, e.target.files, (item as any).instructorDoc?.fileName, false);
                                  e.target.value = '';
                                }}
                                className="hidden"
                                disabled={isUploading}
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom Full-Width Attachment Slot / Per-File Chooser & Unified Action Toolbar */}
                    <div className="w-full min-w-0">
                      {hasFile && doc ? (
                        <div className="p-3 sm:px-4 sm:py-3.5 rounded-xl bg-slate-50/95 border border-slate-200/90 flex flex-col gap-3 min-w-0 overflow-hidden">
                          {/* Top Summary & Unified Action Toolbar */}
                          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0">
                            {/* Attached File Summary */}
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              {resolvedFiles.length === 1 &&
                              (docCategory === 'picture' ||
                                resolvedFiles[0]?.fileUrl?.startsWith('data:image/') ||
                                /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(resolvedFiles[0]?.name || '')) &&
                              (resolvedFiles[0]?.fileUrl || resolvedFiles[0]?.dataUrl) ? (
                                <button
                                  type="button"
                                  onClick={() => handlePreviewDoc(item.key, doc, item, 0)}
                                  className="w-11 h-11 rounded-lg overflow-hidden border border-slate-200 shrink-0 shadow-2xs bg-white cursor-pointer group relative"
                                  title={`Click to view ${resolvedFiles[0].name}`}
                                >
                                  <img
                                    src={resolvedFiles[0].fileUrl || resolvedFiles[0].dataUrl}
                                    alt={resolvedFiles[0].name}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                  />
                                </button>
                              ) : (
                                <div
                                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 shadow-2xs ${
                                    resolvedFiles.length > 1
                                      ? 'bg-purple-100 text-purple-700'
                                      : docCategory === 'picture'
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : docCategory === 'doc'
                                      ? 'bg-indigo-100 text-indigo-700'
                                      : 'bg-blue-100 text-blue-700'
                                  }`}
                                >
                                  {resolvedFiles.length > 1 ? (
                                    <Files size={17} />
                                  ) : docCategory === 'picture' ? (
                                    <ImageIcon size={16} />
                                  ) : docCategory === 'doc' ? (
                                    <FileText size={16} />
                                  ) : (
                                    <FileGeneric size={16} />
                                  )}
                                </div>
                              )}

                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                  <p
                                    className="text-xs sm:text-sm font-bold text-slate-800 truncate"
                                    title={resolvedFiles.length === 1 ? resolvedFiles[0].name : doc.name}
                                  >
                                    {resolvedFiles.length > 1
                                      ? `${resolvedFiles.length} Attached Files & Images`
                                      : resolvedFiles[0]?.name || doc.name}
                                  </p>
                                  {resolvedFiles.length > 1 && (
                                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 border border-purple-200 shrink-0">
                                      Choose a file below to view
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                                  <span className="shrink-0">
                                    {doc.uploadedAt ? new Date(doc.uploadedAt).toLocaleDateString() : 'Attached'}
                                  </span>
                                  {doc.size ? <span className="shrink-0">• {formatFileSize(doc.size)}</span> : null}
                                  <span className="uppercase font-bold text-[10px] text-slate-600 bg-slate-200/70 px-1.5 py-0.2 rounded shrink-0">
                                    {resolvedFiles.length > 1
                                      ? `${resolvedFiles.length} Files`
                                      : docCategory === 'picture'
                                      ? 'Picture'
                                      : docCategory === 'doc'
                                      ? 'Word Doc'
                                      : 'PDF'}
                                  </span>
                                </div>
                                {(doc.description || doc.notes) && (
                                  <p
                                    className="text-[11px] text-slate-600 truncate mt-1"
                                    title={`${doc.description ? `Desc: ${doc.description}` : ''} ${doc.notes ? `| Note: ${doc.notes}` : ''}`}
                                  >
                                    {doc.description ? <span className="font-semibold text-slate-700">{doc.description}</span> : null}
                                    {doc.description && doc.notes ? ' — ' : ''}
                                    {doc.notes ? <span className="italic text-slate-500">{doc.notes}</span> : null}
                                  </p>
                                )}
                              </div>
                            </div>

                            {/* Single Aligned Action Toolbar */}
                            <div className="flex items-center gap-1.5 flex-wrap md:justify-end shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-200/70">
                              <button
                                type="button"
                                onClick={() => handlePreviewDoc(item.key, doc, item, 0)}
                                className="h-8 px-3 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-slate-200 hover:border-blue-200 text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                                title="Preview attached file(s)"
                              >
                                <Eye size={13} />
                                <span>{resolvedFiles.length > 1 ? `View All (${resolvedFiles.length})` : 'View'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  if (resolvedFiles.length > 1) {
                                    resolvedFiles.forEach((f, idx) => {
                                      const u = resolveSafeDocumentViewUrl(f.fileUrl || f.dataUrl || '');
                                      if (u) {
                                        setTimeout(() => downloadDocument(u, f.name || `${item.key}_${idx + 1}`), idx * 250);
                                      }
                                    });
                                  } else {
                                    const resolvedUrl = resolveSafeDocumentViewUrl(
                                      resolvedFiles[0]?.fileUrl || resolvedFiles[0]?.dataUrl || resolveDocDataUrl(item.key, doc)
                                    );
                                    downloadDocument(resolvedUrl, resolvedFiles[0]?.name || doc?.name || `${item.key}_document`);
                                  }
                                }}
                                className="h-8 px-3 rounded-lg bg-white hover:bg-emerald-50 text-emerald-700 border border-slate-200 hover:border-emerald-200 text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                                title={resolvedFiles.length > 1 ? 'Download all attached files' : 'Download attached file'}
                              >
                                <Download size={13} />
                                <span>{resolvedFiles.length > 1 ? 'Download All' : 'Download'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => openEditDocDialog(item)}
                                className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                                title="Edit description, notes, or files"
                              >
                                <Edit2 size={13} className="text-blue-600" />
                                <span>Edit / Update</span>
                              </button>

                              <label
                                htmlFor={`add-more-slot-file-${item.key}`}
                                className="h-8 px-3 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                                title="Add more files to this document"
                              >
                                <Plus size={13} />
                                <span>Add More</span>
                              </label>
                              <input
                                type="file"
                                multiple
                                id={`add-more-slot-file-${item.key}`}
                                accept={
                                  item.allowedFileTypes?.length
                                    ? `${item.allowedFileTypes.map((t: string) => (t.startsWith('.') ? t : `.${t}`)).join(',')},image/*,.jpg,.jpeg,.png,.webp,.jfif,.img,.bmp,.heic,.pdf,.doc,.docx,.docs,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document`
                                    : '.pdf,.doc,.docx,.docs,.jpg,.jpeg,.jfif,.png,.webp,.heic,.img,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream'
                                }
                                onChange={(e) => {
                                  onSelectFiles(item.key, item.title, e.target.files, (item as any).instructorDoc?.fileName, true);
                                  e.target.value = '';
                                }}
                                className="hidden"
                                disabled={isUploading}
                              />

                              <label
                                htmlFor={`replace-doc-${item.key}`}
                                className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                                title="Replace all attached files"
                              >
                                <RefreshCw size={12} className={isUploading ? 'animate-spin' : ''} />
                                <span>{isUploading ? 'Uploading...' : 'Replace All'}</span>
                              </label>
                              <input
                                type="file"
                                multiple
                                id={`replace-doc-${item.key}`}
                                accept=".pdf,.doc,.docx,.docs,.jpg,.jpeg,.jfif,.png,.webp,.heic,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream"
                                onChange={(e) => {
                                  onSelectFiles(item.key, item.title, e.target.files, (item as any).instructorDoc?.fileName, false);
                                  e.target.value = '';
                                }}
                                className="hidden"
                                disabled={isUploading}
                              />

                              <button
                                type="button"
                                onClick={() => handleRemoveDoc(item.key)}
                                className="h-8 w-8 rounded-lg bg-white border border-slate-200 text-slate-400 hover:text-red-600 hover:bg-red-50 hover:border-red-200 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                title="Remove document"
                                aria-label={`Remove ${item.title}`}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>

                          {/* Individual File & Image Chooser List (Select & View Every File Directly) */}
                          {resolvedFiles.length > 1 && (
                            <div className="pt-2.5 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {resolvedFiles.map((fItem, fIdx) => {
                                const fCat = getFileCategory(fItem.name || fItem.fileType || '');
                                const fUrl = resolveSafeDocumentViewUrl(fItem.fileUrl || fItem.dataUrl || '');
                                const isImgFile =
                                  fCat === 'picture' ||
                                  fUrl.startsWith('data:image/') ||
                                  /\.(jpg|jpeg|jfif|png|webp|gif|bmp|heic)$/i.test(fItem.name || '');

                                return (
                                  <div
                                    key={fItem.id || fIdx}
                                    className="p-2 sm:px-3 sm:py-2 rounded-xl bg-white border border-slate-200 hover:border-blue-300 flex items-center justify-between gap-2.5 shadow-2xs transition-all"
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                      {isImgFile && fUrl ? (
                                        <button
                                          type="button"
                                          onClick={() => handlePreviewDoc(item.key, doc, item, fIdx)}
                                          className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 shrink-0 cursor-pointer group relative"
                                          title={`Click to view image: ${fItem.name}`}
                                        >
                                          <img
                                            src={fUrl}
                                            alt={fItem.name}
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                          />
                                        </button>
                                      ) : (
                                        <div
                                          className={`w-9 h-9 rounded-lg flex items-center justify-center text-[11px] font-extrabold shrink-0 border ${
                                            fCat === 'doc'
                                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                              : 'bg-blue-50 text-blue-700 border-blue-200'
                                          }`}
                                        >
                                          #{fIdx + 1}
                                        </div>
                                      )}

                                      <div className="min-w-0 flex-1">
                                        <p
                                          className="text-xs font-bold text-slate-800 truncate"
                                          title={`${fIdx + 1}. ${fItem.name}`}
                                        >
                                          {fIdx + 1}. {fItem.name}
                                        </p>
                                        <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5">
                                          <span className="uppercase font-bold text-[9px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                                            {isImgFile ? 'Image' : fCat === 'doc' ? 'Word' : 'PDF'}
                                          </span>
                                          {fItem.size ? <span>• {formatFileSize(fItem.size)}</span> : null}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => handlePreviewDoc(item.key, doc, item, fIdx)}
                                        className="h-7 px-2.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                        title={`View file #${fIdx + 1}: ${fItem.name}`}
                                      >
                                        <Eye size={12} />
                                        <span>View</span>
                                      </button>
                                      {fUrl && (
                                        <button
                                          type="button"
                                          onClick={() => downloadDocument(fUrl, fItem.name || `${item.key}_${fIdx + 1}`)}
                                          className="h-7 w-7 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 inline-flex items-center justify-center transition-colors cursor-pointer"
                                          title={`Download ${fItem.name}`}
                                        >
                                          <Download size={12} />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : (
                        /* Empty Attachment Slot - "Attach a File" dropzone */
                        <label
                          htmlFor={`attach-file-slot-${item.key}`}
                          className={`w-full py-3 px-4 rounded-xl border border-dashed border-slate-300 hover:border-blue-400 bg-slate-50/60 hover:bg-blue-50/30 transition-all flex items-center justify-between gap-3 cursor-pointer group ${
                            isUploading ? 'opacity-50 cursor-not-allowed' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-500 group-hover:text-blue-600 group-hover:border-blue-200 flex items-center justify-center shrink-0 transition-colors shadow-2xs">
                              <Paperclip size={14} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-700 group-hover:text-blue-700 transition-colors">
                                {isUploading ? 'Uploading attachment...' : 'Attach document file(s) (Click or drag & drop)'}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                Accepted: {item.allowedFileTypes?.length
                                  ? item.allowedFileTypes.map((t: string) => t.replace('.', '').toUpperCase()).join(', ')
                                  : 'PDF, Word (DOC/DOCX), or Pictures'} up to {item.maxFileSize ? Math.round(item.maxFileSize / (1024 * 1024)) : 10}MB • You can select multiple files
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-bold text-blue-600 group-hover:text-blue-700 whitespace-nowrap hidden sm:inline-flex items-center gap-1 shrink-0">
                            Browse <Upload size={12} />
                          </span>
                          <input
                            type="file"
                            multiple
                            id={`attach-file-slot-${item.key}`}
                            accept={
                              item.allowedFileTypes?.length
                                ? `${item.allowedFileTypes.map((t: string) => (t.startsWith('.') ? t : `.${t}`)).join(',')},image/*,.jpg,.jpeg,.png,.webp,.jfif,.img,.bmp,.heic,.pdf,.doc,.docx,.docs,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document`
                                : '.pdf,.doc,.docx,.docs,.jpg,.jpeg,.jfif,.png,.webp,.heic,.img,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream'
                            }
                            onChange={(e) => {
                              onSelectFiles(item.key, item.title, e.target.files, (item as any).instructorDoc?.fileName, false);
                              e.target.value = '';
                            }}
                            className="hidden"
                            disabled={isUploading}
                          />
                        </label>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {totalDocPages > 1 && (
              <div className="px-4 py-3 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 no-print">
                <div className="flex items-center gap-3 flex-wrap">
                  <span>
                    Showing{' '}
                    <strong className="text-slate-800">{(safeDocPage - 1) * docPerPage + 1}</strong> to{' '}
                    <strong className="text-slate-800">
                      {Math.min(safeDocPage * docPerPage, filteredDocRequirements.length)}
                    </strong>{' '}
                    of <strong className="text-slate-800">{filteredDocRequirements.length}</strong> documents
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span>Per page:</span>
                    <select
                      value={docPerPage}
                      onChange={(e) => setDocPerPage(Number(e.target.value))}
                      className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value={10}>10</option>
                      <option value={20}>20</option>
                      <option value={50}>50</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setDocPage((p) => Math.max(1, Math.min(p, totalDocPages) - 1))}
                    disabled={safeDocPage <= 1}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>
                  {getPaginationWindow(safeDocPage, totalDocPages, 7).map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setDocPage(pageNum)}
                      className={`min-w-[30px] h-7 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        pageNum === safeDocPage
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setDocPage((p) => Math.min(totalDocPages, Math.min(p, totalDocPages) + 1))}
                    disabled={safeDocPage >= totalDocPages}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Submit Document with Description & Notes Dialog Modal */}
      <AnimatePresence>
        {submitDialog && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl w-full max-w-lg shadow-2xl p-6 border border-slate-100 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                    <FileCheck size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-base">Submit Document to Instructor</h3>
                    <p className="text-xs text-slate-500">Upload and submit "{submitDialog.title}" for your OJT Instructor's review and verification</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSubmitDialog(null)}
                  className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Selected Files List with + Add More button */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-800">
                      Selected Files ({submitDialog.files.length})
                    </span>
                    <span className="text-[10px] text-slate-500">
                      • Total: {formatFileSize(submitDialog.files.reduce((sum, f) => sum + (Number(f.size) || 0), 0))}
                    </span>
                  </div>

                  <label
                    htmlFor="dialog-add-more-input"
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                    title="Add more files to this document requirement"
                  >
                    <Plus size={13} /> Add More Files
                  </label>
                  <input
                    type="file"
                    multiple
                    id="dialog-add-more-input"
                    accept=".pdf,.doc,.docx,.docs,.jpg,.jpeg,.jfif,.png,.webp,.heic,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream"
                    onChange={(e) => {
                      handleDialogAddMoreFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>

                <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                  {submitDialog.files.map((fileItem, idx) => {
                    const cat = getFileCategory(fileItem.name);
                    return (
                      <div
                        key={fileItem.id || idx}
                        className="p-2.5 bg-slate-50 hover:bg-blue-50/50 rounded-xl border border-slate-200 flex items-center justify-between gap-2.5 transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-md bg-blue-100 text-blue-700 text-[10px] font-extrabold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 truncate text-xs" title={fileItem.name}>
                              {fileItem.name}
                            </p>
                            <span className="text-[10px] text-slate-400">
                              {formatFileSize(fileItem.size)} • {cat === 'picture' ? 'Image' : cat === 'doc' ? 'Word Document' : 'PDF'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDialogRemoveFile(idx)}
                          className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                          title="Remove file"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {submitDialog.instructorDocName && (
                <div className="p-3 bg-violet-50/90 rounded-2xl border border-violet-200 flex items-center justify-between text-xs text-violet-950">
                  <div className="flex items-center gap-2 truncate">
                    <span className="w-2 h-2 rounded-full bg-violet-600 animate-pulse" />
                    <span className="truncate">
                      Complying with: <strong>{submitDialog.instructorDocName}</strong>
                    </span>
                  </div>
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-violet-200 text-violet-900 border border-violet-300 shrink-0">
                    Instructor Template
                  </span>
                </div>
              )}

              {/* Description Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Document Description <span className="text-red-500">*</span></span>
                  <span className="text-[10px] text-slate-400 font-normal">e.g. Approved MOA signed by HTE director</span>
                </label>
                <input
                  type="text"
                  placeholder="Provide a brief summary or title of this document..."
                  value={submitDialog.description}
                  onChange={(e) => setSubmitDialog({ ...submitDialog, description: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden"
                />
              </div>

              {/* Notes Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Notes for OJT Instructor</span>
                  <span className="text-[10px] text-slate-400 font-normal">Optional remarks or details for your instructor</span>
                </label>
                <textarea
                  rows={3}
                  placeholder="Add any additional context, expiry date, notary status, or notes for your OJT Instructor..."
                  value={submitDialog.notes}
                  onChange={(e) => setSubmitDialog({ ...submitDialog, notes: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSubmitDialog(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={uploadingKey === submitDialog.docKey}
                  onClick={() => {
                    handleFileUpload(
                      submitDialog.docKey,
                      submitDialog.files,
                      submitDialog.description,
                      submitDialog.notes,
                      false
                    );
                  }}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-md shadow-blue-200 inline-flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  {uploadingKey === submitDialog.docKey ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" /> Submitting to Instructor...
                    </>
                  ) : (
                    <>
                      <Send size={14} /> Submit {submitDialog.files.length} File{submitDialog.files.length > 1 ? 's' : ''} to Instructor
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add New Document Modal (Trainee can add more custom documents) */}
      <AnimatePresence>
        {addDocDialog && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl w-full max-w-lg shadow-2xl p-6 border border-slate-100 flex flex-col gap-4 max-h-[92vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shadow-xs">
                    <Plus size={22} className="stroke-[2.5]" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-slate-900 text-base">Add New Document</h3>
                    <p className="text-xs text-slate-500">Upload additional credentials, clearances, or required certificates</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAddDocDialog(null)}
                  className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Quick Suggestions Pills */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                  <Sparkles size={12} className="text-amber-500" /> Quick Document Suggestions:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {COMMON_DOCUMENT_SUGGESTIONS.map((sug) => (
                    <button
                      key={sug.title}
                      type="button"
                      onClick={() =>
                        setAddDocDialog((prev) =>
                          prev
                            ? {
                                ...prev,
                                title: sug.title,
                                description: prev.description || sug.desc,
                              }
                            : prev
                        )
                      }
                      className="px-2.5 py-1 rounded-xl text-[11px] font-semibold bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 hover:border-blue-300 transition-colors cursor-pointer"
                    >
                      + {sug.title}
                    </button>
                  ))}
                </div>
              </div>

              {/* Document Title */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Document Title / Name <span className="text-red-500">*</span></span>
                  <span className="text-[10px] text-slate-400 font-normal">e.g. Barangay Clearance, Police Clearance</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Barangay Clearance"
                  value={addDocDialog.title}
                  onChange={(e) => setAddDocDialog({ ...addDocDialog, title: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden"
                />
              </div>

              {/* Document Description */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Description / Purpose</span>
                  <span className="text-[10px] text-slate-400 font-normal">Brief summary of this document</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Official clearance document from Barangay Hall for OJT compliance"
                  value={addDocDialog.description}
                  onChange={(e) => setAddDocDialog({ ...addDocDialog, description: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden"
                />
              </div>

              {/* Notes for Instructor */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Notes for OJT Instructor</span>
                  <span className="text-[10px] text-slate-400 font-normal">Optional remarks or validity dates</span>
                </label>
                <textarea
                  rows={2}
                  placeholder="Remarks, issue date, or special details for your OJT instructor..."
                  value={addDocDialog.notes}
                  onChange={(e) => setAddDocDialog({ ...addDocDialog, notes: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden resize-none"
                />
              </div>

              {/* File Attachment & Upload Section */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Paperclip size={13} className="text-blue-600" />
                    Attach Files ({addDocDialog.files.length})
                  </span>
                  <label
                    htmlFor="add-modal-upload-input"
                    className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Plus size={13} /> Select File(s)
                  </label>
                  <input
                    type="file"
                    multiple
                    id="add-modal-upload-input"
                    accept=".pdf,.doc,.docx,.docs,.jpg,.jpeg,.jfif,.png,.webp,.heic,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream"
                    onChange={(e) => {
                      handleAddDialogAddFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>

                {addDocDialog.files.length === 0 ? (
                  <label
                    htmlFor="add-modal-dropzone-input"
                    className="w-full py-5 px-4 rounded-2xl border-2 border-dashed border-slate-200 hover:border-blue-400 bg-slate-50/70 hover:bg-blue-50/30 transition-all flex flex-col items-center justify-center text-center cursor-pointer group"
                  >
                    <Upload size={24} className="text-slate-400 group-hover:text-blue-600 mb-1 transition-colors" />
                    <p className="text-xs font-bold text-slate-700 group-hover:text-blue-700">
                      Click to choose files or drag & drop here
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Supports Pictures (JPG, PNG, WEBP), PDF, Word (DOC, DOCX) up to 10MB
                    </p>
                    <input
                      type="file"
                      multiple
                      id="add-modal-dropzone-input"
                      accept=".pdf,.doc,.docx,.docs,.jpg,.jpeg,.jfif,.png,.webp,.heic,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream"
                      onChange={(e) => {
                        handleAddDialogAddFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                ) : (
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {addDocDialog.files.map((fileItem, idx) => {
                      const cat = getFileCategory(fileItem.name);
                      return (
                        <div
                          key={fileItem.id || idx}
                          className="p-2 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 h-5 rounded-md bg-blue-100 text-blue-700 text-[10px] font-extrabold flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800 truncate text-xs" title={fileItem.name}>
                                {fileItem.name}
                              </p>
                              <span className="text-[10px] text-slate-400">
                                {formatFileSize(fileItem.size)} • {cat === 'picture' ? 'Image' : cat === 'doc' ? 'Word' : 'PDF'}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAddDialogRemoveFile(idx)}
                            className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAddDocDialog(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isAddingDoc || !addDocDialog.title.trim()}
                  onClick={handleAddDocumentSubmit}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-md shadow-blue-200 inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isAddingDoc ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" /> Saving Document...
                    </>
                  ) : (
                    <>
                      <CheckCircle size={14} />
                      {addDocDialog.files.length > 0
                        ? `Add & Upload ${addDocDialog.files.length} File${addDocDialog.files.length > 1 ? 's' : ''}`
                        : 'Add Document Requirement'}
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit / Update Existing Document Modal */}
      <AnimatePresence>
        {editDocDialog && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl w-full max-w-lg shadow-2xl p-6 border border-slate-100 flex flex-col gap-4 max-h-[92vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shadow-xs">
                    <Edit2 size={20} className="stroke-[2.5]" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-slate-900 text-base">Update Document</h3>
                    <p className="text-xs text-slate-500">Edit details, update description, or manage attached files</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditDocDialog(null)}
                  className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Document Title */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Document Title</span>
                  {editDocDialog.isCustom ? (
                    <span className="text-[10px] text-purple-600 font-bold">Custom Document (Editable)</span>
                  ) : (
                    <span className="text-[10px] text-slate-400">Institutional Requirement</span>
                  )}
                </label>
                <input
                  type="text"
                  value={editDocDialog.title}
                  disabled={!editDocDialog.isCustom}
                  onChange={(e) => setEditDocDialog({ ...editDocDialog, title: e.target.value })}
                  className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-blue-500 outline-hidden ${
                    !editDocDialog.isCustom ? 'bg-slate-100 text-slate-600 cursor-not-allowed' : 'bg-white'
                  }`}
                />
              </div>

              {/* Description Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Description / Summary</span>
                  <span className="text-[10px] text-slate-400 font-normal">Context regarding this submission</span>
                </label>
                <input
                  type="text"
                  placeholder="Provide updated description..."
                  value={editDocDialog.description}
                  onChange={(e) => setEditDocDialog({ ...editDocDialog, description: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden"
                />
              </div>

              {/* Notes Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Notes for OJT Instructor</span>
                  <span className="text-[10px] text-slate-400 font-normal">Remarks or instructions for review</span>
                </label>
                <textarea
                  rows={2}
                  placeholder="Add notes for your OJT instructor..."
                  value={editDocDialog.notes}
                  onChange={(e) => setEditDocDialog({ ...editDocDialog, notes: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden resize-none"
                />
              </div>

              {/* Attached Files Management */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Files size={13} className="text-indigo-600" />
                    Attached Files ({editDocDialog.files.length})
                  </span>
                  <label
                    htmlFor="edit-modal-upload-input"
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Plus size={13} /> Add More Files
                  </label>
                  <input
                    type="file"
                    multiple
                    id="edit-modal-upload-input"
                    accept=".pdf,.doc,.docx,.docs,.jpg,.jpeg,.jfif,.png,.webp,.heic,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream"
                    onChange={(e) => {
                      handleEditDialogAddFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>

                {editDocDialog.files.length === 0 ? (
                  <label
                    htmlFor="edit-modal-dropzone-input"
                    className="w-full py-4 px-4 rounded-2xl border-2 border-dashed border-slate-200 hover:border-indigo-400 bg-slate-50/70 hover:bg-indigo-50/30 transition-all flex flex-col items-center justify-center text-center cursor-pointer group"
                  >
                    <Upload size={20} className="text-slate-400 group-hover:text-indigo-600 mb-1" />
                    <p className="text-xs font-bold text-slate-700 group-hover:text-indigo-700">No files attached yet. Click to upload</p>
                    <input
                      type="file"
                      multiple
                      id="edit-modal-dropzone-input"
                      accept=".pdf,.doc,.docx,.docs,.jpg,.jpeg,.jfif,.png,.webp,.heic,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream"
                      onChange={(e) => {
                        handleEditDialogAddFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                ) : (
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {editDocDialog.files.map((fileItem, idx) => {
                      const cat = getFileCategory(fileItem.name);
                      return (
                        <div
                          key={fileItem.id || idx}
                          className="p-2 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 h-5 rounded-md bg-indigo-100 text-indigo-700 text-[10px] font-extrabold flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800 truncate text-xs" title={fileItem.name}>
                                {fileItem.name}
                              </p>
                              <span className="text-[10px] text-slate-400">
                                {formatFileSize(fileItem.size)} • {cat === 'picture' ? 'Image' : cat === 'doc' ? 'Word' : 'PDF'}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleEditDialogRemoveFile(idx)}
                            className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Remove file"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditDocDialog(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingEdit || !editDocDialog.title.trim()}
                  onClick={handleEditDocumentSubmit}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-md shadow-blue-200 inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSavingEdit ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" /> Saving Changes...
                    </>
                  ) : (
                    <>
                      <CheckCircle size={14} /> Save & Update Document
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Document Preview Modal */}
      <AnimatePresence>
        {previewDoc && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4 print:p-0 print:bg-white print:static print:z-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-white rounded-3xl w-full max-w-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden print:max-h-none print:shadow-none print:rounded-none print:overflow-visible print:border-none"
            >
              {/* Modal Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-white print:pb-2 print:border-slate-800">
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold text-slate-900 text-base truncate">{previewDoc.title}</h3>
                  <p className="text-xs text-slate-500 truncate max-w-xs sm:max-w-md">
                    {previewDoc.fileName} {previewDoc.files && previewDoc.files.length > 1 ? `(File ${(previewDoc.activeFileIndex ?? 0) + 1} of ${previewDoc.files.length})` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap shrink-0 no-print">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-200 transition-colors cursor-pointer"
                  >
                    <Printer size={13} /> Print
                  </button>

                  {previewDoc.dataUrl && (
                    <button
                      type="button"
                      onClick={() => downloadDocument(previewDoc.dataUrl || '', previewDoc.fileName)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 text-white rounded-xl text-xs font-semibold hover:bg-emerald-700 transition-all shadow-sm cursor-pointer"
                      title="Download file"
                    >
                      <Download size={13} /> Download
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const item = allDocRequirements.find((d) => d.key === previewDoc.key || d.id === previewDoc.key);
                      if (item) {
                        setPreviewDoc(null);
                        openEditDocDialog(item);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                    title="Edit description, notes, or files"
                  >
                    <Edit2 size={13} /> Edit / Update
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (previewDoc?.key) {
                        handleRemoveDoc(previewDoc.key);
                        setPreviewDoc(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-red-50 text-red-600 hover:bg-red-100 border border-red-200 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                    title="Remove file"
                  >
                    <Trash2 size={13} /> Remove
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreviewDoc(null)}
                    className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors ml-1 cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Multi-File Tab Bar */}
              {previewDoc.files && previewDoc.files.length > 1 && (
                <div className="px-6 py-2.5 bg-indigo-50/60 border-b border-indigo-100 flex items-center gap-2 overflow-x-auto no-scrollbar">
                  <span className="text-[11px] font-extrabold text-indigo-900 uppercase tracking-wider shrink-0 flex items-center gap-1.5">
                    <Files size={13} className="text-indigo-600" /> Attached Files ({previewDoc.files.length}):
                  </span>
                  {previewDoc.files.map((fileItem, idx) => {
                    const isActive = (previewDoc.activeFileIndex ?? 0) === idx;
                    return (
                      <button
                        key={fileItem.id || idx}
                        type="button"
                        onClick={() => {
                          const resolvedUrl = resolveSafeDocumentViewUrl(fileItem.fileUrl || fileItem.dataUrl || '');
                          setPreviewDoc({
                            ...previewDoc,
                            activeFileIndex: idx,
                            fileName: fileItem.name,
                            dataUrl: resolvedUrl,
                            fileSize: fileItem.size,
                          });
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                          isActive
                            ? 'bg-blue-600 text-white shadow-blue-200 ring-2 ring-blue-400'
                            : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        <span className="opacity-80">{idx + 1}.</span>
                        <span className="max-w-[150px] truncate">{fileItem.name}</span>
                        {fileItem.size ? (
                          <span className={`text-[10px] ${isActive ? 'text-blue-100' : 'text-slate-400'}`}>
                            ({formatFileSize(fileItem.size)})
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Document Meta Ribbon */}
              <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-100 text-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-slate-600">
                  <span><strong>Student:</strong> {employee?.name || currentUser?.name || 'Trainee'}</span>
                  <span><strong>ID:</strong> {employee?.employeeId || currentUser?.employeeId || 'N/A'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">
                    {previewDoc.uploadedAt ? `Uploaded ${new Date(previewDoc.uploadedAt).toLocaleDateString()}` : ''}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                    ✓ PASSED
                  </span>
                </div>
              </div>

              {/* Description & Notes in Preview Modal */}
              {(previewDoc.description || previewDoc.notes) && (
                <div className="px-6 py-2 bg-blue-50/50 border-b border-blue-100/60 text-xs flex flex-col gap-1">
                  {previewDoc.description && (
                    <div className="text-slate-700">
                      <span className="font-bold text-slate-800">Description: </span>
                      {previewDoc.description}
                    </div>
                  )}
                  {previewDoc.notes && (
                    <div className="text-slate-500 italic">
                      <span className="font-semibold text-slate-700 not-italic">Notes: </span>
                      {previewDoc.notes}
                    </div>
                  )}
                </div>
              )}

              {/* Preview Content */}
              <div className="flex-1 overflow-y-auto p-4 bg-slate-100 flex items-center justify-center min-h-[350px]">
                {previewDoc.dataUrl ? (
                  (() => {
                    const cat = getFileCategory(previewDoc.fileName || previewDoc.dataUrl);
                    const isImg =
                      cat === 'picture' ||
                      previewDoc.dataUrl.startsWith('data:image/') ||
                      previewDoc.dataUrl.match(/\.(jpeg|jpg|jfif|gif|png|webp|bmp|heic)($|\?)/i) ||
                      previewDoc.fileName?.match(/\.(jpeg|jpg|jfif|gif|png|webp|bmp|heic)$/i);
                    const isWord =
                      cat === 'doc' ||
                      previewDoc.dataUrl.startsWith('data:application/msword') ||
                      previewDoc.dataUrl.startsWith('data:application/vnd') ||
                      previewDoc.dataUrl.startsWith('data:application/x-zip-compressed') ||
                      previewDoc.fileName?.match(/\.(doc|docx|docs)$/i);

                    if (isImg) {
                      return (
                        <div className="flex flex-col items-center justify-center gap-3 max-w-full">
                          <img
                            src={previewDoc.dataUrl}
                            alt={previewDoc.title}
                            className="max-h-[520px] max-w-full object-contain rounded-2xl shadow-lg border border-slate-200 bg-white"
                            onError={(e) => {
                              (e.currentTarget as HTMLElement).style.display = 'none';
                              const el = document.getElementById('preview-doc-img-err');
                              if (el) el.style.display = 'flex';
                            }}
                          />
                          <div id="preview-doc-img-err" style={{ display: 'none' }} className="flex-col items-center justify-center p-4 bg-amber-50 rounded-2xl border border-amber-200 text-amber-800 text-center max-w-sm">
                            <p className="text-xs font-bold">Image preview unavailable in browser</p>
                            <p className="text-[11px] text-amber-700 mt-0.5">Click Download Picture below to view the original file.</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => downloadDocument(previewDoc.dataUrl || '', previewDoc.fileName)}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                          >
                            <Download size={14} /> Download Picture
                          </button>
                        </div>
                      );
                    }

                    if (isWord) {
                      return (
                        <div className="w-full max-w-md bg-white rounded-3xl p-6 border border-blue-200 shadow-lg text-center">
                          <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3 border border-blue-100 shadow-inner">
                            <FileText size={36} className="stroke-[2.2]" />
                          </div>
                          <span className="px-3 py-1 rounded-full text-[10px] font-extrabold bg-blue-100 text-blue-800 border border-blue-200 uppercase tracking-wider inline-block mb-2">
                            Microsoft Word Document
                          </span>
                          <h4 className="text-base font-bold text-slate-900 mb-1">{previewDoc.title}</h4>
                          <p className="text-xs text-slate-500 font-mono mb-4 break-all">{previewDoc.fileName}</p>

                          <div className="bg-slate-50 rounded-2xl p-4 text-xs text-left space-y-2 border border-slate-100 mb-5 text-slate-600">
                            <div className="flex justify-between">
                              <span className="font-semibold text-slate-500">Document Type:</span>
                              <span className="font-bold text-slate-800">Word (.doc / .docx)</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="font-semibold text-slate-500">File Size:</span>
                              <span className="font-bold text-slate-800">
                                {previewDoc.fileSize ? formatFileSize(previewDoc.fileSize) : 'Available for Download'}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="font-semibold text-slate-500">Status:</span>
                              <span className="font-bold text-emerald-600">✓ PASSED / RECORDED</span>
                            </div>
                          </div>

                          <p className="text-[11px] text-slate-500 mb-4 leading-relaxed">
                            Word files download directly to open with Microsoft Word, Google Docs, or Office apps.
                          </p>

                          <button
                            type="button"
                            onClick={() => downloadDocument(previewDoc.dataUrl || '', previewDoc.fileName)}
                            className="w-full py-3 px-5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-lg shadow-blue-200 transition-all cursor-pointer"
                          >
                            <Download size={15} /> Download Word Document
                          </button>
                        </div>
                      );
                    }

                    return (
                      <iframe
                        src={previewDoc.dataUrl}
                        className="w-full h-[520px] rounded-2xl border border-slate-200 bg-white shadow"
                        title="Document Preview"
                      />
                    );
                  })()
                ) : (
                  <div className="w-full max-w-md bg-white rounded-3xl p-6 border border-slate-200 shadow-sm text-center">
                    <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3 border border-blue-100 shadow-inner">
                      <FileCheck size={32} />
                    </div>
                    <div className="flex items-center justify-center gap-1.5 mb-2">
                      <span className="px-3 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                        ✓ VERIFIED & RECORDED ({previewDoc.status?.toUpperCase() || 'PASSED'})
                      </span>
                    </div>
                    <h4 className="text-base font-bold text-slate-900 mb-1">{previewDoc.title}</h4>
                    <p className="text-xs text-slate-500 font-mono mb-4 break-all">Recorded File: {previewDoc.fileName}</p>

                    <div className="bg-slate-50 rounded-2xl p-4 text-xs text-left space-y-2 border border-slate-100 mb-5 text-slate-600">
                      <div className="flex justify-between">
                        <span className="font-semibold text-slate-500">Student Name:</span>
                        <span className="font-bold text-slate-800">{employee?.name || currentUser?.name || 'Trainee'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-semibold text-slate-500">Student ID:</span>
                        <span className="font-mono text-slate-800">{employee?.employeeId || currentUser?.employeeId || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-semibold text-slate-500">Institution:</span>
                        <span className="text-slate-800">Carlos Hilado Memorial State University</span>
                      </div>
                      {previewDoc.uploadedAt && (
                        <div className="flex justify-between">
                          <span className="font-semibold text-slate-500">Filing Date:</span>
                          <span className="text-slate-800">{new Date(previewDoc.uploadedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                        </div>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-500 mb-4 leading-relaxed">
                      Attach a fresh copy (Pictures, PDF, or Word Docs up to 10MB) below:
                    </p>

                    <label className="cursor-pointer px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 w-full">
                      <Send size={14} /> Submit Document to Instructor
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx,.docs,.jpg,.jpeg,.jfif,.png,.webp,.heic,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file && previewDoc.key) {
                            const submitFiles: SubmitDialogFile[] = [
                              {
                                id: `file-${Date.now()}`,
                                file,
                                name: file.name,
                                size: file.size,
                                fileType: file.type || 'application/octet-stream',
                              },
                            ];
                            handleFileUpload(previewDoc.key as any, submitFiles, undefined, undefined, false);
                            const newUrl = URL.createObjectURL(file);
                            setPreviewDoc((prev) => (prev ? { ...prev, dataUrl: newUrl, status: 'pending' } : null));
                          }
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-4 bg-white border-t border-slate-100 flex items-center justify-between">
                <p className="text-[11px] text-slate-400">Carlos Hilado Memorial State University • OJT Management</p>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 transition-colors"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
