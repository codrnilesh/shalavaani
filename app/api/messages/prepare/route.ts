import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromCookies } from "@/lib/auth";
import { checkThreadAccess } from "@/lib/authz";
import {
  GeminiKeyMissingError,
  GeminiPayloadTooLargeError,
  GeminiQuotaExceededError,
  prepareMessageWithGemini,
} from "@/lib/gemini";
import {
  synthesizeSpeechWav,
  TtsKeyMissingError,
  TtsQuotaExceededError,
} from "@/lib/providers/tts";
import { isStoragePathOwnedByUser, saveUploadedBuffer } from "@/lib/storage";
import { getGeminiApiKey, jsonError, keyNotSetResponse } from "@/lib/apiError";
import type { Lang } from "@/lib/types";

export const maxDuration = 60;

const PrepareSchema = z.object({
  thread_id: z.string().uuid(),
  original_audio_path: z.string().min(1).nullable().optional(),
  typed_text: z.string().max(4000).nullable().optional(),
  preferred_language: z.enum(["mr", "hi", "en"]).default("mr"),
  attachment_paths: z.array(z.string().min(1)).max(5).default([]),
  is_parent_reply: z.boolean().optional().default(false),
  request_preview_audio: z.boolean().optional(),
  preview_tts_only_text: z.string().max(4000).nullable().optional(),
});

function buildParentReadbackText(lang: Lang, transcript: string): string {
  if (lang === "mr") {
    return `तुम्ही म्हणालात: ${transcript}. पाठवू का?`;
  }
  if (lang === "hi") {
    return `आपने कहा: ${transcript}. क्या भेजें?`;
  }
  return `You said: ${transcript}. Should I send it?`;
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const body = await req.json().catch(() => null);
    const parsed = PrepareSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid message prepare payload.", "INVALID_INPUT", 400);
    }

    const {
      thread_id,
      original_audio_path,
      typed_text,
      preferred_language,
      attachment_paths,
      is_parent_reply,
      request_preview_audio,
      preview_tts_only_text,
    } = parsed.data;

    if (original_audio_path && !isStoragePathOwnedByUser(original_audio_path, session.userId)) {
      return jsonError("Invalid audio path.", "FORBIDDEN", 403);
    }
    if (attachment_paths.some((p) => !isStoragePathOwnedByUser(p, session.userId))) {
      return jsonError("Invalid attachment path.", "FORBIDDEN", 403);
    }

    const access = await checkThreadAccess(session, thread_id);
    if (!access || !access.allowed || !access.canPost) {
      return jsonError("You cannot post to this thread.", "FORBIDDEN", 403);
    }

    // Fast path: synthesize preview TTS on demand when explicitly requested
    if (preview_tts_only_text && preview_tts_only_text.trim().length > 0) {
      try {
        const wav = await synthesizeSpeechWav(preview_tts_only_text, preferred_language);
        const relPath = `audio-files/previews/${session.userId}/${crypto.randomUUID()}.wav`;
        await saveUploadedBuffer(relPath, wav);
        return NextResponse.json({
          preview_audio_path: relPath,
          preview_audio_url: `/api/files/${relPath}`,
        });
      } catch (err) {
        if (err instanceof TtsKeyMissingError) {
          return keyNotSetResponse();
        }
        if (err instanceof TtsQuotaExceededError) {
          return jsonError(
            "TTS quota exceeded. Message text is ready to send.",
            "TTS_QUOTA_EXCEEDED",
            429
          );
        }
        throw err;
      }
    }

    if (!getGeminiApiKey()) {
      return keyNotSetResponse();
    }

    if (
      !original_audio_path &&
      (!typed_text || !typed_text.trim()) &&
      attachment_paths.length === 0
    ) {
      return jsonError(
        "Provide voice audio, typed text, or an attachment.",
        "EMPTY_MESSAGE",
        400
      );
    }

    const { data, isUntranslatedFallback } = await prepareMessageWithGemini({
      originalAudioPath: original_audio_path ?? null,
      typedText: typed_text ?? null,
      preferredLanguage: preferred_language,
      attachmentPaths: attachment_paths,
    });

    const hasUnreadableAttachment = data.attachment_summaries.some((a) => a.unreadable);
    const wordCount = data.clean_text.trim().split(/\s+/).filter(Boolean).length;
    const isLowQualityAudio =
      Boolean(original_audio_path) &&
      (data.audio_quality !== "clear" ||
        data.confidence < 0.7 ||
        (wordCount < 1 && attachment_paths.length === 0 && !typed_text?.trim()));

    let previewAudioPath: string | null = null;
    let previewAudioUrl: string | null = null;
    let previewTtsError: string | null = null;

    // Synthesize audio automatically ONLY for Parent mandatory verbal read-back,
    // or when Teacher explicitly requests preview audio, conserving free-tier TTS quota for recipients.
    const shouldSynthesizePreview =
      !isLowQualityAudio &&
      !hasUnreadableAttachment &&
      (is_parent_reply || request_preview_audio === true);

    if (shouldSynthesizePreview) {
      let textToSpeak = "";
      if (is_parent_reply) {
        const readbackContent =
          data.contains_numbers_dates_or_amounts &&
          data.spoken_number_confirmation[preferred_language]?.trim()
            ? `${data.translations[preferred_language]} (${data.spoken_number_confirmation[preferred_language]})`
            : data.translations[preferred_language] || data.clean_text;
        textToSpeak = buildParentReadbackText(preferred_language, readbackContent);
      } else {
        const mainText = data.translations[preferred_language] || data.clean_text;
        const attSummaries = data.attachment_summaries
          .map((a) => a.summary[preferred_language])
          .filter((s) => s && s.trim().length > 0 && !mainText.includes(s.trim()));
        textToSpeak = [mainText, ...attSummaries].filter(Boolean).join(". ");
      }

      if (textToSpeak.trim()) {
        try {
          const wavBuffer = await synthesizeSpeechWav(textToSpeak, preferred_language);
          previewAudioPath = `audio-files/previews/${session.userId}/${crypto.randomUUID()}.wav`;
          await saveUploadedBuffer(previewAudioPath, wavBuffer);
          previewAudioUrl = `/api/files/${previewAudioPath}`;
        } catch (ttsErr) {
          if (ttsErr instanceof TtsKeyMissingError) {
            return keyNotSetResponse();
          }
          if (ttsErr instanceof TtsQuotaExceededError) {
            previewTtsError = "TTS_QUOTA_EXCEEDED";
          } else {
            console.error("Preview TTS warning:", ttsErr);
            previewTtsError = "Preview audio synthesis failed, but text is ready.";
          }
        }
      }
    }

    return NextResponse.json({
      ...data,
      spoken_number_confirmation: data.contains_numbers_dates_or_amounts
        ? data.spoken_number_confirmation
        : null,
      is_untranslated_fallback: isUntranslatedFallback,
      preview_audio_path: previewAudioPath,
      preview_audio_url: previewAudioUrl,
      preview_tts_error: previewTtsError,
    });
  } catch (err) {
    if (err instanceof GeminiKeyMissingError || err instanceof TtsKeyMissingError) {
      return keyNotSetResponse();
    }
    if (err instanceof GeminiQuotaExceededError) {
      return jsonError(err.message, "GEMINI_QUOTA_EXCEEDED", 429);
    }
    if (err instanceof GeminiPayloadTooLargeError) {
      return jsonError(err.message, "PAYLOAD_TOO_LARGE", 413);
    }
    console.error("POST /api/messages/prepare error:", err);
    return jsonError("Failed to process message with AI.", "PREPARE_FAILED", 500);
  }
}
