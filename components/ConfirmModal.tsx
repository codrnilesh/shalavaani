"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import type { LocaleDict } from "@/lib/i18n";

interface ConfirmModalProps {
  title: string;
  body: string;
  dict: LocaleDict;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  title,
  body,
  dict,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl space-y-4">
        <div className="flex items-start gap-3 text-red-700">
          <AlertTriangle className="mt-0.5 h-7 w-7 shrink-0" />
          <h3 className="text-xl font-extrabold text-slate-900">{title}</h3>
        </div>
        <p className="text-base text-slate-700 leading-relaxed">{body}</p>
        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[56px] rounded-2xl border-2 border-slate-300 bg-white px-4 text-base font-bold text-slate-800 hover:bg-slate-50"
          >
            {dict.common.cancelBtn}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="min-h-[56px] rounded-2xl bg-red-600 px-4 text-base font-bold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {dict.common.confirmBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
