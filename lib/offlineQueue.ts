"use client";

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Lang, LocalizedTextMap } from "./types";

export interface OfflineQueueItem {
  id: string;
  thread_id: string;
  lang: Lang;
  kind: "quick_reply" | "voice_reply" | "text_message";
  display_text: string;
  translated_text?: LocalizedTextMap;
  audio_blob?: Blob;
  audio_mime?: string;
  created_at: string;
}

interface ShalaVaaniDb extends DBSchema {
  outgoing_queue: {
    key: string;
    value: OfflineQueueItem;
    indexes: { "by-thread": string };
  };
}

let dbPromise: Promise<IDBPDatabase<ShalaVaaniDb>> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<ShalaVaaniDb>("shalavaani_offline_db", 1, {
      upgrade(db) {
        const store = db.createObjectStore("outgoing_queue", { keyPath: "id" });
        store.createIndex("by-thread", "thread_id");
      },
    });
  }
  return dbPromise;
}

export async function enqueueOfflineMessage(item: OfflineQueueItem): Promise<void> {
  const db = await getDb();
  await db.put("outgoing_queue", item);
}

export async function getOfflineMessagesForThread(
  threadId: string
): Promise<OfflineQueueItem[]> {
  const db = await getDb();
  return db.getAllFromIndex("outgoing_queue", "by-thread", threadId);
}

export async function getAllOfflineMessages(): Promise<OfflineQueueItem[]> {
  const db = await getDb();
  return db.getAll("outgoing_queue");
}

export async function removeOfflineMessage(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("outgoing_queue", id);
}

export async function flushOfflineQueue(): Promise<number> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return 0;
  const items = await getAllOfflineMessages();
  let synced = 0;

  for (const item of items) {
    try {
      if (item.kind === "quick_reply" && item.translated_text) {
        const res = await fetch("/api/messages/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            thread_id: item.thread_id,
            original_text: item.display_text,
            original_language: item.lang,
            original_audio_path: null,
            translated_text: item.translated_text,
            key_points: { mr: [], hi: [], en: [] },
            attachments: [],
          }),
        });
        if (res.ok) {
          await removeOfflineMessage(item.id);
          synced++;
        }
      } else if (item.kind === "voice_reply" && item.audio_blob) {
        const ext = (item.audio_mime || "").includes("mp4") ? "m4a" : "webm";
        const file = new File([item.audio_blob], `offline-voice.${ext}`, {
          type: item.audio_mime || "audio/webm",
        });
        const fd = new FormData();
        fd.append("file", file);
        const upRes = await fetch("/api/storage/upload", {
          method: "POST",
          body: fd,
        });
        if (!upRes.ok) continue;
        const upData = await upRes.json();

        const prepRes = await fetch("/api/messages/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            thread_id: item.thread_id,
            original_audio_path: upData.path,
            preferred_language: item.lang,
            attachment_paths: [],
          }),
        });

        let translated: LocalizedTextMap = {
          mr: item.display_text,
          hi: item.display_text,
          en: item.display_text,
        };
        let originalText = item.display_text;
        let detectedLang = item.lang;
        let fallback = true;

        if (prepRes.ok) {
          const prep = await prepRes.json();
          translated = prep.translations;
          originalText = prep.clean_text || originalText;
          detectedLang = prep.detected_language || detectedLang;
          fallback = Boolean(prep.is_untranslated_fallback);
        }

        const sendRes = await fetch("/api/messages/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            thread_id: item.thread_id,
            original_text: originalText,
            original_language: detectedLang,
            original_audio_path: upData.path,
            translated_text: translated,
            key_points: { mr: [], hi: [], en: [] },
            attachments: [],
            is_untranslated_fallback: fallback,
          }),
        });
        if (sendRes.ok) {
          await removeOfflineMessage(item.id);
          synced++;
        }
      } else if (item.kind === "text_message") {
        const res = await fetch("/api/messages/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            thread_id: item.thread_id,
            original_text: item.display_text,
            original_language: item.lang,
            original_audio_path: null,
            translated_text: {
              mr: item.display_text,
              hi: item.display_text,
              en: item.display_text,
            },
            key_points: { mr: [], hi: [], en: [] },
            attachments: [],
            is_untranslated_fallback: true,
          }),
        });
        if (res.ok) {
          await removeOfflineMessage(item.id);
          synced++;
        }
      }
    } catch {
      // Keep queued if still offline/transient error
    }
  }

  return synced;
}
