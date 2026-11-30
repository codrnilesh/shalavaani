"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  GraduationCap,
  Languages,
  LogOut,
  Megaphone,
  MessageCircle,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Reply,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  User,
  UserX,
  Volume2,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AttachmentModal } from "@/components/AttachmentModal";
import { AudioPlayer } from "@/components/AudioPlayer";
import { AudioRecorder } from "@/components/AudioRecorder";
import { ConfirmModal } from "@/components/ConfirmModal";
import { QrScanner } from "@/components/QrScanner";
import { useLocale } from "@/components/useLocale";
import {
  enqueueOfflineMessage,
  getOfflineMessagesForThread,
  type OfflineQueueItem,
} from "@/lib/offlineQueue";
import { formatPersonName, SALUTATION_OPTIONS } from "@/lib/salutation";
import type {
  AttachmentMeta,
  ChildProfile,
  EnrollmentRecord,
  Lang,
  LocalizedTextMap,
  MessageRecord,
  NotificationItem,
  PrepareResponse,
  SalutationCode,
  UserProfile,
} from "@/lib/types";

const QUICK_REPLIES: Array<{
  id: string;
  key:
    | "quickReplyUnderstood"
    | "quickReplyAbsent"
    | "quickReplyMeet"
    | "quickReplyRepeat";
  translations: LocalizedTextMap;
}> = [
  {
    id: "understood",
    key: "quickReplyUnderstood",
    translations: { mr: "समजले", hi: "समझ गया", en: "Understood" },
  },
  {
    id: "absent",
    key: "quickReplyAbsent",
    translations: {
      mr: "माझा मुलगा येणार नाही",
      hi: "मेरा बच्चा नहीं आएगा",
      en: "My child will not come",
    },
  },
  {
    id: "meet",
    key: "quickReplyMeet",
    translations: {
      mr: "मला भेटायचे आहे",
      hi: "मुझे मिलना है",
      en: "I want to meet",
    },
  },
  {
    id: "repeat",
    key: "quickReplyRepeat",
    translations: {
      mr: "पुन्हा सांगा",
      hi: "फिर से बताइए",
      en: "Please say again",
    },
  },
];

function matchesVoiceKeyword(text: string, words: string[]): boolean {
  const norm = ` ${text.toLowerCase().trim()} `;
  return words.some((w) => {
    const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[\\s.,!?।])${escaped}(?:$|[\\s.,!?।])`, "i").test(norm);
  });
}

function isAffirmativeVoice(text: string): boolean {
  return matchesVoiceKeyword(text, [
    "yes",
    "yeah",
    "yep",
    "ok",
    "okay",
    "send",
    "ho",
    "hoy",
    "haa",
    "haan",
    "ha",
    "हो",
    "होय",
    "हाँ",
    "हा",
    "पाठवा",
    "भेजें",
  ]);
}

function isNegativeVoice(text: string): boolean {
  return matchesVoiceKeyword(text, [
    "no",
    "nope",
    "cancel",
    "nahi",
    "naahi",
    "नको",
    "नाही",
    "नहीं",
    "मत",
  ]);
}

interface LookupClassInfo {
  id: string;
  name: string;
  school_name: string | null;
  teacher_salutation: string | null;
  teacher_name: string | null;
}

function ParentWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefilledCode = (searchParams.get("code") || "").toUpperCase();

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
  const [viewMode, setViewMode] = useState<"messages" | "profile">("messages");
  const [enrollments, setEnrollments] = useState<EnrollmentRecord[]>([]);
  const [childrenList, setChildrenList] = useState<ChildProfile[]>([]);
  const [activeEnrollmentId, setActiveEnrollmentId] = useState<string | null>(null);
  const [showJoinForm, setShowJoinForm] = useState(Boolean(prefilledCode));

  // Notifications state
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Profile edit state
  const [profileSalutation, setProfileSalutation] = useState<SalutationCode | "">("mr");
  const [profileName, setProfileName] = useState("");
  const [profileLang, setProfileLang] = useState<Lang>("mr");
  const [savingProfile, setSavingProfile] = useState(false);

  // Child CRUD state
  const [newChildName, setNewChildName] = useState("");
  const [newChildRoll, setNewChildRoll] = useState("");
  const [addingChild, setAddingChild] = useState(false);
  const [editingChildId, setEditingChildId] = useState<string | null>(null);
  const [editChildName, setEditChildName] = useState("");
  const [editChildRoll, setEditChildRoll] = useState("");
  const [confirmAction, setConfirmAction] = useState<
    | { type: "leave"; enrollment: EnrollmentRecord }
    | { type: "delete_child"; child: ChildProfile }
    | null
  >(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Join class state
  const [inviteCode, setInviteCode] = useState(prefilledCode);
  const [lookupInfo, setLookupInfo] = useState<LookupClassInfo | null>(null);
  const [selectedJoinChildId, setSelectedJoinChildId] = useState<string>("new");
  const [childName, setChildName] = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [showScanner, setShowScanner] = useState(false);
  const [joining, setJoining] = useState(false);
  const [editingChildBusy, setEditingChildBusy] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);

  // Thread state
  const [activeTab, setActiveTab] = useState<"notice" | "private">("notice");
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [focusedMsgIdx, setFocusedMsgIdx] = useState<number>(0);
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [audioErrors, setAudioErrors] = useState<Record<string, string>>({});
  const [audioLoadingId, setAudioLoadingId] = useState<string | null>(null);
  const [playingMsgId, setPlayingMsgId] = useState<string | null>(null);
  const [noticePlaySignal, setNoticePlaySignal] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [visibleLimit, setVisibleLimit] = useState(6);
  const [expandedLongMsgs, setExpandedLongMsgs] = useState<Record<string, boolean>>({});
  const [replyingToMessage, setReplyingToMessage] = useState<MessageRecord | null>(null);
  const privateComposerRef = React.useRef<HTMLDivElement | null>(null);
  const threadFetchSeqRef = React.useRef(0);
  const activeThreadIdRef = React.useRef<string | null>(null);
  const [modalAttachment, setModalAttachment] = useState<{
    attachment: AttachmentMeta;
    messageId: string;
  } | null>(null);

  // Parent Reply & Confirmation state
  const [uploadingReply, setUploadingReply] = useState(false);
  const [preparingReply, setPreparingReply] = useState(false);
  const [noiseRetryStep, setNoiseRetryStep] = useState(0);
  const [replyAudioPath, setReplyAudioPath] = useState<string | null>(null);
  const [replyTypedText, setReplyTypedText] = useState("");
  const [confirmPrep, setConfirmPrep] = useState<PrepareResponse | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [listeningVoiceConfirm, setListeningVoiceConfirm] = useState(false);
  const [queuedItems, setQueuedItems] = useState<OfflineQueueItem[]>([]);

  const loadNotifications = useCallback(async () => {
    const res = await fetch("/api/notifications").catch(() => null);
    if (!res || !res.ok) return;
    const data = await res.json();
    setNotifications(data.notifications || []);
    setUnreadCount(data.unread_count || 0);
  }, []);

  const loadData = useCallback(async () => {
    const [clsRes, childRes] = await Promise.all([
      fetch("/api/classes"),
      fetch("/api/children"),
    ]);

    let list: EnrollmentRecord[] = [];
    if (clsRes.ok) {
      const data = await clsRes.json();
      list = data.enrollments || [];
      setEnrollments(list);
      setActiveEnrollmentId((prev) => {
        if (prev && list.some((e) => e.id === prev)) return prev;
        return list[0]?.id || null;
      });
      if (list.length === 0) {
        setShowJoinForm(true);
      }
    }

    if (childRes.ok) {
      const cData = await childRes.json();
      const cList: ChildProfile[] = cData.children || [];
      setChildrenList(cList);
      setSelectedJoinChildId((prev) => {
        if (prev !== "new" && cList.some((c) => c.id === prev)) return prev;
        return cList[0]?.id || "new";
      });
    }

    await loadNotifications();
    return list;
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
        if (me.role !== "parent") {
          router.replace("/teacher");
          return;
        }
        setUser(me);
        setProfileSalutation((me.salutation as SalutationCode) || "mr");
        setProfileName(me.name || "");
        setProfileLang(me.preferred_language);
        setLang(me.preferred_language, false);
        await loadData();
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/");
      });
    return () => {
      active = false;
    };
  }, [loadData, router, setLang]);

  // Lookup class & teacher info when 6-char invite code is entered/scanned
  useEffect(() => {
    const clean = inviteCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (clean.length < 6) {
      setLookupInfo(null);
      return;
    }
    let active = true;
    fetch(`/api/classes/lookup?code=${encodeURIComponent(clean)}`)
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setLookupInfo(null);
          return;
        }
        const data = await res.json();
        setLookupInfo(data.class_info || null);
      })
      .catch(() => {
        if (active) setLookupInfo(null);
      });
    return () => {
      active = false;
    };
  }, [inviteCode]);

  const activeEnrollment = useMemo(
    () => enrollments.find((e) => e.id === activeEnrollmentId) || null,
    [enrollments, activeEnrollmentId]
  );

  const activeThreadId = useMemo(() => {
    if (!activeEnrollment || activeEnrollment.status !== "approved") return null;
    return activeTab === "notice"
      ? activeEnrollment.notice_thread_id || null
      : activeEnrollment.private_thread_id || null;
  }, [activeEnrollment, activeTab]);
  activeThreadIdRef.current = activeThreadId;

  // Audio ONLY loads & plays when Parent explicitly clicks Listen (never auto-plays on switch!)
  const fetchMessageAudio = useCallback(
    async (messageId: string, targetLang = lang, forceRetry = false) => {
      const requestThreadId = activeThreadIdRef.current;
      const cacheKey = `${messageId}:${targetLang}`;
      if (!forceRetry && audioUrls[cacheKey]) {
        setPlayingMsgId(messageId);
        setNoticePlaySignal((n) => n + 1);
        return;
      }
      setAudioLoadingId(messageId);
      setAudioErrors((prev) => {
        const next = { ...prev };
        delete next[cacheKey];
        return next;
      });

      try {
        const res = await fetch(
          `/api/messages/${messageId}/audio?lang=${encodeURIComponent(targetLang)}`
        );
        const data = await res.json();
        if (activeThreadIdRef.current !== requestThreadId) {
          return;
        }
        if (!res.ok) {
          let errMsg = data?.error || dict.common.errorGeneric;
          if (data?.code === "KEY_NOT_SET") {
            errMsg = dict.banner.keyNotSetShort;
            showToast(errMsg, "warn");
          } else if (data?.code === "TTS_QUOTA_EXCEEDED" || res.status === 429) {
            errMsg = dict.common.ttsQuotaExceeded;
            showToast(errMsg, "warn");
          } else {
            showToast(errMsg, "error");
          }
          setAudioErrors((prev) => ({ ...prev, [cacheKey]: errMsg }));
          return;
        }
        setAudioUrls((prev) => ({ ...prev, [cacheKey]: data.audio_url }));
        setPlayingMsgId(messageId);
        setNoticePlaySignal((n) => n + 1);
      } catch {
        if (activeThreadIdRef.current === requestThreadId) {
          setAudioErrors((prev) => ({ ...prev, [cacheKey]: dict.common.errorGeneric }));
          showToast(dict.common.errorGeneric, "error");
        }
      } finally {
        setAudioLoadingId((prev) => (prev === messageId ? null : prev));
      }
    },
    [
      audioUrls,
      dict.banner.keyNotSetShort,
      dict.common.errorGeneric,
      dict.common.ttsQuotaExceeded,
      lang,
      showToast,
    ]
  );

  const loadThreadMessages = useCallback(
    async (threadId: string) => {
      const seq = ++threadFetchSeqRef.current;
      setMessages([]);
      setLoadingMessages(true);
      try {
        const queued = await getOfflineMessagesForThread(threadId).catch(() => []);
        if (seq !== threadFetchSeqRef.current) return;
        setQueuedItems(queued);
        const res = await fetch(`/api/threads/${threadId}/messages`);
        if (seq !== threadFetchSeqRef.current) return;
        if (!res.ok) {
          if (res.status === 403 || res.status === 404) {
            showToast(dict.common.errorGeneric, "warn");
            await loadData();
          }
          return;
        }
        const data = await res.json();
        if (seq !== threadFetchSeqRef.current) return;
        const list: MessageRecord[] = data.messages || [];
        setMessages(list);
        setFocusedMsgIdx(0);
      } finally {
        if (seq === threadFetchSeqRef.current) {
          setLoadingMessages(false);
        }
      }
    },
    [dict.common.errorGeneric, loadData, showToast]
  );

  useEffect(() => {
    const onSynced = () => {
      if (activeThreadId) {
        loadThreadMessages(activeThreadId);
      }
    };
    window.addEventListener("shalavaani:offline-synced", onSynced);
    return () => window.removeEventListener("shalavaani:offline-synced", onSynced);
  }, [activeThreadId, loadThreadMessages]);

  useEffect(() => {
    setConfirmPrep(null);
    setNoiseRetryStep(0);
    setPlayingMsgId(null);
    setNoticePlaySignal(0);
    setReplyingToMessage(null);
    setSearchQuery("");
    setVisibleLimit(6);
    if (viewMode === "messages" && activeThreadId && !showJoinForm) {
      loadThreadMessages(activeThreadId);
    } else {
      setMessages([]);
    }
  }, [activeThreadId, loadThreadMessages, showJoinForm, viewMode]);

  const orderedMessages = useMemo(() => {
    const base = sortOrder === "newest" ? messages : [...messages].reverse();
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter((m) => {
      const text = (m.translated_text?.[lang] || m.original_text || "").toLowerCase();
      const kps = (m.key_points?.[lang] || []).join(" ").toLowerCase();
      return text.includes(q) || kps.includes(q);
    });
  }, [lang, messages, searchQuery, sortOrder]);

  const focusedMessage = orderedMessages[focusedMsgIdx] || null;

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
    const freshList = await loadData().catch(() => enrollments);
    setViewMode("messages");
    setShowJoinForm(false);
    if (item.thread_id) {
      const matched = freshList.find(
        (e) =>
          e.notice_thread_id === item.thread_id || e.private_thread_id === item.thread_id
      );
      if (matched) {
        const nextTab = matched.private_thread_id === item.thread_id ? "private" : "notice";
        const sameTarget =
          activeEnrollmentId === matched.id && activeTab === nextTab && activeThreadId === item.thread_id;
        setActiveEnrollmentId(matched.id);
        setActiveTab(nextTab);
        if (sameTarget) {
          await loadThreadMessages(item.thread_id);
        }
      }
    } else if (item.class_id) {
      const matched = freshList.find((e) => e.class_id === item.class_id);
      if (matched) setActiveEnrollmentId(matched.id);
    }
  };

  const handleMarkHeard = async (messageId: string) => {
    try {
      const res = await fetch(`/api/messages/${messageId}/receipt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "heard" }),
      });
      if (res.ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  my_receipt_status:
                    m.my_receipt_status === "replied" ? "replied" : "heard",
                }
              : m
          )
        );
      }
    } catch {
      // Non-blocking receipt error
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileSalutation) {
      showToast(dict.onboarding.errorSalutationRequired, "error");
      return;
    }
    if (!profileName.trim()) {
      showToast(dict.onboarding.errorNameRequired, "error");
      return;
    }
    setSavingProfile(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salutation: profileSalutation,
          name: profileName.trim(),
          preferred_language: profileLang,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || dict.common.errorGeneric, "error");
        return;
      }
      setUser(data.user);
      setLang(profileLang, false);
      setViewMode("messages");
      showToast(dict.common.profileSaved, "info");
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddChild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChildName.trim()) return;
    setAddingChild(true);
    try {
      const res = await fetch("/api/children", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newChildName.trim(),
          roll_number: newChildRoll.trim(),
        }),
      });
      if (res.ok) {
        setNewChildName("");
        setNewChildRoll("");
        await loadData();
      } else {
        const data = await res.json();
        showToast(data.error || dict.common.errorGeneric, "error");
      }
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setAddingChild(false);
    }
  };

  const handleSaveChildEdit = async (childId: string) => {
    if (!editChildName.trim()) return;
    setEditingChildBusy(true);
    try {
      const res = await fetch(`/api/children/${childId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editChildName.trim(),
          roll_number: editChildRoll.trim(),
        }),
      });
      if (res.ok) {
        setEditingChildId(null);
        await loadData();
      } else {
        const data = await res.json();
        showToast(data.error || dict.common.errorGeneric, "error");
      }
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setEditingChildBusy(false);
    }
  };

  const handleConfirmDestructiveAction = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try {
      if (confirmAction.type === "leave") {
        const res = await fetch(`/api/enrollments/${confirmAction.enrollment.id}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          const data = await res.json();
          showToast(data.error || dict.common.errorGeneric, "error");
        }
      } else {
        const res = await fetch(`/api/children/${confirmAction.child.id}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          const data = await res.json();
          if (data?.code === "CHILD_ENROLLED") {
            showToast(dict.parent.cannotDeleteEnrolled, "warn");
          } else {
            showToast(data.error || dict.common.errorGeneric, "error");
          }
        }
      }
      setConfirmAction(null);
      await loadData();
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const useExisting = selectedJoinChildId !== "new";
    if (!inviteCode.trim()) return;
    if (!useExisting && (!childName.trim() || !rollNumber.trim())) return;

    setJoining(true);
    try {
      const payload = useExisting
        ? {
            invite_code: inviteCode.trim().toUpperCase(),
            child_id: selectedJoinChildId,
            roll_number: rollNumber.trim() || undefined,
          }
        : {
            invite_code: inviteCode.trim().toUpperCase(),
            child_name: childName.trim(),
            roll_number: rollNumber.trim(),
          };

      const res = await fetch("/api/classes/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || dict.common.errorGeneric, "error");
        return;
      }
      setInviteCode("");
      setLookupInfo(null);
      setChildName("");
      setRollNumber("");
      setShowJoinForm(false);
      await loadData();
      if (data.enrollment?.id) {
        setActiveEnrollmentId(data.enrollment.id);
      }
      if (prefilledCode) {
        router.replace("/parent");
      }
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setJoining(false);
    }
  };

  const handleVoiceReplyRecorded = async (blob: Blob, mimeType: string) => {
    const capturedThreadId = activeThreadId;
    if (!capturedThreadId) return;
    const capturedReplyId = replyingToMessage?.id ?? null;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const item: OfflineQueueItem = {
        id: crypto.randomUUID(),
        thread_id: capturedThreadId,
        lang,
        kind: "voice_reply",
        display_text: dict.parent.speakBtn,
        audio_blob: blob,
        audio_mime: mimeType,
        reply_to_message_id: capturedReplyId,
        created_at: new Date().toISOString(),
      };
      await enqueueOfflineMessage(item);
      setQueuedItems((prev) => [...prev, item]);
      setReplyingToMessage(null);
      showToast(dict.common.offlineQueued, "warn");
      return;
    }

    setUploadingReply(true);
    try {
      const ext = mimeType.includes("mp4") ? "m4a" : "webm";
      const file = new File([blob], `parent-reply.${ext}`, { type: mimeType });
      const fd = new FormData();
      fd.append("file", file);
      const uploadRes = await fetch("/api/storage/upload", {
        method: "POST",
        body: fd,
      });
      const uploadData = await uploadRes.json();
      if (activeThreadIdRef.current !== capturedThreadId) return;
      if (!uploadRes.ok) {
        showToast(uploadData.error || dict.common.errorGeneric, "error");
        return;
      }

      setReplyAudioPath(uploadData.path);
      setPreparingReply(true);

      const prepRes = await fetch("/api/messages/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          thread_id: capturedThreadId,
          original_audio_path: uploadData.path,
          preferred_language: lang,
          attachment_paths: [],
          is_parent_reply: true,
        }),
      });
      const prepData = await prepRes.json();
      if (activeThreadIdRef.current !== capturedThreadId) return;
      if (!prepRes.ok) {
        setReplyAudioPath(null);
        if (prepData?.code === "KEY_NOT_SET") {
          showToast(dict.banner.keyNotSetShort, "warn");
          setNoiseRetryStep(3);
          return;
        }
        showToast(prepData.error || dict.common.errorGeneric, "error");
        return;
      }

      const prep = prepData as PrepareResponse;
      const wordCount = prep.clean_text.trim().split(/\s+/).filter(Boolean).length;
      if (prep.audio_quality !== "clear" || prep.confidence < 0.7 || wordCount < 1) {
        const nextStep = Math.min(3, noiseRetryStep + 1);
        setNoiseRetryStep(nextStep);
        setReplyAudioPath(null);
        if (nextStep === 1) playUiTts("audio.retryStep1");
        else if (nextStep === 2) playUiTts("audio.retryStep2");
        return;
      }

      setNoiseRetryStep(0);
      setConfirmPrep(prep);
    } catch {
      if (activeThreadIdRef.current === capturedThreadId) {
        showToast(dict.common.errorGeneric, "error");
      }
    } finally {
      setUploadingReply(false);
      setPreparingReply(false);
    }
  };

  const handleSendConfirmedVoiceReply = async () => {
    if (!confirmPrep || !activeThreadId) return;
    setSendingReply(true);
    try {
      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          thread_id: activeThreadId,
          original_text: confirmPrep.clean_text,
          original_language: confirmPrep.detected_language,
          original_audio_path: replyAudioPath,
          translated_text: confirmPrep.translations,
          key_points: confirmPrep.key_points,
          attachments: [],
          spoken_number_confirmation: confirmPrep.spoken_number_confirmation || null,
          is_untranslated_fallback: confirmPrep.is_untranslated_fallback,
          is_parent_confirmation_audio: true,
          reply_to_message_id: replyingToMessage?.id ?? null,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        showToast(errData?.error || dict.common.errorGeneric, "error");
        return;
      }
      setConfirmPrep(null);
      setReplyAudioPath(null);
      setReplyingToMessage(null);
      await loadThreadMessages(activeThreadId);
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setSendingReply(false);
    }
  };

  const handleVoiceConfirmationCommand = async (blob: Blob, mimeType: string) => {
    const capturedThreadId = activeThreadId;
    if (!capturedThreadId || !confirmPrep) return;
    setListeningVoiceConfirm(true);
    try {
      const ext = mimeType.includes("mp4") ? "m4a" : "webm";
      const file = new File([blob], `confirm.${ext}`, { type: mimeType });
      const fd = new FormData();
      fd.append("file", file);
      const uploadRes = await fetch("/api/storage/upload", {
        method: "POST",
        body: fd,
      });
      if (!uploadRes.ok || activeThreadIdRef.current !== capturedThreadId) return;
      const uploadData = await uploadRes.json();

      const prepRes = await fetch("/api/messages/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          thread_id: capturedThreadId,
          original_audio_path: uploadData.path,
          preferred_language: lang,
          attachment_paths: [],
        }),
      });
      if (!prepRes.ok || activeThreadIdRef.current !== capturedThreadId) return;
      const prepData = (await prepRes.json()) as PrepareResponse;
      const combined = `${prepData.raw_transcript} ${prepData.clean_text} ${prepData.translations.en}`;
      if (isAffirmativeVoice(combined)) {
        await handleSendConfirmedVoiceReply();
      } else if (isNegativeVoice(combined)) {
        setConfirmPrep(null);
        setReplyAudioPath(null);
      }
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setListeningVoiceConfirm(false);
    }
  };

  const handleQuickReply = async (qr: (typeof QUICK_REPLIES)[number]) => {
    if (!activeThreadId) return;
    const replyTargetId = replyingToMessage?.id ?? null;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const item: OfflineQueueItem = {
        id: crypto.randomUUID(),
        thread_id: activeThreadId,
        lang,
        kind: "quick_reply",
        display_text: qr.translations[lang],
        translated_text: qr.translations,
        reply_to_message_id: replyTargetId,
        created_at: new Date().toISOString(),
      };
      await enqueueOfflineMessage(item);
      setQueuedItems((prev) => [...prev, item]);
      setReplyingToMessage(null);
      showToast(dict.common.offlineQueued, "warn");
      return;
    }

    setSendingReply(true);
    try {
      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          thread_id: activeThreadId,
          original_text: qr.translations[lang],
          original_language: lang,
          original_audio_path: null,
          translated_text: qr.translations,
          key_points: { mr: [], hi: [], en: [] },
          attachments: [],
          spoken_number_confirmation: null,
          is_untranslated_fallback: false,
          reply_to_message_id: replyTargetId,
        }),
      });
      if (res.ok) {
        setReplyingToMessage(null);
        await loadThreadMessages(activeThreadId);
      } else {
        showToast(dict.common.errorGeneric, "error");
      }
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setSendingReply(false);
    }
  };

  const handleSendTypedFallback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThreadId || !replyTypedText.trim()) return;
    const text = replyTypedText.trim();
    const replyTargetId = replyingToMessage?.id ?? null;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const item: OfflineQueueItem = {
        id: crypto.randomUUID(),
        thread_id: activeThreadId,
        lang,
        kind: "text_message",
        display_text: text,
        reply_to_message_id: replyTargetId,
        created_at: new Date().toISOString(),
      };
      await enqueueOfflineMessage(item);
      setQueuedItems((prev) => [...prev, item]);
      setReplyTypedText("");
      setNoiseRetryStep(0);
      setReplyingToMessage(null);
      showToast(dict.common.offlineQueued, "warn");
      return;
    }

    setSendingReply(true);
    try {
      let translated: LocalizedTextMap = { mr: text, hi: text, en: text };
      let isFallback = true;

      if (aiKeyConfigured) {
        const prepRes = await fetch("/api/messages/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            thread_id: activeThreadId,
            typed_text: text,
            preferred_language: lang,
            attachment_paths: [],
          }),
        }).catch(() => null);
        if (prepRes && prepRes.ok) {
          const prepData = (await prepRes.json()) as PrepareResponse;
          translated = prepData.translations;
          isFallback = prepData.is_untranslated_fallback;
        }
      }

      const sendRes = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          thread_id: activeThreadId,
          original_text: text,
          original_language: lang,
          original_audio_path: null,
          translated_text: translated,
          key_points: { mr: [], hi: [], en: [] },
          attachments: [],
          is_untranslated_fallback: isFallback,
          reply_to_message_id: replyTargetId,
        }),
      });
      if (sendRes.ok) {
        setReplyTypedText("");
        setNoiseRetryStep(0);
        setReplyingToMessage(null);
        await loadThreadMessages(activeThreadId);
      } else {
        const errData = await sendRes.json().catch(() => null);
        showToast(errData?.error || dict.common.errorGeneric, "error");
      }
    } catch {
      showToast(dict.common.errorGeneric, "error");
    } finally {
      setSendingReply(false);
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

  const focusedAudioKey = focusedMessage ? `${focusedMessage.id}:${lang}` : "";
  const focusedAudioUrl = focusedAudioKey ? audioUrls[focusedAudioKey] || null : null;
  const activeTeacherDisplay = activeEnrollment
    ? formatPersonName(
        activeEnrollment.teacher_salutation,
        activeEnrollment.teacher_name,
        lang
      )
    : "";

  return (
    <AppShell
      lang={lang}
      dict={dict}
      onSpeakScreen={() =>
        playUiTts(
          viewMode === "profile"
            ? "common.settingsTitle"
            : showJoinForm
              ? "parent.joinTitle"
              : activeEnrollment?.status === "pending"
                ? "parent.waitingTitle"
                : activeTab === "notice"
                  ? "parent.noticeTab"
                  : "parent.privateTab"
        )
      }
      speakLoading={uiAudioLoading}
      aiKeyConfigured={aiKeyConfigured}
      bannerDismissed={bannerDismissed}
      onDismissBanner={() => setBannerDismissed(true)}
      toast={toast}
      onDismissToast={() => setToast(null)}
      onBack={viewMode === "profile" ? () => setViewMode("messages") : undefined}
      onOpenSettings={() => {
        setProfileSalutation((user?.salutation as SalutationCode) || "mr");
        setProfileName(user?.name || "");
        setProfileLang(lang);
        setViewMode("profile");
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
      <div className="space-y-4">
        {viewMode === "profile" ? (
          /* PARENT PROFILE / SETTINGS SCREEN */
          <div className="space-y-6">
            <form
              onSubmit={handleSaveProfile}
              className="rounded-2xl border-2 border-slate-200 bg-white p-4 space-y-4"
            >
              <h2 className="text-xl font-extrabold text-slate-900">
                {dict.common.settingsTitle}
              </h2>

              <div className="space-y-2">
                <p className="text-base font-bold text-slate-900">
                  {dict.onboarding.salutationLabel}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SALUTATION_OPTIONS.map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => setProfileSalutation(opt.code)}
                      className={`min-h-[50px] rounded-xl border-2 px-2 text-base font-extrabold ${
                        profileSalutation === opt.code
                          ? "border-brand-600 bg-brand-600 text-white shadow"
                          : "border-slate-300 bg-white text-slate-800"
                      }`}
                    >
                      {opt.labels[profileLang]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="parent-settings-name"
                  className="flex items-center gap-2 text-base font-bold text-slate-900"
                >
                  <User className="h-5 w-5 text-brand-600" />
                  <span>{dict.onboarding.nameLabel}</span>
                </label>
                <input
                  id="parent-settings-name"
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="min-h-[56px] w-full rounded-xl border-2 border-slate-300 px-4 text-lg font-semibold focus:border-brand-600 focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <Languages className="h-5 w-5 text-brand-600" />
                  <span>{dict.onboarding.preferredLangLabel}</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(["mr", "hi", "en"] as Lang[]).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setProfileLang(code)}
                      className={`min-h-[52px] rounded-xl border-2 text-base font-extrabold ${
                        profileLang === code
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
                className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-lg font-bold text-white shadow hover:bg-brand-700 disabled:opacity-50"
              >
                <Save className="h-5 w-5" />
                <span>{dict.common.saveProfileBtn}</span>
              </button>
            </form>

            {/* Child Profiles Management */}
            <div className="rounded-2xl border-2 border-slate-200 bg-slate-50 p-4 space-y-4">
              <h3 className="text-xl font-extrabold text-slate-900">
                {dict.parent.myChildrenTitle}
              </h3>

              {childrenList.length === 0 ? (
                <p className="text-base text-slate-600">{dict.parent.noChildrenYet}</p>
              ) : (
                <div className="space-y-3">
                  {childrenList.map((child) => {
                    const childEnrollments = enrollments.filter(
                      (e) =>
                        e.child_id === child.id ||
                        (!e.child_id &&
                          e.child_name === child.name &&
                          e.roll_number === child.roll_number)
                    );
                    const isEnrolled =
                      (child.active_enrollment_count || 0) > 0 ||
                      childEnrollments.length > 0;
                    const isEditing = editingChildId === child.id;

                    return (
                      <div
                        key={child.id}
                        className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3"
                      >
                        {isEditing ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={editChildName}
                              onChange={(e) => setEditChildName(e.target.value)}
                              placeholder={dict.parent.childNameLabel}
                              className="min-h-[52px] w-full rounded-xl border-2 border-slate-300 px-3 text-base font-semibold"
                            />
                            <input
                              type="text"
                              value={editChildRoll}
                              onChange={(e) => setEditChildRoll(e.target.value)}
                              placeholder={dict.parent.rollNumberLabel}
                              className="min-h-[52px] w-full rounded-xl border-2 border-slate-300 px-3 text-base font-semibold"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingChildId(null)}
                                className="min-h-[48px] rounded-xl border border-slate-300 bg-white font-bold text-slate-700"
                              >
                                {dict.common.cancelBtn}
                              </button>
                              <button
                                type="button"
                                disabled={editingChildBusy}
                                onClick={() => handleSaveChildEdit(child.id)}
                                className="min-h-[48px] rounded-xl bg-brand-600 font-bold text-white disabled:opacity-50"
                              >
                                {dict.common.saveProfileBtn}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-lg font-extrabold text-slate-900">
                                {child.name}
                              </p>
                              <p className="text-sm text-slate-600">
                                {dict.parent.rollNumberLabel}: {child.roll_number || "-"}{" "}
                                • {dict.parent.enrolledClassesCount}{" "}
                                <strong>{childEnrollments.length}</strong>
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingChildId(child.id);
                                  setEditChildName(child.name);
                                  setEditChildRoll(child.roll_number || "");
                                }}
                                className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                                aria-label={dict.parent.editChildBtn}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isEnrolled) {
                                    showToast(dict.parent.cannotDeleteEnrolled, "warn");
                                    return;
                                  }
                                  setConfirmAction({ type: "delete_child", child });
                                }}
                                className={`flex h-11 w-11 items-center justify-center rounded-xl border ${
                                  isEnrolled
                                    ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                                    : "border-red-300 bg-red-50 text-red-700 hover:bg-red-100"
                                }`}
                                aria-label={dict.parent.deleteChildBtn}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        )}

                        {childEnrollments.length > 0 && (
                          <div className="space-y-2 border-t border-slate-100 pt-2">
                            {childEnrollments.map((enr) => {
                              const tName = formatPersonName(
                                enr.teacher_salutation,
                                enr.teacher_name,
                                lang
                              );
                              return (
                                <div
                                  key={enr.id}
                                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-base font-bold text-slate-800">
                                      {enr.class_name}
                                    </p>
                                    {tName && (
                                      <p className="truncate text-xs text-slate-600">
                                        {dict.parent.teacherLabel} {tName}
                                      </p>
                                    )}
                                    <p className="text-xs font-semibold text-slate-600">
                                      {enr.status === "approved"
                                        ? dict.parent.statusApproved
                                        : dict.parent.statusPending}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmAction({ type: "leave", enrollment: enr })
                                    }
                                    className="flex min-h-[44px] items-center gap-1 rounded-xl border border-red-300 bg-white px-3 text-sm font-bold text-red-700 hover:bg-red-50"
                                  >
                                    <LogOut className="h-4 w-4" />
                                    <span>{dict.parent.leaveClassBtn}</span>
                                  </button>
                                </div>
                              );
                            })}
                            <p className="text-xs font-medium text-amber-800">
                              {dict.parent.cannotDeleteEnrolled}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <form
                onSubmit={handleAddChild}
                className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5"
              >
                <p className="text-base font-extrabold text-slate-900">
                  {dict.parent.addChildTitle}
                </p>
                <input
                  type="text"
                  required
                  value={newChildName}
                  onChange={(e) => setNewChildName(e.target.value)}
                  placeholder={dict.parent.childNamePlaceholder}
                  className="min-h-[52px] w-full rounded-xl border-2 border-slate-300 px-3 text-base font-semibold"
                />
                <input
                  type="text"
                  required
                  value={newChildRoll}
                  onChange={(e) => setNewChildRoll(e.target.value)}
                  placeholder={dict.parent.rollNumberPlaceholder}
                  className="min-h-[52px] w-full rounded-xl border-2 border-slate-300 px-3 text-base font-semibold"
                />
                <button
                  type="submit"
                  disabled={addingChild}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-base font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Plus className="h-5 w-5" />
                  <span>{dict.parent.addChildBtn}</span>
                </button>
              </form>
            </div>
          </div>
        ) : (
          /* MESSAGES VIEW */
          <>
            {enrollments.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {enrollments.map((enr) => {
                  const selected = !showJoinForm && enr.id === activeEnrollmentId;
                  return (
                    <button
                      key={enr.id}
                      type="button"
                      onClick={() => {
                        setShowJoinForm(false);
                        setActiveEnrollmentId(enr.id);
                        setConfirmPrep(null);
                        setPlayingMsgId(null);
                        setNoticePlaySignal(0);
                      }}
                      className={`min-h-[52px] shrink-0 rounded-2xl border-2 px-4 py-1.5 text-left transition ${
                        selected
                          ? "border-brand-600 bg-brand-600 text-white shadow-sm"
                          : "border-slate-300 bg-white text-slate-800"
                      }`}
                    >
                      <p className="text-base font-extrabold leading-tight">
                        {enr.child_name}
                      </p>
                      <p
                        className={`text-xs font-semibold ${
                          selected ? "text-brand-100" : "text-slate-500"
                        }`}
                      >
                        {enr.class_name}
                      </p>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setShowJoinForm((v) => !v)}
                  className="flex min-h-[52px] shrink-0 items-center gap-1 rounded-2xl border-2 border-dashed border-brand-500 bg-brand-50 px-3.5 text-base font-bold text-brand-700"
                >
                  <Plus className="h-5 w-5" />
                  <span>{dict.parent.addAnotherChild}</span>
                </button>
              </div>
            )}

            {showJoinForm || !activeEnrollment ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-2xl font-extrabold text-slate-900">
                    {dict.parent.joinTitle}
                  </h2>
                  {enrollments.length > 0 && showJoinForm && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowJoinForm(false);
                        setShowScanner(false);
                      }}
                      className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
                    >
                      {dict.common.cancelBtn}
                    </button>
                  )}
                </div>

                {showScanner ? (
                  <QrScanner
                    dict={dict}
                    onScanCode={(code) => {
                      setInviteCode(code);
                      setShowScanner(false);
                    }}
                    onClose={() => setShowScanner(false)}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowScanner(true)}
                    className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 px-6 text-lg font-bold text-white shadow hover:bg-brand-700"
                  >
                    <QrCode className="h-6 w-6" />
                    <span>{dict.parent.scanQrBtn}</span>
                  </button>
                )}

                <form onSubmit={handleJoinSubmit} className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-base font-bold text-slate-800">
                      {dict.parent.orEnterCode}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={inviteCode}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        const m = /\/join\/([A-Za-z0-9]{4,12})/i.exec(raw);
                        setInviteCode(
                          (m ? m[1] : raw).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10)
                        );
                      }}
                      placeholder={dict.parent.codePlaceholder}
                      className="min-h-[58px] w-full rounded-2xl border-2 border-slate-300 px-4 text-center text-2xl font-extrabold uppercase tracking-[0.2em] focus:border-brand-600 focus:outline-none"
                    />
                  </div>

                  {/* Class & Teacher Preview when valid code entered */}
                  {lookupInfo && (
                    <div className="rounded-2xl border-2 border-brand-200 bg-brand-50 p-3.5 space-y-1">
                      <p className="text-lg font-extrabold text-brand-900">
                        {lookupInfo.name}
                      </p>
                      {lookupInfo.school_name && (
                        <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
                          <Building2 className="h-4 w-4 text-brand-600" />
                          <span>{lookupInfo.school_name}</span>
                        </p>
                      )}
                      {lookupInfo.teacher_name && (
                        <p className="flex items-center gap-1.5 text-base font-bold text-slate-900">
                          <GraduationCap className="h-4 w-4 text-brand-600" />
                          <span>
                            {dict.parent.teacherLabel}{" "}
                            {formatPersonName(
                              lookupInfo.teacher_salutation,
                              lookupInfo.teacher_name,
                              lang
                            )}
                          </span>
                        </p>
                      )}
                    </div>
                  )}

                  {childrenList.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-base font-bold text-slate-800">
                        {dict.parent.selectChildLabel}
                      </label>
                      <select
                        value={selectedJoinChildId}
                        onChange={(e) => setSelectedJoinChildId(e.target.value)}
                        className="min-h-[56px] w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-lg font-semibold"
                      >
                        {childrenList.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.roll_number ? `(#${c.roll_number})` : ""}
                          </option>
                        ))}
                        <option value="new">{dict.parent.orNewChild}</option>
                      </select>
                    </div>
                  )}

                  {selectedJoinChildId === "new" && (
                    <>
                      <div className="space-y-1">
                        <label className="text-base font-bold text-slate-800">
                          {dict.parent.childNameLabel}
                        </label>
                        <input
                          type="text"
                          required
                          value={childName}
                          onChange={(e) => setChildName(e.target.value)}
                          placeholder={dict.parent.childNamePlaceholder}
                          className="min-h-[56px] w-full rounded-2xl border-2 border-slate-300 px-4 text-lg font-medium focus:border-brand-600 focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-base font-bold text-slate-800">
                          {dict.parent.rollNumberLabel}
                        </label>
                        <input
                          type="text"
                          required
                          value={rollNumber}
                          onChange={(e) => setRollNumber(e.target.value)}
                          placeholder={dict.parent.rollNumberPlaceholder}
                          className="min-h-[56px] w-full rounded-2xl border-2 border-slate-300 px-4 text-lg font-medium focus:border-brand-600 focus:outline-none"
                        />
                      </div>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={joining}
                    className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-6 text-xl font-bold text-white shadow hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Send className="h-6 w-6" />
                    <span>{joining ? dict.parent.joining : dict.parent.joinBtn}</span>
                  </button>
                </form>
              </div>
            ) : activeEnrollment.status === "pending" ? (
              <div className="rounded-3xl border-2 border-amber-300 bg-amber-50 p-6 text-center space-y-4">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-amber-200 text-amber-900">
                  <Clock className="h-9 w-9" />
                </div>
                <h2 className="text-2xl font-extrabold text-amber-950">
                  {dict.parent.waitingTitle}
                </h2>
                <p className="text-base text-amber-900 leading-relaxed">
                  {dict.parent.waitingSubtitle}
                </p>
                <div className="rounded-2xl bg-white/80 p-3 text-base font-bold text-slate-800 space-y-1">
                  <p>
                    {activeEnrollment.child_name} • {activeEnrollment.class_name}
                  </p>
                  {activeEnrollment.school_name && (
                    <p className="text-sm font-medium text-slate-600">
                      {activeEnrollment.school_name}
                    </p>
                  )}
                  {activeTeacherDisplay && (
                    <p className="text-sm font-bold text-brand-700">
                      {dict.parent.teacherLabel} {activeTeacherDisplay}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={async () => {
                    setCheckingStatus(true);
                    try {
                      await loadData();
                    } finally {
                      setCheckingStatus(false);
                    }
                  }}
                  className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-amber-600 px-6 text-lg font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  <RefreshCw className={`h-5 w-5 ${checkingStatus ? "animate-spin" : ""}`} />
                  <span>{dict.parent.refreshStatus}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmAction({ type: "leave", enrollment: activeEnrollment })
                  }
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-red-300 bg-white px-6 text-base font-bold text-red-700 hover:bg-red-50"
                >
                  <LogOut className="h-5 w-5" />
                  <span>{dict.parent.leaveClassBtn}</span>
                </button>
              </div>
            ) : (
              /* Approved Parent Workspace */
              <div className="space-y-4">
                {/* Class + Teacher Info Strip */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-base font-extrabold text-slate-900">
                      {activeEnrollment.class_name}
                      {activeEnrollment.school_name
                        ? ` • ${activeEnrollment.school_name}`
                        : ""}
                    </p>
                    {activeTeacherDisplay && (
                      <p className="truncate text-sm font-bold text-brand-700">
                        {dict.parent.teacherLabel} {activeTeacherDisplay}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab("notice")}
                    className={`flex min-h-[58px] items-center justify-center gap-2 rounded-2xl border-2 px-3 text-base font-bold transition ${
                      activeTab === "notice"
                        ? "border-brand-600 bg-brand-600 text-white shadow"
                        : "border-slate-300 bg-white text-slate-800"
                    }`}
                  >
                    <Megaphone className="h-5 w-5 shrink-0" />
                    <span className="truncate">{dict.parent.noticeTab}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("private")}
                    className={`flex min-h-[58px] items-center justify-center gap-2 rounded-2xl border-2 px-3 text-base font-bold transition ${
                      activeTab === "private"
                        ? "border-emerald-600 bg-emerald-600 text-white shadow"
                        : "border-slate-300 bg-white text-slate-800"
                    }`}
                  >
                    <MessageCircle className="h-5 w-5 shrink-0" />
                    <span className="truncate">{dict.parent.privateTab}</span>
                  </button>
                </div>

                {activeTab === "notice" ? (
                  <>
                    {loadingMessages ? (
                      <p className="py-6 text-center text-base text-slate-600">
                        {dict.common.loading}
                      </p>
                    ) : messages.length === 0 ? (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-lg text-slate-600">
                        {dict.parent.noMessages}
                      </div>
                    ) : (
                      <>
                        {messages.length >= 2 && (
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1 min-w-0">
                              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                              <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => {
                                  setSearchQuery(e.target.value);
                                  setFocusedMsgIdx(0);
                                }}
                                placeholder={dict.common.searchMessages}
                                className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-base text-slate-900 focus:border-brand-600 focus:outline-none"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSortOrder((prev) =>
                                  prev === "newest" ? "oldest" : "newest"
                                );
                                setFocusedMsgIdx(0);
                              }}
                              className="min-h-[46px] shrink-0 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
                            >
                              {sortOrder === "newest"
                                ? dict.common.newestFirst
                                : dict.common.oldestFirst}
                            </button>
                          </div>
                        )}

                        {focusedMessage ? (
                          <div className="rounded-2xl border-2 border-brand-200 bg-white p-4 shadow-sm space-y-4">
                            <div className="flex items-center justify-between gap-2 text-sm text-slate-600">
                              <span className="font-bold text-slate-800">
                                {formatPersonName(
                                  focusedMessage.sender_salutation,
                                  focusedMessage.sender_name,
                                  lang,
                                  dict.onboarding.teacherCardTitle
                                )}{" "}
                                ({focusedMsgIdx + 1}/{orderedMessages.length})
                              </span>
                              {focusedMessage.my_receipt_status === "heard" ||
                              focusedMessage.my_receipt_status === "replied" ? (
                                <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-800">
                                  {dict.parent.heardBadge}
                                </span>
                              ) : (
                                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900">
                                  {dict.parent.newNoticeBadge}
                                </span>
                              )}
                            </div>

                            <AudioPlayer
                              src={focusedAudioUrl}
                              dict={dict}
                              autoPlay={playingMsgId === focusedMessage.id}
                              playSignal={noticePlaySignal}
                              loading={audioLoadingId === focusedMessage.id}
                              errorText={audioErrors[focusedAudioKey] || null}
                              onRequestLoad={() =>
                                fetchMessageAudio(focusedMessage.id, lang, true)
                              }
                              onRetry={() =>
                                fetchMessageAudio(focusedMessage.id, lang, true)
                              }
                              onReached80={() => handleMarkHeard(focusedMessage.id)}
                              hasPrev={focusedMsgIdx > 0}
                              hasNext={focusedMsgIdx < orderedMessages.length - 1}
                              onPrev={() => {
                                setPlayingMsgId(null);
                                setNoticePlaySignal(0);
                                setFocusedMsgIdx((i) => Math.max(0, i - 1));
                              }}
                              onNext={() => {
                                setPlayingMsgId(null);
                                setNoticePlaySignal(0);
                                setFocusedMsgIdx((i) =>
                                  Math.min(orderedMessages.length - 1, i + 1)
                                );
                              }}
                            />

                            {(() => {
                              const fullText =
                                focusedMessage.translated_text?.[lang] ||
                                focusedMessage.original_text;
                              const isLong = fullText.length > 220;
                              const isExp = Boolean(expandedLongMsgs[focusedMessage.id]);
                              return (
                                <div className="space-y-1">
                                  <p className="text-xl font-semibold text-slate-900 leading-relaxed">
                                    {isLong && !isExp
                                      ? `${fullText.slice(0, 220)}...`
                                      : fullText}
                                  </p>
                                  {isLong && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedLongMsgs((prev) => ({
                                          ...prev,
                                          [focusedMessage.id]: !isExp,
                                        }))
                                      }
                                      className="text-sm font-bold text-brand-700 underline"
                                    >
                                      {isExp ? dict.common.readLess : dict.common.readMore}
                                    </button>
                                  )}
                                </div>
                              );
                            })()}

                            {focusedMessage.key_points?.[lang]?.length > 0 && (
                              <div className="space-y-2">
                                <p className="text-base font-extrabold text-slate-800">
                                  {dict.parent.keyPointsTitle}
                                </p>
                                <div className="space-y-2">
                                  {focusedMessage.key_points[lang].map((kp, idx) => (
                                    <div
                                      key={idx}
                                      className="flex items-center gap-3 rounded-2xl border-2 border-brand-200 bg-brand-50 p-3.5"
                                    >
                                      <CheckCircle2 className="h-7 w-7 shrink-0 text-brand-600" />
                                      <span className="text-lg font-bold text-slate-900">
                                        {kp}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {focusedMessage.attachments?.length > 0 && (
                              <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                                <div className="flex items-center gap-2 text-sm font-semibold text-amber-800">
                                  <AlertCircle className="h-4 w-4 shrink-0" />
                                  <span>{dict.parent.aiSummaryNote}</span>
                                </div>
                                <div className="space-y-2">
                                  {focusedMessage.attachments.map((att, idx) => (
                                    <div
                                      key={idx}
                                      className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
                                    >
                                      {att.ai_summary?.[lang] && (
                                        <p className="text-base text-slate-800">
                                          {att.ai_summary[lang]}
                                        </p>
                                      )}
                                      <div className="flex flex-wrap gap-2">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setModalAttachment({
                                              attachment: att,
                                              messageId: focusedMessage.id,
                                            })
                                          }
                                          className="flex min-h-[52px] items-center gap-2 rounded-xl bg-brand-600 px-4 text-base font-bold text-white"
                                        >
                                          <FileText className="h-5 w-5" />
                                          <span>{dict.parent.viewOriginal}</span>
                                        </button>
                                        <button
                                          type="button"
                                          disabled={audioLoadingId === focusedMessage.id}
                                          onClick={() =>
                                            fetchMessageAudio(focusedMessage.id, lang, true)
                                          }
                                          className="flex min-h-[52px] items-center gap-2 rounded-xl border-2 border-brand-600 bg-white px-4 text-base font-bold text-brand-700 disabled:opacity-50"
                                        >
                                          <Volume2 className="h-5 w-5" />
                                          <span>{dict.parent.listenSummary}</span>
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center text-base text-slate-600">
                            {dict.parent.noMessages}
                          </div>
                        )}

                        {orderedMessages.length > 1 && (
                          <div className="space-y-2">
                            {orderedMessages.slice(0, visibleLimit).map((m, idx) => {
                              const active = idx === focusedMsgIdx;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => {
                                    setPlayingMsgId(null);
                                    setNoticePlaySignal(0);
                                    setFocusedMsgIdx(idx);
                                  }}
                                  className={`flex min-h-[56px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left ${
                                    active
                                      ? "border-brand-600 bg-brand-50"
                                      : "border-slate-200 bg-white"
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-base font-semibold text-slate-900">
                                      {m.translated_text?.[lang] || m.original_text}
                                    </p>
                                    <p className="text-xs text-slate-500">
                                      {new Date(m.created_at).toLocaleString([], {
                                        dateStyle: "short",
                                        timeStyle: "short",
                                      })}
                                    </p>
                                  </div>
                                  {(m.my_receipt_status === "heard" ||
                                    m.my_receipt_status === "replied") && (
                                    <Check className="h-5 w-5 shrink-0 text-emerald-600" />
                                  )}
                                </button>
                              );
                            })}
                            {orderedMessages.length > visibleLimit && (
                              <button
                                type="button"
                                onClick={() => setVisibleLimit((v) => v + 10)}
                                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 text-sm font-bold text-slate-700 hover:bg-slate-100"
                              >
                                {dict.common.showOlder} (
                                {orderedMessages.length - visibleLimit})
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  /* Talk to Teacher: Top Speak/Ask/Reply Composer + Newest-First Timeline */
                  <div className="space-y-4">
                    {activeThreadId && (
                      <div
                        ref={privateComposerRef}
                        className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/40 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-base font-extrabold text-slate-900">
                            {dict.parent.askOrSpeakLabel}
                          </p>
                        </div>

                        {replyingToMessage && (
                          <div className="flex items-start justify-between gap-2 rounded-2xl border border-brand-300 bg-white px-3 py-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-extrabold uppercase text-brand-700">
                                {dict.parent.replyingToLabel}
                              </p>
                              <p className="truncate text-sm font-semibold text-slate-800">
                                {replyingToMessage.translated_text?.[lang] ||
                                  replyingToMessage.original_text}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setReplyingToMessage(null)}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                              aria-label={dict.common.close}
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        )}

                        {confirmPrep ? (
                          <div className="space-y-4">
                            <h3 className="text-xl font-extrabold text-slate-900">
                              {dict.parent.confirmTitle}
                            </h3>

                            <div className="rounded-2xl border-2 border-brand-200 bg-white p-4 space-y-2">
                              <p className="text-sm font-bold text-slate-500">
                                {dict.parent.confirmPromptPrefix}
                              </p>
                              <p className="text-xl font-extrabold text-slate-900">
                                {confirmPrep.translations[lang] || confirmPrep.clean_text}
                              </p>
                              <p className="text-base font-bold text-brand-700">
                                {dict.parent.confirmPromptSuffix}
                              </p>
                            </div>

                            {confirmPrep.preview_audio_url && (
                              <AudioPlayer
                                src={confirmPrep.preview_audio_url}
                                dict={dict}
                                autoPlay
                              />
                            )}

                            <div className="grid grid-cols-2 gap-3">
                              <button
                                type="button"
                                disabled={sendingReply}
                                onClick={handleSendConfirmedVoiceReply}
                                className="flex min-h-[64px] items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 text-lg font-extrabold text-white shadow hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <Check className="h-6 w-6" />
                                <span>{dict.parent.confirmYes}</span>
                              </button>
                              <button
                                type="button"
                                disabled={sendingReply}
                                onClick={() => {
                                  setConfirmPrep(null);
                                  setReplyAudioPath(null);
                                }}
                                className="flex min-h-[64px] items-center justify-center gap-2 rounded-2xl bg-red-600 px-4 text-lg font-extrabold text-white shadow hover:bg-red-700 disabled:opacity-50"
                              >
                                <X className="h-6 w-6" />
                                <span>{dict.parent.confirmNo}</span>
                              </button>
                            </div>

                            <div className="space-y-1.5">
                              <p className="text-center text-sm font-semibold text-slate-700">
                                {dict.parent.confirmVoiceHint}
                              </p>
                              <AudioRecorder
                                dict={dict}
                                variant="teacher"
                                buttonLabel={dict.parent.speakBtn}
                                disabled={listeningVoiceConfirm || sendingReply}
                                onRecorded={handleVoiceConfirmationCommand}
                              />
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="space-y-1">
                              <AudioRecorder
                                dict={dict}
                                variant="parent"
                                buttonLabel={
                                  preparingReply || uploadingReply
                                    ? dict.teacher.preparing
                                    : dict.parent.speakBtn
                                }
                                disabled={preparingReply || uploadingReply || sendingReply}
                                retryStep={noiseRetryStep}
                                onRecorded={handleVoiceReplyRecorded}
                              />
                              <p className="text-center text-xs font-semibold text-slate-600">
                                {dict.parent.holdOrTapHint}
                              </p>
                            </div>

                            {noiseRetryStep >= 3 && (
                              <form
                                onSubmit={handleSendTypedFallback}
                                className="space-y-2"
                              >
                                <p className="text-base font-bold text-amber-900">
                                  {dict.audio.retryStep3}
                                </p>
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    value={replyTypedText}
                                    onChange={(e) => setReplyTypedText(e.target.value)}
                                    placeholder={dict.teacher.composeTypePlaceholder}
                                    className="min-h-[56px] min-w-0 flex-1 rounded-xl border-2 border-amber-400 bg-white px-3 text-lg"
                                  />
                                  <button
                                    type="submit"
                                    disabled={sendingReply || !replyTypedText.trim()}
                                    className="flex min-h-[56px] items-center justify-center rounded-xl bg-emerald-600 px-4 font-bold text-white disabled:opacity-50"
                                  >
                                    <Send className="h-5 w-5" />
                                  </button>
                                </div>
                              </form>
                            )}

                            <div className="space-y-1.5">
                              <p className="text-sm font-extrabold text-slate-700">
                                {dict.parent.quickRepliesTitle}
                              </p>
                              <div className="grid grid-cols-2 gap-2">
                                {QUICK_REPLIES.map((qr) => {
                                  const Icon =
                                    qr.id === "understood"
                                      ? CheckCircle2
                                      : qr.id === "absent"
                                        ? UserX
                                        : qr.id === "meet"
                                          ? CalendarClock
                                          : RotateCcw;
                                  return (
                                    <button
                                      key={qr.id}
                                      type="button"
                                      disabled={sendingReply}
                                      onClick={() => handleQuickReply(qr)}
                                      className="flex min-h-[52px] w-full items-center gap-2 rounded-2xl border border-slate-300 bg-white px-2.5 py-2 text-left text-sm font-bold text-slate-900 shadow-sm hover:border-emerald-500 hover:bg-emerald-50 active:scale-95 disabled:opacity-50"
                                    >
                                      <Icon className="h-5 w-5 shrink-0 text-emerald-600" />
                                      <span className="leading-tight">
                                        {dict.parent[qr.key]}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {queuedItems.length > 0 && (
                      <div className="space-y-2">
                        {queuedItems.map((qi) => (
                          <div
                            key={qi.id}
                            className="flex items-center gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5 text-amber-950"
                          >
                            <Clock className="h-6 w-6 shrink-0 text-amber-700" />
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-base truncate">
                                {qi.display_text}
                              </p>
                              <p className="text-sm text-amber-800">
                                {dict.common.offlineQueued}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {messages.length >= 2 && (
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder={dict.common.searchMessages}
                            className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-base text-slate-900 focus:border-brand-600 focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setSortOrder((prev) =>
                              prev === "newest" ? "oldest" : "newest"
                            )
                          }
                          className="min-h-[46px] shrink-0 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
                        >
                          {sortOrder === "newest"
                            ? dict.common.newestFirst
                            : dict.common.oldestFirst}
                        </button>
                      </div>
                    )}

                    {loadingMessages ? (
                      <p className="py-4 text-center text-base text-slate-600">
                        {dict.common.loading}
                      </p>
                    ) : orderedMessages.length === 0 ? (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center text-base text-slate-600">
                        {dict.parent.noMessages}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {orderedMessages.slice(0, visibleLimit).map((msg) => {
                          const isMine = msg.sender_id === user?.id;
                          const audioKey = `${msg.id}:${lang}`;
                          const msgAudioUrl = audioUrls[audioKey] || null;
                          const msgAudioError = audioErrors[audioKey] || null;
                          const kpList = msg.key_points?.[lang] || [];
                          const senderLabel = isMine
                            ? formatPersonName(
                                user?.salutation,
                                user?.name,
                                lang,
                                dict.onboarding.parentCardTitle
                              )
                            : formatPersonName(
                                msg.sender_salutation,
                                msg.sender_name,
                                lang,
                                dict.onboarding.teacherCardTitle
                              );
                          const fullText =
                            msg.translated_text?.[lang] || msg.original_text;
                          const isLong = fullText.length > 220;
                          const isExp = Boolean(expandedLongMsgs[msg.id]);
                          const quotedText =
                            msg.reply_to_translated_text?.[lang] ||
                            msg.reply_to_original_text ||
                            null;

                          return (
                            <div
                              key={msg.id}
                              className={`rounded-2xl border p-3.5 space-y-2.5 ${
                                isMine
                                  ? "ml-6 border-emerald-300 bg-emerald-50"
                                  : "mr-4 border-brand-200 bg-white shadow-sm"
                              }`}
                            >
                              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                                <span>{senderLabel}</span>
                                <span>
                                  {new Date(msg.created_at).toLocaleString([], {
                                    dateStyle: "short",
                                    timeStyle: "short",
                                  })}
                                </span>
                              </div>

                              {quotedText && (
                                <div className="rounded-lg border-l-4 border-brand-400 bg-slate-100/90 px-2.5 py-1.5 text-sm text-slate-700">
                                  <span className="font-bold text-brand-700">
                                    {dict.parent.replyingToLabel}{" "}
                                  </span>
                                  <span className="line-clamp-2">{quotedText}</span>
                                </div>
                              )}

                              <div>
                                <p className="text-lg font-semibold text-slate-900 leading-snug">
                                  {isLong && !isExp
                                    ? `${fullText.slice(0, 220)}...`
                                    : fullText}
                                </p>
                                {isLong && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedLongMsgs((prev) => ({
                                        ...prev,
                                        [msg.id]: !isExp,
                                      }))
                                    }
                                    className="mt-1 text-sm font-bold text-brand-700 underline"
                                  >
                                    {isExp ? dict.common.readLess : dict.common.readMore}
                                  </button>
                                )}
                              </div>

                              {kpList.length > 0 && (
                                <ul className="space-y-1 rounded-xl bg-brand-50 p-2.5">
                                  {kpList.map((kp, i) => (
                                    <li
                                      key={i}
                                      className="flex items-start gap-2 text-sm font-semibold text-brand-700"
                                    >
                                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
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
                                      onClick={() =>
                                        setModalAttachment({
                                          attachment: att,
                                          messageId: msg.id,
                                        })
                                      }
                                      className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-bold text-slate-800 hover:bg-slate-100"
                                    >
                                      <FileText className="h-4 w-4 text-brand-600" />
                                      <span className="max-w-[170px] truncate">
                                        {att.file_name}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}

                              {!isMine && (
                                <div className="space-y-2">
                                  {msgAudioUrl || msgAudioError ? (
                                    <AudioPlayer
                                      src={msgAudioUrl}
                                      dict={dict}
                                      autoPlay={playingMsgId === msg.id}
                                      loading={audioLoadingId === msg.id}
                                      errorText={msgAudioError}
                                      onRetry={() =>
                                        fetchMessageAudio(msg.id, lang, true)
                                      }
                                      onReached80={() => handleMarkHeard(msg.id)}
                                    />
                                  ) : null}

                                  <div className="flex flex-wrap gap-2">
                                    {!msgAudioUrl && !msgAudioError && (
                                      <button
                                        type="button"
                                        disabled={audioLoadingId === msg.id}
                                        onClick={() =>
                                          fetchMessageAudio(msg.id, lang, true)
                                        }
                                        className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-base font-bold text-white disabled:opacity-50"
                                      >
                                        <Volume2 className="h-5 w-5" />
                                        <span>
                                          {audioLoadingId === msg.id
                                            ? dict.common.loading
                                            : dict.parent.tapToListen}
                                        </span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReplyingToMessage(msg);
                                        setConfirmPrep(null);
                                        privateComposerRef.current?.scrollIntoView({
                                          behavior: "smooth",
                                          block: "nearest",
                                        });
                                      }}
                                      className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border-2 border-emerald-600 bg-emerald-50 px-4 text-base font-bold text-emerald-800 hover:bg-emerald-100"
                                    >
                                      <Reply className="h-5 w-5" />
                                      <span>{dict.parent.replyBtn}</span>
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {orderedMessages.length > visibleLimit && (
                          <button
                            type="button"
                            onClick={() => setVisibleLimit((v) => v + 10)}
                            className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 text-sm font-bold text-slate-700 hover:bg-slate-100"
                          >
                            {dict.common.showOlder} (
                            {orderedMessages.length - visibleLimit})
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {modalAttachment && (
        <AttachmentModal
          attachment={modalAttachment.attachment}
          lang={lang}
          dict={dict}
          onClose={() => setModalAttachment(null)}
          onListenSummary={() => {
            const msgId = modalAttachment.messageId;
            setModalAttachment(null);
            fetchMessageAudio(msgId, lang, true);
          }}
        />
      )}

      {confirmAction && (
        <ConfirmModal
          title={
            confirmAction.type === "leave"
              ? dict.parent.confirmLeaveTitle
              : dict.parent.confirmDeleteChildTitle
          }
          body={
            confirmAction.type === "leave"
              ? `${confirmAction.enrollment.child_name} (${confirmAction.enrollment.class_name}) — ${dict.parent.confirmLeaveBody}`
              : `${confirmAction.child.name} — ${dict.parent.confirmDeleteChildBody}`
          }
          dict={dict}
          busy={confirmBusy}
          onCancel={() => setConfirmAction(null)}
          onConfirm={handleConfirmDestructiveAction}
        />
      )}
    </AppShell>
  );
}

export default function ParentPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center p-6">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-600 border-t-transparent" />
        </div>
      }
    >
      <ParentWorkspaceInner />
    </Suspense>
  );
}
