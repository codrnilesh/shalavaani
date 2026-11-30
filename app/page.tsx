"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  KeyRound,
  MessageSquare,
  Phone,
  ShieldCheck,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useLocale } from "@/components/useLocale";

function OtpLandingInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "";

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

  const [checkingSession, setCheckingSession] = useState(true);
  const [phoneInput, setPhoneInput] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [showConsentModal, setShowConsentModal] = useState(false);

  const [otpSentPhone, setOtpSentPhone] = useState<string | null>(null);
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState("");
  const [cooldownSec, setCooldownSec] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then(async (res) => {
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          const role = data?.user?.role;
          if (!role) {
            const target = nextPath
              ? `/onboarding?next=${encodeURIComponent(nextPath)}`
              : "/onboarding";
            router.replace(target);
            return;
          }
          if (nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")) {
            router.replace(nextPath);
            return;
          }
          router.replace(role === "teacher" ? "/teacher" : "/parent");
          return;
        }
        setCheckingSession(false);
      })
      .catch(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [nextPath, router]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = setInterval(() => {
      setCooldownSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSec]);

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);

    const digits = phoneInput.replace(/\D/g, "");
    const clean10 = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
    if (!/^[6-9]\d{9}$/.test(clean10)) {
      setErrorMsg(dict.auth.errorInvalidPhone);
      return;
    }
    if (!consentAccepted) {
      setErrorMsg(dict.auth.errorConsentRequired);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: clean10 }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || dict.common.errorGeneric);
        return;
      }
      setOtpSentPhone(data.phone);
      setCooldownSec(30);
      if (data.demo_otp) {
        setDemoOtp(data.demo_otp);
      } else {
        setDemoOtp(null);
      }
    } catch {
      setErrorMsg(dict.common.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanOtp = otpInput.replace(/\D/g, "");
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMsg(dict.auth.errorInvalidOtp);
      return;
    }
    if (!otpSentPhone) return;

    setBusy(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: otpSentPhone,
          otp: cleanOtp,
          preferred_language: lang,
          consent_accepted: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || dict.common.errorGeneric);
        return;
      }
      if (data.is_new_user) {
        const dest = nextPath
          ? `/onboarding?next=${encodeURIComponent(nextPath)}`
          : "/onboarding";
        router.replace(dest);
        return;
      }
      if (nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")) {
        router.replace(nextPath);
        return;
      }
      router.replace(data.role === "teacher" ? "/teacher" : "/parent");
    } catch {
      setErrorMsg(dict.common.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <p className="text-lg font-semibold text-slate-600">{dict.common.loading}</p>
      </div>
    );
  }

  return (
    <AppShell
      lang={lang}
      dict={dict}
      onChangeLang={(next) => setLang(next, false)}
      onSpeakScreen={() => playUiTts("auth.greetingTitle")}
      speakLoading={uiAudioLoading}
      aiKeyConfigured={aiKeyConfigured}
      bannerDismissed={bannerDismissed}
      onDismissBanner={() => setBannerDismissed(true)}
      toast={toast}
      onDismissToast={() => setToast(null)}
      showLanguageSwitcher={true}
    >
      <div className="space-y-5">
        {demoOtp && (
          <div className="rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-4 shadow-sm">
            <div className="flex items-center gap-2 text-emerald-900 font-bold">
              <MessageSquare className="h-5 w-5 shrink-0 text-emerald-700" />
              <span>{dict.auth.demoInboxBadge}:</span>
            </div>
            <p className="mt-1 text-3xl font-extrabold tracking-[0.25em] text-emerald-950">
              {demoOtp}
            </p>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-warm-50 p-4 space-y-1">
          <h2 className="text-2xl font-extrabold text-slate-900">
            {dict.auth.greetingTitle}
          </h2>
          <p className="text-base text-slate-700">{dict.tagline}</p>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-base font-semibold text-red-900">
            {errorMsg}
          </div>
        )}

        {!otpSentPhone ? (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <div className="space-y-2">
              <label
                htmlFor="phone-input"
                className="flex items-center gap-2 text-lg font-bold text-slate-900"
              >
                <Phone className="h-5 w-5 text-brand-600" />
                <span>{dict.auth.phoneLabel}</span>
              </label>
              <div className="flex items-center rounded-2xl border-2 border-slate-300 bg-white px-4 focus-within:border-brand-600">
                <span className="mr-2 text-xl font-bold text-slate-600">+91</span>
                <input
                  id="phone-input"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  maxLength={16}
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder={dict.auth.phonePlaceholder}
                  className="min-h-[58px] w-full bg-transparent text-xl font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-1 h-6 w-6 shrink-0 rounded border-slate-400 text-brand-600 focus:ring-brand-600"
                />
                <span className="text-base font-medium text-slate-800 leading-snug">
                  {dict.auth.consentCheckbox}
                </span>
              </label>
              <button
                type="button"
                onClick={() => setShowConsentModal(true)}
                className="flex min-h-[44px] items-center gap-1.5 text-base font-bold text-brand-700 underline"
              >
                <ShieldCheck className="h-5 w-5" />
                <span>{dict.auth.consentViewDetails}</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 px-6 text-xl font-bold text-white shadow-md hover:bg-brand-700 active:scale-95 disabled:opacity-50"
            >
              <KeyRound className="h-6 w-6" />
              <span>{busy ? dict.auth.sendingOtp : dict.auth.sendOtp}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="flex items-center justify-between rounded-xl bg-slate-100 px-4 py-3">
              <span className="text-lg font-bold text-slate-900">{otpSentPhone}</span>
              <button
                type="button"
                onClick={() => {
                  setOtpSentPhone(null);
                  setDemoOtp(null);
                  setOtpInput("");
                  setErrorMsg(null);
                }}
                className="min-h-[44px] text-base font-bold text-brand-700 underline"
              >
                {dict.auth.changePhone}
              </button>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="otp-input"
                className="flex items-center gap-2 text-lg font-bold text-slate-900"
              >
                <KeyRound className="h-5 w-5 text-brand-600" />
                <span>{dict.auth.otpLabel}</span>
              </label>
              <input
                id="otp-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                placeholder={dict.auth.otpPlaceholder}
                className="min-h-[60px] w-full rounded-2xl border-2 border-slate-300 px-4 text-center text-2xl font-extrabold tracking-[0.35em] text-slate-900 focus:border-brand-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-6 text-xl font-bold text-white shadow-md hover:bg-emerald-700 active:scale-95 disabled:opacity-50"
            >
              <CheckCircle2 className="h-6 w-6" />
              <span>{busy ? dict.auth.verifyingOtp : dict.auth.verifyOtp}</span>
            </button>

            <button
              type="button"
              disabled={cooldownSec > 0 || busy}
              onClick={() => handleSendOtp()}
              className="flex min-h-[56px] w-full items-center justify-center rounded-2xl border-2 border-slate-300 bg-white px-4 text-base font-bold text-slate-800 disabled:opacity-50"
            >
              {cooldownSec > 0
                ? `${dict.auth.resendIn} ${cooldownSec}s`
                : dict.auth.resendOtp}
            </button>
          </form>
        )}
      </div>

      {showConsentModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="consent-modal-title"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === "Escape") setShowConsentModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2 text-brand-700">
              <ShieldCheck className="h-7 w-7 shrink-0" />
              <h3 id="consent-modal-title" className="text-xl font-extrabold">
                {dict.auth.consentModalTitle}
              </h3>
            </div>
            <p className="whitespace-pre-line text-lg leading-relaxed text-slate-800">
              {dict.auth.consentModalBody}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setShowConsentModal(false)}
                className="flex min-h-[54px] w-full items-center justify-center rounded-2xl border-2 border-slate-300 bg-white px-4 text-base font-bold text-slate-800 hover:bg-slate-50"
              >
                {dict.common.cancelBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConsentAccepted(true);
                  setShowConsentModal(false);
                  showToast(dict.auth.consentModalAccept, "info");
                }}
                className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 px-4 text-lg font-bold text-white hover:bg-brand-700"
              >
                <CheckCircle2 className="h-5 w-5" />
                <span>{dict.auth.consentModalAccept}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center p-6">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-600 border-t-transparent" />
        </div>
      }
    >
      <OtpLandingInner />
    </Suspense>
  );
}
