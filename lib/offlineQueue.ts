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
  reply_to_message_id?: string | null;
  created_at: string;
}

let flushInFlight: Promise<number> | null = null;

function extFromAudioMime(mime?: string): string {
  const clean = (mime || "").split(";")[0].trim().toLowerCase();
  if (clean.includes("mp4")) return "m4a";
  if (clean.includes("ogg")) return "ogg";
  if (clean.includes("mpeg")) return "mp3";
  if (clean.includes("wav")) return "wav";
  if (clean.includes("aac")) return "aac";
  return "webm";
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
  if (flushInFlight) return flushInFlight;

  flushInFlight = (async () => {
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
              reply_to_message_id: item.reply_to_message_id ?? null,
            }),
          });
          if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 429)) {
            await removeOfflineMessage(item.id);
            if (res.ok) synced++;
          }
        } else if (item.kind === "voice_reply" && item.audio_blob) {
          const cleanMime = (item.audio_mime || "audio/webm").split(";")[0].trim() || "audio/webm";
          const ext = extFromAudioMime(cleanMime);
          const file = new File([item.audio_blob], `offline-voice.${ext}`, {
            type: cleanMime,
          });
          const fd = new FormData();
          fd.append("file", file);
          const upRes = await fetch("/api/storage/upload", {
            method: "POST",
            body: fd,
          });
          if (upRes.status >= 400 && upRes.status < 500 && upRes.status !== 401 && upRes.status !== 429) {
            await removeOfflineMessage(item.id);
            continue;
          }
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
              is_parent_reply: false,
            }),
          });

          if (!prepRes.ok) {
            // Do NOT send UI button label ("Speak") as message text if AI transcription wasn't ready
            if (prepRes.status >= 400 && prepRes.status < 500 && prepRes.status !== 401 && prepRes.status !== 429) {
              await removeOfflineMessage(item.id);
            }
            continue;
          }

          const prep = await prepRes.json();
          const originalText = (prep.clean_text || prep.raw_transcript || "").trim();
          if (!originalText || prep.audio_quality !== "clear") {
            // Drop silent/garbled queued recording instead of sending blank/broken message
            await removeOfflineMessage(item.id);
            continue;
          }

          const sendRes = await fetch("/api/messages/send", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              thread_id: item.thread_id,
              original_text: originalText,
              original_language: prep.detected_language || item.lang,
              original_audio_path: upData.path,
              translated_text: prep.translations,
              key_points: prep.key_points || { mr: [], hi: [], en: [] },
              attachments: [],
              is_untranslated_fallback: Boolean(prep.is_untranslated_fallback),
              reply_to_message_id: item.reply_to_message_id ?? null,
            }),
          });
          if (sendRes.ok || (sendRes.status >= 400 && sendRes.status < 500 && sendRes.status !== 401 && sendRes.status !== 429)) {
            await removeOfflineMessage(item.id);
            if (sendRes.ok) synced++;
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
              reply_to_message_id: item.reply_to_message_id ?? null,
            }),
          });
          if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 429)) {
            await removeOfflineMessage(item.id);
            if (res.ok) synced++;
          }
        }
      } catch {
        // Keep queued if still offline/transient error
      }
    }

    return synced;
  })().finally(() => {
    flushInFlight = null;
  });

  return flushInFlight;
}
