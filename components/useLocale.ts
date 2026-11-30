"use client";

import { useCallback, useEffect, useState } from "react";
import { getDictionary, normalizeLang, type LocaleDict } from "@/lib/i18n";
import type { Lang } from "@/lib/types";

const LANG_STORAGE_KEY = "shalavaani_lang";
const BANNER_DISMISS_KEY = "shalavaani_banner_dismissed";

export function useLocale(initialLang?: Lang) {
  const [lang, setLangState] = useState<Lang>(initialLang || "mr");
  const [aiKeyConfigured, setAiKeyConfigured] = useState<boolean>(true);
  const [bannerDismissed, setBannerDismissedState] = useState<boolean>(false);
  const [toast, setToast] = useState<{ text: string; tone?: "info" | "warn" | "error" } | null>(null);
  const [uiAudioLoading, setUiAudioLoading] = useState(false);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(BANNER_DISMISS_KEY) === "1") {
        setBannerDismissedState(true);
      }
    } catch {
      // Ignore
    }
  }, []);

  const setBannerDismissed = useCallback((val: boolean) => {
    setBannerDismissedState(val);
    try {
      if (val) {
        window.sessionStorage.setItem(BANNER_DISMISS_KEY, "1");
      } else {
        window.sessionStorage.removeItem(BANNER_DISMISS_KEY);
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    if (initialLang) {
      setLangState(initialLang);
      return;
    }
    try {
      const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (saved) {
        setLangState(normalizeLang(saved));
      }
    } catch {
      // Ignore storage access errors
    }
  }, [initialLang]);

  useEffect(() => {
    let active = true;
    fetch("/api/health")
      .then((r) => r.json())
      .then((data) => {
        if (active && typeof data.ai_key_configured === "boolean") {
          setAiKeyConfigured(data.ai_key_configured);
        }
      })
      .catch(() => {
        // Non-blocking
      });
    return () => {
      active = false;
    };
  }, []);

  const setLang = useCallback((nextLang: Lang, persistToServer = false) => {
    setLangState(nextLang);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    } catch {
      // Ignore
    }
    if (persistToServer) {
      fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferred_language: nextLang }),
      }).catch(() => {});
    }
  }, []);

  const showToast = useCallback(
    (text: string, tone: "info" | "warn" | "error" = "info") => {
      setToast({ text, tone });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const dict: LocaleDict = getDictionary(lang);

  const playUiTts = useCallback(
    async (localeKey: string) => {
      if (uiAudioLoading) return;
      setUiAudioLoading(true);
      try {
        const res = await fetch(
          `/api/tts/ui?lang=${encodeURIComponent(lang)}&key=${encodeURIComponent(localeKey)}`
        );
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          if (errData?.code === "KEY_NOT_SET") {
            showToast(dict.banner.keyNotSetShort, "warn");
            return;
          }
          if (errData?.code === "TTS_QUOTA_EXCEEDED" || res.status === 429) {
            showToast(dict.common.ttsQuotaExceeded, "warn");
            return;
          }
          showToast(errData?.error || dict.common.errorGeneric, "error");
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play().catch(() => {
          URL.revokeObjectURL(url);
        });
      } catch {
        showToast(dict.common.errorGeneric, "error");
      } finally {
        setUiAudioLoading(false);
      }
    },
    [dict, lang, showToast, uiAudioLoading]
  );

  return {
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
  };
}
