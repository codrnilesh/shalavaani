"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Mic, RotateCcw, ShieldAlert, Square, VolumeX } from "lucide-react";
import type { LocaleDict } from "@/lib/i18n";

const MAX_RECORDING_SECONDS = 55;
const SILENCE_RMS_THRESHOLD = 0.015;
const SILENCE_TIMEOUT_MS = 6000;
const RMS_POLL_INTERVAL_MS = 200;

interface AudioRecorderProps {
  dict: LocaleDict;
  onRecorded: (blob: Blob, mimeType: string) => void;
  variant?: "teacher" | "parent";
  buttonLabel: string;
  disabled?: boolean;
  retryStep?: number; // 0 = normal, 1 = retry, 2 = quiet place hint, 3 = fallback text
}

function negotiateMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) {
      return c;
    }
  }
  return undefined;
}

export function AudioRecorder({
  dict,
  onRecorded,
  variant = "teacher",
  buttonLabel,
  disabled = false,
  retryStep = 0,
}: AudioRecorderProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [secondsElapsed, setSecondsElapsed] = useState(0);
  const [silenceStopped, setSilenceStopped] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [micUnavailable, setMicUnavailable] = useState(false);
  const [rmsLevel, setRmsLevel] = useState(0);

  const mountedRef = useRef(true);
  const discardingRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const secTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const silenceAccumMsRef = useRef(0);
  const stoppedBySilenceRef = useRef(false);
  const holdStartedAtRef = useRef<number>(0);
  const pointerInitiatedRef = useRef(false);
  const onRecordedRef = useRef(onRecorded);
  onRecordedRef.current = onRecorded;

  const cleanupStreams = useCallback((discard = false) => {
    discardingRef.current = discard;
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (secTimerRef.current) {
      clearInterval(secTimerRef.current);
      secTimerRef.current = null;
    }
    if (mediaRecorderRef.current) {
      if (discard) {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        try {
          if (mediaRecorderRef.current.state !== "inactive") {
            mediaRecorderRef.current.stop();
          }
        } catch {
          // Ignore
        }
      }
      mediaRecorderRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanupStreams(true);
    };
  }, [cleanupStreams]);

  const stopRecording = useCallback(
    (bySilence = false) => {
      stoppedBySilenceRef.current = bySilence;
      if (bySilence) {
        setSilenceStopped(true);
      }
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== "inactive") {
        rec.stop();
      } else {
        cleanupStreams();
        setIsRecording(false);
      }
    },
    [cleanupStreams]
  );

  const startRecording = useCallback(async () => {
    if (disabled || isRecording) return;
    setSilenceStopped(false);
    setMicDenied(false);
    setMicUnavailable(false);
    setSecondsElapsed(0);
    silenceAccumMsRef.current = 0;
    stoppedBySilenceRef.current = false;
    discardingRef.current = false;

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicUnavailable(true);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      const mimeType = negotiateMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const wasDiscarded = discardingRef.current || !mountedRef.current;
        const finalMime = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: finalMime });
        cleanupStreams(false);
        if (!mountedRef.current) return;
        setIsRecording(false);
        setRmsLevel(0);
        if (!wasDiscarded && !stoppedBySilenceRef.current && blob.size > 0) {
          onRecordedRef.current(blob, finalMime);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);

      // Web Audio API AnalyserNode for 6000ms silence detection (RMS < 0.015)
      try {
        const AudioContextCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (AudioContextCtor) {
          const ctx = new AudioContextCtor();
          audioCtxRef.current = ctx;
          if (ctx.state === "suspended") {
            ctx.resume().catch(() => {});
          }
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          source.connect(analyser);
          const dataArray = new Float32Array(analyser.fftSize);

          pollTimerRef.current = setInterval(() => {
            if (ctx.state === "suspended") {
              silenceAccumMsRef.current = 0;
              return;
            }
            analyser.getFloatTimeDomainData(dataArray);
            let sumSquares = 0;
            for (let i = 0; i < dataArray.length; i++) {
              sumSquares += dataArray[i] * dataArray[i];
            }
            const rms = Math.sqrt(sumSquares / dataArray.length);
            setRmsLevel(Math.min(1, rms * 10));

            if (rms < SILENCE_RMS_THRESHOLD) {
              silenceAccumMsRef.current += RMS_POLL_INTERVAL_MS;
              if (silenceAccumMsRef.current >= SILENCE_TIMEOUT_MS) {
                stopRecording(true);
              }
            } else {
              silenceAccumMsRef.current = 0;
            }
          }, RMS_POLL_INTERVAL_MS);
        }
      } catch {
        // Fallback gracefully if AudioContext blocked
      }

      // 55-second countdown cap
      let elapsed = 0;
      secTimerRef.current = setInterval(() => {
        elapsed += 1;
        setSecondsElapsed(elapsed);
        if (elapsed >= MAX_RECORDING_SECONDS) {
          stopRecording(false);
        }
      }, 1000);
    } catch (err: unknown) {
      cleanupStreams(true);
      if (!mountedRef.current) return;
      setIsRecording(false);
      const name = (err as { name?: string })?.name || "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setMicDenied(true);
      } else {
        setMicUnavailable(true);
      }
    }
  }, [cleanupStreams, disabled, isRecording, stopRecording]);

  // Support true hold-to-speak across button -> recording box UI transition
  useEffect(() => {
    if (!isRecording || variant !== "parent") return;
    const onGlobalPointerRelease = () => {
      if (!pointerInitiatedRef.current) return;
      const heldMs = Date.now() - holdStartedAtRef.current;
      pointerInitiatedRef.current = false;
      if (heldMs > 600) {
        stopRecording(false);
      }
    };
    window.addEventListener("pointerup", onGlobalPointerRelease);
    window.addEventListener("pointercancel", onGlobalPointerRelease);
    return () => {
      window.removeEventListener("pointerup", onGlobalPointerRelease);
      window.removeEventListener("pointercancel", onGlobalPointerRelease);
    };
  }, [isRecording, variant, stopRecording]);

  if (micUnavailable) {
    return (
      <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 space-y-3">
        <div className="flex items-center gap-2 text-amber-950 font-bold">
          <ShieldAlert className="h-6 w-6 shrink-0" />
          <span>{dict.audio.micUnavailable}</span>
        </div>
        <button
          type="button"
          onClick={() => {
            setMicUnavailable(false);
            startRecording();
          }}
          className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 text-white font-bold hover:bg-amber-700"
        >
          <RotateCcw className="h-5 w-5" />
          <span>{dict.audio.tryAgain}</span>
        </button>
      </div>
    );
  }

  if (micDenied) {
    return (
      <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-4 space-y-3">
        <div className="flex items-center gap-2 text-red-900 font-bold">
          <ShieldAlert className="h-6 w-6 shrink-0" />
          <span>{dict.audio.micDeniedTitle}</span>
        </div>
        <div className="space-y-2 text-base text-red-900">
          <p className="rounded-xl bg-white p-3 border border-red-200">
            {dict.audio.micDeniedChrome}
          </p>
          <p className="rounded-xl bg-white p-3 border border-red-200">
            {dict.audio.micDeniedSafari}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setMicDenied(false);
            startRecording();
          }}
          className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-white font-bold hover:bg-red-700"
        >
          <RotateCcw className="h-5 w-5" />
          <span>{dict.audio.tryAgain}</span>
        </button>
      </div>
    );
  }

  const secondsLeft = Math.max(0, MAX_RECORDING_SECONDS - secondsElapsed);

  return (
    <div className="space-y-3">
      {silenceStopped && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 space-y-3">
          <div className="flex items-center gap-2 text-amber-950 font-bold">
            <VolumeX className="h-6 w-6 shrink-0 text-amber-700" />
            <span>{dict.audio.silenceStopped}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSilenceStopped(false);
              startRecording();
            }}
            className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 text-white font-bold hover:bg-amber-700"
          >
            <RotateCcw className="h-5 w-5" />
            <span>{dict.audio.tryAgain}</span>
          </button>
        </div>
      )}

      {retryStep === 1 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950 font-semibold">
          {dict.audio.retryStep1}
        </div>
      )}
      {retryStep >= 2 && (
        <div className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-amber-950 font-semibold space-y-1">
          <p>{dict.audio.retryStep1}</p>
          <p className="text-base text-amber-800">{dict.audio.retryStep2}</p>
        </div>
      )}

      {isRecording ? (
        <div className="rounded-2xl border-2 border-red-400 bg-red-50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-red-700 font-bold">
              <span className="h-3.5 w-3.5 rounded-full bg-red-600 animate-ping" />
              <span>{dict.audio.recording}</span>
            </div>
            <span className="rounded-lg bg-red-100 px-3 py-1 text-base font-bold text-red-900">
              {secondsLeft} {dict.audio.secondsLeft}
            </span>
          </div>

          <div className="h-3 w-full overflow-hidden rounded-full bg-red-200">
            <div
              className="h-full bg-red-600 transition-all duration-150"
              style={{ width: `${Math.max(8, Math.round(rmsLevel * 100))}%` }}
            />
          </div>

          <button
            type="button"
            onClick={() => stopRecording(false)}
            className="flex min-h-[64px] w-full items-center justify-center gap-3 rounded-2xl bg-red-600 px-6 text-xl font-bold text-white shadow hover:bg-red-700 active:scale-95"
          >
            <Square className="h-6 w-6 fill-current" />
            <span>{dict.audio.stopRecording}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onPointerDown={() => {
            if (variant === "parent" && !isRecording && !disabled) {
              pointerInitiatedRef.current = true;
              holdStartedAtRef.current = Date.now();
              startRecording();
            }
          }}
          onPointerUp={() => {
            if (variant === "parent" && isRecording) {
              const heldMs = Date.now() - holdStartedAtRef.current;
              if (heldMs > 600) {
                stopRecording(false);
              }
            }
          }}
          onClick={() => {
            if (variant === "parent" && pointerInitiatedRef.current) {
              pointerInitiatedRef.current = false;
              return;
            }
            startRecording();
          }}
          className={`flex w-full items-center justify-center gap-3 rounded-2xl px-6 font-bold text-white shadow-md transition active:scale-95 disabled:opacity-50 ${
            variant === "parent"
              ? "min-h-[76px] bg-brand-600 text-2xl hover:bg-brand-700"
              : "min-h-[60px] bg-brand-600 text-lg hover:bg-brand-700"
          } ${retryStep >= 1 ? "ring-4 ring-amber-400 animate-pulse" : ""}`}
        >
          <Mic className={variant === "parent" ? "h-8 w-8" : "h-6 w-6"} />
          <span>{buttonLabel}</span>
        </button>
      )}
    </div>
  );
}
