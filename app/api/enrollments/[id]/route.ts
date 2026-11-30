import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { isValidUuid, jsonError } from "@/lib/apiError";

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    if (!isValidUuid(params.id)) {
      return jsonError("Invalid enrollment ID.", "INVALID_ID", 400);
    }

    const res = await dbQuery<{
      id: string;
      class_id: string;
      parent_id: string;
      teacher_id: string;
    }>(
      `SELECT e.id, e.class_id, e.parent_id, c.teacher_id
       FROM enrollments e
       JOIN classes c ON c.id = e.class_id
       WHERE e.id = $1`,
      [params.id]
    );

    if (res.rows.length === 0) {
      return jsonError("Enrollment not found.", "NOT_FOUND", 404);
    }

    const row = res.rows[0];
    const isParentOwner = row.parent_id === session.userId;
    const isTeacherOwner = row.teacher_id === session.userId;

    if (!isParentOwner && !isTeacherOwner) {
      return jsonError("Access denied.", "FORBIDDEN", 403);
    }

    await dbQuery(`DELETE FROM enrollments WHERE id = $1`, [params.id]);

    // If this parent has no remaining active enrollments in this class, clean up class notice receipts
    const remaining = await dbQuery<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM enrollments
       WHERE class_id = $1 AND parent_id = $2 AND status IN ('pending', 'approved')`,
      [row.class_id, row.parent_id]
    );

    if ((remaining.rows[0]?.count || 0) === 0) {
      await dbQuery(
        `DELETE FROM message_receipts mr
         USING messages m, threads t
         WHERE mr.message_id = m.id
           AND m.thread_id = t.id
           AND t.class_id = $1
           AND mr.parent_id = $2`,
        [row.class_id, row.parent_id]
      );
    }

    return NextResponse.json({
      ok: true,
      removed_by: isTeacherOwner ? "teacher" : "parent",
    });
  } catch (err) {
    console.error("DELETE /api/enrollments/[id] error:", err);
    return jsonError("Failed to remove enrollment.", "ENROLLMENT_DELETE_FAILED", 500);
  }
}
