import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getLocaleStringByKey, normalizeLang } from "@/lib/i18n";
import {
  synthesizeSpeechWav,
  TtsKeyMissingError,
  TtsQuotaExceededError,
} from "@/lib/providers/tts";
import { readUploadedBuffer, saveUploadedBuffer } from "@/lib/storage";
import { jsonError, keyNotSetResponse } from "@/lib/apiError";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const lang = normalizeLang(req.nextUrl.searchParams.get("lang"));
    const key = (req.nextUrl.searchParams.get("key") || "").trim();

    if (!key || !/^[a-zA-Z0-9_.-]+$/.test(key)) {
      return jsonError("Valid locale key is required.", "INVALID_KEY", 400);
    }

    const copyText = getLocaleStringByKey(lang, key);
    if (!copyText) {
      return jsonError("Locale key not found.", "KEY_NOT_FOUND", 404);
    }

    const safeKey = key.replace(/[^a-zA-Z0-9_.-]/g, "_");
    const textHash = crypto
      .createHash("sha256")
      .update(copyText)
      .digest("hex")
      .slice(0, 8);
    const relPath = `audio-files/ui-cache/${lang}/${safeKey}_${textHash}.wav`;

    let wavBuffer = await readUploadedBuffer(relPath);
    if (!wavBuffer) {
      try {
        wavBuffer = await synthesizeSpeechWav(copyText, lang);
        await saveUploadedBuffer(relPath, wavBuffer);
      } catch (err) {
        if (err instanceof TtsKeyMissingError) {
          return keyNotSetResponse();
        }
        if (err instanceof TtsQuotaExceededError) {
          return jsonError(
            "TTS quota exceeded. Please try again shortly.",
            "TTS_QUOTA_EXCEEDED",
            429
          );
        }
        throw err;
      }
    }

    return new NextResponse(new Uint8Array(wavBuffer), {
      status: 200,
      headers: {
        "Content-Type": "audio/wav",
        "Content-Length": String(wavBuffer.length),
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch (err) {
    if (err instanceof TtsKeyMissingError) {
      return keyNotSetResponse();
    }
    if (err instanceof TtsQuotaExceededError) {
      return jsonError(
        "TTS quota exceeded. Please try again shortly.",
        "TTS_QUOTA_EXCEEDED",
        429
      );
    }
    console.error("GET /api/tts/ui error:", err);
    return jsonError("Failed to synthesize UI audio.", "UI_TTS_FAILED", 500);
  }
}
