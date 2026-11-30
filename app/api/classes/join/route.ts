import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";
import { createNotification } from "@/lib/notifications";
import { formatPersonName } from "@/lib/salutation";
import type { Lang } from "@/lib/types";

const JoinClassSchema = z.object({
  invite_code: z.string().trim().min(4).max(12),
  child_id: z.string().uuid().optional().nullable(),
  child_name: z.string().trim().min(1).max(100).optional(),
  roll_number: z.string().trim().max(30).optional().default(""),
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

    const normalizedCode = parsed.data.invite_code
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    const classRes = await dbQuery<{
      id: string;
      name: string;
      teacher_id: string;
      teacher_preferred_language: Lang;
    }>(
      `SELECT c.id, c.name, c.teacher_id, u.preferred_language AS teacher_preferred_language
       FROM classes c
       JOIN users u ON u.id = c.teacher_id
       WHERE c.invite_code = $1`,
      [normalizedCode]
    );

    if (classRes.rows.length === 0) {
      return jsonError("Invalid class invite code.", "CLASS_NOT_FOUND", 404);
    }

    const cls = classRes.rows[0];

    let childId = parsed.data.child_id || null;
    let resolvedChildName = (parsed.data.child_name || "").trim();
    let resolvedRollNumber = (parsed.data.roll_number || "").trim();

    if (childId) {
      const cRes = await dbQuery<{ id: string; name: string; roll_number: string }>(
        `SELECT id, name, roll_number FROM children WHERE id = $1 AND parent_id = $2`,
        [childId, session.userId]
      );
      if (cRes.rows.length === 0) {
        return jsonError("Selected child profile not found.", "CHILD_NOT_FOUND", 404);
      }
      resolvedChildName = cRes.rows[0].name;
      resolvedRollNumber = resolvedRollNumber || cRes.rows[0].roll_number || "-";
      if (!cRes.rows[0].roll_number && resolvedRollNumber) {
        await dbQuery(`UPDATE children SET roll_number = $1 WHERE id = $2`, [
          resolvedRollNumber,
          childId,
        ]);
      }
    } else {
      if (!resolvedChildName || !resolvedRollNumber) {
        return jsonError(
          "Child name and roll number are required.",
          "INVALID_INPUT",
          400
        );
      }
      const existingChild = await dbQuery<{ id: string }>(
        `SELECT id FROM children
         WHERE parent_id = $1 AND LOWER(name) = LOWER($2) AND roll_number = $3
         LIMIT 1`,
        [session.userId, resolvedChildName, resolvedRollNumber]
      );
      if (existingChild.rows[0]) {
        childId = existingChild.rows[0].id;
      } else {
        const insChild = await dbQuery<{ id: string }>(
          `INSERT INTO children (parent_id, name, roll_number)
           VALUES ($1, $2, $3)
           RETURNING id`,
          [session.userId, resolvedChildName, resolvedRollNumber]
        );
        childId = insChild.rows[0].id;
      }
    }

    // Prevent duplicate active enrollment of the same child in the same class
    if (childId) {
      const dupActive = await dbQuery(
        `SELECT *, $3::text AS class_name
         FROM enrollments
         WHERE class_id = $1 AND child_id = $2 AND status IN ('pending', 'approved')
         LIMIT 1`,
        [cls.id, childId, cls.name]
      );
      if (dupActive.rows.length > 0) {
        return NextResponse.json(
          { enrollment: dupActive.rows[0], already_enrolled: true },
          { status: 200 }
        );
      }
    }

    const priorRes = await dbQuery<{ id: string; status: string }>(
      `SELECT id, status FROM enrollments
       WHERE class_id = $1 AND parent_id = $2 AND child_name = $3 AND roll_number = $4`,
      [cls.id, session.userId, resolvedChildName, resolvedRollNumber]
    );
    const wasAlreadyActive =
      priorRes.rows[0]?.status === "pending" || priorRes.rows[0]?.status === "approved";

    const enrollRes = await dbQuery(
      `INSERT INTO enrollments (class_id, parent_id, child_id, child_name, roll_number, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')
       ON CONFLICT (class_id, parent_id, child_name, roll_number)
       DO UPDATE SET
         child_id = COALESCE(enrollments.child_id, EXCLUDED.child_id),
         status = CASE
           WHEN enrollments.status = 'rejected' THEN 'pending'
           ELSE enrollments.status
         END
       RETURNING *`,
      [cls.id, session.userId, childId, resolvedChildName, resolvedRollNumber]
    );

    if (!wasAlreadyActive) {
      const parentInfo = await dbQuery<{ salutation: string | null; name: string | null }>(
        `SELECT salutation, name FROM users WHERE id = $1`,
        [session.userId]
      );
      const pName = formatPersonName(
        parentInfo.rows[0]?.salutation,
        parentInfo.rows[0]?.name,
        cls.teacher_preferred_language || "mr",
        "Parent"
      );
      await createNotification({
        userId: cls.teacher_id,
        type: "join_request",
        title: `${cls.name} • ${pName}`,
        body: `${resolvedChildName} (#${resolvedRollNumber})`,
        classId: cls.id,
      }).catch(() => {});
    }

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
