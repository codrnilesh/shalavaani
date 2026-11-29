import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { getSessionFromCookies } from "@/lib/auth";
import { jsonError } from "@/lib/apiError";
import type { UserProfile } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSessionFromCookies();
  if (!session) {
    return jsonError("Authentication required.", "UNAUTHORIZED", 401);
  }

  const res = await dbQuery<UserProfile>(
    `SELECT id, role, phone, name, school_name, preferred_language, consent_accepted_at, created_at
     FROM users
     WHERE id = $1`,
    [session.userId]
  );

  if (res.rows.length === 0) {
    return jsonError("User not found.", "USER_NOT_FOUND", 401);
  }

  return NextResponse.json({ user: res.rows[0] });
}

const UpdateLangSchema = z.object({
  preferred_language: z.enum(["mr", "hi", "en"]),
});

export async function PATCH(req: NextRequest) {
  const session = await getSessionFromCookies();
  if (!session) {
    return jsonError("Authentication required.", "UNAUTHORIZED", 401);
  }

  const body = await req.json().catch(() => null);
  const parsed = UpdateLangSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Invalid language.", "INVALID_INPUT", 400);
  }

  const res = await dbQuery<UserProfile>(
    `UPDATE users
     SET preferred_language = $1
     WHERE id = $2
     RETURNING id, role, phone, name, school_name, preferred_language, consent_accepted_at, created_at`,
    [parsed.data.preferred_language, session.userId]
  );

  return NextResponse.json({ user: res.rows[0] });
}
