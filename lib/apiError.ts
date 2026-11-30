import { NextResponse } from "next/server";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_RE.test(value.trim());
}

export function jsonError(error: string, code: string, status: number) {
  return NextResponse.json({ error, code }, { status });
}

export const KEY_NOT_SET_ERROR =
  "GEMINI_API_KEY not set. Add a free Google AI Studio key in .env to enable live voice, translation, and TTS.";

export function getGeminiApiKey(): string | null {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key || key === "your-google-ai-studio-api-key") {
    return null;
  }
  return key;
}

export function keyNotSetResponse() {
  return jsonError(KEY_NOT_SET_ERROR, "KEY_NOT_SET", 503);
}
