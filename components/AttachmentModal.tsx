"use client";

import React, { useEffect } from "react";
import { AlertCircle, ExternalLink, FileText, Volume2, X } from "lucide-react";
import type { LocaleDict } from "@/lib/i18n";
import type { AttachmentMeta, Lang } from "@/lib/types";

interface AttachmentModalProps {
  attachment: AttachmentMeta;
  lang: Lang;
  dict: LocaleDict;
  onClose: () => void;
  onListenSummary?: () => void;
}

export function AttachmentModal({
  attachment,
  lang,
  dict,
  onClose,
  onListenSummary,
}: AttachmentModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const fileUrl = `/api/files/${attachment.path}`;
  const isPdf = attachment.mime_type === "application/pdf";
  const summaryText =
    attachment.ai_summary?.[lang] ||
    attachment.ai_summary?.mr ||
    attachment.ai_summary?.hi ||
    attachment.ai_summary?.en ||
    "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={attachment.file_name}
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/95 text-white"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="h-5 w-5 shrink-0 text-brand-400" />
          <span className="truncate text-base font-bold">{attachment.file_name}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl bg-slate-800 text-white hover:bg-slate-700"
          aria-label={dict.common.close}
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      <div className="border-b border-slate-800 bg-slate-900 px-4 py-3 space-y-2">
        <div className="flex items-center gap-2 text-amber-300 text-sm font-semibold">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{dict.parent.aiSummaryNote}</span>
        </div>
        {summaryText && <p className="text-base text-slate-100 leading-snug">{summaryText}</p>}
        <div className="flex flex-wrap gap-2">
          {onListenSummary && (
            <button
              type="button"
              onClick={onListenSummary}
              className="flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-600 px-4 text-base font-bold text-white hover:bg-brand-700"
            >
              <Volume2 className="h-5 w-5" />
              <span>{dict.parent.listenSummary}</span>
            </button>
          )}
          <a
            href={fileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-600 bg-slate-800 px-4 text-base font-semibold text-white hover:bg-slate-700"
          >
            <ExternalLink className="h-5 w-5" />
            <span>{dict.parent.viewOriginal}</span>
          </a>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-3 flex items-center justify-center">
        {isPdf ? (
          <iframe
            src={fileUrl}
            title={attachment.file_name}
            className="h-full min-h-[70vh] w-full rounded-xl bg-white"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={fileUrl}
            alt={attachment.file_name}
            className="max-h-full max-w-full rounded-xl object-contain"
          />
        )}
      </div>
    </div>
  );
}
