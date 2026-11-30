import {
  Megaphone,
  Calendar,
  Pin,
  Clock,
  User,
  Search,
  Plus,
  Edit2,
  Trash2,
  X,
  Save,
  Paperclip,
  Image as ImageIcon,
  FileText,
  AlertTriangle,
  Info,
  CheckCircle,
  Bell,
  MessageSquare,
  Building,
  Upload,
  Loader2,
  Filter,
  RotateCcw,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { toast } from 'sonner';

import { useApp } from '../store/AppContext';
import { Announcement } from '../types';
import { AnnouncementAttachmentView } from '../components/AnnouncementAttachmentView';
import { formatFileSize, parseAnnouncementAttachment } from '../utils/attachmentHelper';
import { sortAnnouncements } from '../utils/announcementHelper';
import { uploadDocumentToStorage as uploadDocFast } from '../utils/documentStorage';
import { getPaginationWindow } from '../utils/pagination';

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
    color: 'text-emerald-700',
    bg: 'bg-emerald-50',
    border: 'border-emerald-200',
    icon: <CheckCircle size={14} />,
  },
  urgent: {
    label: 'Urgent',
    color: 'text-rose-700',
    bg: 'bg-rose-50',
    border: 'border-rose-300',
    icon: <Bell size={14} />,
  },
};

const AUDIENCE_OPTIONS: { val: Announcement['targetRole']; label: string; desc: string }[] = [
  { val: 'employee', label: 'Trainees / Interns', desc: 'Visible to assigned student trainees' },
  { val: 'all', label: 'All Users (University & Interns)', desc: 'Visible to trainees, coordinators & HTE' },
  { val: 'hte', label: 'HTE & Supervisors Only', desc: 'Internal notices for company supervisors' },
];

interface AttachmentDraft {
  url: string;
  name: string;
  type: 'image' | 'pdf' | 'doc' | 'file';
  size: string;
}

export function HTEAnnouncements() {
  const {
    employees,
    announcements,
    currentUser,
    getCurrentEmployee,
    addAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    announcementSubmissions,
    getAnnouncementSubmission,
    deleteAnnouncementSubmission,
    getAnnouncementComments,
    addAnnouncementComment,
    deleteAnnouncementComment,
    settings,
    refreshData,
  } = useApp();

  // Active polling & storage listener to immediately display announcements posted by Instructor or HTE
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

  const employee = getCurrentEmployee();

  const hteUser = useMemo(() => {
    try {
      const stored = localStorage.getItem('ojt_hte_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  }, []);

  const companyName =
    employee?.companyName ||
    hteUser?.companyName ||
    localStorage.getItem('ojt_hte_company') ||
    'Host Training Establishment';

  const authorName =
    currentUser?.name ||
    employee?.name ||
    hteUser?.name ||
    companyName ||
    'HTE Supervisor';

  // Filters & State
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'my_posts' | 'university' | 'attachments'>('all');
  const [datePreset, setDatePreset] = useState<'all' | 'sept_oct' | 'september' | 'october' | 'today' | 'week' | 'month'>('all');
  const [filterDate, setFilterDate] = useState('');
  const [timePeriod, setTimePeriod] = useState<'all' | 'morning' | 'afternoon' | 'evening'>('all');
  const [filterTime, setFilterTime] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [annPage, setAnnPage] = useState(1);
  const [annPerPage, setAnnPerPage] = useState(8);
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const hasActiveFilters = Boolean(
    searchTerm.trim() ||
      activeFilter !== 'all' ||
      datePreset !== 'all' ||
      filterDate ||
      timePeriod !== 'all' ||
      filterTime ||
      sortOrder !== 'newest'
  );

  const resetFilters = () => {
    setSearchTerm('');
    setActiveFilter('all');
    setDatePreset('all');
    setFilterDate('');
    setTimePeriod('all');
    setFilterTime('');
    setSortOrder('newest');
  };

  // Form State
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [type, setType] = useState<Announcement['type']>('info');
  const [targetRole, setTargetRole] = useState<Announcement['targetRole']>('employee');
  const [isPinned, setIsPinned] = useState(false);
  const [attachment, setAttachment] = useState<AttachmentDraft | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Comments State
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [submittingComments, setSubmittingComments] = useState<Record<string, boolean>>({});

  // Filter announcements visible to this HTE
  const hteAnnouncements = useMemo(() => {
    return announcements
      .filter((a) => {
        // Universal notices or HTE audience or trainee notices
        const isTargeted = a.targetRole === 'all' || a.targetRole === 'hte' || (a as any).targetRole === 'host' || a.targetRole === 'employee';
        // Announcements posted by this HTE supervisor/company
        const isAuthor =
          (a.createdBy && (a.createdBy.includes(authorName) || a.createdBy.includes(companyName))) ||
          (a as any).createdByRole === 'host' ||
          (a as any).createdByRole === 'hte';
        return isTargeted || isAuthor;
      });
    return sortAnnouncements(filtered);
  }, [announcements, authorName, companyName]);

  const filtered = useMemo(() => {
    const now = new Date();
    const todayStr = toLocalDateStr(now.toISOString());

    const list = hteAnnouncements.filter((a) => {
      const matchesSearch =
        a.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        a.content.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (a.createdBy && a.createdBy.toLowerCase().includes(searchTerm.toLowerCase()));

      if (!matchesSearch) return false;

      if (activeFilter === 'my_posts') {
        const isHtePost =
          a.createdBy === authorName ||
          a.createdBy === companyName ||
          (a as any).createdByRole === 'host' ||
          (a as any).createdByRole === 'hte';
        if (!isHtePost) return false;
      }
      if (activeFilter === 'university') {
        const isUnivPost = (a as any).createdByRole === 'admin' || (!a.createdByRole && a.createdBy !== authorName);
        if (!isUnivPost) return false;
      }
      if (activeFilter === 'attachments') {
        if (!a.photo) return false;
      }

      const createdDate = new Date(a.createdAt);
      const annDateStr = toLocalDateStr(a.createdAt);
      const annTimeStr = toLocalTimeStr(a.createdAt);

      if (filterDate) {
        if (annDateStr !== filterDate) return false;
      } else if (datePreset !== 'all') {
        const m = createdDate.getMonth();
        if (datePreset === 'sept_oct' && m !== 8 && m !== 9) return false;
        if (datePreset === 'september' && m !== 8) return false;
        if (datePreset === 'october' && m !== 9) return false;
        if (datePreset === 'today' && annDateStr !== todayStr) return false;
        if (datePreset === 'week') {
          const diffDays = (now.getTime() - createdDate.getTime()) / (1000 * 60 * 60 * 24);
          if (diffDays < 0 || diffDays > 7) return false;
        }
        if (datePreset === 'month') {
          if (
            createdDate.getFullYear() !== now.getFullYear() ||
            createdDate.getMonth() !== now.getMonth()
          ) {
            return false;
          }
        }
      }

      if (timePeriod !== 'all' && !isNaN(createdDate.getTime())) {
        const hr = createdDate.getHours();
        if (timePeriod === 'morning' && !(hr >= 0 && hr < 12)) return false;
        if (timePeriod === 'afternoon' && !(hr >= 12 && hr < 17)) return false;
        if (timePeriod === 'evening' && !(hr >= 17 && hr <= 23)) return false;
      }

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

    return sortAnnouncements(list, sortOrder);
  }, [
    hteAnnouncements,
    searchTerm,
    activeFilter,
    authorName,
    companyName,
    filterDate,
    datePreset,
    timePeriod,
    filterTime,
    sortOrder,
  ]);

  useEffect(() => {
    setAnnPage(1);
  }, [searchTerm, activeFilter, filterDate, datePreset, timePeriod, filterTime, sortOrder, annPerPage]);

  const totalAnnPages = Math.max(1, Math.ceil(filtered.length / annPerPage));
  const safeAnnPage = Math.min(annPage, totalAnnPages);
  const paginatedAnnouncements = useMemo(() => {
    const start = (safeAnnPage - 1) * annPerPage;
    return filtered.slice(start, start + annPerPage);
  }, [filtered, safeAnnPage, annPerPage]);

  // Open Add Modal
  const handleOpenAdd = () => {
    setEditId(null);
    setTitle('');
    setContent('');
    setType('info');
    setTargetRole('employee');
    setIsPinned(false);
    setAttachment(null);
    setShowModal(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (ann: Announcement) => {
    setEditId(ann.id);
    setTitle(ann.title);
    setContent(ann.content);
    setType(ann.type || 'info');
    setTargetRole(ann.targetRole || 'employee');
    setIsPinned(Boolean(ann.isPinned));

    if (ann.photo) {
      const parsed = parseAnnouncementAttachment(ann.photo);
      if (parsed) {
        setAttachment({
          url: parsed.url,
          name: parsed.name,
          type: parsed.type,
          size: parsed.size || '',
        });
      } else {
        setAttachment(null);
      }
    } else {
      setAttachment(null);
    }

    setShowModal(true);
  };

  const pendingHteUploadRef = useRef<Promise<{ fileUrl: string; dataUrl: string }> | null>(null);

  // File Picker Handler (Pictures, PDF, Documents)
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      toast.error('File exceeds maximum size of 15MB.');
      return;
    }

    let fileType: AttachmentDraft['type'] = 'file';
    if (file.type.startsWith('image/')) {
      fileType = 'image';
    } else if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      fileType = 'pdf';
    } else if (
      file.type.includes('word') ||
      file.type.includes('document') ||
      file.name.match(/\.(doc|docx|txt|rtf|csv|xlsx|xls)$/i)
    ) {
      fileType = 'doc';
    }

    const previewUrl = URL.createObjectURL(file);
    const formattedSize = formatFileSize(file.size);

    // Attach immediately (< 5ms) with preview URL and upload in background
    setAttachment({
      url: previewUrl,
      name: file.name,
      type: fileType,
      size: formattedSize,
    });
    toast.success(`Attached ${file.name}`);

    const uploadPromise = uploadDocFast(
      file,
      currentUser?.id || 'hte',
      `hte_ann_${Date.now()}`
    )
      .then((res) => {
        setAttachment((prev) =>
          prev && prev.name === file.name
            ? { ...prev, url: res.fileUrl || res.dataUrl || prev.url }
            : prev
        );
        return res;
      })
      .finally(() => {
        if (pendingHteUploadRef.current === uploadPromise) {
          pendingHteUploadRef.current = null;
        }
      });

    pendingHteUploadRef.current = uploadPromise;
  };

  // Save / Post Announcement
  const handleSaveAnnouncement = async () => {
    if (!title.trim()) {
      toast.error('Please enter an announcement title.');
      return;
    }
    if (!content.trim()) {
      toast.error('Please provide announcement details / content.');
      return;
    }

    const titleSnapshot = title.trim();
    const contentSnapshot = content.trim();
    const typeSnapshot = type;
    const targetRoleSnapshot = targetRole;
    const isPinnedSnapshot = isPinned;
    const editIdSnapshot = editId;
    const attachmentSnapshot = attachment ? { ...attachment } : null;
    const pendingUpload = pendingHteUploadRef.current;

    // Close modal & show instant confirmation right away
    setShowModal(false);
    setIsSubmitting(false);
    toast.success(editIdSnapshot ? 'Announcement updated successfully!' : 'Announcement posted successfully!');

    try {
      let finalAttachment = attachmentSnapshot;
      if (finalAttachment && pendingUpload) {
        const res = await pendingUpload;
        finalAttachment = {
          ...finalAttachment,
          url: res.fileUrl || res.dataUrl || finalAttachment.url,
        };
      }

      let photoPayload = '';
      if (finalAttachment) {
        if (finalAttachment.type === 'image') {
          photoPayload = finalAttachment.url;
        } else {
          photoPayload = JSON.stringify({
            url: finalAttachment.url,
            name: finalAttachment.name,
            type: finalAttachment.type,
            size: finalAttachment.size,
          });
        }
      }

      if (editIdSnapshot) {
        updateAnnouncement(editIdSnapshot, {
          title: titleSnapshot,
          content: contentSnapshot,
          type: typeSnapshot,
          targetRole: targetRoleSnapshot,
          isPinned: isPinnedSnapshot,
          photo: photoPayload || undefined,
        });
      } else {
        addAnnouncement({
          title: titleSnapshot,
          content: contentSnapshot,
          type: typeSnapshot,
          targetRole: targetRoleSnapshot,
          isPinned: isPinnedSnapshot,
          photo: photoPayload || undefined,
          createdAt: new Date().toISOString(),
          createdBy: `${authorName} (${companyName})`,
          createdByRole: 'host',
          academicYear: settings.activeAcademicYear,
        });
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to save announcement. Please try again.');
    }
  };

  // Delete Announcement
  const handleDelete = (ann: Announcement) => {
    if (confirm(`Are you sure you want to delete "${ann.title}"?`)) {
      deleteAnnouncement(ann.id);
      toast.success('Announcement deleted.');
    }
  };

  // Toggle Pin
  const handleTogglePin = (ann: Announcement) => {
    updateAnnouncement(ann.id, { isPinned: !ann.isPinned });
    toast.success(ann.isPinned ? 'Unpinned announcement.' : 'Pinned announcement to top!');
  };

  // Comment Thread
  const handlePostComment = async (annId: string) => {
    if (submittingComments[annId]) return;
    const text = (commentDrafts[annId] || '').trim();
    if (!text) return;

    setSubmittingComments((prev) => ({ ...prev, [annId]: true }));
    try {
      await addAnnouncementComment({
        announcementId: annId,
        employeeId: currentUser?.id || employee?.id,
        authorName: `${authorName} (${companyName})`,
        authorRole: 'host',
        content: text,
        createdAt: new Date().toISOString(),
      });

      setCommentDrafts((prev) => ({ ...prev, [annId]: '' }));
      toast.success('Comment posted!');
    } catch {
      toast.error('Failed to post comment. Please try again.');
    } finally {
      setSubmittingComments((prev) => ({ ...prev, [annId]: false }));
    }
  };

  const isAuthor = (ann: Announcement) => {
    return (
      ann.createdBy === authorName ||
      ann.createdBy.includes(companyName) ||
      (ann as any).createdByRole === 'host' ||
      (ann as any).createdByRole === 'hte'
    );
  };

  return (
    <div className="space-y-6 font-sans">
      {/* Header Banner */}
      <div className="bg-white p-6 sm:p-7 rounded-3xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-blue-50 rounded-full text-xs font-bold text-blue-700 border border-blue-100">
            <Building size={13} />
            <span>{companyName}</span>
            <span>•</span>
            <span>HTE Portal</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
            <Megaphone className="text-blue-600 shrink-0" size={28} />
            <span>Announcements & Advisories</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 max-w-xl">
            Post company instructions, guidelines, internship notices, schedules, or attachments (PDFs, docs, pictures)
            for trainees and university coordinators.
          </p>
        </div>

        <button
          onClick={handleOpenAdd}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm rounded-2xl shadow-lg shadow-blue-500/20 transition-all hover:scale-[1.02] shrink-0 self-start sm:self-auto"
        >
          <Plus size={18} />
          <span>Post Announcement</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search announcements by title, content, or author..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Quick Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setActiveFilter('all')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                activeFilter === 'all'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              All Notices ({hteAnnouncements.length})
            </button>
            <button
              onClick={() => setActiveFilter('my_posts')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                activeFilter === 'my_posts'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-700'
              }`}
            >
              Posted by HTE
            </button>
            <button
              onClick={() => setActiveFilter('university')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                activeFilter === 'university'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
              }`}
            >
              Instructor / University Advisories
            </button>
            <button
              onClick={() => setActiveFilter('attachments')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeFilter === 'attachments'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
              }`}
            >
              <Paperclip size={13} />
              <span>With Files / Photos</span>
            </button>
            {hasActiveFilters && (
              <button
                onClick={resetFilters}
                className="px-3 py-2 rounded-xl text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all flex items-center gap-1"
              >
                <RotateCcw size={12} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Date & Time Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1 mb-1">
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
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-700"
              />
              {filterDate && (
                <button
                  type="button"
                  onClick={() => setFilterDate('')}
                  title="Clear date"
                  className="p-1.5 text-slate-400 hover:text-slate-600 bg-slate-100 rounded-lg cursor-pointer shrink-0"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1 mb-1">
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
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-700"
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

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1 mb-1">
              <Clock size={11} className="text-indigo-600" /> Filter by Time
            </label>
            <div className="flex items-center gap-1">
              <input
                type="time"
                value={filterTime}
                onChange={(e) => setFilterTime(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-700"
              />
              {filterTime && (
                <button
                  type="button"
                  onClick={() => setFilterTime('')}
                  title="Clear time"
                  className="p-1.5 text-slate-400 hover:text-slate-600 bg-slate-100 rounded-lg cursor-pointer shrink-0"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1 mb-1">
              <ArrowUpDown size={11} className="text-amber-600" /> Time of Day & Sort
            </label>
            <div className="flex items-center gap-1">
              <select
                value={timePeriod}
                onChange={(e) => setTimePeriod(e.target.value as any)}
                className="w-1/2 px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-700"
              >
                <option value="all">All Times</option>
                <option value="morning">Morning (AM)</option>
                <option value="afternoon">Afternoon (12–5 PM)</option>
                <option value="evening">Evening (5 PM+)</option>
              </select>
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as any)}
                className="w-1/2 px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-700"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Announcements List */}
      <div className="space-y-4">
        {paginatedAnnouncements.map((ann) => {
          const typeMeta = TYPE_CONFIG[ann.type || 'info'];
          const userIsAuthor = isAuthor(ann);
          const comments = getAnnouncementComments(ann.id);
          const isCommentsOpen = Boolean(expandedComments[ann.id]);

          return (
            <div
              key={ann.id}
              className={`bg-white rounded-3xl p-6 border transition-all ${
                ann.isPinned
                  ? 'border-blue-300 bg-blue-50/20 shadow-md ring-1 ring-blue-100'
                  : 'border-slate-200/80 shadow-sm hover:shadow-md'
              }`}
            >
              {/* Card Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Priority Type Badge */}
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold border ${typeMeta.bg} ${typeMeta.color} ${typeMeta.border}`}
                    >
                      {typeMeta.icon}
                      <span>{typeMeta.label}</span>
                    </span>

                    {/* Target Audience Badge */}
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                      {ann.targetRole === 'employee'
                        ? 'For Trainees'
                        : ann.targetRole === 'hte'
                        ? 'HTE Only'
                        : 'University-wide'}
                    </span>

                    {/* Pinned Badge */}
                    {ann.isPinned && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-blue-100 text-blue-800 border border-blue-200">
                        <Pin size={12} className="fill-blue-600 text-blue-600" />
                        Pinned to Top
                      </span>
                    )}

                    {/* Posted by me badge */}
                    {userIsAuthor && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                        Your Post
                      </span>
                    )}
                  </div>

                  <h2 className="text-lg sm:text-xl font-black text-slate-900 leading-snug">
                    {ann.title}
                  </h2>
                </div>

                {/* Actions (Edit / Delete / Pin) */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto flex-wrap">
                  <span className="text-xs text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full font-mono inline-flex items-center gap-1">
                    <Calendar size={11} className="text-blue-600" />
                    {new Date(ann.createdAt).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                  <span className="text-xs text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full font-mono inline-flex items-center gap-1">
                    <Clock size={11} className="text-indigo-600" />
                    {new Date(ann.createdAt).toLocaleTimeString('en-US', {
                      hour: 'numeric',
                      minute: '2-digit',
                      hour12: true,
                    })}
                  </span>

                  {userIsAuthor && (
                    <div className="flex items-center gap-1 pl-2 border-l border-slate-200">
                      <button
                        onClick={() => handleTogglePin(ann)}
                        title={ann.isPinned ? 'Unpin' : 'Pin to top'}
                        className="p-1.5 hover:bg-slate-100 rounded-xl text-slate-500 hover:text-blue-600 transition-colors"
                      >
                        <Pin size={15} className={ann.isPinned ? 'fill-blue-600 text-blue-600' : ''} />
                      </button>
                      <button
                        onClick={() => handleOpenEdit(ann)}
                        title="Edit Announcement"
                        className="p-1.5 hover:bg-blue-50 rounded-xl text-slate-500 hover:text-blue-600 transition-colors"
                      >
                        <Edit2 size={15} />
                      </button>
                      <button
                        onClick={() => handleDelete(ann)}
                        title="Delete Announcement"
                        className="p-1.5 hover:bg-red-50 rounded-xl text-slate-500 hover:text-red-600 transition-colors"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Main Content */}
              <div className="text-sm text-slate-700 whitespace-pre-line leading-relaxed mb-4">
                {ann.content}
              </div>

              {/* Attachment Display (Pictures, PDF, Docs) */}
              {(ann.photo || (ann.files && ann.files.length > 0)) && (
                <div className="mb-4 space-y-1.5">
                  <AnnouncementAttachmentView photo={ann.photo} files={ann.files} allowDownload={true} />
                  {userIsAuthor && (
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
                      >
                        <Trash2 size={11} />
                        Remove Uploaded File(s)
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Footer Meta */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs text-slate-500 font-medium">
                <div className="flex items-center gap-2">
                  <User size={14} className="text-slate-400" />
                  <span>
                    Posted by <strong className="text-slate-700">{ann.createdBy || 'Coordinator'}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-4">
                  {ann.expiresAt && (
                    <div className="flex items-center gap-1 text-slate-400 font-mono">
                      <Clock size={13} />
                      <span>Valid until {new Date(ann.expiresAt).toLocaleDateString()}</span>
                    </div>
                  )}

                  {/* Comments Toggle Button */}
                  <button
                    onClick={() =>
                      setExpandedComments((p) => ({ ...p, [ann.id]: !p[ann.id] }))
                    }
                    className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-bold transition-colors"
                  >
                    <MessageSquare size={14} />
                    <span>{comments.length} Comments</span>
                  </button>
                </div>
              </div>

              {/* Trainee Uploaded Files & Responses */}
              {(() => {
                const annSubsMap = new Map<string, (typeof announcementSubmissions)[number]>();
                announcementSubmissions
                  .filter((s) => s.announcementId === ann.id)
                  .forEach((s) => annSubsMap.set(s.employeeId, s));
                employees.forEach((emp) => {
                  const s = getAnnouncementSubmission(ann.id, emp.id);
                  if (s) annSubsMap.set(emp.id, s);
                });
                const annSubs = Array.from(annSubsMap.values());
                if (annSubs.length === 0) return null;
                return (
                  <div className="mt-4 pt-3 border-t border-slate-100 space-y-2 no-print">
                    <p className="text-xs font-bold text-blue-800 flex items-center gap-1.5">
                      <FileText size={13} className="text-blue-600" />
                      <span>Trainee Uploads &amp; Responses ({annSubs.length})</span>
                    </p>
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {annSubs.map((sub) => {
                        const emp = employees.find((e) => e.id === sub.employeeId || e.employeeId === sub.employeeId);
                        return (
                          <div key={`${sub.announcementId}-${sub.employeeId}`} className="bg-blue-50/40 border border-blue-200/80 rounded-xl p-3 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                👤 {emp?.name || sub.employeeId}
                                {emp?.employeeId ? <span className="text-[10px] font-normal text-slate-500 ml-1">({emp.employeeId})</span> : null}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] text-slate-400">
                                  {new Date(sub.submittedAt).toLocaleString()}
                                </span>
                                <button
                                  type="button"
                                  title="Delete trainee upload across all accounts"
                                  onClick={() => {
                                    if (window.confirm('Delete this trainee upload/submission across all accounts?')) {
                                      void deleteAnnouncementSubmission(ann.id, sub.employeeId);
                                      toast.success('Trainee submission deleted!');
                                    }
                                  }}
                                  className="text-slate-400 hover:text-red-500 transition-colors p-0.5 rounded cursor-pointer"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                            {sub.message && (
                              <p className="text-slate-700 bg-white p-2 rounded-lg border border-slate-100">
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

              {/* Discussion Thread (Collapsible) */}
              {isCommentsOpen && (
                <div className="mt-4 pt-4 border-t border-slate-100 space-y-3 bg-slate-50/60 p-4 rounded-2xl">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <MessageSquare size={14} className="text-blue-600" />
                    <span>Discussion & Questions</span>
                  </div>

                  {/* List of existing comments */}
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {comments.map((c) => (
                      <div key={c.id} className="bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{c.authorName}</span>
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-extrabold bg-blue-50 text-blue-700 uppercase">
                              {c.authorRole}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-slate-400">
                              {new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                            <button
                              type="button"
                              title="Delete comment across all accounts"
                              onClick={() => {
                                if (window.confirm('Delete this comment across all accounts?')) {
                                  void deleteAnnouncementComment(ann.id, c.id);
                                  toast.success('Comment deleted!');
                                }
                              }}
                              className="text-slate-300 hover:text-red-500 transition-colors p-0.5 rounded cursor-pointer"
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>
                        <p className="text-slate-700 leading-relaxed">{c.content}</p>
                      </div>
                    ))}

                    {comments.length === 0 && (
                      <p className="text-xs text-slate-400 italic py-2">
                        No comments yet. Post a question or note below.
                      </p>
                    )}
                  </div>

                  {/* Post Comment Input */}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      placeholder={submittingComments[ann.id] ? 'Sending comment...' : 'Write a comment or reply as HTE...'}
                      value={commentDrafts[ann.id] || ''}
                      disabled={Boolean(submittingComments[ann.id])}
                      onChange={(e) => setCommentDrafts((p) => ({ ...p, [ann.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (!submittingComments[ann.id]) {
                            handlePostComment(ann.id);
                          }
                        }
                      }}
                      className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => handlePostComment(ann.id)}
                      disabled={!(commentDrafts[ann.id] || '').trim() || Boolean(submittingComments[ann.id])}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-40 shrink-0 flex items-center gap-1.5"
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
              )}
            </div>
          );
        })}

        {filtered.length > 0 && (
          <div className="bg-white rounded-3xl border border-slate-200/80 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs text-xs text-slate-500 no-print">
            <div className="flex items-center gap-3 flex-wrap">
              <span>
                Showing{' '}
                <strong className="text-slate-800">{(safeAnnPage - 1) * annPerPage + 1}</strong> to{' '}
                <strong className="text-slate-800">
                  {Math.min(safeAnnPage * annPerPage, filtered.length)}
                </strong>{' '}
                of <strong className="text-slate-800">{filtered.length}</strong> announcements
              </span>
              <div className="flex items-center gap-1.5">
                <span>Per page:</span>
                <select
                  value={annPerPage}
                  onChange={(e) => setAnnPerPage(Number(e.target.value))}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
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
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setAnnPage((p) => Math.min(totalAnnPages, Math.min(p, totalAnnPages) + 1))}
                  disabled={safeAnnPage >= totalAnnPages}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Empty State */}
        {filtered.length === 0 && (
          <div className="py-20 text-center bg-white rounded-3xl border border-slate-200 space-y-3 p-6">
            <div className="w-16 h-16 rounded-3xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto shadow-inner">
              <Megaphone size={30} />
            </div>
            <h3 className="text-lg font-black text-slate-800">No announcements found</h3>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto">
              There are no announcements matching your filter. Post an announcement or document for your trainees anytime.
            </p>
            <button
              onClick={handleOpenAdd}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-2xl shadow-sm transition-all mt-2"
            >
              <Plus size={15} />
              <span>Create Announcement</span>
            </button>
          </div>
        )}
      </div>

      {/* CREATE / EDIT MODAL */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150"
          onClick={() => setShowModal(false)}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-xl w-full p-6 sm:p-7 space-y-5 my-8"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  <Megaphone size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    {editId ? 'Edit Announcement' : 'Post New Announcement'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Share advisories, internship guidelines, or upload documents
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowModal(false)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Form Fields */}
            <div className="space-y-4">
              {/* Title */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Title <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Schedule of Orientation & Document Submission"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
                />
              </div>

              {/* Content */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Content / Details <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={4}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Write the details of your notice, instructions, or meeting links..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none leading-relaxed"
                />
              </div>

              {/* Audience and Type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Target Audience */}
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Target Audience</label>
                  <select
                    value={targetRole}
                    onChange={(e) => setTargetRole(e.target.value as Announcement['targetRole'])}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {AUDIENCE_OPTIONS.map((opt) => (
                      <option key={opt.val} value={opt.val}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Announcement Type */}
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Priority / Category</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as Announcement['type'])}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="info">Information (Blue)</option>
                    <option value="warning">Warning / Reminder (Amber)</option>
                    <option value="success">Good News / Commendation (Green)</option>
                    <option value="urgent">Urgent Notice (Rose)</option>
                  </select>
                </div>
              </div>

              {/* Attachment Picker (Pictures, PDF, Docs) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Paperclip size={14} className="text-blue-600" />
                    <span>Attach Pictures, PDFs, or Documents</span>
                  </label>
                  <span className="text-[11px] text-slate-400 font-medium">Max 15MB</span>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf,.doc,.docx,.txt,.csv,.xlsx,.xls"
                  onChange={handleFileChange}
                  className="hidden"
                />

                {!attachment ? (
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-200 hover:border-blue-400 bg-slate-50 hover:bg-blue-50/40 rounded-2xl p-4 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-1.5 group"
                  >
                    <div className="w-10 h-10 rounded-xl bg-white shadow-xs border border-slate-200 flex items-center justify-center text-slate-500 group-hover:text-blue-600 transition-colors">
                      <Upload size={18} />
                    </div>
                    <p className="text-xs font-bold text-slate-700">
                      Click to browse from device
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Supports Pictures (PNG, JPG), PDFs, Word Documents, Excel/CSV
                    </p>
                  </div>
                ) : (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {attachment.type === 'image' ? (
                        <img
                          src={attachment.url}
                          alt="Preview"
                          onError={(e) => {
                            (e.target as HTMLElement).style.display = 'none';
                          }}
                          className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                        />
                      ) : attachment.type === 'pdf' ? (
                        <div className="w-11 h-11 rounded-xl bg-red-500 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                          PDF
                        </div>
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                          <FileText size={20} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{attachment.name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">
                          {attachment.type.toUpperCase()} • {attachment.size || 'Ready'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setAttachment(null)}
                      className="p-1.5 hover:bg-red-50 text-slate-400 hover:text-red-600 rounded-xl transition-colors"
                      title="Remove attachment"
                    >
                      <X size={16} />
                    </button>
                  </div>
                )}
              </div>

              {/* Pin Toggle */}
              <div className="flex items-center justify-between p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                <div>
                  <p className="text-xs font-bold text-slate-800">Pin Announcement</p>
                  <p className="text-[11px] text-slate-400">Display this at the top of the announcement board</p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPinned(!isPinned)}
                  className={`relative w-12 h-6 rounded-full transition-colors ${
                    isPinned ? 'bg-blue-600' : 'bg-slate-300'
                  }`}
                >
                  <div
                    className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      isPinned ? 'translate-x-6' : ''
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-2xl transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveAnnouncement}
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold rounded-2xl shadow-lg shadow-blue-500/20 transition-all disabled:opacity-50"
              >
                <Save size={15} />
                <span>{isSubmitting ? 'Posting...' : editId ? 'Update Notice' : 'Post Announcement'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
