"use client";

import { useEffect } from "react";
import { flushOfflineQueue } from "@/lib/offlineQueue";

export function PwaManager() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const handleOnline = () => {
      flushOfflineQueue()
        .then((count) => {
          if (count > 0) {
            window.dispatchEvent(new CustomEvent("shalavaani:offline-synced"));
          }
        })
        .catch(() => {});
    };

    window.addEventListener("online", handleOnline);
    if (navigator.onLine) {
      handleOnline();
    }
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  return null;
}
