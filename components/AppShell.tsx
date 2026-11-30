"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCheck,
  LogOut,
  MessageSquareHeart,
  Settings,
  Volume2,
  WifiOff,
  X,
} from "lucide-react";
import type { LocaleDict } from "@/lib/i18n";
import type { Lang, NotificationItem } from "@/lib/types";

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
  showNotifications?: boolean;
  notifications?: NotificationItem[];
  unreadCount?: number;
  onRefreshNotifications?: () => void;
  onMarkAllNotificationsRead?: () => void;
  onSelectNotification?: (item: NotificationItem) => void;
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
  showNotifications = false,
  notifications = [],
  unreadCount = 0,
  onRefreshNotifications,
  onMarkAllNotificationsRead,
  onSelectNotification,
  children,
}: AppShellProps) {
  const [isOnline, setIsOnline] = useState(true);
  const [notifOpen, setNotifOpen] = useState(false);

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
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-700/70 text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
                aria-label={dict.common.back}
              >
                <ArrowLeft className="h-6 w-6" />
              </button>
            )}
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={`h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 ${
                  onBack ? "hidden sm:flex" : "flex"
                }`}
              >
                <MessageSquareHeart className="h-6 w-6 text-white" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-lg sm:text-xl font-bold leading-tight">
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
              className="flex h-11 min-w-[44px] items-center justify-center rounded-xl bg-white px-2.5 text-brand-700 font-semibold shadow-sm hover:bg-brand-50 active:scale-95 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
              aria-label={dict.listenScreen}
              title={dict.listenScreen}
            >
              <Volume2 className={`h-5 w-5 ${speakLoading ? "animate-pulse" : ""}`} />
            </button>

            {showNotifications && (
              <button
                type="button"
                onClick={() => {
                  onRefreshNotifications?.();
                  setNotifOpen(true);
                }}
                className="relative flex h-11 min-w-[44px] items-center justify-center rounded-xl bg-brand-700/80 px-2.5 text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
                aria-label={dict.common.notificationsTitle}
                title={dict.common.notificationsTitle}
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-400 px-1 text-xs font-extrabold text-slate-950 shadow">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>
            )}

            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="flex h-11 min-w-[44px] items-center justify-center rounded-xl bg-brand-700/80 px-2.5 text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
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
                className="flex h-11 min-w-[44px] items-center justify-center rounded-xl bg-brand-700/80 px-2.5 text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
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

      <main className="flex-1 px-4 py-4 pb-16">{children}</main>

      {/* Fixed Floating Toast — zero layout shift */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 left-1/2 z-50 flex w-[92%] max-w-sm -translate-x-1/2 items-center gap-2 rounded-2xl border px-4 py-3 text-base font-semibold shadow-xl ${
            toast.tone === "error"
              ? "border-red-300 bg-red-600 text-white"
              : toast.tone === "warn"
                ? "border-amber-400 bg-amber-100 text-amber-950"
                : "border-slate-700 bg-slate-900 text-white"
          }`}
        >
          <span className="flex-1 leading-snug">{toast.text}</span>
          <button
            type="button"
            onClick={onDismissToast}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
            aria-label={dict.common.close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Notifications Drawer Modal */}
      {notifOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4"
        >
          <div className="flex max-h-[82vh] w-full max-w-md flex-col rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-brand-600" />
                <h2 className="text-lg font-extrabold text-slate-900">
                  {dict.common.notificationsTitle}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && onMarkAllNotificationsRead && (
                  <button
                    type="button"
                    onClick={onMarkAllNotificationsRead}
                    className="flex min-h-[40px] items-center gap-1 rounded-xl bg-brand-50 px-3 text-xs font-bold text-brand-700 hover:bg-brand-100"
                  >
                    <CheckCheck className="h-4 w-4" />
                    <span>{dict.common.markAllRead}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"
                  aria-label={dict.common.close}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {notifications.length === 0 ? (
                <p className="py-8 text-center text-base text-slate-500">
                  {dict.common.noNotifications}
                </p>
              ) : (
                notifications.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      onSelectNotification?.(item);
                    }}
                    className={`w-full rounded-2xl border p-3.5 text-left transition ${
                      item.is_read
                        ? "border-slate-200 bg-white"
                        : "border-brand-300 bg-brand-50/70"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-base font-extrabold text-slate-900">
                        {item.title}
                      </p>
                      {!item.is_read && (
                        <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-brand-600" />
                      )}
                    </div>
                    {item.body && (
                      <p className="mt-0.5 text-sm text-slate-700 line-clamp-2">
                        {item.body}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-slate-500">
                      {new Date(item.created_at).toLocaleString([], {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
