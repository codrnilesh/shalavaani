import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const rawCode = (req.nextUrl.searchParams.get("code") || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");

    if (rawCode.length < 4) {
      return jsonError("Invite code required.", "INVALID_INPUT", 400);
    }

    const res = await dbQuery<{
      id: string;
      name: string;
      standard: string | null;
      division: string | null;
      invite_code: string;
      school_name: string | null;
      teacher_salutation: string | null;
      teacher_name: string | null;
    }>(
      `SELECT
         c.id,
         c.name,
         c.standard,
         c.division,
         c.invite_code,
         u.school_name,
         u.salutation AS teacher_salutation,
         u.name AS teacher_name
       FROM classes c
       JOIN users u ON u.id = c.teacher_id
       WHERE c.invite_code = $1`,
      [rawCode]
    );

    if (res.rows.length === 0) {
      return jsonError("Class not found.", "CLASS_NOT_FOUND", 404);
    }

    return NextResponse.json({ class_info: res.rows[0] });
  } catch (err) {
    console.error("GET /api/classes/lookup error:", err);
    return jsonError("Lookup failed.", "LOOKUP_FAILED", 500);
  }
}
