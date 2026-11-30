"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileDown,
  FileText,
  ImagePlus,
  Languages,
  Megaphone,
  MessageCircle,
  Pencil,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  User,
  UserCheck,
  UserMinus,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AttachmentModal } from "@/components/AttachmentModal";
import { AudioPlayer } from "@/components/AudioPlayer";
import { AudioRecorder } from "@/components/AudioRecorder";
import { ConfirmModal } from "@/components/ConfirmModal";
import { useLocale } from "@/components/useLocale";
import { parseStandardAndDivision } from "@/lib/classSort";
import { formatPersonName, SALUTATION_OPTIONS } from "@/lib/salutation";
import type {
  AttachmentMeta,
  ClassRecord,
  EnrollmentRecord,
  Lang,
  MessageRecord,
  NotificationItem,
  PrepareResponse,
  SalutationCode,
  UserProfile,
} from "@/lib/types";

interface StagedAttachment {
  path: string;
  mime_type: string;
  file_name: string;
}

export default function TeacherPage() {
  const router = useRouter();
  const {
    lang,
    setLang,
    dict,
    aiKeyConfigured,
    bannerDismissed,
    setBannerDismissed,
    toast,
    setToast,
    showToast,
    playUiTts,
    uiAudioLoading,
  } = useLocale();

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [enrollments, setEnrollments] = useState<EnrollmentRecord[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);

  // Notifications state
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Settings / Profile view
  const [showSettings, setShowSettings] = useState(false);
  const [editSalutation, setEditSalutation] = useState<SalutationCode | "">("mrs");
  const [editName, setEditName] = useState("");
  const [editSchool, setEditSchool] = useState("");
  const [editLang, setEditLang] = useState<Lang>("mr");
  const [savingProfile, setSavingProfile] = useState(false);

  // Create class form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newStandard, setNewStandard] = useState("");
  const [newDivision, setNewDivision] = useState("");
  const [newExpectedCount, setNewExpectedCount] = useState("");
  const [creatingClass, setCreatingClass] = useState(false);

  // Edit class form
  const [editingClass, setEditingClass] = useState<ClassRecord | null>(null);
  const [editStandard, setEditStandard] = useState("");
  const [editDivision, setEditDivision] = useState("");
  const [editExpectedCount, setEditExpectedCount] = useState("");
  const [savingClass, setSavingClass] = useState(false);

  // Remove student confirmation
  const [removingEnrollment, setRemovingEnrollment] =
    useState<EnrollmentRecord | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);

  // Active thread view
  const [activeThread, setActiveThread] = useState<{
    id: string;
    type: "notice" | "private";
    title: string;
  } | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [visibleLimit, setVisibleLimit] = useState(6);
  const [expandedLongMsgs, setExpandedLongMsgs] = useState<Record<string, boolean>>({});
  const [expandedUnheard, setExpandedUnheard] = useState<Record<string, boolean>>({});
  const [expandedOriginal, setExpandedOriginal] = useState<Record<string, boolean>>({});
  const [modalAttachment, setModalAttachment] = useState<AttachmentMeta | null>(null);
  const [msgAudioUrls, setMsgAudioUrls] = useState<Record<string, string>>({});
  const [playingMsgId, setPlayingMsgId] = useState<string | null>(null);
  const [loadingMsgAudioId, setLoadingMsgAudioId] = useState<string | null>(null);
  const [enrollmentBusyId, setEnrollmentBusyId] = useState<string | null>(null);
  const [remindingMsgId, setRemindingMsgId] = useState<string | null>(null);
  const [remindedMsgs, setRemindedMsgs] = useState<Record<string, boolean>>({});
  const threadFetchSeqRef = useRef(0);

  // Composer / Preview / Edit Text state machine
  const [composeMode, setComposeMode] = useState<"compose" | "preview" | "edit_text">(
    "compose"
  );
  const [recordedAudioPath, setRecordedAudioPath] = useState<string | null>(null);
  const [typedText, setTypedText] = useState("");
  const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [noiseRetryStep, setNoiseRetryStep] = useState(0);
  const [preparing, setPreparing] = useState(false);
  const [keyNotSetDuringCompose, setKeyNotSetDuringCompose] = useState(false);
  const [preview, setPreview] = useState<PrepareResponse | null>(null);
  const [sending, setSending] = useState(false);

  const loadNotifications = useCallback(async () => {
    const res = await fetch("/api/notifications").catch(() => null);
    if (!res || !res.ok) return;
    const data = await res.json();
    setNotifications(data.notifications || []);
    setUnreadCount(data.unread_count || 0);
  }, []);

  const loadDashboard = useCallback(async () => {
    const res = await fetch("/api/classes");
    if (!res.ok) return;
    const data = await res.json();
    const list: ClassRecord[] = data.classes || [];
    setClasses(list);
    setEnrollments(data.enrollments || []);
    setSelectedClassId((prev) => {
      if (prev && list.some((c) => c.id === prev)) return prev;
      return list[0]?.id || null;
    });
    await loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          router.replace("/");
          return;
        }
        const data = await res.json();
        const me: UserProfile = data.user;
        if (!me.role) {
          router.replace("/onboarding");
          return;
        }
        if (me.role !== "teacher") {
          router.replace("/parent");
          return;
        }
        setUser(me);
        setEditSalutation((me.salutation as SalutationCode) || "mrs");
        setEditName(me.name || "");
        setEditSchool(me.school_name || "");
        setEditLang(me.preferred_language);
        setLang(me.preferred_language, false);
        await loadDashboard();
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/");
      });
    return () => {
      active = false;
    };
  }, [loadDashboard, router, setLang]);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );

  const pendingEnrollments = useMemo(
    () =>
      enrollments.filter(
        (e) => e.class_id === selectedClassId && e.status === "pending"
      ),
    [enrollments, selectedClassId]
  );

  const approvedEnrollments = useMemo(
    () =>
      enrollments.filter(
        (e) => e.class_id === selectedClassId && e.status === "approved"
      ),
    [enrollments, selectedClassId]
  );

  const loadThreadMessages = useCallback(async (threadId: string) => {
    const seq = ++threadFetchSeqRef.current;
    setLoadingMessages(true);
    try {
      const res = await fetch(`/api/threads/${threadId}/messages`);
      if (!res.ok || seq !== threadFetchSeqRef.current) return;
      const data = await res.json();
      if (seq === threadFetchSeqRef.current) {
        setMessages(data.messages || []);
      }
    } finally {
      if (seq === threadFetchSeqRef.current) {
        setLoadingMessages(false);
      }
    }
  }, []);

  const openThread = (id: string, type: "notice" | "private", title: string) => {
    setActiveThread({ id, type, title });
    setShowSettings(false);
    setComposeMode("compose");
    setPreview(null);
    setRecordedAudioPath(null);
    setTypedText("");
    setStagedAttachments([]);
    setNoiseRetryStep(0);
    setKeyNotSetDuringCompose(false);
    setMessages([]);
    setPlayingMsgId(null);
    setLoadingMsgAudioId(null);
    setExpandedUnheard({});
    setExpandedOriginal({});
    setSearchQuery("");
    setSortOrder("newest");
    setVisibleLimit(6);
    setExpandedLongMsgs({});
    loadThreadMessages(id);
  };

  // Messages from GET /api/threads/[id]/messages are returned newest-first (DESC)
  const orderedMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? messages.filter((m) => {
          const t = (m.translated_text?.[lang] || m.original_text || "").toLowerCase();
          const kps = (m.key_points?.[lang] || []).join(" ").toLowerCase();
          const s = (m.sender_name || "").toLowerCase();
          return t.includes(q) || kps.includes(q) || s.includes(q);
        })
      : messages;
    return sortOrder === "newest" ? filtered : [...filtered].reverse();
  }, [messages, searchQuery, sortOrder, lang]);

  const handleMarkAllNotificationsRead = async () => {
    await fetch("/api/notifications/read", { method: "POST" });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
  };

  const handleSelectNotification = async (item: NotificationItem) => {
    if (!item.is_read) {
      fetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      }).catch(() => {});
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    }

    let latestEnrollments = enrollments;
    const dashRes = await fetch("/api/classes").catch(() => null);
    if (dashRes && dashRes.ok) {
      const dashData = await dashRes.json();
      setClasses(dashData.classes || []);
      latestEnrollments = dashData.enrollments || [];
      setEnrollments(latestEnrollments);
    }

    if (item.class_id) {
      setSelectedClassId(item.class_id);
    }
    if (item.thread_id) {
      if (activeThread?.id === item.thread_id) {
        setShowSettings(false);
        await loadThreadMessages(item.thread_id);
        return;
      }
      const enr = latestEnrollments.find((e) => e.private_thread_id === item.thread_id);
      if (enr) {
        const pLabel = formatPersonName(
          enr.parent_salutation,
          enr.parent_name,
          lang,
          enr.parent_phone || dict.onboarding.parentCardTitle
        );
        openThread(item.thread_id, "private", `${enr.child_name} (${pLabel})`);
      } else {
        const tType = item.type === "parent_reply" ? "private" : "notice";
        openThread(item.thread_id, tType, item.title);
      }
    } else {
      setActiveThread(null);
      setShowSettings(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editSalutation) {
      showToast(dict.onboarding.errorSalutationRequired, "error");
      return;
    }
    if (!editName.trim()) {
      showToast(dict.onboarding.errorNameRequired, "error");
      return;
    }
    if (!editSchool.trim()) {
      showToast(dict.onboarding.errorSchoolRequired, "error");
      return;
    }
    setSavingProfile(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salutation: editSalutation,
          name: editName.trim(),
          school_name: editSchool.trim(),
          preferred_language: editLang,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || dict.common.errorGeneric, "error");
        return;
      }
      setUser(data.user);
      setLang(editLang, false);
      setShowSettings(false);
      showToast(dict.common.profileSaved, "info");
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStandard.trim()) return;
    setCreatingClass(true);
    try {
      const expected = newExpectedCount.trim()
        ? Number.parseInt(newExpectedCount.trim(), 10)
        : null;
      const res = await fetch("/api/classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          standard: newStandard.trim(),
          division: newDivision.trim() || null,
          expected_parent_count:
            expected && !Number.isNaN(expected) ? expected : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || dict.common.errorGeneric, "error");
        return;
      }
      setNewStandard("");
      setNewDivision("");
      setNewExpectedCount("");
      setShowCreateForm(false);
      await loadDashboard();
      if (data.class?.id) {
        setSelectedClassId(data.class.id);
      }
    } finally {
      setCreatingClass(false);
    }
  };

  const openEditClassForm = (cls: ClassRecord) => {
    const parsed = parseStandardAndDivision(cls);
    setEditingClass(cls);
    setEditStandard(parsed.standard);
    setEditDivision(parsed.division);
    setEditExpectedCount(
      cls.expected_parent_count ? String(cls.expected_parent_count) : ""
    );
  };

  const handleSaveClassEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClass || !editStandard.trim()) return;
    setSavingClass(true);
    try {
      const expected = editExpectedCount.trim()
        ? Number.parseInt(editExpectedCount.trim(), 10)
        : null;
      const res = await fetch(`/api/classes/${editingClass.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          standard: editStandard.trim(),
          division: editDivision.trim() || null,
          expected_parent_count:
            expected && !Number.isNaN(expected) ? expected : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || dict.common.errorGeneric, "error");
        return;
      }
      setEditingClass(null);
      await loadDashboard();
      showToast(dict.teacher.classUpdated, "info");
    } finally {
      setSavingClass(false);
    }
  };

  const handleEnrollmentDecision = async (
    enrollmentId: string,
    action: "approve" | "reject"
  ) => {
    setEnrollmentBusyId(enrollmentId);
    try {
      const res = await fetch(`/api/enrollments/${enrollmentId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        await loadDashboard();
      } else {
        showToast(dict.common.errorGeneric, "error");
      }
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setEnrollmentBusyId(null);
    }
  };

  const handleConfirmRemoveStudent = async () => {
    if (!removingEnrollment) return;
    setRemovingBusy(true);
    try {
      const res = await fetch(`/api/enrollments/${removingEnrollment.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setRemovingEnrollment(null);
        await loadDashboard();
      } else {
        showToast(dict.common.errorGeneric, "error");
      }
    } finally {
      setRemovingBusy(false);
    }
  };

  const handleCopyInviteLink = async (inviteCode: string) => {
    const url = `${window.location.origin}/join/${inviteCode}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast(dict.teacher.linkCopied, "info");
    } catch {
      showToast(url, "info");
    }
  };

  const handleUploadFile = async (file: File, kind: "image" | "pdf") => {
    if (stagedAttachments.length >= 5) {
      showToast(dict.teacher.attachPhotos, "warn");
      return;
    }
    if (kind === "image") {
      if (file.size > 5 * 1024 * 1024) {
        showToast("Max 5 MB per image.", "error");
        return;
      }
      const currentImages = stagedAttachments.filter((a) =>
        a.mime_type.startsWith("image/")
      );
      if (currentImages.length >= 5) {
        showToast(dict.teacher.attachPhotos, "warn");
        return;
      }
    } else {
      if (file.size > 10 * 1024 * 1024) {
        showToast("Max 10 MB PDF.", "error");
        return;
      }
      const currentPdfs = stagedAttachments.filter(
        (a) => a.mime_type === "application/pdf"
      );
      if (currentPdfs.length >= 1) {
        showToast(dict.teacher.attachPdf, "warn");
        return;
      }
    }

    setUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/storage/upload", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || dict.common.errorGeneric, "error");
        return;
      }
      setStagedAttachments((prev) => [
        ...prev,
        {
          path: data.path,
          mime_type: data.mime_type,
          file_name: data.file_name,
        },
      ]);
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setUploadingFile(false);
    }
  };

  const runPrepare = async (audioPathOverride?: string | null) => {
    if (!activeThread) return;
    const effectiveAudio =
      audioPathOverride !== undefined ? audioPathOverride : recordedAudioPath;
    if (!effectiveAudio && !typedText.trim() && stagedAttachments.length === 0) {
      return;
    }

    setPreparing(true);
    setKeyNotSetDuringCompose(false);
    try {
      const res = await fetch("/api/messages/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          thread_id: activeThread.id,
          original_audio_path: effectiveAudio,
          typed_text: typedText.trim() || null,
          preferred_language: lang,
          attachment_paths: stagedAttachments.map((a) => a.path),
          is_parent_reply: false,
          request_preview_audio: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.code === "KEY_NOT_SET") {
          setKeyNotSetDuringCompose(true);
          showToast(dict.banner.keyNotSetShort, "warn");
          return;
        }
        showToast(data.error || dict.common.errorGeneric, "error");
        return;
      }

      const prep = data as PrepareResponse;
      const wordCount = prep.clean_text.trim().split(/\s+/).filter(Boolean).length;
      if (
        effectiveAudio &&
        (prep.audio_quality !== "clear" ||
          prep.confidence < 0.7 ||
          (wordCount < 2 && stagedAttachments.length === 0 && !typedText.trim()))
      ) {
        const nextStep = Math.min(3, noiseRetryStep + 1);
        setNoiseRetryStep(nextStep);
        setRecordedAudioPath(null);
        if (nextStep === 1) {
          playUiTts("audio.retryStep1");
        } else if (nextStep === 2) {
          playUiTts("audio.retryStep2");
        }
        return;
      }

      setNoiseRetryStep(0);
      if (audioPathOverride === null) {
        setRecordedAudioPath(null);
      }
      setPreview(prep);
      setComposeMode("preview");
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setPreparing(false);
    }
  };

  const handleAudioRecorded = async (blob: Blob, mimeType: string) => {
    setUploadingFile(true);
    try {
      const ext = mimeType.includes("mp4") ? "m4a" : "webm";
      const file = new File([blob], `voice.${ext}`, { type: mimeType });
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/storage/upload", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || dict.common.errorGeneric, "error");
        return;
      }
      setRecordedAudioPath(data.path);
      await runPrepare(data.path);
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setUploadingFile(false);
    }
  };

  const handleConfirmSend = async () => {
    if (!preview || !activeThread) return;
    if (preview.attachment_summaries.some((a) => a.unreadable)) {
      showToast(dict.teacher.unreadableMsg, "error");
      return;
    }

    setSending(true);
    try {
      const originalSourceText =
        preview.clean_text?.trim() ||
        preview.translations[preview.detected_language]?.trim() ||
        preview.translations[lang];
      const attachmentsPayload: AttachmentMeta[] = stagedAttachments.map((att) => {
        const sum = preview.attachment_summaries.find((s) => s.path === att.path);
        return {
          path: att.path,
          mime_type: att.mime_type,
          file_name: att.file_name,
          ai_summary: sum?.summary || { mr: "", hi: "", en: "" },
          unreadable: Boolean(sum?.unreadable),
        };
      });

      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          thread_id: activeThread.id,
          original_text: originalSourceText,
          original_language: preview.detected_language,
          original_audio_path: recordedAudioPath,
          translated_text: preview.translations,
          key_points: preview.key_points,
          attachments: attachmentsPayload,
          spoken_number_confirmation: preview.spoken_number_confirmation || null,
          is_untranslated_fallback: preview.is_untranslated_fallback,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        showToast(data.error || dict.common.errorGeneric, "error");
        return;
      }

      setComposeMode("compose");
      setPreview(null);
      setRecordedAudioPath(null);
      setTypedText("");
      setStagedAttachments([]);
      await loadThreadMessages(activeThread.id);
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setSending(false);
    }
  };

  const handlePlainTextFallbackSend = async () => {
    if (!activeThread || (!typedText.trim() && stagedAttachments.length === 0)) return;
    setSending(true);
    try {
      const clean = typedText.trim() || stagedAttachments.map((a) => a.file_name).join(", ");
      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          thread_id: activeThread.id,
          original_text: clean,
          original_language: lang,
          original_audio_path: null,
          translated_text: { mr: clean, hi: clean, en: clean },
          key_points: { mr: [], hi: [], en: [] },
          attachments: stagedAttachments.map((a) => ({
            ...a,
            ai_summary: { mr: "", hi: "", en: "" },
            unreadable: false,
          })),
          spoken_number_confirmation: null,
          is_untranslated_fallback: true,
        }),
      });
      if (res.ok) {
        setComposeMode("compose");
        setTypedText("");
        setStagedAttachments([]);
        setKeyNotSetDuringCompose(false);
        await loadThreadMessages(activeThread.id);
      } else {
        const errData = await res.json().catch(() => null);
        showToast(errData?.error || dict.common.errorGeneric, "error");
      }
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setSending(false);
    }
  };

  const handleRemindUnheard = async (messageId: string) => {
    setRemindingMsgId(messageId);
    try {
      const res = await fetch(`/api/messages/${messageId}/remind`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setRemindedMsgs((prev) => ({ ...prev, [messageId]: true }));
        const count = Number(data?.reminded_count || 0);
        showToast(
          count > 0
            ? `${dict.teacher.remindedToast} (${count})`
            : dict.teacher.remindedToast,
          "info"
        );
        if (activeThread) await loadThreadMessages(activeThread.id);
      } else {
        showToast(data?.error || dict.common.errorGeneric, "error");
      }
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setRemindingMsgId(null);
    }
  };

  const handleLoadMessageAudio = async (messageId: string) => {
    const cacheKey = `${messageId}:${lang}`;
    setLoadingMsgAudioId(messageId);
    try {
      const res = await fetch(`/api/messages/${messageId}/audio?lang=${lang}`);
      const data = await res.json();
      if (!res.ok) {
        if (data?.code === "KEY_NOT_SET") {
          showToast(dict.banner.keyNotSetShort, "warn");
          return;
        }
        if (data?.code === "TTS_QUOTA_EXCEEDED" || res.status === 429) {
          showToast(dict.common.ttsQuotaExceeded, "warn");
          return;
        }
        showToast(data.error || dict.common.errorGeneric, "error");
        return;
      }
      setMsgAudioUrls((prev) => ({ ...prev, [cacheKey]: data.audio_url }));
      setPlayingMsgId(messageId);
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setLoadingMsgAudioId(null);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/");
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <p className="text-lg font-semibold text-slate-600">{dict.common.loading}</p>
      </div>
    );
  }

  const unreadableAttachments = preview
    ? preview.attachment_summaries.filter((a) => a.unreadable)
    : [];

  return (
    <AppShell
      lang={lang}
      dict={dict}
      onSpeakScreen={() =>
        playUiTts(
          showSettings
            ? "common.settingsTitle"
            : activeThread
              ? "teacher.noticeThreadTitle"
              : "teacher.dashboardTitle"
        )
      }
      speakLoading={uiAudioLoading}
      aiKeyConfigured={aiKeyConfigured}
      bannerDismissed={bannerDismissed}
      onDismissBanner={() => setBannerDismissed(true)}
      toast={toast}
      onDismissToast={() => setToast(null)}
      onBack={
        showSettings
          ? () => setShowSettings(false)
          : activeThread
            ? () => {
                if (composeMode === "edit_text") {
                  setComposeMode(preview ? "preview" : "compose");
                } else if (composeMode === "preview") {
                  setComposeMode("compose");
                } else {
                  setActiveThread(null);
                }
              }
            : undefined
      }
      onOpenSettings={() => {
        setEditSalutation((user?.salutation as SalutationCode) || "mrs");
        setEditName(user?.name || "");
        setEditSchool(user?.school_name || "");
        setEditLang(lang);
        setShowSettings(true);
      }}
      onLogout={handleLogout}
      showLanguageSwitcher={false}
      showNotifications={true}
      notifications={notifications}
      unreadCount={unreadCount}
      onRefreshNotifications={loadNotifications}
      onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
      onSelectNotification={handleSelectNotification}
    >
      {showSettings ? (
        <form onSubmit={handleSaveProfile} className="space-y-5">
          <h2 className="text-2xl font-extrabold text-slate-900">
            {dict.common.settingsTitle}
          </h2>

          <div className="space-y-2">
            <p className="text-lg font-bold text-slate-900">
              {dict.onboarding.salutationLabel}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SALUTATION_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setEditSalutation(opt.code)}
                  className={`min-h-[52px] rounded-xl border-2 px-2 text-base font-extrabold ${
                    editSalutation === opt.code
                      ? "border-brand-600 bg-brand-600 text-white shadow"
                      : "border-slate-300 bg-white text-slate-800"
                  }`}
                >
                  {opt.labels[editLang]}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="teacher-settings-name"
              className="flex items-center gap-2 text-lg font-bold text-slate-900"
            >
              <User className="h-5 w-5 text-brand-600" />
              <span>{dict.onboarding.nameLabel}</span>
            </label>
            <input
              id="teacher-settings-name"
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="min-h-[56px] w-full rounded-2xl border-2 border-slate-300 px-4 text-lg font-semibold focus:border-brand-600 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="teacher-settings-school"
              className="flex items-center gap-2 text-lg font-bold text-slate-900"
            >
              <Building2 className="h-5 w-5 text-brand-600" />
              <span>{dict.onboarding.schoolLabel}</span>
            </label>
            <input
              id="teacher-settings-school"
              type="text"
              required
              value={editSchool}
              onChange={(e) => setEditSchool(e.target.value)}
              className="min-h-[56px] w-full rounded-2xl border-2 border-slate-300 px-4 text-lg font-semibold focus:border-brand-600 focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Languages className="h-5 w-5 text-brand-600" />
              <span>{dict.onboarding.preferredLangLabel}</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(["mr", "hi", "en"] as Lang[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setEditLang(code)}
                  className={`min-h-[56px] rounded-xl border-2 text-base font-extrabold ${
                    editLang === code
                      ? "border-brand-600 bg-brand-600 text-white shadow"
                      : "border-slate-300 bg-white text-slate-800"
                  }`}
                >
                  {dict.language[code]}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 px-6 text-xl font-bold text-white shadow hover:bg-brand-700 disabled:opacity-50"
          >
            <Save className="h-6 w-6" />
            <span>{dict.common.saveProfileBtn}</span>
          </button>
        </form>
      ) : !activeThread ? (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-2xl font-extrabold text-slate-900">
                {dict.teacher.dashboardTitle}
              </h2>
              {user && (
                <p className="truncate text-base text-slate-600">
                  {formatPersonName(user.salutation, user.name, lang)}{" "}
                  {user.school_name ? `• ${user.school_name}` : ""}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingClass(null);
                setShowCreateForm((v) => !v);
              }}
              className="flex min-h-[52px] shrink-0 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-base font-bold text-white shadow hover:bg-brand-700"
            >
              <PlusCircle className="h-5 w-5" />
              <span>{dict.teacher.createClassBtn}</span>
            </button>
          </div>

          {(showCreateForm || classes.length === 0) && (
            <form
              onSubmit={handleCreateClass}
              className="rounded-2xl border-2 border-brand-200 bg-brand-50/50 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-extrabold text-slate-900">
                  {dict.teacher.createClassTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-brand-100"
                  aria-label={dict.common.close}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-sm font-bold text-slate-800">
                    {dict.teacher.standardLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={newStandard}
                    onChange={(e) => setNewStandard(e.target.value)}
                    placeholder={dict.teacher.standardPlaceholder}
                    className="min-h-[54px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-lg font-semibold focus:border-brand-600 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-bold text-slate-800">
                    {dict.teacher.divisionLabel}
                  </label>
                  <input
                    type="text"
                    maxLength={12}
                    value={newDivision}
                    onChange={(e) => setNewDivision(e.target.value.toUpperCase())}
                    placeholder={dict.teacher.divisionPlaceholder}
                    className="min-h-[54px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-lg font-semibold uppercase focus:border-brand-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-sm font-bold text-slate-800">
                  {dict.teacher.expectedParentsLabel}
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={newExpectedCount}
                  onChange={(e) => setNewExpectedCount(e.target.value)}
                  placeholder={dict.teacher.expectedParentsPlaceholder}
                  className="min-h-[54px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-lg font-semibold focus:border-brand-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={creatingClass}
                className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-lg font-bold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                <PlusCircle className="h-5 w-5" />
                <span>{dict.teacher.createClassBtn}</span>
              </button>
            </form>
          )}

          {classes.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {classes.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedClassId(c.id);
                    setEditingClass(null);
                  }}
                  className={`min-h-[52px] shrink-0 rounded-xl border-2 px-4 text-base font-bold ${
                    c.id === selectedClassId
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-slate-300 bg-white text-slate-800"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          {selectedClass && (
            <div className="space-y-4">
              {editingClass && editingClass.id === selectedClass.id && (
                <form
                  onSubmit={handleSaveClassEdit}
                  className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-extrabold text-slate-900">
                      {dict.teacher.editClassTitle}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEditingClass(null)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-amber-100"
                      aria-label={dict.common.close}
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-sm font-bold text-slate-800">
                        {dict.teacher.standardLabel}
                      </label>
                      <input
                        type="text"
                        required
                        value={editStandard}
                        onChange={(e) => setEditStandard(e.target.value)}
                        className="min-h-[52px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-lg font-semibold"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-bold text-slate-800">
                        {dict.teacher.divisionLabel}
                      </label>
                      <input
                        type="text"
                        maxLength={12}
                        value={editDivision}
                        onChange={(e) => setEditDivision(e.target.value.toUpperCase())}
                        className="min-h-[52px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-lg font-semibold uppercase"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-bold text-slate-800">
                      {dict.teacher.expectedParentsLabel}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={editExpectedCount}
                      onChange={(e) => setEditExpectedCount(e.target.value)}
                      className="min-h-[52px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-lg font-semibold"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingClass}
                    className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-base font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                  >
                    <Save className="h-5 w-5" />
                    <span>{dict.teacher.saveClassBtn}</span>
                  </button>
                </form>
              )}

              <div className="rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-xl font-extrabold text-slate-900">
                        {selectedClass.name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => openEditClassForm(selectedClass)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                        aria-label={dict.teacher.editClassTitle}
                        title={dict.teacher.editClassTitle}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="text-base font-semibold text-slate-700">
                      {dict.teacher.parentsJoined}{" "}
                      <span className="text-brand-700 font-extrabold">
                        {selectedClass.approved_count ?? 0}
                        {selectedClass.expected_parent_count
                          ? ` ${dict.teacher.ofWord} ${selectedClass.expected_parent_count}`
                          : ""}
                      </span>
                    </p>
                  </div>
                  <div className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-center">
                    <p className="text-xs font-bold uppercase text-brand-700">
                      {dict.teacher.inviteCodeLabel}
                    </p>
                    <p className="text-xl font-extrabold tracking-widest text-slate-900">
                      {selectedClass.invite_code}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  {selectedClass.notice_thread_id && (
                    <button
                      type="button"
                      onClick={() =>
                        openThread(
                          selectedClass.notice_thread_id!,
                          "notice",
                          `${selectedClass.name} — ${dict.teacher.noticeThreadTitle}`
                        )
                      }
                      className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-lg font-bold text-white shadow hover:bg-brand-700"
                    >
                      <Megaphone className="h-6 w-6" />
                      <span>{dict.teacher.openNoticeThread}</span>
                    </button>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyInviteLink(selectedClass.invite_code)}
                      className="flex min-h-[56px] items-center justify-center gap-1.5 rounded-xl border-2 border-slate-300 bg-white px-3 text-base font-bold text-slate-800 hover:bg-slate-50"
                    >
                      <Copy className="h-5 w-5 shrink-0" />
                      <span className="truncate">{dict.teacher.copyInviteLink}</span>
                    </button>

                    <a
                      href={`/api/classes/${selectedClass.id}/poster`}
                      download={`shalavaani-${selectedClass.invite_code}-poster.pdf`}
                      className="flex min-h-[56px] items-center justify-center gap-1.5 rounded-xl border-2 border-brand-600 bg-brand-50 px-3 text-base font-bold text-brand-700 hover:bg-brand-100"
                    >
                      <FileDown className="h-5 w-5 shrink-0" />
                      <span className="truncate">{dict.teacher.downloadQrPoster}</span>
                    </a>
                  </div>
                </div>
              </div>

              {/* Pending Approvals */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
                    <UserCheck className="h-5 w-5 text-amber-600" />
                    <span>{dict.teacher.pendingApprovalsTitle}</span>
                  </h3>
                  <button
                    type="button"
                    onClick={loadDashboard}
                    className="flex h-10 w-10 items-center justify-center rounded-lg bg-white border border-slate-200 text-slate-700"
                    aria-label={dict.common.refresh}
                  >
                    <RefreshCw className="h-4 w-4" />
                  </button>
                </div>

                {pendingEnrollments.length === 0 ? (
                  <p className="text-base text-slate-600">{dict.teacher.noPending}</p>
                ) : (
                  <div className="space-y-2.5">
                    {pendingEnrollments.map((enr) => {
                      const parentDisplay = formatPersonName(
                        enr.parent_salutation,
                        enr.parent_name,
                        lang,
                        enr.parent_phone || dict.onboarding.parentCardTitle
                      );
                      return (
                        <div
                          key={enr.id}
                          className="rounded-xl border border-amber-200 bg-white p-3.5 space-y-2.5"
                        >
                          <div>
                            <p className="text-lg font-extrabold text-slate-900">
                              {parentDisplay}
                            </p>
                            <p className="text-base text-slate-700">
                              {dict.teacher.childLabel} <strong>{enr.child_name}</strong>{" "}
                              • {dict.teacher.rollLabel} <strong>{enr.roll_number}</strong>
                            </p>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={enrollmentBusyId === enr.id}
                              onClick={() => handleEnrollmentDecision(enr.id, "approve")}
                              className="flex min-h-[56px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-base font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <Check className="h-5 w-5" />
                              <span>{dict.teacher.approveBtn}</span>
                            </button>
                            <button
                              type="button"
                              disabled={enrollmentBusyId === enr.id}
                              onClick={() => handleEnrollmentDecision(enr.id, "reject")}
                              className="flex min-h-[56px] items-center justify-center gap-1.5 rounded-xl border-2 border-red-300 bg-red-50 px-3 text-base font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                            >
                              <X className="h-5 w-5" />
                              <span>{dict.teacher.rejectBtn}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Approved Private Threads */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <h3 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
                  <Users className="h-5 w-5 text-brand-600" />
                  <span>{dict.teacher.privateThreadsTitle}</span>
                </h3>
                {approvedEnrollments.length === 0 ? (
                  <p className="text-base text-slate-600">
                    {dict.teacher.noApprovedParents}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {approvedEnrollments.map((enr) => {
                      const parentDisplay = formatPersonName(
                        enr.parent_salutation,
                        enr.parent_name,
                        lang,
                        enr.parent_phone || dict.onboarding.parentCardTitle
                      );
                      return (
                        <div
                          key={enr.id}
                          className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2"
                        >
                          <button
                            type="button"
                            disabled={!enr.private_thread_id}
                            onClick={() =>
                              enr.private_thread_id &&
                              openThread(
                                enr.private_thread_id,
                                "private",
                                `${enr.child_name} (${parentDisplay})`
                              )
                            }
                            className="flex min-h-[56px] flex-1 items-center justify-between gap-2 rounded-lg px-2.5 text-left hover:bg-brand-50"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-lg font-bold text-slate-900">
                                {enr.child_name}{" "}
                                <span className="text-sm font-normal text-slate-600">
                                  (#{enr.roll_number})
                                </span>
                              </p>
                              <p className="truncate text-sm text-slate-600">
                                {parentDisplay}
                              </p>
                            </div>
                            <MessageCircle className="h-6 w-6 shrink-0 text-brand-600" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRemovingEnrollment(enr)}
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-white text-red-600 hover:bg-red-50"
                            aria-label={dict.teacher.removeStudentBtn}
                            title={dict.teacher.removeStudentBtn}
                          >
                            <UserMinus className="h-5 w-5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-xl bg-slate-100 px-3.5 py-2.5">
            <h2 className="text-lg font-extrabold text-slate-900 truncate">
              {activeThread.title}
            </h2>
            <button
              type="button"
              onClick={() => loadThreadMessages(activeThread.id)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white border border-slate-200"
              aria-label={dict.common.refresh}
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>

          {composeMode === "preview" && preview ? (
            /* Read-Only Preview Screen */
            <div className="rounded-2xl border-2 border-brand-500 bg-brand-50/40 p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xl font-extrabold text-slate-900">
                  {dict.teacher.previewTitle}
                </h3>
                <span className="rounded-lg bg-brand-100 px-2.5 py-1 text-sm font-bold text-brand-800">
                  {dict.language[lang]}
                </span>
              </div>

              {unreadableAttachments.length > 0 && (
                <div className="rounded-2xl border-2 border-red-400 bg-red-50 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-red-900 font-bold">
                    <AlertTriangle className="h-6 w-6 shrink-0" />
                    <span>{dict.teacher.unreadableMsg}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const badPaths = new Set(unreadableAttachments.map((a) => a.path));
                      setStagedAttachments((prev) =>
                        prev.filter((a) => !badPaths.has(a.path))
                      );
                      setPreview(null);
                      setComposeMode("compose");
                    }}
                    className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-lg font-bold text-white"
                  >
                    <RotateCcw className="h-5 w-5" />
                    <span>{dict.teacher.retakeBtn}</span>
                  </button>
                </div>
              )}

              {preview.is_untranslated_fallback && (
                <div className="rounded-xl border border-amber-400 bg-amber-50 p-3 text-base font-semibold text-amber-950">
                  {dict.teacher.untranslatedWarning}
                </div>
              )}

              <div className="space-y-1.5">
                <p className="text-sm font-bold uppercase tracking-wide text-slate-600">
                  {dict.teacher.previewTranscriptLabel} ({dict.language[lang]})
                </p>
                <div className="rounded-xl border-2 border-slate-200 bg-white p-3.5 text-lg font-semibold text-slate-900 leading-relaxed whitespace-pre-line">
                  {preview.translations[lang] || preview.clean_text}
                </div>
              </div>

              {preview.key_points[lang]?.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                  <p className="text-base font-bold text-slate-900">
                    {dict.teacher.previewKeyPoints}
                  </p>
                  <ul className="space-y-1.5">
                    {preview.key_points[lang].map((kp, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-base font-semibold text-brand-700"
                      >
                        <CheckCircle2 className="mt-1 h-5 w-5 shrink-0" />
                        <span>{kp}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {stagedAttachments.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                  {stagedAttachments.map((att) => {
                    const sum = preview.attachment_summaries.find(
                      (s) => s.path === att.path
                    );
                    const sumText = sum?.summary?.[lang];
                    return (
                      <div
                        key={att.path}
                        className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800 space-y-1"
                      >
                        <div className="flex items-center gap-2 font-bold">
                          <FileText className="h-4 w-4 shrink-0 text-brand-600" />
                          <span className="truncate">{att.file_name}</span>
                        </div>
                        {sumText && (
                          <p className="text-xs text-slate-600 leading-snug">{sumText}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 pt-1">
                <button
                  type="button"
                  disabled={sending || unreadableAttachments.length > 0}
                  onClick={handleConfirmSend}
                  className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-6 text-xl font-bold text-white shadow hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Send className="h-6 w-6" />
                  <span>
                    {sending ? dict.teacher.previewSending : dict.teacher.previewSendBtn}
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPreview(null);
                      setRecordedAudioPath(null);
                      setTypedText("");
                      setComposeMode("compose");
                    }}
                    className="flex min-h-[56px] items-center justify-center gap-1.5 rounded-xl border-2 border-slate-300 bg-white px-3 text-base font-bold text-slate-800"
                  >
                    <RotateCcw className="h-5 w-5" />
                    <span>{dict.teacher.previewRerecordBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTypedText(preview.translations[lang] || preview.clean_text);
                      setComposeMode("edit_text");
                    }}
                    className="flex min-h-[56px] items-center justify-center gap-1.5 rounded-xl border-2 border-slate-300 bg-white px-3 text-base font-bold text-slate-800"
                  >
                    <Pencil className="h-5 w-5" />
                    <span>{dict.teacher.previewEditBtn}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : composeMode === "edit_text" ? (
            /* Text-Only Editing Mode (NO Voice Recorder shown) */
            <div className="rounded-2xl border-2 border-brand-400 bg-slate-50 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-extrabold text-slate-900">
                  {dict.teacher.editTextTitle}
                </h3>
                {preview && (
                  <button
                    type="button"
                    onClick={() => setComposeMode("preview")}
                    className="min-h-[40px] rounded-lg px-3 text-sm font-bold text-slate-700 hover:bg-slate-200"
                  >
                    {dict.common.cancelBtn}
                  </button>
                )}
              </div>

              <textarea
                rows={4}
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder={dict.teacher.composeTypePlaceholder}
                className="w-full rounded-xl border-2 border-brand-400 bg-white p-3 text-lg text-slate-900 focus:border-brand-600 focus:outline-none"
              />

              {stagedAttachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {stagedAttachments.map((att) => (
                    <div
                      key={att.path}
                      className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800"
                    >
                      <FileText className="h-3.5 w-3.5 text-brand-600" />
                      <span className="max-w-[180px] truncate">{att.file_name}</span>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                disabled={preparing || !typedText.trim()}
                onClick={() => runPrepare(null)}
                className="flex min-h-[58px] w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 px-6 text-lg font-bold text-white shadow hover:bg-brand-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-6 w-6" />
                <span>
                  {preparing ? dict.teacher.preparing : dict.teacher.updatePreviewBtn}
                </span>
              </button>

              {keyNotSetDuringCompose &&
                (typedText.trim().length > 0 || stagedAttachments.length > 0) && (
                <button
                  type="button"
                  disabled={sending}
                  onClick={handlePlainTextFallbackSend}
                  className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl border-2 border-amber-500 bg-amber-50 px-4 text-base font-bold text-amber-950"
                >
                  <Send className="h-5 w-5" />
                  <span>{dict.teacher.sendPlainFallback}</span>
                </button>
              )}
            </div>
          ) : (
            /* Compose Screen */
            <div className="rounded-2xl border-2 border-slate-200 bg-slate-50 p-4 space-y-3">
              <AudioRecorder
                dict={dict}
                variant="teacher"
                buttonLabel={dict.teacher.composeVoice}
                disabled={uploadingFile || preparing}
                retryStep={noiseRetryStep}
                onRecorded={handleAudioRecorded}
              />

              <textarea
                rows={3}
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder={dict.teacher.composeTypePlaceholder}
                className={`w-full rounded-xl border-2 bg-white p-3 text-lg text-slate-900 focus:border-brand-600 focus:outline-none ${
                  noiseRetryStep >= 3
                    ? "border-amber-500 ring-2 ring-amber-300"
                    : "border-slate-300"
                }`}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className={`flex min-h-[56px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border-2 border-slate-300 bg-white px-2 text-sm font-bold text-slate-800 hover:bg-slate-100 ${uploadingFile ? "opacity-50 pointer-events-none" : ""}`}>
                  <ImagePlus className="h-5 w-5 shrink-0 text-brand-600" />
                  <span className="truncate">{dict.teacher.attachPhotos}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={uploadingFile}
                    className="hidden"
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []);
                      for (const f of files.slice(0, 5)) {
                        await handleUploadFile(f, "image");
                      }
                      e.target.value = "";
                    }}
                  />
                </label>

                <label className={`flex min-h-[56px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border-2 border-slate-300 bg-white px-2 text-sm font-bold text-slate-800 hover:bg-slate-100 ${uploadingFile ? "opacity-50 pointer-events-none" : ""}`}>
                  <FileText className="h-5 w-5 shrink-0 text-brand-600" />
                  <span className="truncate">{dict.teacher.attachPdf}</span>
                  <input
                    type="file"
                    accept="application/pdf"
                    disabled={uploadingFile}
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (file) await handleUploadFile(file, "pdf");
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>

              {stagedAttachments.length > 0 && (
                <div className="space-y-1.5">
                  {stagedAttachments.map((att) => (
                    <div
                      key={att.path}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold"
                    >
                      <span className="truncate">{att.file_name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setStagedAttachments((prev) =>
                            prev.filter((x) => x.path !== att.path)
                          )
                        }
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                        aria-label={dict.common.remove}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {(typedText.trim().length > 0 ||
                stagedAttachments.length > 0 ||
                recordedAudioPath) && (
                <button
                  type="button"
                  disabled={preparing || uploadingFile}
                  onClick={() => runPrepare()}
                  className="flex min-h-[58px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-6 text-lg font-bold text-white shadow hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-6 w-6" />
                  <span>{preparing ? dict.teacher.preparing : dict.teacher.prepareBtn}</span>
                </button>
              )}

              {keyNotSetDuringCompose &&
                (typedText.trim().length > 0 || stagedAttachments.length > 0) && (
                <button
                  type="button"
                  disabled={sending}
                  onClick={handlePlainTextFallbackSend}
                  className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl border-2 border-amber-500 bg-amber-50 px-4 text-base font-bold text-amber-950"
                >
                  <Send className="h-5 w-5" />
                  <span>{dict.teacher.sendPlainFallback}</span>
                </button>
              )}
            </div>
          )}

          {/* Thread History */}
          <div className="space-y-3 pt-2">
            {!loadingMessages && messages.length >= 2 && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-0 sm:min-w-[180px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setVisibleLimit(6);
                    }}
                    placeholder={dict.common.searchMessages}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm font-medium text-slate-900 focus:border-brand-600 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSortOrder((prev) => (prev === "newest" ? "oldest" : "newest"))
                  }
                  className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
                >
                  {sortOrder === "newest" ? (
                    <ChevronDown className="h-4 w-4 text-brand-600" />
                  ) : (
                    <ChevronUp className="h-4 w-4 text-brand-600" />
                  )}
                  <span>
                    {sortOrder === "newest"
                      ? dict.common.newestFirst
                      : dict.common.oldestFirst}
                  </span>
                </button>
              </div>
            )}

            {loadingMessages ? (
              <p className="text-center text-base text-slate-600">{dict.common.loading}</p>
            ) : messages.length === 0 ? (
              <p className="text-center text-base text-slate-600 py-4">
                {dict.parent.noMessages}
              </p>
            ) : orderedMessages.length === 0 ? (
              <p className="text-center text-base text-slate-600 py-4">
                {dict.parent.noMessages}
              </p>
            ) : (
              <>
                {orderedMessages.slice(0, visibleLimit).map((msg) => {
                  const isMine = msg.sender_id === user?.id;
                  const displayText = msg.translated_text?.[lang] || msg.original_text;
                  const isLong = displayText.length > 220;
                  const isLongExpanded = Boolean(expandedLongMsgs[msg.id]);
                  const shownText =
                    isLong && !isLongExpanded
                      ? `${displayText.slice(0, 220).trimEnd()}…`
                      : displayText;
                  const replyQuote =
                    msg.reply_to_translated_text?.[lang] || msg.reply_to_original_text;
                  const kpList = msg.key_points?.[lang] || [];
                  const isExpandedUnheard = Boolean(expandedUnheard[msg.id]);
                  const isExpandedOrig = Boolean(expandedOriginal[msg.id]);
                  const cachedAudioUrl = msgAudioUrls[`${msg.id}:${lang}`];
                  const senderLabel = formatPersonName(
                    msg.sender_salutation,
                    msg.sender_name,
                    lang,
                    isMine
                      ? dict.onboarding.teacherCardTitle
                      : dict.onboarding.parentCardTitle
                  );

                  return (
                    <div
                      key={msg.id}
                      className={`rounded-2xl border p-4 space-y-3 ${
                        isMine
                          ? "border-brand-200 bg-white shadow-sm"
                          : "border-emerald-300 bg-emerald-50/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-sm text-slate-600">
                        <span className="font-bold text-slate-800">{senderLabel}</span>
                        <span>
                          {new Date(msg.created_at).toLocaleString([], {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </span>
                      </div>

                      {replyQuote && (
                        <div className="rounded-lg border-l-4 border-brand-500 bg-slate-50 px-3 py-1.5 text-sm text-slate-700">
                          <span className="font-bold text-brand-700">
                            {dict.parent.replyingToLabel}{" "}
                          </span>
                          <span className="line-clamp-2">{replyQuote}</span>
                        </div>
                      )}

                      <div className="space-y-1">
                        <p className="text-lg font-medium text-slate-900 leading-relaxed whitespace-pre-line">
                          {shownText}
                        </p>
                        {isLong && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLongMsgs((prev) => ({
                                ...prev,
                                [msg.id]: !isLongExpanded,
                              }))
                            }
                            className="text-sm font-bold text-brand-700 hover:underline"
                          >
                            {isLongExpanded
                              ? dict.common.readLess
                              : dict.common.readMore}
                          </button>
                        )}
                      </div>

                    {kpList.length > 0 && (
                      <ul className="space-y-1 rounded-xl bg-brand-50 p-3">
                        {kpList.map((kp, i) => (
                          <li
                            key={i}
                            className="flex items-start gap-2 text-base font-semibold text-brand-700"
                          >
                            <CheckCircle2 className="mt-1 h-4 w-4 shrink-0" />
                            <span>{kp}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {msg.attachments?.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {msg.attachments.map((att, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setModalAttachment(att)}
                            className="flex min-h-[48px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-bold text-slate-800 hover:bg-slate-100"
                          >
                            <FileText className="h-4 w-4 text-brand-600" />
                            <span className="max-w-[180px] truncate">{att.file_name}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {!isMine && (
                      <div className="space-y-2 border-t border-emerald-200 pt-2">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedOriginal((prev) => ({
                                ...prev,
                                [msg.id]: !isExpandedOrig,
                              }))
                            }
                            className="flex min-h-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800"
                          >
                            {isExpandedOrig ? (
                              <ChevronUp className="h-4 w-4" />
                            ) : (
                              <ChevronDown className="h-4 w-4" />
                            )}
                            <span>{dict.teacher.expandOriginal}</span>
                          </button>

                          {!cachedAudioUrl && (
                            <button
                              type="button"
                              disabled={loadingMsgAudioId === msg.id}
                              onClick={() => handleLoadMessageAudio(msg.id)}
                              className="flex min-h-[44px] items-center gap-1 rounded-lg bg-brand-600 px-3 text-sm font-bold text-white disabled:opacity-50"
                            >
                              <Volume2 className="h-4 w-4" />
                              <span>
                                {loadingMsgAudioId === msg.id
                                  ? dict.common.loading
                                  : dict.parent.tapToListen}
                              </span>
                            </button>
                          )}
                        </div>

                        {cachedAudioUrl && (
                          <AudioPlayer
                            src={cachedAudioUrl}
                            dict={dict}
                            autoPlay={playingMsgId === msg.id}
                          />
                        )}

                        {isExpandedOrig && (
                          <div className="rounded-xl bg-white p-3 border border-slate-200 space-y-2">
                            <p className="text-base text-slate-800">
                              <span className="font-bold">
                                ({dict.language[msg.original_language]}):{" "}
                              </span>
                              {msg.original_text}
                            </p>
                            {msg.original_audio_path && (
                              <div className="space-y-1">
                                <p className="text-xs font-bold uppercase text-slate-500">
                                  {dict.teacher.originalAudio}
                                </p>
                                <audio
                                  controls
                                  src={`/api/files/${msg.original_audio_path}`}
                                  className="w-full"
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {isMine && msg.receipt_summary && activeThread.type === "notice" && (
                      <div className="border-t border-slate-200 pt-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedUnheard((prev) => ({
                                ...prev,
                                [msg.id]: !isExpandedUnheard,
                              }))
                            }
                            className="flex min-h-[44px] items-center gap-1.5 text-base font-bold text-brand-700"
                          >
                            <span>
                              {dict.teacher.heardBy} {msg.receipt_summary.heard_count}{" "}
                              {dict.teacher.ofWord} {msg.receipt_summary.total}
                            </span>
                            {msg.receipt_summary.unheard_parents.length > 0 &&
                              (isExpandedUnheard ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              ))}
                          </button>

                          {msg.receipt_summary.unheard_parents.length > 0 && (
                            <button
                              type="button"
                              disabled={remindingMsgId === msg.id || Boolean(remindedMsgs[msg.id])}
                              onClick={() => handleRemindUnheard(msg.id)}
                              className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-100 px-3 text-sm font-bold text-amber-950 hover:bg-amber-200 disabled:opacity-50"
                            >
                              <Bell className="h-4 w-4" />
                              <span>{dict.teacher.remindBtn}</span>
                            </button>
                          )}
                        </div>

                        {isExpandedUnheard &&
                          msg.receipt_summary.unheard_parents.length > 0 && (
                            <div className="rounded-xl bg-slate-50 p-3 space-y-1">
                              <p className="text-sm font-bold text-slate-700">
                                {dict.teacher.unheardParents}:
                              </p>
                              {msg.receipt_summary.unheard_parents.map((up) => (
                                <p key={up.parent_id} className="text-sm text-slate-800">
                                  •{" "}
                                  {formatPersonName(
                                    up.parent_salutation,
                                    up.parent_name,
                                    lang,
                                    dict.onboarding.parentCardTitle
                                  )}{" "}
                                  ({up.child_name})
                                </p>
                              ))}
                            </div>
                          )}
                      </div>
                    )}
                  </div>
                );
              })}
              {orderedMessages.length > visibleLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 10)}
                  className="flex min-h-[50px] w-full items-center justify-center rounded-xl border-2 border-slate-300 bg-white px-4 text-base font-bold text-slate-800 hover:bg-slate-50"
                >
                  {dict.common.showOlder} ({orderedMessages.length - visibleLimit})
                </button>
              )}
              </>
            )}
          </div>
        </div>
      )}

      {modalAttachment && (
        <AttachmentModal
          attachment={modalAttachment}
          lang={lang}
          dict={dict}
          onClose={() => setModalAttachment(null)}
        />
      )}

      {removingEnrollment && (
        <ConfirmModal
          title={dict.teacher.confirmRemoveStudentTitle}
          body={`${removingEnrollment.child_name} (${formatPersonName(
            removingEnrollment.parent_salutation,
            removingEnrollment.parent_name,
            lang,
            removingEnrollment.parent_phone || dict.onboarding.parentCardTitle
          )}) — ${dict.teacher.confirmRemoveStudentBody}`}
          dict={dict}
          busy={removingBusy}
          onCancel={() => setRemovingEnrollment(null)}
          onConfirm={handleConfirmRemoveStudent}
        />
      )}
    </AppShell>
  );
}
