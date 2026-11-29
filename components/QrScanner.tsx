"use client";

import React, { useEffect, useRef, useState } from "react";
import { CameraOff, X } from "lucide-react";
import type { LocaleDict } from "@/lib/i18n";

interface QrScannerProps {
  dict: LocaleDict;
  onScanCode: (code: string) => void;
  onClose: () => void;
}

function extractInviteCode(rawText: string): string {
  const trimmed = rawText.trim();
  const joinMatch = /\/join\/([A-Za-z0-9]{4,12})/i.exec(trimmed);
  if (joinMatch) {
    return joinMatch[1].toUpperCase();
  }
  return trimmed.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

export function QrScanner({ dict, onScanCode, onClose }: QrScannerProps) {
  const containerId = "shalavaani-qr-reader";
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);

  useEffect(() => {
    let active = true;

    async function start() {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (!active) return;
        const scanner = new Html5Qrcode(containerId);
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 230, height: 230 } },
          (decodedText) => {
            const code = extractInviteCode(decodedText);
            if (code.length >= 4) {
              scanner.stop().catch(() => {});
              onScanCode(code);
            }
          },
          () => {
            // Ignore per-frame decode misses
          }
        );
      } catch (err) {
        if (active) {
          setErrorMsg(
            err instanceof Error ? err.message : "Camera permission required to scan QR."
          );
        }
      }
    }

    start();

    return () => {
      active = false;
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, [onScanCode]);

  return (
    <div className="rounded-2xl border-2 border-brand-500 bg-slate-900 p-3 text-white space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-bold text-base">{dict.parent.scanQrBtn}</span>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-[44px] items-center gap-1 rounded-xl bg-slate-800 px-3 text-sm font-semibold hover:bg-slate-700"
        >
          <X className="h-4 w-4" />
          <span>{dict.parent.stopScanBtn}</span>
        </button>
      </div>

      {errorMsg ? (
        <div className="flex items-center gap-2 rounded-xl bg-red-900/70 p-3 text-sm text-red-100">
          <CameraOff className="h-5 w-5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      ) : (
        <div id={containerId} className="overflow-hidden rounded-xl bg-black min-h-[240px]" />
      )}
    </div>
  );
}
