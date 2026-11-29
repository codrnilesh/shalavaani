import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";

const JoinClassSchema = z.object({
  invite_code: z.string().trim().min(4).max(12),
  child_name: z.string().trim().min(1).max(100),
  roll_number: z.string().trim().min(1).max(30),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const userRes = await dbQuery<{ role: string | null }>(
      `SELECT role FROM users WHERE id = $1`,
      [session.userId]
    );
    if (userRes.rows[0]?.role !== "parent") {
      return jsonError("Only parents can join a class.", "FORBIDDEN", 403);
    }

    const body = await req.json().catch(() => null);
    const parsed = JoinClassSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        "Class code, child name, and roll number are required.",
        "INVALID_INPUT",
        400
      );
    }

    const normalizedCode = parsed.data.invite_code.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const classRes = await dbQuery<{ id: string; name: string }>(
      `SELECT id, name FROM classes WHERE invite_code = $1`,
      [normalizedCode]
    );

    if (classRes.rows.length === 0) {
      return jsonError("Invalid class invite code.", "CLASS_NOT_FOUND", 404);
    }

    const cls = classRes.rows[0];

    const enrollRes = await dbQuery(
      `INSERT INTO enrollments (class_id, parent_id, child_name, roll_number, status)
       VALUES ($1, $2, $3, $4, 'pending')
       ON CONFLICT (class_id, parent_id, child_name, roll_number)
       DO UPDATE SET status = CASE
         WHEN enrollments.status = 'rejected' THEN 'pending'
         ELSE enrollments.status
       END
       RETURNING *`,
      [cls.id, session.userId, parsed.data.child_name, parsed.data.roll_number]
    );

    return NextResponse.json(
      {
        enrollment: {
          ...enrollRes.rows[0],
          class_name: cls.name,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/classes/join error:", err);
    return jsonError("Failed to join class.", "CLASS_JOIN_FAILED", 500);
  }
}
