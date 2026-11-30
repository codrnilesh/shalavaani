import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { isValidUuid, jsonError } from "@/lib/apiError";

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const body = await req.json().catch(() => ({}));
    const notificationId =
      typeof body?.id === "string" && body.id.length > 0 ? body.id : null;

    if (notificationId && !isValidUuid(notificationId)) {
      return jsonError("Invalid notification ID.", "INVALID_ID", 400);
    }

    if (notificationId) {
      await dbQuery(
        `UPDATE notifications
         SET is_read = true
         WHERE id = $1 AND user_id = $2`,
        [notificationId, session.userId]
      );
    } else {
      await dbQuery(
        `UPDATE notifications
         SET is_read = true
         WHERE user_id = $1 AND is_read = false`,
        [session.userId]
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/notifications/read error:", err);
    return jsonError("Failed to mark notifications read.", "NOTIF_READ_FAILED", 500);
  }
}
