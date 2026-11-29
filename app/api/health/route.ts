import { NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getGeminiApiKey } from "@/lib/apiError";

export const dynamic = "force-dynamic";

export async function GET() {
  const aiKeyConfigured = Boolean(getGeminiApiKey());
  const ttsProvider = (process.env.TTS_PROVIDER || "gemini").toLowerCase();

  try {
    await dbQuery("SELECT 1");
    return NextResponse.json({
      status: "ok",
      db: "connected",
      ai_key_configured: aiKeyConfigured,
      tts_provider: ttsProvider,
    });
  } catch (err) {
    console.error("Health check DB error:", err);
    return NextResponse.json(
      {
        status: "degraded",
        db: "disconnected",
        ai_key_configured: aiKeyConfigured,
        tts_provider: ttsProvider,
      },
      { status: 503 }
    );
  }
}
