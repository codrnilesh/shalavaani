import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import {
  buildSessionCookieOptions,
  getSessionFromCookies,
  signSessionToken,
} from "@/lib/auth";
import { jsonError } from "@/lib/apiError";
import type { UserProfile } from "@/lib/types";

const OnboardingSchema = z.object({
  role: z.enum(["teacher", "parent"]),
  name: z.string().trim().min(1, "Name is required").max(100),
  school_name: z.string().trim().max(150).optional().nullable(),
  preferred_language: z.enum(["mr", "hi", "en"]),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const body = await req.json().catch(() => null);
    const parsed = OnboardingSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Please fill all required profile fields.", "INVALID_INPUT", 400);
    }

    const { role, name, preferred_language } = parsed.data;
    const schoolName = (parsed.data.school_name || "").trim() || null;

    if (role === "teacher" && !schoolName) {
      return jsonError("School name is required for teachers.", "SCHOOL_REQUIRED", 400);
    }

    const res = await dbQuery<UserProfile>(
      `UPDATE users
       SET role = $1,
           name = $2,
           school_name = COALESCE($3, school_name),
           preferred_language = $4
       WHERE id = $5
       RETURNING id, role, phone, name, school_name, preferred_language, consent_accepted_at, created_at`,
      [role, name, schoolName, preferred_language, session.userId]
    );

    if (res.rows.length === 0) {
      return jsonError("User not found.", "USER_NOT_FOUND", 404);
    }

    const user = res.rows[0];
    const token = await signSessionToken({
      userId: user.id,
      phone: user.phone,
      role: user.role,
    });

    const response = NextResponse.json({ user });
    response.cookies.set({
      ...buildSessionCookieOptions(),
      value: token,
    });

    return response;
  } catch (err) {
    console.error("POST /api/onboarding error:", err);
    return jsonError("Failed to save onboarding details.", "ONBOARDING_FAILED", 500);
  }
}
