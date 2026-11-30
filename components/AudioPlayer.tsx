"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Volume2,
} from "lucide-react";
import type { LocaleDict } from "@/lib/i18n";

interface AudioPlayerProps {
  src: string | null;
  dict: LocaleDict;
  autoPlay?: boolean;
  playSignal?: number;
  onReached80?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  loading?: boolean;
  errorText?: string | null;
  onRetry?: () => void;
  onRequestLoad?: () => void;
}

export function AudioPlayer({
  src,
  dict,
  autoPlay = false,
  playSignal = 0,
  onReached80,
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
  loading = false,
  errorText = null,
  onRetry,
  onRequestLoad,
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fired80Ref = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [slowMode, setSlowMode] = useState(false);
  const slowModeRef = useRef(false);
  slowModeRef.current = slowMode;
  const [progress, setProgress] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  useEffect(() => {
    fired80Ref.current = false;
    setProgress(0);
    setIsPlaying(false);
    setAutoplayBlocked(false);
  }, [src]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = slowMode ? 0.75 : 1.0;
  }, [slowMode, src]);

  const tryPlay = useCallback(async () => {
    const el = audioRef.current;
    if (!el || !src) return;
    el.playbackRate = slowModeRef.current ? 0.75 : 1.0;
    try {
      await el.play();
      setAutoplayBlocked(false);
      setIsPlaying(true);
    } catch (err: unknown) {
      const name = (err as { name?: string })?.name || "";
      if (name === "NotAllowedError") {
        setAutoplayBlocked(true);
      }
      setIsPlaying(false);
    }
  }, [src]);

  useEffect(() => {
    if (autoPlay && src) {
      tryPlay();
    }
  }, [autoPlay, src, tryPlay]);

  useEffect(() => {
    if (playSignal > 0 && src) {
      const el = audioRef.current;
      if (el) {
        el.currentTime = 0;
      }
      tryPlay();
    }
  }, [playSignal, src, tryPlay]);

  const handleTogglePlay = () => {
    if (!src) {
      if (!loading) onRequestLoad?.();
      return;
    }
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      tryPlay();
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const handleReplay = () => {
    const el = audioRef.current;
    if (!el || !src) return;
    el.currentTime = 0;
    tryPlay();
  };

  const handleTimeUpdate = () => {
    const el = audioRef.current;
    if (!el || !el.duration || Number.isNaN(el.duration)) return;
    const ratio = el.currentTime / el.duration;
    setProgress(Math.min(100, Math.round(ratio * 100)));
    if (ratio >= 0.8 && !fired80Ref.current) {
      fired80Ref.current = true;
      onReached80?.();
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
    setProgress(100);
    if (!fired80Ref.current) {
      fired80Ref.current = true;
      onReached80?.();
    }
  };

  if (errorText && !src) {
    return (
      <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5 space-y-2.5">
        <div className="flex items-start gap-2 text-amber-950 text-sm font-semibold">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <span>{errorText}</span>
        </div>
        {onRetry && (
          <button
            type="button"
            disabled={loading}
            onClick={onRetry}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 text-base font-bold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" />
            <span>{loading ? dict.common.loading : dict.audio.tryAgain}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border-2 border-brand-100 bg-brand-50/70 p-3.5 space-y-3">
      {src && (
        <audio
          ref={audioRef}
          src={src}
          preload="auto"
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
        />
      )}

      {autoplayBlocked && (
        <button
          type="button"
          onClick={tryPlay}
          className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-lg font-bold text-white shadow animate-pulse hover:bg-amber-600"
        >
          <Volume2 className="h-6 w-6" />
          <span>{dict.parent.autoplayUnlock}</span>
        </button>
      )}

      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full bg-brand-600 transition-all duration-150"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={(!src && !onRequestLoad) || loading}
          onClick={handleTogglePlay}
          className="flex min-h-[56px] items-center justify-center gap-2 rounded-xl bg-brand-600 px-3 text-base font-bold text-white shadow-sm hover:bg-brand-700 disabled:opacity-50"
        >
          {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          <span>
            {loading
              ? dict.common.loading
              : isPlaying
                ? dict.audio.pauseBtn
                : dict.parent.tapToListen}
          </span>
        </button>

        <button
          type="button"
          disabled={!src || loading}
          onClick={handleReplay}
          className="flex min-h-[56px] items-center justify-center gap-2 rounded-xl border-2 border-brand-600 bg-white px-3 text-base font-bold text-brand-700 hover:bg-brand-50 disabled:opacity-50"
        >
          <RotateCcw className="h-5 w-5" />
          <span>{dict.parent.replay}</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!src}
          onClick={() => setSlowMode((prev) => !prev)}
          className={`flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl border px-3 text-base font-bold transition disabled:opacity-50 ${
            slowMode
              ? "border-amber-500 bg-amber-100 text-amber-950"
              : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
          }`}
        >
          <Gauge className="h-5 w-5" />
          <span>{slowMode ? dict.parent.slowSpeed : dict.parent.normalSpeed}</span>
        </button>

        {(onPrev || onNext) && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!hasPrev}
              onClick={onPrev}
              className="flex min-h-[52px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-slate-800 disabled:opacity-40"
            >
              <ChevronLeft className="h-5 w-5" />
              <span>{dict.parent.prevBtn}</span>
            </button>
            <button
              type="button"
              disabled={!hasNext}
              onClick={onNext}
              className="flex min-h-[52px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-slate-800 disabled:opacity-40"
            >
              <span>{dict.parent.nextBtn}</span>
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
