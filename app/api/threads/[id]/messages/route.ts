import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { checkThreadAccess } from "@/lib/authz";
import { isValidUuid, jsonError } from "@/lib/apiError";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const threadId = params.id;
    if (!isValidUuid(threadId)) {
      return jsonError("Invalid thread ID.", "INVALID_ID", 400);
    }
    const access = await checkThreadAccess(session, threadId);
    if (!access || !access.allowed) {
      return jsonError("Access denied to this thread.", "FORBIDDEN", 403);
    }

    // If parent is viewing, mark any 'sent' receipts in this thread as 'delivered'
    if (access.isApprovedParent && !access.isTeacherOwner) {
      await dbQuery(
        `UPDATE message_receipts mr
         SET status = 'delivered'
         FROM messages m
         WHERE mr.message_id = m.id
           AND m.thread_id = $1
           AND mr.parent_id = $2
           AND mr.status = 'sent'`,
        [threadId, session.userId]
      );
    }

    const messagesRes = await dbQuery(
      `SELECT
         m.*,
         u.role AS sender_role,
         u.salutation AS sender_salutation,
         u.name AS sender_name,
         rm.translated_text AS reply_to_translated_text,
         rm.original_text AS reply_to_original_text
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_message_id
       WHERE m.thread_id = $1
       ORDER BY m.created_at DESC`,
      [threadId]
    );

    const messages = messagesRes.rows;

    if (access.isTeacherOwner) {
      // Load receipt summary for each teacher-sent message
      const msgIds = messages.map((m) => m.id);
      if (msgIds.length > 0) {
        const receiptsRes = await dbQuery<{
          message_id: string;
          parent_id: string;
          status: string;
          last_reminded_at: string | null;
          parent_salutation: string | null;
          parent_name: string | null;
          child_name: string;
        }>(
          `SELECT DISTINCT ON (mr.message_id, mr.parent_id)
             mr.message_id,
             mr.parent_id,
             mr.status,
             mr.last_reminded_at,
             pu.salutation AS parent_salutation,
             pu.name AS parent_name,
             COALESCE(e.child_name, '') AS child_name
           FROM message_receipts mr
           JOIN users pu ON pu.id = mr.parent_id
           JOIN enrollments e ON e.parent_id = mr.parent_id AND e.class_id = $2 AND e.status = 'approved'
           WHERE mr.message_id = ANY($1::uuid[])
           ORDER BY mr.message_id, mr.parent_id, e.created_at ASC`,
          [msgIds, access.classId]
        );

        const grouped = new Map<
          string,
          Array<{
            parent_id: string;
            parent_salutation: string | null;
            parent_name: string | null;
            child_name: string;
            status: string;
            last_reminded_at: string | null;
          }>
        >();

        for (const r of receiptsRes.rows) {
          const list = grouped.get(r.message_id) || [];
          list.push({
            parent_id: r.parent_id,
            parent_salutation: r.parent_salutation,
            parent_name: r.parent_name,
            child_name: r.child_name,
            status: r.status,
            last_reminded_at: r.last_reminded_at,
          });
          grouped.set(r.message_id, list);
        }

        for (const msg of messages) {
          const list = grouped.get(msg.id) || [];
          const heardCount = list.filter(
            (x) => x.status === "heard" || x.status === "replied"
          ).length;
          msg.receipt_summary = {
            total: list.length,
            heard_count: heardCount,
            unheard_parents: list.filter(
              (x) => x.status !== "heard" && x.status !== "replied"
            ),
          };
        }
      }
    } else if (access.isApprovedParent) {
      const msgIds = messages.map((m) => m.id);
      if (msgIds.length > 0) {
        const myReceiptsRes = await dbQuery<{ message_id: string; status: string }>(
          `SELECT message_id, status
           FROM message_receipts
           WHERE message_id = ANY($1::uuid[])
             AND parent_id = $2`,
          [msgIds, session.userId]
        );
        const statusMap = new Map<string, string>();
        for (const r of myReceiptsRes.rows) {
          statusMap.set(r.message_id, r.status);
        }
        for (const msg of messages) {
          msg.my_receipt_status = statusMap.get(msg.id) || null;
        }
      }
    }

    return NextResponse.json({
      thread_id: threadId,
      thread_type: access.threadType,
      can_post: access.canPost,
      messages,
    });
  } catch (err) {
    console.error("GET /api/threads/[id]/messages error:", err);
    return jsonError("Failed to fetch thread messages.", "THREAD_FETCH_FAILED", 500);
  }
}
