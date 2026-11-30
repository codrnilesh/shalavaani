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
  const scannerRef = useRef<{
    stop: () => Promise<void>;
    clear: () => void;
    getState?: () => number;
  } | null>(null);
  const onScanCodeRef = useRef(onScanCode);
  onScanCodeRef.current = onScanCode;
  const fallbackErrRef = useRef(dict.parent.cameraPermDenied);
  fallbackErrRef.current = dict.parent.cameraPermDenied;

  useEffect(() => {
    let active = true;
    let handledScan = false;

    const safeStopAndClear = async (sc: typeof scannerRef.current) => {
      if (!sc) return;
      scannerRef.current = null;
      try {
        // Html5Qrcode.stop() throws synchronously if not scanning; guard both state & sync throw
        const state = sc.getState?.();
        // States in html5-qrcode: 2 = SCANNING, 3 = PAUSED
        if (state === 2 || state === 3) {
          await Promise.resolve(sc.stop()).catch(() => {});
        }
      } catch {
        // Ignore synchronous stop errors
      }
      try {
        sc.clear();
      } catch {
        // Ignore clear errors if container already unmounted
      }
    };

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
            if (!active || handledScan) return;
            const code = extractInviteCode(decodedText);
            if (code.length >= 4) {
              handledScan = true;
              void safeStopAndClear(scanner).finally(() => {
                if (active) {
                  onScanCodeRef.current(code);
                }
              });
            }
          },
          () => {
            // Ignore per-frame decode misses
          }
        );
        if (!active) {
          await safeStopAndClear(scanner);
        }
      } catch (err) {
        await safeStopAndClear(scannerRef.current);
        if (active) {
          const msg =
            err instanceof Error
              ? err.message
              : typeof err === "string"
                ? err
                : fallbackErrRef.current;
          setErrorMsg(msg || fallbackErrRef.current);
        }
      }
    }

    start();

    return () => {
      active = false;
      void safeStopAndClear(scannerRef.current);
    };
  }, []);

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
