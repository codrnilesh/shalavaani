import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { z } from "zod";
import { getGeminiApiKey, KEY_NOT_SET_ERROR } from "./apiError";
import { getMimeFromRelativePath, readUploadedBuffer } from "./storage";
import type { Lang } from "./types";

export class GeminiKeyMissingError extends Error {
  constructor() {
    super(KEY_NOT_SET_ERROR);
    this.name = "GeminiKeyMissingError";
  }
}

export class GeminiQuotaExceededError extends Error {
  constructor(message = "Gemini AI quota exceeded. Please try again shortly.") {
    super(message);
    this.name = "GeminiQuotaExceededError";
  }
}

export class GeminiPayloadTooLargeError extends Error {
  constructor(message = "Combined attachments exceed the 18 MB AI processing limit. Send fewer or smaller files.") {
    super(message);
    this.name = "GeminiPayloadTooLargeError";
  }
}

function isGeminiQuotaError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status = (err as { status?: number }).status;
  if (status === 429) return true;
  const msg = String((err as { message?: string }).message || "");
  return msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota");
}

function sanitizeGeminiJson(rawObj: unknown, expectedPaths: string[]): unknown {
  if (!rawObj || typeof rawObj !== "object") return rawObj;
  const obj = { ...(rawObj as Record<string, unknown>) };
  if (typeof obj.confidence === "number" && Number.isFinite(obj.confidence)) {
    obj.confidence = Math.max(0, Math.min(1, obj.confidence));
  }
  if (obj.key_points && typeof obj.key_points === "object") {
    const kp = { ...(obj.key_points as Record<string, unknown>) };
    for (const k of ["mr", "hi", "en"] as const) {
      if (Array.isArray(kp[k])) {
        kp[k] = kp[k].slice(0, 3).map((x) => String(x));
      }
    }
    obj.key_points = kp;
  }
  if (expectedPaths.length > 0 && Array.isArray(obj.attachment_summaries)) {
    const rawList = obj.attachment_summaries as Array<{
      path?: string;
      unreadable?: boolean;
      summary?: { mr?: string; hi?: string; en?: string };
    }>;
    obj.attachment_summaries = expectedPaths.map((p, idx) => {
      const match =
        rawList.find((item) => item?.path === p) ||
        rawList.find((item) => item?.path && p.endsWith(item.path)) ||
        rawList[idx];
      return {
        path: p,
        unreadable: Boolean(match?.unreadable),
        summary: {
          mr: String(match?.summary?.mr || ""),
          hi: String(match?.summary?.hi || ""),
          en: String(match?.summary?.en || ""),
        },
      };
    });
  } else if (expectedPaths.length === 0) {
    obj.attachment_summaries = [];
  }
  return obj;
}

const LocalizedStringSchema = z.object({
  mr: z.string(),
  hi: z.string(),
  en: z.string(),
});

export const GeminiPrepareOutputSchema = z.object({
  audio_quality: z.enum(["clear", "noisy_unclear", "silent"]),
  confidence: z.number().min(0).max(1),
  detected_language: z.enum(["mr", "hi", "en"]),
  raw_transcript: z.string(),
  clean_text: z.string(),
  contains_numbers_dates_or_amounts: z.boolean(),
  spoken_number_confirmation: LocalizedStringSchema,
  key_points: z.object({
    mr: z.array(z.string()).max(3),
    hi: z.array(z.string()).max(3),
    en: z.array(z.string()).max(3),
  }),
  translations: LocalizedStringSchema,
  attachment_summaries: z.array(
    z.object({
      path: z.string(),
      unreadable: z.boolean(),
      summary: LocalizedStringSchema,
    })
  ),
});

export type GeminiPrepareOutput = z.infer<typeof GeminiPrepareOutputSchema>;

const GEMINI_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    audio_quality: {
      type: Type.STRING,
      enum: ["clear", "noisy_unclear", "silent"],
    },
    confidence: { type: Type.NUMBER },
    detected_language: {
      type: Type.STRING,
      enum: ["mr", "hi", "en"],
    },
    raw_transcript: { type: Type.STRING },
    clean_text: { type: Type.STRING },
    contains_numbers_dates_or_amounts: { type: Type.BOOLEAN },
    spoken_number_confirmation: {
      type: Type.OBJECT,
      properties: {
        mr: { type: Type.STRING },
        hi: { type: Type.STRING },
        en: { type: Type.STRING },
      },
      required: ["mr", "hi", "en"],
    },
    key_points: {
      type: Type.OBJECT,
      properties: {
        mr: { type: Type.ARRAY, items: { type: Type.STRING } },
        hi: { type: Type.ARRAY, items: { type: Type.STRING } },
        en: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ["mr", "hi", "en"],
    },
    translations: {
      type: Type.OBJECT,
      properties: {
        mr: { type: Type.STRING },
        hi: { type: Type.STRING },
        en: { type: Type.STRING },
      },
      required: ["mr", "hi", "en"],
    },
    attachment_summaries: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          path: { type: Type.STRING },
          unreadable: { type: Type.BOOLEAN },
          summary: {
            type: Type.OBJECT,
            properties: {
              mr: { type: Type.STRING },
              hi: { type: Type.STRING },
              en: { type: Type.STRING },
            },
            required: ["mr", "hi", "en"],
          },
        },
        required: ["path", "unreadable", "summary"],
      },
    },
  },
  required: [
    "audio_quality",
    "confidence",
    "detected_language",
    "raw_transcript",
    "clean_text",
    "contains_numbers_dates_or_amounts",
    "spoken_number_confirmation",
    "key_points",
    "translations",
    "attachment_summaries",
  ],
};

function buildPrompt(params: {
  typedText?: string | null;
  preferredLanguage: Lang;
  hasAudio: boolean;
  attachmentPaths: string[];
}): string {
  const attachmentList =
    params.attachmentPaths.length > 0
      ? params.attachmentPaths.map((p, i) => `${i + 1}. "${p}"`).join("\n")
      : "None";

  return `You are ShalaVaani's multimodal school communication assistant for teachers and parents in India.
Analyze the provided inputs (audio recording, typed text, photos, and/or PDF circular) and return ONE strict JSON object matching the schema.

CONTEXT:
- Sender preferred language: ${params.preferredLanguage}
- Has audio recording: ${params.hasAudio ? "yes" : "no"}
- Typed text provided: ${params.typedText ? JSON.stringify(params.typedText) : "none"}
- Attachment paths in exact order attached:
${attachmentList}

STRICT DOMAIN & QUALITY RULES:
1. Expect Marathi (including Western Maharashtra accents), Hindi, and English code-mixed in the same sentence. Recognize school vocabulary: fees/फी, form/फॉर्म, PTM, exam/परीक्षा, timetable/वेळापत्रक, holiday/सुट्टी/छुट्टी, homework, uniform/गणवेश/वर्दी, report card, signed, tomorrow/उद्या/कल, Monday–Sunday/सोमवार–रविवार.
2. Audio quality assessment:
   - If no audio was provided (text/attachments only), set audio_quality="clear", confidence=1.0, and transcribe/clean the typed text or attachment summary.
   - If audio has no audible speech, set audio_quality="silent" and confidence=0.1.
   - If audio is noisy, garbled, unintelligible, or has fewer than 2 meaningful words, set audio_quality="noisy_unclear" and confidence < 0.70.
3. Normalize spelling variants (udya/udyaa/kal, Shukravar/Friday, fees/fi) in clean_text before translating into natural, warm, respectful Marathi (mr), Hindi (hi), and simple Indian English (en).
4. key_points: Maximum 3 short actionable lines in mr, hi, and en stating what the parent must do and by when. If no action is required (e.g. a simple acknowledgement like "Understood"), return [] for each language. NEVER invent dates, rupee amounts, or instructions not present in the source.
5. Numbers, dates, or amounts: If the message or attachments mention any numbers, dates, times, or rupee amounts, set contains_numbers_dates_or_amounts=true and populate spoken_number_confirmation in mr, hi, and en reading them in BOTH words and numerals (example: "पाचशे, 500 रुपये, शुक्रवार"). Otherwise set contains_numbers_dates_or_amounts=false and empty strings "".
6. Photos & PDFs:
   - For photos of handwritten notes, timetables, or tables: transcribe and read rows chronologically in order inside the summary and translations.
   - For PDFs (digital or scanned): summarize in 2–4 simple, parent-friendly sentences in mr, hi, and en.
   - Preserve the exact "path" string from the attachment list above in attachment_summaries.
   - If any image or PDF is blurry, too dark, cut off, or unreadable, set unreadable=true and all three summary strings to "".
   - If there is no typed text or audio, set clean_text and translations using a concise synthesis of the readable attachments.`;
}

export async function prepareMessageWithGemini(input: {
  originalAudioPath?: string | null;
  typedText?: string | null;
  preferredLanguage: Lang;
  attachmentPaths: string[];
}): Promise<{ data: GeminiPrepareOutput; isUntranslatedFallback: boolean }> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new GeminiKeyMissingError();
  }

  const ai = new GoogleGenAI({ apiKey });
  const model = process.env.GEMINI_TEXT_MODEL || "gemini-3.5-flash-lite";

  const parts: Array<
    | { text: string }
    | { inlineData: { data: string; mimeType: string } }
  > = [];

  let hasAudio = false;
  let totalBytes = 0;
  const MAX_TOTAL_INLINE_BYTES = 18 * 1024 * 1024;
  if (input.originalAudioPath) {
    const audioBuf = await readUploadedBuffer(input.originalAudioPath);
    if (audioBuf && audioBuf.length > 0) {
      totalBytes += audioBuf.length;
      if (totalBytes > MAX_TOTAL_INLINE_BYTES) {
        throw new GeminiPayloadTooLargeError();
      }
      hasAudio = true;
      parts.push({
        inlineData: {
          data: audioBuf.toString("base64"),
          mimeType: getMimeFromRelativePath(input.originalAudioPath),
        },
      });
    }
  }

  for (const attPath of input.attachmentPaths) {
    const buf = await readUploadedBuffer(attPath);
    if (buf && buf.length > 0) {
      totalBytes += buf.length;
      if (totalBytes > MAX_TOTAL_INLINE_BYTES) {
        throw new GeminiPayloadTooLargeError();
      }
      parts.push({
        inlineData: {
          data: buf.toString("base64"),
          mimeType: getMimeFromRelativePath(attPath),
        },
      });
    }
  }

  const basePrompt = buildPrompt({
    typedText: input.typedText,
    preferredLanguage: input.preferredLanguage,
    hasAudio,
    attachmentPaths: input.attachmentPaths,
  });

  parts.unshift({ text: basePrompt });

  for (let attempt = 0; attempt < 2; attempt++) {
    const attemptParts =
      attempt === 0
        ? parts
        : [
            ...parts,
            {
              text: "IMPORTANT: Your previous JSON failed strict schema validation. Return ONLY valid JSON matching every required property and type.",
            },
          ];

    let response;
    try {
      response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: attemptParts }],
        config: {
          responseMimeType: "application/json",
          responseSchema: GEMINI_RESPONSE_SCHEMA,
          temperature: 0.2,
        },
      });
    } catch (err) {
      if (isGeminiQuotaError(err)) {
        throw new GeminiQuotaExceededError();
      }
      throw err;
    }

    const rawText = (response.text || "").trim();
    const cleanJsonText = rawText
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");

    try {
      const jsonObj = sanitizeGeminiJson(
        JSON.parse(cleanJsonText),
        input.attachmentPaths
      );
      const parsed = GeminiPrepareOutputSchema.safeParse(jsonObj);
      if (parsed.success) {
        return {
          data: parsed.data,
          isUntranslatedFallback: false,
        };
      }
      console.warn(
        `Gemini Zod validation attempt ${attempt + 1} failed:`,
        parsed.error.flatten()
      );
    } catch (parseErr) {
      console.warn(`Gemini JSON parse attempt ${attempt + 1} failed:`, parseErr);
    }
  }

  // Safe fallback after 2 failed schema validations: never expose raw JSON syntax
  const typedFallback = (input.typedText || "").trim();
  const fallbackText =
    typedFallback || (input.attachmentPaths.length > 0 ? "Attachment" : "Voice message");

  return {
    isUntranslatedFallback: true,
    data: {
      audio_quality: hasAudio && !typedFallback ? "noisy_unclear" : "clear",
      confidence: hasAudio && !typedFallback ? 0.5 : 0.7,
      detected_language: input.preferredLanguage,
      raw_transcript: fallbackText,
      clean_text: fallbackText,
      contains_numbers_dates_or_amounts: false,
      spoken_number_confirmation: { mr: "", hi: "", en: "" },
      key_points: { mr: [], hi: [], en: [] },
      translations: {
        mr: fallbackText,
        hi: fallbackText,
        en: fallbackText,
      },
      attachment_summaries: input.attachmentPaths.map((p) => ({
        path: p,
        unreadable: false,
        summary: { mr: "", hi: "", en: "" },
      })),
    },
  };
}
