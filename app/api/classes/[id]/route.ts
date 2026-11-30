import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { isValidUuid, jsonError } from "@/lib/apiError";
import { buildClassDisplayName } from "@/lib/classSort";

const UpdateClassSchema = z.object({
  standard: z.string().trim().min(1).max(30),
  division: z.string().trim().max(20).optional().nullable(),
  expected_parent_count: z.number().int().min(1).max(500).nullable().optional(),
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

    if (!isValidUuid(params.id)) {
      return jsonError("Invalid class ID.", "INVALID_ID", 400);
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateClassSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Standard is required.", "INVALID_INPUT", 400);
    }

    const cleanStandard = parsed.data.standard.trim();
    const cleanDivision = (parsed.data.division || "").trim().toUpperCase() || null;
    const displayName = buildClassDisplayName(cleanStandard, cleanDivision);

    const res = await dbQuery(
      `UPDATE classes
       SET name = $1,
           standard = $2,
           division = $3,
           expected_parent_count = $4
       WHERE id = $5 AND teacher_id = $6
       RETURNING *`,
      [
        displayName,
        cleanStandard,
        cleanDivision,
        parsed.data.expected_parent_count ?? null,
        params.id,
        session.userId,
      ]
    );

    if (res.rows.length === 0) {
      return jsonError("Class not found.", "CLASS_NOT_FOUND", 404);
    }

    return NextResponse.json({ class: res.rows[0] });
  } catch (err) {
    console.error("PATCH /api/classes/[id] error:", err);
    return jsonError("Failed to update class.", "CLASS_UPDATE_FAILED", 500);
  }
}
