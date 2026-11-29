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
  if (input.originalAudioPath) {
    const audioBuf = await readUploadedBuffer(input.originalAudioPath);
    if (audioBuf && audioBuf.length > 0) {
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

  let lastRawText = "";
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

    const response = await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts: attemptParts }],
      config: {
        responseMimeType: "application/json",
        responseSchema: GEMINI_RESPONSE_SCHEMA,
        temperature: 0.2,
      },
    });

    const rawText = response.text || "";
    lastRawText = rawText;

    try {
      const jsonObj = JSON.parse(rawText);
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

  // Fallback after 2 failed schema validations
  const fallbackText =
    (input.typedText || "").trim() ||
    lastRawText.slice(0, 400).trim() ||
    "Voice message";

  return {
    isUntranslatedFallback: true,
    data: {
      audio_quality: "clear",
      confidence: 0.7,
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
