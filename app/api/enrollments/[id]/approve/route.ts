import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery, ensureSchema, getPool } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { isValidUuid, jsonError } from "@/lib/apiError";
import { createNotification } from "@/lib/notifications";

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
    if (!isValidUuid(enrollmentId)) {
      return jsonError("Invalid enrollment ID.", "INVALID_ID", 400);
    }

    const rawText = await req.text().catch(() => "");
    let rawBody: unknown = {};
    if (rawText.trim()) {
      try {
        rawBody = JSON.parse(rawText);
      } catch {
        return jsonError("Invalid JSON payload.", "INVALID_INPUT", 400);
      }
    }
    const parsed = ApproveSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonError("Invalid action.", "INVALID_INPUT", 400);
    }

    const checkRes = await dbQuery<{
      id: string;
      class_id: string;
      class_name: string;
      parent_id: string;
      child_name: string;
      teacher_id: string;
      status: string;
    }>(
      `SELECT e.id, e.class_id, c.name AS class_name, e.parent_id, e.child_name, c.teacher_id, e.status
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

    await ensureSchema();
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");

      if (parsed.data.action === "reject") {
        const updated = await client.query(
          `UPDATE enrollments
           SET status = 'rejected',
               approved_at = NULL
           WHERE id = $1
           RETURNING *`,
          [enrollmentId]
        );
        const remaining = await client.query<{ count: number }>(
          `SELECT COUNT(*)::int AS count
           FROM enrollments
           WHERE class_id = $1 AND parent_id = $2 AND status = 'approved'`,
          [row.class_id, row.parent_id]
        );
        if ((remaining.rows[0]?.count || 0) === 0) {
          await client.query(
            `DELETE FROM message_receipts mr
             USING messages m, threads t
             WHERE mr.message_id = m.id
               AND m.thread_id = t.id
               AND t.class_id = $1
               AND t.type = 'notice'
               AND mr.parent_id = $2`,
            [row.class_id, row.parent_id]
          );
        }
        await client.query("COMMIT");
        return NextResponse.json({ enrollment: updated.rows[0], private_thread_id: null });
      }

      const updated = await client.query(
        `UPDATE enrollments
         SET status = 'approved',
             approved_at = COALESCE(approved_at, now())
         WHERE id = $1
         RETURNING *`,
        [enrollmentId]
      );

      const threadRes = await client.query<{ id: string }>(
        `INSERT INTO threads (class_id, type, enrollment_id)
         VALUES ($1, 'private', $2)
         ON CONFLICT (enrollment_id) WHERE type = 'private'
         DO UPDATE SET enrollment_id = EXCLUDED.enrollment_id
         RETURNING id`,
        [row.class_id, enrollmentId]
      );

      // Backfill message_receipts for existing class notice messages so heard counts stay accurate
      await client.query(
        `INSERT INTO message_receipts (message_id, parent_id, status)
         SELECT m.id, $2::uuid, 'sent'
         FROM messages m
         JOIN threads t ON t.id = m.thread_id
         WHERE t.class_id = $1 AND t.type = 'notice'
         ON CONFLICT (message_id, parent_id) DO NOTHING`,
        [row.class_id, row.parent_id]
      );

      await client.query("COMMIT");

      await createNotification({
        userId: row.parent_id,
        type: "enrollment_approved",
        title: `${row.class_name} • ${row.child_name}`,
        body: "Approved",
        classId: row.class_id,
        threadId: threadRes.rows[0].id,
      }).catch(() => {});

      return NextResponse.json({
        enrollment: updated.rows[0],
        private_thread_id: threadRes.rows[0].id,
      });
    } catch (txErr) {
      await client.query("ROLLBACK").catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("POST /api/enrollments/[id]/approve error:", err);
    return jsonError("Failed to update enrollment.", "APPROVE_FAILED", 500);
  }
}
