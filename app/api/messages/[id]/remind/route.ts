import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { checkMessageAccess } from "@/lib/authz";
import { isValidUuid, jsonError } from "@/lib/apiError";
import { createNotification } from "@/lib/notifications";
import type { Lang, LocalizedTextMap } from "@/lib/types";

export async function POST(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    if (!isValidUuid(params.id)) {
      return jsonError("Invalid message ID.", "INVALID_ID", 400);
    }

    const access = await checkMessageAccess(session, params.id);
    if (!access || !access.isTeacherOwner) {
      return jsonError("Only the class teacher can send reminders.", "FORBIDDEN", 403);
    }

    const res = await dbQuery<{ parent_id: string }>(
      `UPDATE message_receipts mr
       SET last_reminded_at = now()
       WHERE mr.message_id = $1
         AND mr.status IN ('sent', 'delivered')
         AND (mr.last_reminded_at IS NULL OR mr.last_reminded_at < now() - interval '12 hours')
         AND EXISTS (
           SELECT 1 FROM enrollments e
           WHERE e.class_id = $2
             AND e.parent_id = mr.parent_id
             AND e.status = 'approved'
         )
       RETURNING mr.parent_id`,
      [params.id, access.classId]
    );

    if (res.rows.length > 0) {
      const msgInfo = await dbQuery<{
        translated_text: LocalizedTextMap;
        original_text: string;
        class_name: string;
      }>(
        `SELECT m.translated_text, m.original_text, c.name AS class_name
         FROM messages m
         JOIN threads t ON t.id = m.thread_id
         JOIN classes c ON c.id = t.class_id
         WHERE m.id = $1`,
        [params.id]
      );
      const info = msgInfo.rows[0];
      if (info) {
        const parentIds = res.rows.map((r) => r.parent_id);
        const parentsRes = await dbQuery<{ id: string; preferred_language: Lang }>(
          `SELECT id, preferred_language FROM users WHERE id = ANY($1::uuid[])`,
          [parentIds]
        );
        for (const p of parentsRes.rows) {
          const snippet = (info.translated_text?.[p.preferred_language] || info.original_text).slice(0, 120);
          await createNotification({
            userId: p.id,
            type: "notice_reminder",
            title: `${info.class_name} • Reminder`,
            body: snippet,
            classId: access.classId,
            threadId: access.threadId,
          }).catch(() => {});
        }
      }
    }

    return NextResponse.json({
      reminded_count: res.rows.length,
    });
  } catch (err) {
    console.error("POST /api/messages/[id]/remind error:", err);
    return jsonError("Failed to send reminders.", "REMIND_FAILED", 500);
  }
}
