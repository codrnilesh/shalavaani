"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  GraduationCap,
  Languages,
  User,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useLocale } from "@/components/useLocale";
import { SALUTATION_OPTIONS } from "@/lib/salutation";
import type { Lang, Role, SalutationCode } from "@/lib/types";

function OnboardingInner() {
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
    playUiTts,
    uiAudioLoading,
  } = useLocale();

  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<Role | null>(
    nextPath.startsWith("/join/") ? "parent" : null
  );
  const [salutation, setSalutation] = useState<SalutationCode | "">("");
  const [name, setName] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          router.replace(nextPath ? `/?next=${encodeURIComponent(nextPath)}` : "/");
          return;
        }
        const data = await res.json();
        const user = data?.user;
        if (user?.preferred_language) {
          setLang(user.preferred_language, false);
        }
        if (user?.role) {
          if (nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")) {
            router.replace(nextPath);
          } else {
            router.replace(user.role === "teacher" ? "/teacher" : "/parent");
          }
          return;
        }
        setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/");
      });
    return () => {
      active = false;
    };
  }, [nextPath, router, setLang]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!role) return;
    if (!salutation) {
      setErrorMsg(dict.onboarding.errorSalutationRequired);
      return;
    }
    if (!name.trim()) {
      setErrorMsg(dict.onboarding.errorNameRequired);
      return;
    }
    if (role === "teacher" && !schoolName.trim()) {
      setErrorMsg(dict.onboarding.errorSchoolRequired);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          salutation,
          name: name.trim(),
          school_name: schoolName.trim() || null,
          preferred_language: lang,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || dict.common.errorGeneric);
        return;
      }
      if (nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")) {
        router.replace(nextPath);
        return;
      }
      router.replace(role === "teacher" ? "/teacher" : "/parent");
    } catch {
      setErrorMsg(dict.common.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <p className="text-lg font-semibold text-slate-600">{dict.common.loading}</p>
      </div>
    );
  }

  return (
    <AppShell
      lang={lang}
      dict={dict}
      onSpeakScreen={() => playUiTts("onboarding.title")}
      speakLoading={uiAudioLoading}
      aiKeyConfigured={aiKeyConfigured}
      bannerDismissed={bannerDismissed}
      onDismissBanner={() => setBannerDismissed(true)}
      toast={toast}
      onDismissToast={() => setToast(null)}
      showLanguageSwitcher={false}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="rounded-2xl border-2 border-slate-200 bg-slate-50 p-4 space-y-2.5">
          <label className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
            <Languages className="h-5 w-5 text-brand-600" />
            <span>{dict.onboarding.preferredLangLabel}</span>
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(["mr", "hi", "en"] as Lang[]).map((code) => {
              const active = lang === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code, false)}
                  className={`min-h-[56px] rounded-xl border-2 px-2 text-base font-extrabold transition ${
                    active
                      ? "border-brand-600 bg-brand-600 text-white shadow"
                      : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                  }`}
                >
                  {dict.language[code]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1">
          <h2 className="text-2xl font-extrabold text-slate-900">
            {dict.onboarding.title}
          </h2>
          <p className="text-base text-slate-600">{dict.onboarding.subtitle}</p>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setRole("teacher")}
            className={`flex min-h-[84px] w-full items-center gap-4 rounded-2xl border-2 p-4 text-left transition ${
              role === "teacher"
                ? "border-brand-600 bg-brand-50 shadow-sm"
                : "border-slate-200 bg-white hover:border-slate-300"
            }`}
          >
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white">
              <GraduationCap className="h-8 w-8" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xl font-extrabold text-slate-900">
                {dict.onboarding.teacherCardTitle}
              </p>
              <p className="text-base text-slate-700 leading-snug">
                {dict.onboarding.teacherCardDesc}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setRole("parent")}
            className={`flex min-h-[84px] w-full items-center gap-4 rounded-2xl border-2 p-4 text-left transition ${
              role === "parent"
                ? "border-emerald-600 bg-emerald-50 shadow-sm"
                : "border-slate-200 bg-white hover:border-slate-300"
            }`}
          >
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white">
              <Users className="h-8 w-8" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xl font-extrabold text-slate-900">
                {dict.onboarding.parentCardTitle}
              </p>
              <p className="text-base text-slate-700 leading-snug">
                {dict.onboarding.parentCardDesc}
              </p>
            </div>
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-base font-semibold text-red-900">
            {errorMsg}
          </div>
        )}

        {role && (
          <div className="space-y-4 pt-1">
            <div className="space-y-2">
              <p className="text-lg font-bold text-slate-900">
                {dict.onboarding.salutationLabel}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {SALUTATION_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => setSalutation(opt.code)}
                    className={`min-h-[52px] rounded-xl border-2 px-2 text-base font-extrabold transition ${
                      salutation === opt.code
                        ? "border-brand-600 bg-brand-600 text-white shadow"
                        : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                    }`}
                  >
                    {opt.labels[lang]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="onboarding-name"
                className="flex items-center gap-2 text-lg font-bold text-slate-900"
              >
                <User className="h-5 w-5 text-brand-600" />
                <span>{dict.onboarding.nameLabel}</span>
              </label>
              <input
                id="onboarding-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={dict.onboarding.namePlaceholder}
                className="min-h-[56px] w-full rounded-2xl border-2 border-slate-300 px-4 text-lg font-medium focus:border-brand-600 focus:outline-none"
              />
            </div>

            {role === "teacher" && (
              <div className="space-y-1.5">
                <label
                  htmlFor="onboarding-school"
                  className="flex items-center gap-2 text-lg font-bold text-slate-900"
                >
                  <Building2 className="h-5 w-5 text-brand-600" />
                  <span>{dict.onboarding.schoolLabel}</span>
                </label>
                <input
                  id="onboarding-school"
                  type="text"
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                  placeholder={dict.onboarding.schoolPlaceholder}
                  className="min-h-[56px] w-full rounded-2xl border-2 border-slate-300 px-4 text-lg font-medium focus:border-brand-600 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 px-6 text-xl font-bold text-white shadow-md hover:bg-brand-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-6 w-6" />
              <span>{busy ? dict.onboarding.saving : dict.onboarding.continueBtn}</span>
            </button>
          </div>
        )}
      </form>
    </AppShell>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center p-6">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-600 border-t-transparent" />
        </div>
      }
    >
      <OnboardingInner />
    </Suspense>
  );
}
