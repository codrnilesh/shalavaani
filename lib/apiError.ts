import { NextResponse } from "next/server";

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
