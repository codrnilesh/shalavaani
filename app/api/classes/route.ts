import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery, ensureSchema, getPool } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";
import { buildClassDisplayName, sortClassesNaturally } from "@/lib/classSort";
import type { ClassRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    const idx = crypto.randomInt(0, INVITE_ALPHABET.length);
    code += INVITE_ALPHABET[idx];
  }
  return code;
}

export async function GET() {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const userRes = await dbQuery<{ role: string | null }>(
      `SELECT role FROM users WHERE id = $1`,
      [session.userId]
    );
    const role = userRes.rows[0]?.role;

    if (role === "teacher") {
      const classesRes = await dbQuery<ClassRecord>(
        `SELECT
           c.id,
           c.teacher_id,
           c.name,
           c.standard,
           c.division,
           c.invite_code,
           c.expected_parent_count,
           c.created_at,
           t.id AS notice_thread_id,
           COALESCE(SUM(CASE WHEN e.status = 'approved' THEN 1 ELSE 0 END), 0)::int AS approved_count,
           COALESCE(SUM(CASE WHEN e.status = 'pending' THEN 1 ELSE 0 END), 0)::int AS pending_count
         FROM classes c
         LEFT JOIN threads t ON t.class_id = c.id AND t.type = 'notice'
         LEFT JOIN enrollments e ON e.class_id = c.id
         WHERE c.teacher_id = $1
         GROUP BY c.id, t.id`,
        [session.userId]
      );

      const sortedClasses = sortClassesNaturally(classesRes.rows);

      const enrollmentsRes = await dbQuery(
        `SELECT
           e.id,
           e.class_id,
           e.parent_id,
           e.child_id,
           e.child_name,
           e.roll_number,
           e.status,
           e.approved_at,
           e.created_at,
           u.salutation AS parent_salutation,
           u.name AS parent_name,
           u.phone AS parent_phone,
           c.name AS class_name,
           c.standard AS class_standard,
           c.division AS class_division,
           pt.id AS private_thread_id
         FROM enrollments e
         JOIN classes c ON c.id = e.class_id
         JOIN users u ON u.id = e.parent_id
         LEFT JOIN threads pt ON pt.enrollment_id = e.id AND pt.type = 'private'
         WHERE c.teacher_id = $1
           AND e.status IN ('pending', 'approved')
         ORDER BY e.created_at DESC`,
        [session.userId]
      );

      return NextResponse.json({
        role: "teacher",
        classes: sortedClasses,
        enrollments: enrollmentsRes.rows,
      });
    }

    if (role === "parent") {
      const enrollmentsRes = await dbQuery(
        `SELECT
           e.id,
           e.class_id,
           e.parent_id,
           e.child_id,
           e.child_name,
           e.roll_number,
           e.status,
           e.approved_at,
           e.created_at,
           c.name AS class_name,
           c.standard AS class_standard,
           c.division AS class_division,
           c.invite_code,
           tu.school_name AS school_name,
           tu.salutation AS teacher_salutation,
           tu.name AS teacher_name,
           nt.id AS notice_thread_id,
           pt.id AS private_thread_id
         FROM enrollments e
         JOIN classes c ON c.id = e.class_id
         JOIN users tu ON tu.id = c.teacher_id
         LEFT JOIN threads nt ON nt.class_id = c.id AND nt.type = 'notice'
         LEFT JOIN threads pt ON pt.enrollment_id = e.id AND pt.type = 'private'
         WHERE e.parent_id = $1
           AND e.status IN ('pending', 'approved')
         ORDER BY e.created_at ASC`,
        [session.userId]
      );

      return NextResponse.json({
        role: "parent",
        enrollments: enrollmentsRes.rows,
      });
    }

    return NextResponse.json({ role: null, classes: [], enrollments: [] });
  } catch (err) {
    console.error("GET /api/classes error:", err);
    return jsonError("Failed to fetch classes.", "CLASSES_FETCH_FAILED", 500);
  }
}

const CreateClassSchema = z.object({
  standard: z.string().trim().min(1).max(30).optional(),
  division: z.string().trim().max(20).optional().nullable(),
  name: z.string().trim().min(1).max(80).optional(),
  expected_parent_count: z.number().int().min(1).max(500).nullable().optional(),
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
    if (userRes.rows[0]?.role !== "teacher") {
      return jsonError("Only teachers can create classes.", "FORBIDDEN", 403);
    }

    const body = await req.json().catch(() => null);
    const parsed = CreateClassSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid class details.", "INVALID_INPUT", 400);
    }

    const standard = (parsed.data.standard || parsed.data.name || "").trim();
    const division = (parsed.data.division || "").trim().toUpperCase() || null;
    if (!standard) {
      return jsonError("Standard is required.", "INVALID_INPUT", 400);
    }
    const displayName = parsed.data.standard
      ? buildClassDisplayName(standard, division)
      : standard;

    await ensureSchema();
    const client = await getPool().connect();
    let createdClass = null;
    let noticeThreadId = "";
    try {
      await client.query("BEGIN");
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateInviteCode();
        try {
          await client.query("SAVEPOINT class_ins");
          const res = await client.query(
            `INSERT INTO classes (teacher_id, name, standard, division, invite_code, expected_parent_count)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING *`,
            [
              session.userId,
              displayName,
              standard,
              division,
              code,
              parsed.data.expected_parent_count ?? null,
            ]
          );
          await client.query("RELEASE SAVEPOINT class_ins");
          createdClass = res.rows[0];
          break;
        } catch (err: unknown) {
          await client.query("ROLLBACK TO SAVEPOINT class_ins");
          const pgErr = err as { code?: string };
          if (pgErr?.code === "23505") continue;
          throw err;
        }
      }

      if (!createdClass) {
        await client.query("ROLLBACK");
        return jsonError("Could not generate unique invite code.", "CODE_GEN_FAILED", 500);
      }

      const threadRes = await client.query<{ id: string }>(
        `INSERT INTO threads (class_id, type)
         VALUES ($1, 'notice')
         RETURNING id`,
        [createdClass.id]
      );
      noticeThreadId = threadRes.rows[0].id;
      await client.query("COMMIT");
    } catch (txErr) {
      await client.query("ROLLBACK").catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    return NextResponse.json(
      {
        class: {
          ...createdClass,
          notice_thread_id: noticeThreadId,
          approved_count: 0,
          pending_count: 0,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/classes error:", err);
    return jsonError("Failed to create class.", "CLASS_CREATE_FAILED", 500);
  }
}
