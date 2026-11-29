import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { checkMessageAccess } from "@/lib/authz";
import { normalizeLang } from "@/lib/i18n";
import {
  synthesizeSpeechWav,
  TtsKeyMissingError,
  TtsQuotaExceededError,
} from "@/lib/providers/tts";
import { saveUploadedBuffer, uploadedFileExists } from "@/lib/storage";
import { jsonError, keyNotSetResponse } from "@/lib/apiError";
import type { AttachmentMeta, Lang, LocalizedTextMap } from "@/lib/types";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const messageId = params.id;
    const access = await checkMessageAccess(session, messageId);
    if (!access || !access.allowed) {
      return jsonError("Access denied.", "FORBIDDEN", 403);
    }

    const langParam = req.nextUrl.searchParams.get("lang");
    let lang: Lang;
    if (langParam === "mr" || langParam === "hi" || langParam === "en") {
      lang = langParam;
    } else {
      const userRes = await dbQuery<{ preferred_language: string }>(
        `SELECT preferred_language FROM users WHERE id = $1`,
        [session.userId]
      );
      lang = normalizeLang(userRes.rows[0]?.preferred_language);
    }

    const msgRes = await dbQuery<{
      id: string;
      original_text: string;
      original_language: Lang;
      original_audio_path: string | null;
      translated_text: LocalizedTextMap;
      tts_audio_paths: Partial<Record<Lang, string>>;
      attachments: AttachmentMeta[];
    }>(
      `SELECT id, original_text, original_language, original_audio_path, translated_text, tts_audio_paths, attachments
       FROM messages
       WHERE id = $1`,
      [messageId]
    );

    if (msgRes.rows.length === 0) {
      return jsonError("Message not found.", "NOT_FOUND", 404);
    }

    const msg = msgRes.rows[0];
    const cachedPath = msg.tts_audio_paths?.[lang];
    if (cachedPath && (await uploadedFileExists(cachedPath))) {
      return NextResponse.json({
        audio_url: `/api/files/${cachedPath}`,
        lang,
        cached: true,
      });
    }

    const translated = msg.translated_text?.[lang] || msg.original_text;
    const attachmentSummaries = (msg.attachments || [])
      .filter((a) => !a.unreadable)
      .map((a) => a.ai_summary?.[lang])
      .filter((s) => s && s.trim().length > 0 && !translated.includes(s.trim()));

    const textToSpeak = [translated, ...attachmentSummaries].filter(Boolean).join(". ");

    let wavBuffer: Buffer;
    try {
      wavBuffer = await synthesizeSpeechWav(textToSpeak, lang);
    } catch (err) {
      // Fallback: if recipient language matches sender's recorded voice language, stream original voice
      if (
        (err instanceof TtsQuotaExceededError || err instanceof TtsKeyMissingError) &&
        msg.original_audio_path &&
        msg.original_language === lang &&
        (await uploadedFileExists(msg.original_audio_path))
      ) {
        return NextResponse.json({
          audio_url: `/api/files/${msg.original_audio_path}`,
          lang,
          cached: true,
          fallback_original: true,
        });
      }
      if (err instanceof TtsKeyMissingError) {
        return keyNotSetResponse();
      }
      if (err instanceof TtsQuotaExceededError) {
        return jsonError(
          "Daily or per-minute TTS quota exceeded. Please try again later.",
          "TTS_QUOTA_EXCEEDED",
          429
        );
      }
      throw err;
    }

    const relPath = `audio-files/tts/${messageId}_${lang}.wav`;
    await saveUploadedBuffer(relPath, wavBuffer);

    await dbQuery(
      `UPDATE messages
       SET tts_audio_paths = jsonb_set(
         COALESCE(tts_audio_paths, '{}'::jsonb),
         ARRAY[$2]::text[],
         to_jsonb($3::text),
         true
       )
       WHERE id = $1`,
      [messageId, lang, relPath]
    );

    return NextResponse.json({
      audio_url: `/api/files/${relPath}`,
      lang,
      cached: false,
    });
  } catch (err) {
    if (err instanceof TtsKeyMissingError) {
      return keyNotSetResponse();
    }
    if (err instanceof TtsQuotaExceededError) {
      return jsonError(
        "Daily or per-minute TTS quota exceeded. Please try again later.",
        "TTS_QUOTA_EXCEEDED",
        429
      );
    }
    console.error("GET /api/messages/[id]/audio error:", err);
    return jsonError("Failed to generate audio.", "AUDIO_FAILED", 500);
  }
}
