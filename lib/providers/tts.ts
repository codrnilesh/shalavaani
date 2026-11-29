import { GoogleGenAI, Modality } from "@google/genai";
import { getGeminiApiKey, KEY_NOT_SET_ERROR } from "../apiError";
import { pcmToWav } from "../audio/pcmToWav";
import type { Lang } from "../types";

export class TtsKeyMissingError extends Error {
  constructor() {
    super(KEY_NOT_SET_ERROR);
    this.name = "TtsKeyMissingError";
  }
}

const LANG_CODE_MAP: Record<Lang, string> = {
  mr: "mr-IN",
  hi: "hi-IN",
  en: "en-IN",
};

const LANG_LABEL_MAP: Record<Lang, string> = {
  mr: "Marathi",
  hi: "Hindi",
  en: "Indian English",
};

async function synthesizeWithGemini(text: string, lang: Lang): Promise<Buffer> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new TtsKeyMissingError();
  }

  const ai = new GoogleGenAI({ apiKey });
  const model = process.env.GEMINI_TTS_MODEL || "gemini-2.5-flash-preview-tts";

  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Speak the following ${LANG_LABEL_MAP[lang]} (${LANG_CODE_MAP[lang]}) school message clearly, warmly, and naturally for a parent or teacher. Do not add extra words:\n\n${text}`,
          },
        ],
      },
    ],
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: "Kore",
          },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    const inline = part.inlineData;
    if (inline?.data) {
      const rawBuffer = Buffer.from(inline.data, "base64");
      const mime = (inline.mimeType || "").toLowerCase();
      if (mime.includes("wav")) {
        return rawBuffer;
      }
      // Gemini TTS returns raw 24 kHz 16-bit signed mono PCM (audio/L16 or audio/pcm)
      return pcmToWav(rawBuffer, 24000, 1, 16);
    }
  }

  throw new Error("Gemini TTS returned no audio data.");
}

async function synthesizeWithSarvam(text: string, lang: Lang): Promise<Buffer> {
  const sarvamKey = (process.env.SARVAM_API_KEY || "").trim();
  if (!sarvamKey) {
    throw new TtsKeyMissingError();
  }

  const response = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": sarvamKey,
    },
    body: JSON.stringify({
      inputs: [text.slice(0, 500)],
      target_language_code: LANG_CODE_MAP[lang],
      speaker: "meera",
      model: "bulbul:v1",
      enable_preprocessing: true,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Sarvam TTS failed (${response.status}): ${body}`);
  }

  const data = (await response.json()) as { audios?: string[] };
  const base64Audio = data.audios?.[0];
  if (!base64Audio) {
    throw new Error("Sarvam TTS returned empty audio.");
  }

  return Buffer.from(base64Audio, "base64");
}

export async function synthesizeSpeechWav(text: string, lang: Lang): Promise<Buffer> {
  const clean = text.trim();
  if (!clean) {
    throw new Error("Cannot synthesize empty text.");
  }

  const provider = (process.env.TTS_PROVIDER || "gemini").toLowerCase();
  if (provider === "sarvam") {
    if ((process.env.SARVAM_API_KEY || "").trim()) {
      return synthesizeWithSarvam(clean, lang);
    }
    throw new TtsKeyMissingError();
  }

  return synthesizeWithGemini(clean, lang);
}
