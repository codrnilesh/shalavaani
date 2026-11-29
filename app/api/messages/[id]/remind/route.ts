import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { checkMessageAccess } from "@/lib/authz";
import { jsonError } from "@/lib/apiError";

export async function POST(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const access = await checkMessageAccess(session, params.id);
    if (!access || !access.isTeacherOwner) {
      return jsonError("Only the class teacher can send reminders.", "FORBIDDEN", 403);
    }

    const res = await dbQuery<{ parent_id: string }>(
      `UPDATE message_receipts
       SET last_reminded_at = now()
       WHERE message_id = $1
         AND status IN ('sent', 'delivered')
         AND last_reminded_at IS NULL
       RETURNING parent_id`,
      [params.id]
    );

    return NextResponse.json({
      reminded_count: res.rows.length,
    });
  } catch (err) {
    console.error("POST /api/messages/[id]/remind error:", err);
    return jsonError("Failed to send reminders.", "REMIND_FAILED", 500);
  }
}
