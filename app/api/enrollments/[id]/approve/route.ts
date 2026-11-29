import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";

const ApproveSchema = z.object({
  action: z.enum(["approve", "reject"]).optional().default("approve"),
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

    const enrollmentId = params.id;
    const body = await req.json().catch(() => ({}));
    const parsed = ApproveSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid action.", "INVALID_INPUT", 400);
    }

    const checkRes = await dbQuery<{
      id: string;
      class_id: string;
      teacher_id: string;
      status: string;
    }>(
      `SELECT e.id, e.class_id, c.teacher_id, e.status
       FROM enrollments e
       JOIN classes c ON c.id = e.class_id
       WHERE e.id = $1`,
      [enrollmentId]
    );

    if (checkRes.rows.length === 0) {
      return jsonError("Enrollment not found.", "NOT_FOUND", 404);
    }

    const row = checkRes.rows[0];
    if (row.teacher_id !== session.userId) {
      return jsonError("You do not own this class.", "FORBIDDEN", 403);
    }

    if (parsed.data.action === "reject") {
      const updated = await dbQuery(
        `UPDATE enrollments
         SET status = 'rejected'
         WHERE id = $1
         RETURNING *`,
        [enrollmentId]
      );
      return NextResponse.json({ enrollment: updated.rows[0], private_thread_id: null });
    }

    const updated = await dbQuery(
      `UPDATE enrollments
       SET status = 'approved',
           approved_at = COALESCE(approved_at, now())
       WHERE id = $1
       RETURNING *`,
      [enrollmentId]
    );

    const threadRes = await dbQuery<{ id: string }>(
      `INSERT INTO threads (class_id, type, enrollment_id)
       VALUES ($1, 'private', $2)
       ON CONFLICT (enrollment_id) WHERE type = 'private'
       DO UPDATE SET enrollment_id = EXCLUDED.enrollment_id
       RETURNING id`,
      [row.class_id, enrollmentId]
    );

    return NextResponse.json({
      enrollment: updated.rows[0],
      private_thread_id: threadRes.rows[0].id,
    });
  } catch (err) {
    console.error("POST /api/enrollments/[id]/approve error:", err);
    return jsonError("Failed to update enrollment.", "APPROVE_FAILED", 500);
  }
}
