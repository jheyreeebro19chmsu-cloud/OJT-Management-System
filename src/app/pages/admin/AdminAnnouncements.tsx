import {
  Megaphone,
  Plus,
  Edit2,
  Trash2,
  X,
  Save,
  Pin,
  Bell,
  Info,
  AlertTriangle,
  CheckCircle,
  Clock,
  Calendar,
  Filter,
  Search,
  RotateCcw,
  ArrowUpDown,
  GraduationCap,
  Eye,
  Download,
  Printer,
  Camera,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Upload,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import React, { useState, useEffect, useMemo } from 'react';
import { toast } from 'sonner';

import { authAPI } from '../../services/authApi';
import * as supabaseService from '../../services/supabaseService';
import { uploadDocumentToStorage as uploadDocFast } from '../../utils/documentStorage';
import { useApp } from '../../store/AppContext';
import { API_BASE } from '../../services/config';
import { Announcement, TraineeDocumentFile } from '../../types';
import { AnnouncementAttachmentView } from '../../components/AnnouncementAttachmentView';
import { formatFileSize } from '../../utils/attachmentHelper';
import { sortAnnouncements } from '../../utils/announcementHelper';
import { getPaginationWindow } from '../../utils/pagination';

const inflightAdminAnnUploads = new Map<string, Promise<{ fileUrl: string; dataUrl: string }>>();

function serializeAdminAnnFiles(combined: TraineeDocumentFile[]): string {
  const first = combined[0];
  if (!first) return '';
  if (combined.length === 1 && first.fileType.startsWith('image/')) {
    return first.fileUrl || first.dataUrl || '';
  }
  let type: 'pdf' | 'doc' | 'file' = 'file';
  if (first.fileType === 'application/pdf' || first.name.toLowerCase().endsWith('.pdf')) type = 'pdf';
  else if (first.name.match(/\.(doc|docx|txt|rtf|csv|xlsx|xls)$/i)) type = 'doc';
  else if (first.fileType.startsWith('image/')) type = 'image' as any;
  return JSON.stringify({
    url: first.fileUrl || first.dataUrl,
    name: first.name,
    type,
    size: formatFileSize(Number(first.size)),
    files: combined,
  });
}

function toLocalDateStr(isoStr?: string): string {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toLocalTimeStr(isoStr?: string): string {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

function isInstructorPost(ann: Announcement): boolean {
  if (!ann) return false;
  const role = (ann.createdByRole || '').toLowerCase();
  const by = (ann.createdBy || '').toLowerCase();
  if (role === 'admin' || role === 'instructor' || role === 'faculty' || role === 'coordinator') return true;
  if (role === 'host' || role === 'hte' || role === 'supervisor' || role === 'employee') return false;
  if (by.includes('hte') || by.includes('host') || by.includes('supervisor') || by.includes('company')) return false;
  return true;
}


const TYPE_CONFIG: Record<
  Announcement['type'],
  { label: string; color: string; bg: string; border: string; icon: React.ReactNode }
> = {
  info: {
    label: 'Information',
    color: 'text-blue-700',
    bg: 'bg-blue-50',
    border: 'border-blue-200',
    icon: <Info size={14} />,
  },
  warning: {
    label: 'Warning',
    color: 'text-amber-700',
    bg: 'bg-amber-50',
    border: 'border-amber-200',
    icon: <AlertTriangle size={14} />,
  },
  success: {
    label: 'Good News',
    color: 'text-green-700',
    bg: 'bg-green-50',
    border: 'border-green-200',
    icon: <CheckCircle size={14} />,
  },
  urgent: {
    label: 'Urgent',
    color: 'text-red-700',
    bg: 'bg-red-50',
    border: 'border-red-300',
    icon: <Bell size={14} />,
  },
};

const ROLE_LABELS: Record<Announcement['targetRole'], string> = {
  all: 'All Users',
  employee: 'Employees Only',
  admin: 'Admins Only',
  hte: 'HTE Only',
  host: 'Host Supervisors Only',
};

const BLANK_FORM = {
  title: '',
  content: '',
  photo: '',
  files: [] as TraineeDocumentFile[],
  reminder: '',
  deadlineAt: '',
  comments: '',
  requiresSubmission: false,
  type: 'info' as Announcement['type'],
  targetRole: 'all' as Announcement['targetRole'],
  isPinned: false,
  expiresAt: '',
  customDate: '',
  customTime: '',
};

export function AdminAnnouncements() {
  const {
    currentUser,
    employees,
    announcements,
    addAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    getAnnouncementSubmission,
    deleteAnnouncementSubmission,
    announcementSubmissions,
    getAnnouncementSubmissionStatus,
    getAnnouncementComments,
    addAnnouncementComment,
    deleteAnnouncementComment,
    settings,
    refreshData,
  } = useApp();

  // Active polling & storage listener to synchronize announcements live across accounts
  useEffect(() => {
    refreshData?.({ force: true }).catch(() => {});
    const onStorage = (e: Event) => {
      if (e instanceof StorageEvent && e.key) {
        refreshData?.({ force: true }).catch(() => {});
      }
    };
    window.addEventListener('storage', onStorage);
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        refreshData?.().catch(() => {});
      }
    }, 120000);
    return () => {
      window.removeEventListener('storage', onStorage);
      clearInterval(interval);
    };
  }, [refreshData]);
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>(settings?.activeAcademicYear || 'all');
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(BLANK_FORM);
  const [showSubmissionsId, setShowSubmissionsId] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [submittingComments, setSubmittingComments] = useState<Record<string, boolean>>({});

  // Date & Time Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'instructor' | 'hte'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | Announcement['type']>('all');
  const [datePreset, setDatePreset] = useState<'all' | 'sept_oct' | 'september' | 'october' | 'today' | 'week' | 'month'>('all');
  const [filterDate, setFilterDate] = useState('');
  const [timePeriod, setTimePeriod] = useState<'all' | 'morning' | 'afternoon' | 'evening'>('all');
  const [filterTime, setFilterTime] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [annPage, setAnnPage] = useState(1);
  const [annPerPage, setAnnPerPage] = useState(8);
  const [subModalPage, setSubModalPage] = useState(1);
  const subModalPerPage = 10;

  // Inline Date & Time adjustment state
  const [editingDateTimeId, setEditingDateTimeId] = useState<string | null>(null);
  const [editDateVal, setEditDateVal] = useState('');
  const [editTimeVal, setEditTimeVal] = useState('');

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      sourceFilter !== 'all' ||
      typeFilter !== 'all' ||
      datePreset !== 'all' ||
      filterDate ||
      timePeriod !== 'all' ||
      filterTime ||
      sortOrder !== 'newest'
  );

  const resetFilters = () => {
    setSearchQuery('');
    setSourceFilter('all');
    setTypeFilter('all');
    setDatePreset('all');
    setFilterDate('');
    setTimePeriod('all');
    setFilterTime('');
    setSortOrder('newest');
  };

  const handlePostComment = async (announcementId: string) => {
    if (submittingComments[announcementId]) return;
    const text = (commentDrafts[announcementId] || '').trim();
    if (!text) return;

    setSubmittingComments((prev) => ({ ...prev, [announcementId]: true }));
    try {
      await addAnnouncementComment({
        announcementId,
        employeeId: currentUser?.id,
        authorName: currentUser?.name || 'OJT Instructor',
        authorRole: 'admin',
        content: text,
        createdAt: new Date().toISOString(),
      });

      setCommentDrafts((prev) => ({ ...prev, [announcementId]: '' }));
      toast.success('Comment posted!');
    } catch {
      toast.error('Failed to post comment');
    } finally {
      setSubmittingComments((prev) => ({ ...prev, [announcementId]: false }));
    }
  };

  const upd = (key: string, val: string | boolean) => setForm((p) => ({ ...p, [key]: val }));

  const openAdd = () => {
    const now = new Date();
    setForm({
      ...BLANK_FORM,
      customDate: toLocalDateStr(now.toISOString()),
      customTime: toLocalTimeStr(now.toISOString()),
    });
    setEditId(null);
    setShowForm(true);
  };

  const openEdit = (ann: Announcement) => {
    const isDiscussionJson = typeof ann.comments === 'string' && ann.comments.trim().startsWith('[');
    setForm({
      title: ann.title,
      content: ann.content,
      type: ann.type,
      targetRole: ann.targetRole,
      isPinned: ann.isPinned,
      photo: ann.photo || '',
      files: ann.files || [],
      reminder: ann.reminder || '',
      deadlineAt: ann.deadlineAt ? ann.deadlineAt.slice(0, 16) : '',
      comments: isDiscussionJson ? '' : (ann.comments || ''),
      requiresSubmission: Boolean(ann.requiresSubmission),
      expiresAt: ann.expiresAt ? ann.expiresAt.slice(0, 16) : '',
      customDate: toLocalDateStr(ann.createdAt),
      customTime: toLocalTimeStr(ann.createdAt),
    });
    setEditId(ann.id);
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!form.title.trim() || !form.content.trim()) {
      toast.error('Title and content are required.');
      return;
    }

    let postCreatedAt = new Date().toISOString();
    if (form.customDate) {
      const todayStr = toLocalDateStr(new Date().toISOString());
      const nowTimeStr = toLocalTimeStr(new Date().toISOString());
      // If the user selected a custom date or non-default time, respect that date
      if (form.customDate !== todayStr || (form.customTime && form.customTime !== nowTimeStr)) {
        const timePart = form.customTime || nowTimeStr || '08:00';
        const parsed = new Date(`${form.customDate}T${timePart}`);
        if (!isNaN(parsed.getTime())) {
          postCreatedAt = parsed.toISOString();
        }
      }
    }

    const { customDate: _cd, customTime: _ct, ...restForm } = form;
    const hasFiles = (form.files && form.files.length > 0) || Boolean(form.photo);

    const data = {
      ...restForm,
      files: form.files && form.files.length > 0 ? form.files : undefined,
      requiresSubmission: form.requiresSubmission || hasFiles,
      academicYear: selectedAcademicYear === 'all' ? settings.activeAcademicYear : selectedAcademicYear,
      expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : undefined,
      deadlineAt: form.deadlineAt ? new Date(form.deadlineAt).toISOString() : undefined,
      createdAt: postCreatedAt,
      createdBy: currentUser?.name || 'OJT Instructor',
      createdByRole: (currentUser?.role === 'host' ? 'host' : 'admin') as 'admin' | 'host',
    };

    const editIdSnapshot = editId;
    const formSnapshot = { ...form, files: [...(form.files || [])] };

    // Close modal & show instant confirmation without waiting on any network roundtrip
    setShowForm(false);
    toast.success(
      editIdSnapshot
        ? 'Announcement updated!'
        : formSnapshot.files.length > 0
          ? `Announcement & ${formSnapshot.files.length} file(s) synced to Trainees' accounts!`
          : 'Announcement posted successfully!'
    );

    const finalizeSave = async () => {
      let resolvedFiles = formSnapshot.files;
      const hasPending = resolvedFiles.some((f) => inflightAdminAnnUploads.has(f.id));
      if (hasPending) {
        resolvedFiles = await Promise.all(
          resolvedFiles.map(async (f) => {
            const pending = inflightAdminAnnUploads.get(f.id);
            if (!pending) return f;
            const res = await pending;
            return {
              ...f,
              fileUrl: res.fileUrl || f.fileUrl,
              dataUrl: res.dataUrl || f.dataUrl,
            };
          })
        );
      }

      const clearedAllAttachments = Boolean(editIdSnapshot && resolvedFiles.length === 0 && !formSnapshot.photo);
      const finalPhoto =
        resolvedFiles.length > 0 ? serializeAdminAnnFiles(resolvedFiles) : data.photo;
      const finalData = {
        ...data,
        photo: clearedAllAttachments ? ('' as any) : (finalPhoto || undefined),
        files: clearedAllAttachments ? [] : (resolvedFiles.length > 0 ? resolvedFiles : data.files),
      };

      if (editIdSnapshot) {
        const existing = announcements.find((a) => a.id === editIdSnapshot);
        if (existing?.comments && existing.comments.trim().startsWith('[')) {
          (finalData as any).comments = existing.comments;
        }
        updateAnnouncement(editIdSnapshot, finalData);
      } else {
        addAnnouncement(finalData);
      }

      // Optional background sync with Django backend
      if (API_BASE && !editIdSnapshot) {
        try {
          const formData = new FormData();
          formData.append('user_id', String(currentUser?.id || ''));
          formData.append('title', formSnapshot.title);
          formData.append('content', formSnapshot.content);
          if (finalPhoto && finalPhoto.startsWith('data:')) {
            const res = await fetch(finalPhoto);
            const blob = await res.blob();
            formData.append('image', blob, `announcement_${Date.now()}.jpg`);
          }
          authAPI.postAnnouncement(Number(currentUser?.id || 0), formData).catch(() => {});
        } catch {
          // ignore background sync errors
        }
      }
    };

    void finalizeSave();
  };

  const handleDelete = (id: string) => {
    if (confirm('Delete this announcement?')) {
      deleteAnnouncement(id);
      toast.success('Announcement deleted.');
    }
  };

  const handleTogglePin = (ann: Announcement) => {
    updateAnnouncement(ann.id, { isPinned: !ann.isPinned });
    toast.success(ann.isPinned ? 'Unpinned.' : 'Pinned to top!');
  };

  const handleOpenEditDateTime = (ann: Announcement) => {
    setEditingDateTimeId(ann.id);
    setEditDateVal(toLocalDateStr(ann.createdAt) || '2026-09-15');
    setEditTimeVal(toLocalTimeStr(ann.createdAt) || '09:00');
  };

  const handleSaveDateTime = (ann: Announcement) => {
    if (!editDateVal) {
      toast.error('Please select a valid date.');
      return;
    }
    const timePart = editTimeVal || '08:30';
    const parsed = new Date(`${editDateVal}T${timePart}`);
    if (isNaN(parsed.getTime())) {
      toast.error('Invalid date or time format.');
      return;
    }
    updateAnnouncement(ann.id, { createdAt: parsed.toISOString() });
    setEditingDateTimeId(null);
    toast.success(
      `Announcement date & time adjusted to ${parsed.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })} at ${parsed.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })}!`
    );
  };

  const ayFilteredAnnouncements = announcements.filter((ann) => {
    if (selectedAcademicYear === 'all') return true;
    if (!ann.academicYear) return true;
    return ann.academicYear === selectedAcademicYear;
  });

  const instructorAnnouncementsCount = ayFilteredAnnouncements.filter((a) => isInstructorPost(a)).length;

  const filteredAnnouncements = ayFilteredAnnouncements.filter((ann) => {
    // 1. Source / Instructor filter
    if (sourceFilter === 'instructor' && !isInstructorPost(ann)) return false;
    if (sourceFilter === 'hte' && isInstructorPost(ann)) return false;

    // 2. Type filter
    if (typeFilter !== 'all' && ann.type !== typeFilter) return false;

    // 3. Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchTitle = (ann.title || '').toLowerCase().includes(q);
      const matchContent = (ann.content || '').toLowerCase().includes(q);
      const matchAuthor = (ann.createdBy || '').toLowerCase().includes(q);
      if (!matchTitle && !matchContent && !matchAuthor) return false;
    }

    const now = new Date();
    const todayStr = toLocalDateStr(now.toISOString());
    const createdDate = new Date(ann.createdAt);
    const annDateStr = toLocalDateStr(ann.createdAt);
    const annTimeStr = toLocalTimeStr(ann.createdAt);

    // 4. Date filter
    if (filterDate) {
      if (annDateStr !== filterDate) return false;
    } else if (datePreset !== 'all') {
      const m = createdDate.getMonth(); // 8 = Sept, 9 = Oct
      if (datePreset === 'sept_oct') {
        if (m !== 8 && m !== 9) return false;
      } else if (datePreset === 'september') {
        if (m !== 8) return false;
      } else if (datePreset === 'october') {
        if (m !== 9) return false;
      } else if (datePreset === 'today') {
        if (annDateStr !== todayStr) return false;
      } else if (datePreset === 'week') {
        const diffDays = (now.getTime() - createdDate.getTime()) / (1000 * 60 * 60 * 24);
        if (diffDays < 0 || diffDays > 7) return false;
      } else if (datePreset === 'month') {
        if (
          createdDate.getFullYear() !== now.getFullYear() ||
          createdDate.getMonth() !== now.getMonth()
        ) {
          return false;
        }
      }
    }

    // 5. Time of Day filter
    if (timePeriod !== 'all' && !isNaN(createdDate.getTime())) {
      const hr = createdDate.getHours();
      if (timePeriod === 'morning' && !(hr >= 0 && hr < 12)) return false;
      if (timePeriod === 'afternoon' && !(hr >= 12 && hr < 17)) return false;
      if (timePeriod === 'evening' && !(hr >= 17 && hr <= 23)) return false;
    }

    // 6. Specific Time filter (HH:mm)
    if (filterTime) {
      const [fHour, fMin] = filterTime.split(':');
      const [aHour] = annTimeStr.split(':');
      if (fMin === '00') {
        if (aHour !== fHour) return false;
      } else {
        if (annTimeStr !== filterTime) return false;
      }
    }

    return true;
  });

  const sorted = useMemo(() => {
    return sortAnnouncements(filteredAnnouncements, sortOrder);
  }, [filteredAnnouncements, sortOrder]);

  useEffect(() => {
    setAnnPage(1);
  }, [
    selectedAcademicYear,
    searchQuery,
    sourceFilter,
    typeFilter,
    datePreset,
    filterDate,
    timePeriod,
    filterTime,
    sortOrder,
    annPerPage,
  ]);

  useEffect(() => {
    setSubModalPage(1);
  }, [showSubmissionsId]);

  const totalAnnPages = Math.max(1, Math.ceil(sorted.length / annPerPage));
  const safeAnnPage = Math.min(annPage, totalAnnPages);
  const paginatedAnnouncements = useMemo(() => {
    const start = (safeAnnPage - 1) * annPerPage;
    return sorted.slice(start, start + annPerPage);
  }, [sorted, safeAnnPage, annPerPage]);

  const activeSubmittableEmployees = useMemo(
    () => employees.filter((e) => e.active && e.position !== 'OJT Instructor'),
    [employees]
  );

  const isExpired = (ann: Announcement) => {
    if (!ann.expiresAt) return false;
    return new Date(ann.expiresAt) < new Date();
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-800">Announcements & Notices</h2>
          <p className="text-sm text-gray-500">
            {filteredAnnouncements.length} total • {filteredAnnouncements.filter((a) => !isExpired(a)).length} active notices and updates
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap no-print">
          <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 py-1.5 shadow-sm">
            <span className="text-xs font-semibold text-gray-500">AY:</span>
            <select
              value={selectedAcademicYear}
              onChange={(e) => setSelectedAcademicYear(e.target.value)}
              className="text-xs font-bold text-blue-700 bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="all">All Academic Years</option>
              {settings.academicYears.map((ay) => (
                <option key={ay} value={ay}>
                  A.Y. {ay} {ay === settings.activeAcademicYear ? '(Active)' : ''}
                </option>
              ))}
            </select>
          </div>
          <button
            onClick={() => window.print()}
            className="flex items-center gap-2 px-4 py-2 bg-gray-800 text-white rounded-xl text-sm font-medium hover:bg-gray-900 transition-colors shadow-sm"
          >
            <Printer size={15} />
            Print Board
          </button>
          <button
            onClick={openAdd}
            className="flex items-center gap-2 px-4 py-2 bg-blue-700 text-white rounded-xl text-sm font-medium hover:bg-blue-800 transition-colors shadow-sm"
          >
            <Plus size={15} />
            Post Notice
          </button>
        </div>
      </div>

      {/* Quick stats */}
      <div className="grid grid-cols-4 gap-3 no-print">
        {(['info', 'warning', 'success', 'urgent'] as Announcement['type'][]).map((type) => {
          const c = TYPE_CONFIG[type];
          const count = ayFilteredAnnouncements.filter((a) => a.type === type).length;
          return (
            <button
              key={type}
              type="button"
              onClick={() => setTypeFilter((prev) => (prev === type ? 'all' : type))}
              className={`rounded-2xl p-3 text-center ${c.bg} border ${c.border} transition-all cursor-pointer ${
                typeFilter === type ? 'ring-2 ring-blue-500 scale-[1.01]' : 'hover:opacity-90'
              }`}
            >
              <div className={`flex justify-center mb-1 ${c.color}`}>{c.icon}</div>
              <p className={`text-xl font-bold ${c.color}`}>{count}</p>
              <p className="text-xs text-gray-500">{c.label}</p>
            </button>
          );
        })}
      </div>

      {/* Date & Time Filter Bar */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-xs space-y-3 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-gray-100">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-gray-800">
              <Filter size={14} className="text-blue-600" />
              Filter Announcements (Date & Time)
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSourceFilter('all')}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                  sourceFilter === 'all'
                    ? 'bg-gray-900 text-white shadow-2xs'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                All ({ayFilteredAnnouncements.length})
              </button>
              <button
                type="button"
                onClick={() => setSourceFilter('instructor')}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all inline-flex items-center gap-1 cursor-pointer ${
                  sourceFilter === 'instructor'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100'
                }`}
              >
                <GraduationCap size={12} />
                Instructor Announcements ({instructorAnnouncementsCount})
              </button>
              {ayFilteredAnnouncements.length > instructorAnnouncementsCount && (
                <button
                  type="button"
                  onClick={() => setSourceFilter('hte')}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                    sourceFilter === 'hte'
                      ? 'bg-purple-600 text-white shadow-2xs'
                      : 'bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100'
                  }`}
                >
                  HTE / Other ({ayFilteredAnnouncements.length - instructorAnnouncementsCount})
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-gray-500">
              Showing <strong className="text-gray-800">{sorted.length}</strong> of {ayFilteredAnnouncements.length}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer"
              >
                <RotateCcw size={11} />
                Reset Filter
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {/* Search Input */}
          <div className="relative sm:col-span-2 lg:col-span-1">
            <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
              Search
            </label>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Title, keyword, instructor..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Specific Date Filter */}
          <div>
            <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1 mb-1">
              <Calendar size={11} className="text-blue-600" /> Filter by Date
            </label>
            <div className="flex items-center gap-1">
              <input
                type="date"
                value={filterDate}
                onChange={(e) => {
                  setFilterDate(e.target.value);
                  if (e.target.value) setDatePreset('all');
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-gray-700"
              />
              {filterDate && (
                <button
                  type="button"
                  onClick={() => setFilterDate('')}
                  title="Clear date"
                  className="p-1.5 text-gray-400 hover:text-gray-600 bg-gray-100 rounded-lg cursor-pointer shrink-0"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          {/* Date Period Preset */}
          <div>
            <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1 mb-1">
              <Calendar size={11} className="text-emerald-600" /> Date Period
            </label>
            <select
              value={filterDate ? 'custom' : datePreset}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'custom') return;
                setFilterDate('');
                setDatePreset(val as any);
              }}
              className="w-full px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-gray-700"
            >
              <option value="all">All Dates</option>
              <option value="sept_oct">Sept – Oct (OJT Period)</option>
              <option value="september">September</option>
              <option value="october">October</option>
              <option value="today">Today</option>
              <option value="week">Last 7 Days</option>
              <option value="month">This Month</option>
              {filterDate && <option value="custom">Selected: {filterDate}</option>}
            </select>
          </div>

          {/* Specific Time Filter */}
          <div>
            <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1 mb-1">
              <Clock size={11} className="text-indigo-600" /> Filter by Time
            </label>
            <div className="flex items-center gap-1">
              <input
                type="time"
                value={filterTime}
                onChange={(e) => setFilterTime(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-gray-700"
              />
              {filterTime && (
                <button
                  type="button"
                  onClick={() => setFilterTime('')}
                  title="Clear time"
                  className="p-1.5 text-gray-400 hover:text-gray-600 bg-gray-100 rounded-lg cursor-pointer shrink-0"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          {/* Time of Day & Sort */}
          <div>
            <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1 mb-1">
              <ArrowUpDown size={11} className="text-amber-600" /> Time of Day & Sort
            </label>
            <div className="flex items-center gap-1">
              <select
                value={timePeriod}
                onChange={(e) => setTimePeriod(e.target.value as any)}
                className="w-1/2 px-2 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-gray-700"
              >
                <option value="all">All Times</option>
                <option value="morning">Morning (AM)</option>
                <option value="afternoon">Afternoon (12–5 PM)</option>
                <option value="evening">Evening (5 PM+)</option>
              </select>
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as any)}
                className="w-1/2 px-2 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-gray-700"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* List */}
      {sorted.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 shadow-sm border border-gray-100 text-center space-y-2">
          <Megaphone size={40} className="text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500 font-medium">
            {hasActiveFilters ? 'No announcements match your Date & Time filter' : 'No announcements yet'}
          </p>
          <p className="text-gray-400 text-sm mt-1">
            {hasActiveFilters
              ? 'Try clearing or adjusting your date and time filters above.'
              : 'Post your first announcement to notify employees'}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer mt-2"
            >
              <RotateCcw size={12} />
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {paginatedAnnouncements.map((ann, idx) => {
            const c = TYPE_CONFIG[ann.type];
            const expired = isExpired(ann);
            return (
              <motion.div
                key={ann.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.04 }}
                className={`bg-white rounded-2xl shadow-sm border overflow-hidden ${expired ? 'opacity-60' : ''}`}
              >
                <div
                  className={`h-1 ${ann.type === 'info' ? 'bg-blue-500' : ann.type === 'warning' ? 'bg-amber-500' : ann.type === 'success' ? 'bg-green-500' : 'bg-red-500'}`}
                />
                <div className="p-4">
                  <div className="flex items-start gap-3">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${c.bg}`}>
                      <span className={c.color}>{c.icon}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {ann.isPinned && <span className="text-sm">📌</span>}
                        <h3 className="font-bold text-gray-800 text-sm">{ann.title}</h3>
                        <span className={`text-xs px-2 py-0.5 rounded-full ${c.bg} ${c.color}`}>{c.label}</span>
                        {expired && (
                          <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">Expired</span>
                        )}
                      </div>
                      <p className="text-sm text-gray-600 mt-1.5 leading-relaxed">{ann.content}</p>
                      {(ann.photo || (ann.files && ann.files.length > 0)) && (
                        <div className="space-y-1.5">
                          <AnnouncementAttachmentView photo={ann.photo} files={ann.files} allowDownload={true} />
                          <div className="flex justify-start no-print">
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm('Remove the uploaded file(s) from this announcement?')) {
                                  updateAnnouncement(ann.id, { photo: '' as any, files: [] });
                                  toast.success('Uploaded file(s) removed from announcement!');
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-[11px] font-bold transition-colors cursor-pointer"
                              title="Remove uploaded file(s) from this announcement"
                            >
                              <Trash2 size={11} />
                              Remove Uploaded File(s)
                            </button>
                          </div>
                        </div>
                      )}
                      {ann.reminder && (
                        <p className="text-xs mt-2 text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                          Reminder: {ann.reminder}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-gray-500">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100 border border-gray-200 font-mono text-[11px] text-gray-700">
                          <Calendar size={11} className="text-blue-600" />{' '}
                          {new Date(ann.createdAt).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100 border border-gray-200 font-mono text-[11px] text-gray-700">
                          <Clock size={11} className="text-indigo-600" />{' '}
                          {new Date(ann.createdAt).toLocaleTimeString('en-US', {
                            hour: 'numeric',
                            minute: '2-digit',
                            hour12: true,
                          })}
                        </span>
                        {editingDateTimeId !== ann.id && (
                          <button
                            type="button"
                            onClick={() => handleOpenEditDateTime(ann)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[10px] font-bold text-blue-700 transition-colors cursor-pointer no-print"
                            title="Adjust announcement date & time"
                          >
                            <Edit2 size={9} />
                            Adjust Date & Time
                          </button>
                        )}
                        <span className="flex items-center gap-1">
                          👤 {ROLE_LABELS[ann.targetRole]}
                        </span>
                        {ann.createdBy && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 border ${
                              isInstructorPost(ann)
                                ? 'bg-blue-50 text-blue-800 border-blue-200'
                                : ann.createdByRole === 'employee'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-purple-50 text-purple-800 border-purple-200'
                            }`}
                          >
                            {isInstructorPost(ann) ? '🎓 Instructor:' : ann.createdByRole === 'employee' ? '👤 Trainee:' : '🏢 HTE:'} {ann.createdBy}
                          </span>
                        )}
                        {ann.expiresAt && (
                          <span>
                            📅 Expires{' '}
                            {new Date(ann.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          </span>
                        )}
                        {ann.deadlineAt && <span>⏳ Deadline {new Date(ann.deadlineAt).toLocaleString()}</span>}
                        {ann.requiresSubmission && <span className="text-purple-600">Requires employee response</span>}
                      </div>

                      {editingDateTimeId === ann.id && (
                        <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-blue-50/80 border border-blue-200 mt-2 no-print">
                          <span className="text-[11px] font-bold text-blue-900 flex items-center gap-1">
                            <Calendar size={12} className="text-blue-600" /> Adjust Date & Time:
                          </span>
                          <input
                            type="date"
                            value={editDateVal}
                            onChange={(e) => setEditDateVal(e.target.value)}
                            className="px-2.5 py-1 text-xs bg-white border border-blue-200 rounded-lg font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <input
                            type="time"
                            value={editTimeVal}
                            onChange={(e) => setEditTimeVal(e.target.value)}
                            className="px-2.5 py-1 text-xs bg-white border border-blue-200 rounded-lg font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveDateTime(ann)}
                            className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs cursor-pointer"
                          >
                            <Save size={11} /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingDateTimeId(null)}
                            className="px-2 py-1 rounded-lg bg-white hover:bg-gray-100 text-gray-600 border border-gray-200 text-[11px] font-semibold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                      {ann.requiresSubmission && (() => {
                        let passedCount = 0;
                        let missedCount = 0;
                        let pendingCount = 0;
                        activeSubmittableEmployees.forEach((e) => {
                          const st = getAnnouncementSubmissionStatus(ann, e.id);
                          if (st === 'passed') passedCount++;
                          else if (st === 'missed') missedCount++;
                          else pendingCount++;
                        });
                        const countMap = { passed: passedCount, missed: missedCount, pending: pendingCount };
                        return (
                          <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                            {(['passed', 'missed', 'pending'] as const).map((st) => {
                              const label = st === 'passed' ? 'Turned In' : st === 'missed' ? 'Missing' : 'Pending';
                              const color = st === 'passed' ? 'text-green-700 bg-green-50' : st === 'missed' ? 'text-red-700 bg-red-50' : 'text-amber-700 bg-amber-50';
                              return (
                                <div key={st} className={`rounded-lg border border-gray-100 p-2 ${color}`}>
                                  <p className="font-bold capitalize">{label}</p>
                                  <p className="opacity-80">{countMap[st]} employee(s)</p>
                                </div>
                              );
                            })}
                            <button
                              onClick={() => setShowSubmissionsId(ann.id)}
                              className="col-span-3 mt-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-purple-50 text-purple-700 text-xs font-bold border border-purple-100 hover:bg-purple-100 transition-colors no-print"
                            >
                              <Eye size={14} />
                              View Submissions
                            </button>
                          </div>
                        );
                      })()}

                      {/* Trainee Uploaded Files & Responses (visible whether or not requiresSubmission was toggled) */}
                      {(() => {
                        const annSubsMap = new Map<string, (typeof announcementSubmissions)[number]>();
                        announcementSubmissions
                          .filter((s) => s.announcementId === ann.id)
                          .forEach((s) => annSubsMap.set(s.employeeId, s));
                        activeSubmittableEmployees.forEach((emp) => {
                          const s = getAnnouncementSubmission(ann.id, emp.id);
                          if (s) annSubsMap.set(emp.id, s);
                        });
                        const annSubs = Array.from(annSubsMap.values());
                        if (annSubs.length === 0) return null;
                        return (
                          <div className="mt-3 pt-3 border-t border-gray-100 space-y-2 no-print">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[11px] font-bold text-blue-800 flex items-center gap-1.5">
                                <Upload size={12} className="text-blue-600" />
                                Trainee Uploads &amp; Responses ({annSubs.length})
                              </p>
                              <button
                                type="button"
                                onClick={() => setShowSubmissionsId(ann.id)}
                                className="text-[10px] font-bold text-purple-700 hover:text-purple-900 underline cursor-pointer"
                              >
                                View All Details
                              </button>
                            </div>
                            <div className="space-y-2 max-h-60 overflow-y-auto">
                              {annSubs.map((sub) => {
                                const emp = employees.find((e) => e.id === sub.employeeId || e.employeeId === sub.employeeId);
                                return (
                                  <div key={`${sub.announcementId}-${sub.employeeId}`} className="bg-blue-50/40 border border-blue-200/80 rounded-xl p-2.5 space-y-1.5 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-bold text-slate-900 text-[11px]">
                                        👤 {emp?.name || sub.employeeId}{' '}
                                        {emp?.employeeId ? <span className="text-[10px] font-normal text-slate-500">({emp.employeeId})</span> : null}
                                      </span>
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-[9px] text-slate-400">
                                          {new Date(sub.submittedAt).toLocaleString()}
                                        </span>
                                        <button
                                          type="button"
                                          title="Delete trainee upload & response across all accounts"
                                          onClick={() => {
                                            if (window.confirm('Delete this trainee upload/submission across all accounts?')) {
                                              void deleteAnnouncementSubmission(ann.id, sub.employeeId);
                                              toast.success('Trainee submission deleted!');
                                            }
                                          }}
                                          className="text-gray-400 hover:text-red-600 transition-colors p-0.5 rounded cursor-pointer"
                                        >
                                          <Trash2 size={12} />
                                        </button>
                                      </div>
                                    </div>
                                    {sub.message && (
                                      <p className="text-[11px] text-slate-700 bg-white/80 p-2 rounded-lg border border-slate-100">
                                        {sub.message}
                                      </p>
                                    )}
                                    {(sub.photo || (sub.files && sub.files.length > 0)) && (
                                      <AnnouncementAttachmentView
                                        photo={sub.photo}
                                        files={sub.files}
                                        allowDownload={true}
                                      />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}

                      {/* Discussion Comments Thread */}
                      <div className="mt-3 pt-3 border-t border-gray-100 no-print">
                        <p className="text-[11px] font-bold text-gray-700 mb-2 flex items-center gap-1">
                          💬 Discussion Comments ({getAnnouncementComments(ann.id).length})
                        </p>
                        <div className="space-y-1.5 max-h-40 overflow-y-auto mb-2">
                          {getAnnouncementComments(ann.id).map((c) => (
                            <div key={c.id} className="bg-gray-50 border border-gray-100 rounded-lg p-2 text-xs">
                              <div className="flex items-center justify-between mb-0.5">
                                <span className="font-bold text-gray-800 text-[11px]">{c.authorName}</span>
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[9px] text-gray-400">
                                    {new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                  {c.authorRole === 'admin' && (<>
                                      <button
                                        type="button"
                                        title="Delete comment across all accounts"
                                        onClick={() => {
                                          if (window.confirm('Delete this comment across all accounts?')) {
                                            void deleteAnnouncementComment(ann.id, c.id);
                                            toast.success('Comment deleted!');
                                          }
                                        }}
                                        className="text-gray-300 hover:text-red-500 transition-colors p-0.5 rounded cursor-pointer"
                                      >
                                        <Trash2 size={11} />
                                      </button>
                                  </>)}
                                </div>
                              </div>
                              <p className="text-gray-600 text-[11px]">{c.content}</p>
                            </div>
                          ))}
                          {getAnnouncementComments(ann.id).length === 0 && (
                            <p className="text-[10px] text-gray-400 italic">No comments yet.</p>
                          )}
                        </div>

                        {/* Reply / Comment input */}
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Write an instructor reply..."
                            value={commentDrafts[ann.id] || ''}
                            disabled={Boolean(submittingComments[ann.id])}
                            onChange={(e) => setCommentDrafts((prev) => ({ ...prev, [ann.id]: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                if (!submittingComments[ann.id]) {
                                  handlePostComment(ann.id);
                                }
                              }
                            }}
                            className="flex-1 px-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white disabled:opacity-60"
                          />
                          <button
                            type="button"
                            onClick={() => handlePostComment(ann.id)}
                            disabled={!(commentDrafts[ann.id] || '').trim() || Boolean(submittingComments[ann.id])}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-40 flex items-center gap-1.5 shrink-0"
                          >
                            {submittingComments[ann.id] ? (
                              <>
                                <Loader2 size={12} className="animate-spin" />
                                <span>Sending...</span>
                              </>
                            ) : (
                              <span>Reply</span>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 no-print">
                      <button
                        onClick={() => handleTogglePin(ann)}
                        title={ann.isPinned ? 'Unpin' : 'Pin to top'}
                        className={`p-1.5 rounded-lg transition-all ${ann.isPinned ? 'text-blue-600 bg-blue-50 hover:bg-blue-100' : 'text-gray-400 hover:text-blue-600 hover:bg-blue-50'}`}
                      >
                        <Pin size={14} />
                      </button>
                      <button
                        onClick={() => openEdit(ann)}
                        className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all"
                      >
                        <Edit2 size={14} />
                      </button>
                      {!announcementSubmissions.some(s => s.announcementId === ann.id) && !getAnnouncementComments(ann.id).some(c => c.authorRole !== 'admin') && (<>
                          <button
                            onClick={() => handleDelete(ann.id)}
                            className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                          >
                            <Trash2 size={14} />
                          </button>
                      </>)}
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}

          {sorted.length > 0 && (
            <div className="bg-white rounded-2xl border border-gray-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs text-xs text-gray-500 no-print">
              <div className="flex items-center gap-3 flex-wrap">
                <span>
                  Showing{' '}
                  <strong className="text-gray-800">
                    {(safeAnnPage - 1) * annPerPage + 1}
                  </strong>{' '}
                  to{' '}
                  <strong className="text-gray-800">
                    {Math.min(safeAnnPage * annPerPage, sorted.length)}
                  </strong>{' '}
                  of <strong className="text-gray-800">{sorted.length}</strong> notices
                </span>
                <div className="flex items-center gap-1.5">
                  <span>Per page:</span>
                  <select
                    value={annPerPage}
                    onChange={(e) => setAnnPerPage(Number(e.target.value))}
                    className="px-2 py-1 rounded-lg border border-gray-200 bg-gray-50 text-xs font-bold text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                  >
                    <option value={8}>8</option>
                    <option value={16}>16</option>
                    <option value={32}>32</option>
                  </select>
                </div>
              </div>

              {totalAnnPages > 1 && (
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setAnnPage((p) => Math.max(1, Math.min(p, totalAnnPages) - 1))}
                    disabled={safeAnnPage <= 1}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>
                  {getPaginationWindow(safeAnnPage, totalAnnPages, 7).map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setAnnPage(pageNum)}
                      className={`min-w-[32px] h-8 px-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        pageNum === safeAnnPage
                          ? 'bg-blue-700 text-white shadow-2xs'
                          : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setAnnPage((p) => Math.min(totalAnnPages, Math.min(p, totalAnnPages) + 1))}
                    disabled={safeAnnPage >= totalAnnPages}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Add/Edit Modal */}
      <AnimatePresence>
        {showForm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
            onClick={(e) => e.target === e.currentTarget && setShowForm(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between p-5 border-b border-gray-100">
                <h3 className="font-bold text-gray-800">{editId ? 'Edit Announcement' : 'New Announcement'}</h3>
                <button onClick={() => setShowForm(false)} className="text-gray-400 hover:text-gray-600">
                  <X size={20} />
                </button>
              </div>

              <div className="p-5 space-y-4">
                {/* Title */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1.5">Title *</label>
                  <input
                    value={form.title}
                    onChange={(e) => upd('title', e.target.value)}
                    placeholder="Announcement title..."
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50"
                  />
                </div>

                {/* Content */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1.5">Content *</label>
                  <textarea
                    value={form.content}
                    onChange={(e) => upd('content', e.target.value)}
                    placeholder="Write your announcement here..."
                    rows={4}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50 resize-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1.5">
                    Attachment(s) (Single or Multiple Files — Automatically synced to Trainees' accounts)
                  </label>
                  <div className="space-y-2">
                    <label className="w-full flex items-center justify-center gap-2 px-4 py-2.5 border-2 border-dashed border-gray-200 rounded-2xl cursor-pointer hover:border-blue-400 hover:bg-blue-50 transition-all text-gray-500 hover:text-blue-600">
                      <Camera size={18} />
                      <span className="text-sm font-medium">Choose 1 or multiple files from device</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*,.pdf,.doc,.docx,.txt,.csv,.xlsx,.xls"
                        onChange={(e) => {
                          const selected = Array.from(e.target.files || []);
                          if (selected.length === 0) return;
                          const nowIso = new Date().toISOString();
                          const batchTs = Date.now();

                          // Attach chips instantaneously (< 5ms) with local preview URLs while uploading in parallel
                          const optimisticFiles: TraineeDocumentFile[] = selected.map((f, idx) => {
                            const fileId = `file-${batchTs}-${idx}`;
                            const previewUrl = URL.createObjectURL(f);
                            const uploadPromise = uploadDocFast(
                              f,
                              currentUser?.id || 'admin',
                              `ann_${batchTs}_${idx}`
                            )
                              .then((res) => {
                                setForm((prev) => {
                                  if (!prev.files || !prev.files.some((item) => item.id === fileId)) return prev;
                                  const updatedFiles = prev.files.map((item) =>
                                    item.id === fileId
                                      ? { ...item, fileUrl: res.fileUrl, dataUrl: res.dataUrl }
                                      : item
                                  );
                                  return {
                                    ...prev,
                                    files: updatedFiles,
                                    photo: serializeAdminAnnFiles(updatedFiles),
                                  };
                                });
                                return res;
                              })
                              .finally(() => {
                                inflightAdminAnnUploads.delete(fileId);
                              });
                            inflightAdminAnnUploads.set(fileId, uploadPromise);

                            return {
                              id: fileId,
                              name: f.name,
                              fileType: f.type || 'application/octet-stream',
                              size: f.size,
                              uploadedAt: nowIso,
                              dataUrl: previewUrl,
                              fileUrl: previewUrl,
                            };
                          });

                          setForm((p) => {
                            const combined = [...(p.files || []), ...optimisticFiles];
                            const first = combined[0];
                            return {
                              ...p,
                              title: p.title.trim()
                                ? p.title
                                : first
                                  ? first.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ')
                                  : p.title,
                              files: combined,
                              photo: serializeAdminAnnFiles(combined),
                              requiresSubmission: true,
                            };
                          });
                          toast.success(`Attached ${optimisticFiles.length} file${optimisticFiles.length > 1 ? 's' : ''}`);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    {(form.files && form.files.length > 0) && (
                      <div className="flex flex-wrap gap-1.5">
                        {form.files.map((f, idx) => (
                          <div
                            key={`${f.name}-${idx}`}
                            className="inline-flex items-center gap-2 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs"
                          >
                            <span className="font-bold text-blue-700">{idx + 1}.</span>
                            <span className="font-semibold text-slate-700 max-w-[160px] truncate" title={f.name}>
                              {f.name}
                            </span>
                            <span className="text-[10px] text-slate-400">({formatFileSize(Number(f.size))})</span>
                            <button
                              type="button"
                              onClick={() =>
                                setForm((p) => {
                                  const next = (p.files || []).filter((_, i) => i !== idx);
                                  const first = next[0];
                                  let nextPhoto = '';
                                  if (first) {
                                    if (next.length === 1 && first.fileType.startsWith('image/')) {
                                      nextPhoto = first.dataUrl || first.fileUrl || '';
                                    } else {
                                      nextPhoto = JSON.stringify({
                                        url: first.dataUrl || first.fileUrl,
                                        name: first.name,
                                        type: first.name.toLowerCase().endsWith('.pdf') ? 'pdf' : first.fileType.startsWith('image/') ? 'image' : 'doc',
                                        size: formatFileSize(Number(first.size)),
                                        files: next,
                                      });
                                    }
                                  }
                                  return { ...p, files: next, photo: nextPhoto };
                                })
                              }
                              className="bg-red-500 text-white rounded-full p-0.5 hover:bg-red-600 transition-colors cursor-pointer"
                            >
                              <X size={10} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1.5">Reminder (optional)</label>
                  <input
                    value={form.reminder}
                    onChange={(e) => upd('reminder', e.target.value)}
                    placeholder="Bring your report and photo proof..."
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1.5">
                    Comments before publish (optional)
                  </label>
                  <textarea
                    value={form.comments}
                    onChange={(e) => upd('comments', e.target.value)}
                    rows={2}
                    placeholder="Internal notes/comments..."
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50 resize-none"
                  />
                </div>

                {/* Type */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1.5">Announcement Type</label>
                  <select
                    value={form.type}
                    onChange={(e) => upd('type', e.target.value as Announcement['type'])}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50"
                  >
                    {(['info', 'warning', 'success', 'urgent'] as Announcement['type'][]).map((type) => (
                      <option key={type} value={type}>
                        {TYPE_CONFIG[type].label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Target Role */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1.5">Target Audience</label>
                  <select
                    value={form.targetRole}
                    onChange={(e) => upd('targetRole', e.target.value)}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50"
                  >
                    {Object.entries(ROLE_LABELS).map(([val, lbl]) => (
                      <option key={val} value={val}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Announcement Date & Time */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-gray-600 flex items-center gap-1 mb-1.5">
                      <Calendar size={12} className="text-blue-600" /> Announcement Date
                    </label>
                    <input
                      type="date"
                      value={form.customDate}
                      onChange={(e) => upd('customDate', e.target.value)}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600 flex items-center gap-1 mb-1.5">
                      <Clock size={12} className="text-indigo-600" /> Announcement Time
                    </label>
                    <input
                      type="time"
                      value={form.customTime}
                      onChange={(e) => upd('customTime', e.target.value)}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50"
                    />
                  </div>
                </div>

                {/* Expiry */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1.5">Expiry Date & Time (optional)</label>
                  <input
                    type="datetime-local"
                    value={form.expiresAt}
                    onChange={(e) => upd('expiresAt', e.target.value)}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1.5">
                    Submission Deadline (optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={form.deadlineAt}
                    onChange={(e) => upd('deadlineAt', e.target.value)}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50"
                  />
                </div>

                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                  <div>
                    <p className="text-sm font-medium text-gray-700">Require Employee Response</p>
                    <p className="text-xs text-gray-500">Employees can send text and photo back to host/admin.</p>
                  </div>
                  <button
                    onClick={() => upd('requiresSubmission', !form.requiresSubmission)}
                    className={`relative w-12 h-6 rounded-full transition-all ${form.requiresSubmission ? 'bg-purple-600' : 'bg-gray-300'}`}
                  >
                    <div
                      className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${form.requiresSubmission ? 'translate-x-6' : ''}`}
                    />
                  </button>
                </div>

                {/* Pin */}
                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                  <div>
                    <p className="text-sm font-medium text-gray-700">Pin Announcement</p>
                    <p className="text-xs text-gray-500">Show at the top of the announcements list</p>
                  </div>
                  <button
                    onClick={() => upd('isPinned', !form.isPinned)}
                    className={`relative w-12 h-6 rounded-full transition-all ${form.isPinned ? 'bg-blue-600' : 'bg-gray-300'}`}
                  >
                    <div
                      className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${form.isPinned ? 'translate-x-6' : ''}`}
                    />
                  </button>
                </div>

                {/* Submit */}
                <button
                  onClick={handleSave}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-blue-700 text-white rounded-xl font-semibold text-sm hover:bg-blue-800 transition-colors"
                >
                  <Save size={15} />
                  {editId ? 'Update Announcement' : 'Post Announcement'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Submissions Modal */}
      <AnimatePresence>
        {showSubmissionsId && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
            onClick={() => setShowSubmissionsId(null)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between p-5 border-b border-gray-100">
                <div>
                  <h3 className="font-bold text-gray-800">Task Submissions</h3>
                  <p className="text-xs text-gray-500">
                    {announcements.find((a) => a.id === showSubmissionsId)?.title}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={() => window.print()} 
                    className="p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition-colors no-print"
                    title="Print Submissions"
                  >
                    <Printer size={20} />
                  </button>
                  <button onClick={() => setShowSubmissionsId(null)} className="text-gray-400 hover:text-gray-600 p-2 hover:bg-gray-100 rounded-xl no-print">
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div className="p-5 overflow-y-auto flex-1 space-y-4">
                {(() => {
                  const modalSubmissions = activeSubmittableEmployees
                    .map((emp) => {
                      const sub = getAnnouncementSubmission(showSubmissionsId, emp.id);
                      return sub ? { emp, sub } : null;
                    })
                    .filter(Boolean) as Array<{ emp: (typeof activeSubmittableEmployees)[number]; sub: NonNullable<ReturnType<typeof getAnnouncementSubmission>> }>;

                  if (modalSubmissions.length === 0) {
                    return (
                      <div className="text-center py-10 text-gray-400">
                        <Clock size={40} className="mx-auto mb-2 opacity-20" />
                        <p>No submissions found for this task yet.</p>
                      </div>
                    );
                  }

                  const totalSubModalPages = Math.max(1, Math.ceil(modalSubmissions.length / subModalPerPage));
                  const safeSubModalPage = Math.min(subModalPage, totalSubModalPages);
                  const startIdx = (safeSubModalPage - 1) * subModalPerPage;
                  const visibleModalSubmissions = modalSubmissions.slice(startIdx, startIdx + subModalPerPage);

                  return (
                    <>
                      {visibleModalSubmissions.map(({ emp, sub }) => (
                        <div key={emp.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-2">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1">
                              <p className="font-bold text-gray-800 text-sm">{emp.name}</p>
                              <p className="text-xs text-gray-400 mb-2">{new Date(sub.submittedAt).toLocaleString()}</p>
                              <p className="text-sm text-gray-700 bg-white p-3 rounded-xl border border-slate-200">
                                {sub.message}
                              </p>
                            </div>
                          </div>
                          {(sub.photo || (sub.files && sub.files.length > 0)) && (
                            <AnnouncementAttachmentView
                              photo={sub.photo}
                              files={sub.files}
                              allowDownload={true}
                            />
                          )}
                        </div>
                      ))}

                      {totalSubModalPages > 1 && (
                        <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-2 flex-wrap text-xs text-gray-500 no-print">
                          <span>
                            Showing <strong className="text-gray-800">{startIdx + 1}</strong>–
                            <strong className="text-gray-800">
                              {Math.min(startIdx + subModalPerPage, modalSubmissions.length)}
                            </strong>{' '}
                            of <strong className="text-gray-800">{modalSubmissions.length}</strong> submissions
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSubModalPage((p) => Math.max(1, Math.min(p, totalSubModalPages) - 1))}
                              disabled={safeSubModalPage <= 1}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-gray-200 bg-white font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
                            >
                              <ChevronLeft size={13} /> Prev
                            </button>
                            {getPaginationWindow(safeSubModalPage, totalSubModalPages, 5).map((pageNum) => (
                              <button
                                key={pageNum}
                                type="button"
                                onClick={() => setSubModalPage(pageNum)}
                                className={`min-w-[28px] h-7 px-2 rounded-lg text-xs font-bold cursor-pointer ${
                                  pageNum === safeSubModalPage
                                    ? 'bg-purple-700 text-white'
                                    : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                                }`}
                              >
                                {pageNum}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setSubModalPage((p) => Math.min(totalSubModalPages, Math.min(p, totalSubModalPages) + 1))}
                              disabled={safeSubModalPage >= totalSubModalPages}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-gray-200 bg-white font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
                            >
                              Next <ChevronRight size={13} />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

