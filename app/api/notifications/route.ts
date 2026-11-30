import { NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const res = await dbQuery(
      `SELECT id, user_id, type, title, body, class_id, thread_id, is_read, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 40`,
      [session.userId]
    );

    const unreadCount = res.rows.filter((r) => !r.is_read).length;

    return NextResponse.json({
      notifications: res.rows,
      unread_count: unreadCount,
    });
  } catch (err) {
    console.error("GET /api/notifications error:", err);
    return jsonError("Failed to fetch notifications.", "NOTIFICATIONS_FAILED", 500);
  }
}
