import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";

const UpdateChildSchema = z.object({
  name: z.string().trim().min(1).max(100),
  roll_number: z.string().trim().max(30).optional().default(""),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateChildSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Child name is required.", "INVALID_INPUT", 400);
    }

    const res = await dbQuery(
      `UPDATE children
       SET name = $1, roll_number = $2
       WHERE id = $3 AND parent_id = $4
       RETURNING *`,
      [parsed.data.name, parsed.data.roll_number, params.id, session.userId]
    );

    if (res.rows.length === 0) {
      return jsonError("Child profile not found.", "NOT_FOUND", 404);
    }

    await dbQuery(
      `UPDATE enrollments
       SET child_name = $1,
           roll_number = CASE WHEN $2 <> '' THEN $2 ELSE roll_number END
       WHERE child_id = $3 AND parent_id = $4`,
      [parsed.data.name, parsed.data.roll_number, params.id, session.userId]
    );

    return NextResponse.json({ child: res.rows[0] });
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr?.code === "23505") {
      return jsonError(
        "Another enrollment with the same child name and roll number already exists in that class.",
        "DUPLICATE_ENROLLMENT",
        409
      );
    }
    console.error("PATCH /api/children/[id] error:", err);
    return jsonError("Failed to update child profile.", "CHILD_UPDATE_FAILED", 500);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const childRes = await dbQuery<{
      id: string;
      parent_id: string;
      name: string;
      roll_number: string;
    }>(
      `SELECT id, parent_id, name, roll_number
       FROM children
       WHERE id = $1 AND parent_id = $2`,
      [params.id, session.userId]
    );

    if (childRes.rows.length === 0) {
      return jsonError("Child profile not found.", "NOT_FOUND", 404);
    }

    // Must have 0 active (pending or approved) class enrollments before deletion
    const activeEnrollRes = await dbQuery<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM enrollments
       WHERE child_id = $1 AND status IN ('pending', 'approved')`,
      [params.id]
    );

    if ((activeEnrollRes.rows[0]?.count || 0) > 0) {
      return jsonError(
        "This child is enrolled in one or more classes. Leave all classes or ask the teacher to remove them first.",
        "CHILD_ENROLLED",
        409
      );
    }

    // Remove any rejected historical enrollment references so FK allows deletion
    await dbQuery(`DELETE FROM enrollments WHERE child_id = $1`, [params.id]);
    await dbQuery(`DELETE FROM children WHERE id = $1 AND parent_id = $2`, [
      params.id,
      session.userId,
    ]);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/children/[id] error:", err);
    return jsonError("Failed to delete child profile.", "CHILD_DELETE_FAILED", 500);
  }
}
