import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const res = await dbQuery<{
      id: string;
      parent_id: string;
      teacher_id: string;
    }>(
      `SELECT e.id, e.parent_id, c.teacher_id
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

    return NextResponse.json({
      ok: true,
      removed_by: isTeacherOwner ? "teacher" : "parent",
    });
  } catch (err) {
    console.error("DELETE /api/enrollments/[id] error:", err);
    return jsonError("Failed to remove enrollment.", "ENROLLMENT_DELETE_FAILED", 500);
  }
}
