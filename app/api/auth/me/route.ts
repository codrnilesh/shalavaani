import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";
import type { UserProfile } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const res = await dbQuery<UserProfile>(
      `SELECT id, role, phone, salutation, name, school_name, preferred_language, consent_accepted_at, created_at
       FROM users
       WHERE id = $1`,
      [session.userId]
    );

    if (res.rows.length === 0) {
      return jsonError("User not found.", "USER_NOT_FOUND", 401);
    }

    return NextResponse.json({ user: res.rows[0] });
  } catch (err) {
    console.error("GET /api/auth/me error:", err);
    return jsonError("Failed to fetch profile.", "PROFILE_FETCH_FAILED", 500);
  }
}

const UpdateProfileSchema = z.object({
  preferred_language: z.enum(["mr", "hi", "en"]).optional(),
  salutation: z.enum(["mr", "mrs", "ms", "dr"]).optional(),
  name: z.string().trim().min(1).max(100).optional(),
  school_name: z.string().trim().max(150).nullable().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid profile update fields.", "INVALID_INPUT", 400);
    }

    const currentRes = await dbQuery<UserProfile>(
      `SELECT id, role, phone, salutation, name, school_name, preferred_language, consent_accepted_at, created_at
       FROM users WHERE id = $1`,
      [session.userId]
    );
    if (currentRes.rows.length === 0) {
      return jsonError("User not found.", "USER_NOT_FOUND", 404);
    }
    const current = currentRes.rows[0];

    const nextLang = parsed.data.preferred_language ?? current.preferred_language;
    const nextSalutation = parsed.data.salutation ?? current.salutation;
    const nextName = parsed.data.name !== undefined ? parsed.data.name : current.name;
    const nextSchool =
      parsed.data.school_name !== undefined
        ? (parsed.data.school_name || "").trim() || null
        : current.school_name;

    if (current.role === "teacher" && !nextSchool) {
      return jsonError("School name is required for teachers.", "SCHOOL_REQUIRED", 400);
    }

    const res = await dbQuery<UserProfile>(
      `UPDATE users
       SET preferred_language = $1,
           salutation = $2,
           name = $3,
           school_name = $4
       WHERE id = $5
       RETURNING id, role, phone, salutation, name, school_name, preferred_language, consent_accepted_at, created_at`,
      [nextLang, nextSalutation, nextName, nextSchool, session.userId]
    );

    return NextResponse.json({ user: res.rows[0] });
  } catch (err) {
    console.error("PATCH /api/auth/me error:", err);
    return jsonError("Failed to update profile.", "PROFILE_UPDATE_FAILED", 500);
  }
}
