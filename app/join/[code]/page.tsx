"use client";

import React, { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useLocale } from "@/components/useLocale";

export default function JoinInviteRedirectPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const { dict } = useLocale();
  const code = (params?.code || "").toUpperCase();

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          router.replace(`/?next=${encodeURIComponent(`/join/${code}`)}`);
          return;
        }
        const data = await res.json();
        const role = data?.user?.role;
        if (!role) {
          router.replace(`/onboarding?next=${encodeURIComponent(`/join/${code}`)}`);
          return;
        }
        if (role === "teacher") {
          router.replace("/teacher");
          return;
        }
        router.replace(`/parent?code=${encodeURIComponent(code)}`);
      })
      .catch(() => {
        if (active) {
          router.replace(`/?next=${encodeURIComponent(`/join/${code}`)}`);
        }
      });

    return () => {
      active = false;
    };
  }, [code, router]);

  return (
    <div className="flex min-h-screen items-center justify-center p-6 text-center">
      <p className="text-lg font-semibold text-slate-700">
        {dict.parent.openingInvite} ({code})
      </p>
    </div>
  );
}
