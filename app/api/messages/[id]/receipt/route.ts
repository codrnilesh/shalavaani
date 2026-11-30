import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { checkMessageAccess } from "@/lib/authz";
import { isValidUuid, jsonError } from "@/lib/apiError";

const ReceiptSchema = z.object({
  status: z.enum(["delivered", "heard"]),
});

export async function POST(
  req: NextRequest,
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
    if (!access || !access.allowed || !access.isApprovedParent || access.isTeacherOwner) {
      return jsonError("Only approved parents can update receipts.", "FORBIDDEN", 403);
    }
    if (access.messageSenderId === session.userId) {
      return jsonError("Cannot mark your own message as heard.", "FORBIDDEN", 403);
    }

    const body = await req.json().catch(() => null);
    const parsed = ReceiptSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid receipt status.", "INVALID_INPUT", 400);
    }

    const nextStatus = parsed.data.status;

    const res = await dbQuery(
      `INSERT INTO message_receipts (message_id, parent_id, status, heard_at)
       VALUES ($1, $2, $3, CASE WHEN $3 = 'heard' THEN now() ELSE NULL END)
       ON CONFLICT (message_id, parent_id)
       DO UPDATE SET
         status = CASE
           WHEN message_receipts.status = 'replied' THEN 'replied'
           WHEN message_receipts.status = 'heard' AND EXCLUDED.status = 'delivered' THEN 'heard'
           ELSE EXCLUDED.status
         END,
         heard_at = CASE
           WHEN EXCLUDED.status = 'heard' THEN COALESCE(message_receipts.heard_at, now())
           ELSE message_receipts.heard_at
         END
       RETURNING *`,
      [params.id, session.userId, nextStatus]
    );

    return NextResponse.json({ receipt: res.rows[0] });
  } catch (err) {
    console.error("POST /api/messages/[id]/receipt error:", err);
    return jsonError("Failed to update receipt.", "RECEIPT_FAILED", 500);
  }
}
