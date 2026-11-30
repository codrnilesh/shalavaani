import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery, ensureSchema, getPool } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { checkThreadAccess } from "@/lib/authz";
import { jsonError } from "@/lib/apiError";
import { createNotification } from "@/lib/notifications";
import { formatPersonName } from "@/lib/salutation";
import { isStoragePathOwnedByUser } from "@/lib/storage";
import type { Lang } from "@/lib/types";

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
  reply_to_message_id: z.string().uuid().nullable().optional(),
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
    if (
      (data.original_audio_path &&
        !isStoragePathOwnedByUser(data.original_audio_path, session.userId)) ||
      (data.preview_audio_path &&
        !isStoragePathOwnedByUser(data.preview_audio_path, session.userId)) ||
      data.attachments.some((a) => !isStoragePathOwnedByUser(a.path, session.userId))
    ) {
      return jsonError("Invalid attachment or audio path.", "FORBIDDEN", 403);
    }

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

    let validReplyToId: string | null = null;
    if (data.reply_to_message_id) {
      const replyCheck = await dbQuery<{ id: string }>(
        `SELECT id FROM messages WHERE id = $1 AND thread_id = $2`,
        [data.reply_to_message_id, data.thread_id]
      );
      if (!replyCheck.rows[0]) {
        return jsonError(
          "Replied-to message was not found in this thread.",
          "INVALID_REPLY_TARGET",
          400
        );
      }
      validReplyToId = replyCheck.rows[0].id;
    }

    await ensureSchema();
    const client = await getPool().connect();
    let createdMessage;
    try {
      await client.query("BEGIN");
      const insertRes = await client.query(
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
           is_untranslated_fallback,
           reply_to_message_id
         )
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12)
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
          validReplyToId,
        ]
      );
      createdMessage = insertRes.rows[0];

      if (access.threadType === "notice") {
        await client.query(
          `INSERT INTO message_receipts (message_id, parent_id, status)
           SELECT DISTINCT $1::uuid, e.parent_id, 'sent'
           FROM enrollments e
           WHERE e.class_id = $2 AND e.status = 'approved'
           ON CONFLICT (message_id, parent_id) DO NOTHING`,
          [createdMessage.id, access.classId]
        );
      } else if (access.threadType === "private") {
        if (access.isTeacherOwner && access.enrollmentParentId) {
          await client.query(
            `INSERT INTO message_receipts (message_id, parent_id, status)
             VALUES ($1, $2, 'sent')
             ON CONFLICT (message_id, parent_id) DO NOTHING`,
            [createdMessage.id, access.enrollmentParentId]
          );
        } else if (access.isApprovedParent) {
          // Parent replied in private thread: mark notices in this class & messages in this thread as replied
          await client.query(
            `UPDATE message_receipts mr
             SET status = 'replied',
                 replied_at = COALESCE(replied_at, now())
             FROM messages m
             JOIN threads t ON t.id = m.thread_id
             WHERE mr.message_id = m.id
               AND t.class_id = $1
               AND (m.thread_id = $3 OR t.type = 'notice')
               AND mr.parent_id = $2
               AND m.sender_id <> $2
               AND mr.status <> 'replied'`,
            [access.classId, session.userId, data.thread_id]
          );
        }
      }
      await client.query("COMMIT");
    } catch (txErr) {
      await client.query("ROLLBACK").catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    // Create notifications asynchronously/after commit
    const senderRes = await dbQuery<{
      salutation: string | null;
      name: string | null;
    }>(`SELECT salutation, name FROM users WHERE id = $1`, [session.userId]);
    const classRes = await dbQuery<{ name: string }>(
      `SELECT name FROM classes WHERE id = $1`,
      [access.classId]
    );
    const className = classRes.rows[0]?.name || "";
    const senderRow = senderRes.rows[0];

    if (access.threadType === "notice") {
      const parentRows = await dbQuery<{
        parent_id: string;
        preferred_language: Lang;
      }>(
        `SELECT DISTINCT e.parent_id, u.preferred_language
         FROM enrollments e
         JOIN users u ON u.id = e.parent_id
         WHERE e.class_id = $1 AND e.status = 'approved'`,
        [access.classId]
      );
      for (const p of parentRows.rows) {
        const sName = formatPersonName(senderRow?.salutation, senderRow?.name, p.preferred_language, "Teacher");
        await createNotification({
          userId: p.parent_id,
          type: "notice",
          title: `${className} • ${sName}`,
          body: (data.translated_text[p.preferred_language] || data.original_text).slice(0, 120),
          classId: access.classId,
          threadId: data.thread_id,
        }).catch(() => {});
      }
    } else if (access.threadType === "private") {
      if (access.isTeacherOwner && access.enrollmentParentId) {
        const pUser = await dbQuery<{ preferred_language: Lang }>(
          `SELECT preferred_language FROM users WHERE id = $1`,
          [access.enrollmentParentId]
        );
        const pLang = pUser.rows[0]?.preferred_language || "mr";
        const sName = formatPersonName(senderRow?.salutation, senderRow?.name, pLang, "Teacher");
        await createNotification({
          userId: access.enrollmentParentId,
          type: "private_message",
          title: `${className} • ${sName}`,
          body: (data.translated_text[pLang] || data.original_text).slice(0, 120),
          classId: access.classId,
          threadId: data.thread_id,
        }).catch(() => {});
      } else if (access.isApprovedParent) {
        const tUser = await dbQuery<{ preferred_language: Lang }>(
          `SELECT preferred_language FROM users WHERE id = $1`,
          [access.teacherId]
        );
        const tLang = tUser.rows[0]?.preferred_language || "mr";
        const sName = formatPersonName(senderRow?.salutation, senderRow?.name, tLang, "Parent");
        await createNotification({
          userId: access.teacherId,
          type: "parent_reply",
          title: `${className} • ${sName}`,
          body: (data.translated_text[tLang] || data.original_text).slice(0, 120),
          classId: access.classId,
          threadId: data.thread_id,
        }).catch(() => {});
      }
    }

    return NextResponse.json({ message: createdMessage }, { status: 201 });
  } catch (err) {
    console.error("POST /api/messages/send error:", err);
    return jsonError("Failed to send message.", "SEND_FAILED", 500);
  }
}
