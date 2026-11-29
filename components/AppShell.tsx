"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  LogOut,
  MessageSquareHeart,
  Settings,
  Volume2,
  WifiOff,
  X,
} from "lucide-react";
import type { LocaleDict } from "@/lib/i18n";
import type { Lang } from "@/lib/types";

interface AppShellProps {
  lang: Lang;
  dict: LocaleDict;
  onChangeLang?: (lang: Lang) => void;
  onSpeakScreen: () => void;
  speakLoading?: boolean;
  aiKeyConfigured: boolean;
  bannerDismissed: boolean;
  onDismissBanner: () => void;
  toast: { text: string; tone?: "info" | "warn" | "error" } | null;
  onDismissToast: () => void;
  onBack?: () => void;
  onOpenSettings?: () => void;
  onLogout?: () => void;
  showLanguageSwitcher?: boolean;
  children: React.ReactNode;
}

export function AppShell({
  lang,
  dict,
  onChangeLang,
  onSpeakScreen,
  speakLoading,
  aiKeyConfigured,
  bannerDismissed,
  onDismissBanner,
  toast,
  onDismissToast,
  onBack,
  onOpenSettings,
  onLogout,
  showLanguageSwitcher = false,
  children,
}: AppShellProps) {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-brand-600 px-3 py-3 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-700/70 text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
                aria-label={dict.common.back}
              >
                <ArrowLeft className="h-6 w-6" />
              </button>
            )}
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <MessageSquareHeart className="h-6 w-6 text-white" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-xl font-bold leading-tight">
                  {dict.appName}
                </h1>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onSpeakScreen}
              disabled={speakLoading}
              className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl bg-white px-3 text-brand-700 font-semibold shadow-sm hover:bg-brand-50 active:scale-95 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
              aria-label={dict.listenScreen}
              title={dict.listenScreen}
            >
              <Volume2 className={`h-6 w-6 ${speakLoading ? "animate-pulse" : ""}`} />
            </button>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl bg-brand-700/80 px-2.5 text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
                aria-label={dict.common.settingsTitle}
                title={dict.common.settingsTitle}
              >
                <Settings className="h-5 w-5" />
              </button>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl bg-brand-700/80 px-2.5 text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
                aria-label={dict.auth.logout}
                title={dict.auth.logout}
              >
                <LogOut className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {showLanguageSwitcher && onChangeLang && (
          <div className="mt-3 grid grid-cols-3 gap-2">
            {(["mr", "hi", "en"] as Lang[]).map((code) => {
              const active = lang === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => onChangeLang(code)}
                  className={`min-h-[48px] rounded-xl px-2 py-2 text-base font-bold transition ${
                    active
                      ? "bg-white text-brand-700 shadow"
                      : "bg-brand-700/60 text-white/95 hover:bg-brand-700"
                  }`}
                >
                  {dict.language[code]}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {!isOnline && (
        <div className="flex items-center gap-2 border-b border-slate-300 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white">
          <WifiOff className="h-5 w-5 shrink-0 text-amber-300" />
          <span>{dict.common.offlineBanner}</span>
        </div>
      )}

      {!aiKeyConfigured && !bannerDismissed && (
        <div className="flex items-start gap-2.5 border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <p className="flex-1 leading-snug font-medium">{dict.banner.keyNotSet}</p>
          <button
            type="button"
            onClick={onDismissBanner}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-amber-800 hover:bg-amber-200/60"
            aria-label={dict.banner.dismiss}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className={`mx-3 mt-3 flex items-start gap-2 rounded-xl border px-4 py-3 text-base font-semibold shadow-sm ${
            toast.tone === "error"
              ? "border-red-300 bg-red-50 text-red-900"
              : toast.tone === "warn"
                ? "border-amber-300 bg-amber-50 text-amber-900"
                : "border-emerald-300 bg-emerald-50 text-emerald-900"
          }`}
        >
          <span className="flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={onDismissToast}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/5"
            aria-label={dict.common.close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      <main className="flex-1 px-4 py-4 pb-10">{children}</main>
    </div>
  );
}
