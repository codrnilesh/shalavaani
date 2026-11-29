import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";
import type { ChildProfile } from "@/lib/types";

export const dynamic = "force-dynamic";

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
    if (userRes.rows[0]?.role !== "parent") {
      return jsonError("Only parents have child profiles.", "FORBIDDEN", 403);
    }

    // Backfill any legacy enrollment missing child_id
    const orphanEnrollments = await dbQuery<{
      id: string;
      child_name: string;
      roll_number: string;
    }>(
      `SELECT id, child_name, roll_number
       FROM enrollments
       WHERE parent_id = $1 AND child_id IS NULL`,
      [session.userId]
    );

    for (const orph of orphanEnrollments.rows) {
      const existingChild = await dbQuery<{ id: string }>(
        `SELECT id FROM children
         WHERE parent_id = $1 AND LOWER(name) = LOWER($2) AND roll_number = $3
         LIMIT 1`,
        [session.userId, orph.child_name, orph.roll_number]
      );
      let childId = existingChild.rows[0]?.id;
      if (!childId) {
        const ins = await dbQuery<{ id: string }>(
          `INSERT INTO children (parent_id, name, roll_number)
           VALUES ($1, $2, $3)
           RETURNING id`,
          [session.userId, orph.child_name, orph.roll_number]
        );
        childId = ins.rows[0].id;
      }
      await dbQuery(`UPDATE enrollments SET child_id = $1 WHERE id = $2`, [
        childId,
        orph.id,
      ]);
    }

    const res = await dbQuery<ChildProfile>(
      `SELECT
         c.id,
         c.parent_id,
         c.name,
         c.roll_number,
         c.created_at,
         COALESCE(
           SUM(CASE WHEN e.status IN ('pending', 'approved') THEN 1 ELSE 0 END),
           0
         )::int AS active_enrollment_count
       FROM children c
       LEFT JOIN enrollments e ON e.child_id = c.id
       WHERE c.parent_id = $1
       GROUP BY c.id
       ORDER BY c.created_at ASC`,
      [session.userId]
    );

    return NextResponse.json({ children: res.rows });
  } catch (err) {
    console.error("GET /api/children error:", err);
    return jsonError("Failed to fetch child profiles.", "CHILDREN_FETCH_FAILED", 500);
  }
}

const CreateChildSchema = z.object({
  name: z.string().trim().min(1).max(100),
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
      return jsonError("Only parents can create child profiles.", "FORBIDDEN", 403);
    }

    const body = await req.json().catch(() => null);
    const parsed = CreateChildSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Child name is required.", "INVALID_INPUT", 400);
    }

    const res = await dbQuery<ChildProfile>(
      `INSERT INTO children (parent_id, name, roll_number)
       VALUES ($1, $2, $3)
       RETURNING id, parent_id, name, roll_number, created_at`,
      [session.userId, parsed.data.name, parsed.data.roll_number]
    );

    return NextResponse.json(
      { child: { ...res.rows[0], active_enrollment_count: 0 } },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/children error:", err);
    return jsonError("Failed to create child profile.", "CHILD_CREATE_FAILED", 500);
  }
}
