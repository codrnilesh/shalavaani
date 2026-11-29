import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { checkThreadAccess } from "@/lib/authz";
import { jsonError } from "@/lib/apiError";

const LocalizedMapSchema = z.object({
  mr: z.string(),
  hi: z.string(),
  en: z.string(),
});

const SendMessageSchema = z.object({
  thread_id: z.string().uuid(),
  original_text: z.string().trim().min(1),
  original_language: z.enum(["mr", "hi", "en"]),
  original_audio_path: z.string().min(1).nullable().optional(),
  translated_text: LocalizedMapSchema,
  key_points: z
    .object({
      mr: z.array(z.string()),
      hi: z.array(z.string()),
      en: z.array(z.string()),
    })
    .default({ mr: [], hi: [], en: [] }),
  attachments: z
    .array(
      z.object({
        path: z.string().min(1),
        mime_type: z.string().min(1),
        file_name: z.string().min(1),
        ai_summary: LocalizedMapSchema,
        unreadable: z.boolean().default(false),
      })
    )
    .default([]),
  spoken_number_confirmation: LocalizedMapSchema.nullable().optional(),
  is_untranslated_fallback: z.boolean().optional().default(false),
  preview_audio_path: z.string().min(1).nullable().optional(),
  preview_language: z.enum(["mr", "hi", "en"]).optional(),
  is_parent_confirmation_audio: z.boolean().optional().default(false),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const body = await req.json().catch(() => null);
    const parsed = SendMessageSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid message payload.", "INVALID_INPUT", 400);
    }

    const data = parsed.data;
    const access = await checkThreadAccess(session, data.thread_id);
    if (!access || !access.allowed || !access.canPost) {
      return jsonError("You cannot post to this thread.", "FORBIDDEN", 403);
    }

    // Enforce unreadable attachment guard server-side too
    if (data.attachments.some((a) => a.unreadable)) {
      return jsonError(
        "Unreadable attachment must be retaken before sending.",
        "UNREADABLE_ATTACHMENT",
        400
      );
    }

    const ttsAudioPaths: Record<string, string> = {};
    if (
      data.preview_audio_path &&
      data.preview_language &&
      !data.is_parent_confirmation_audio
    ) {
      ttsAudioPaths[data.preview_language] = data.preview_audio_path;
    }

    const insertRes = await dbQuery(
      `INSERT INTO messages (
         thread_id,
         sender_id,
         original_text,
         original_language,
         original_audio_path,
         translated_text,
         tts_audio_paths,
         key_points,
         attachments,
         spoken_number_confirmation,
         is_untranslated_fallback
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11)
       RETURNING *`,
      [
        data.thread_id,
        session.userId,
        data.original_text,
        data.original_language,
        data.original_audio_path ?? null,
        JSON.stringify(data.translated_text),
        JSON.stringify(ttsAudioPaths),
        JSON.stringify(data.key_points),
        JSON.stringify(data.attachments),
        data.spoken_number_confirmation ? JSON.stringify(data.spoken_number_confirmation) : null,
        data.is_untranslated_fallback,
      ]
    );

    const createdMessage = insertRes.rows[0];

    // Create message_receipts for target parent(s)
    if (access.threadType === "notice") {
      await dbQuery(
        `INSERT INTO message_receipts (message_id, parent_id, status)
         SELECT DISTINCT $1::uuid, e.parent_id, 'sent'
         FROM enrollments e
         WHERE e.class_id = $2 AND e.status = 'approved'
         ON CONFLICT (message_id, parent_id) DO NOTHING`,
        [createdMessage.id, access.classId]
      );
    } else if (access.threadType === "private") {
      if (access.isTeacherOwner && access.enrollmentParentId) {
        await dbQuery(
          `INSERT INTO message_receipts (message_id, parent_id, status)
           VALUES ($1, $2, 'sent')
           ON CONFLICT (message_id, parent_id) DO NOTHING`,
          [createdMessage.id, access.enrollmentParentId]
        );
      } else if (access.isApprovedParent) {
        // Parent replied in private thread: mark prior teacher messages in this class as replied
        await dbQuery(
          `UPDATE message_receipts mr
           SET status = 'replied',
               replied_at = COALESCE(replied_at, now())
           FROM messages m
           JOIN threads t ON t.id = m.thread_id
           WHERE mr.message_id = m.id
             AND t.class_id = $1
             AND mr.parent_id = $2
             AND m.sender_id <> $2
             AND mr.status <> 'replied'`,
          [access.classId, session.userId]
        );
      }
    }

    return NextResponse.json({ message: createdMessage }, { status: 201 });
  } catch (err) {
    console.error("POST /api/messages/send error:", err);
    return jsonError("Failed to send message.", "SEND_FAILED", 500);
  }
}
