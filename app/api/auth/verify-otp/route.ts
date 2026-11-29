import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import {
  buildSessionCookieOptions,
  hashOtp,
  normalizeIndianPhone,
  signSessionToken,
} from "@/lib/auth";
import { jsonError } from "@/lib/apiError";
import type { Role } from "@/lib/types";

const VerifyOtpSchema = z.object({
  phone: z.string().min(1),
  otp: z.string().regex(/^\d{6}$/, "OTP must be 6 digits"),
  preferred_language: z.enum(["mr", "hi", "en"]).optional().default("mr"),
  consent_accepted: z.boolean(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = VerifyOtpSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid phone number or 6-digit OTP.", "INVALID_INPUT", 400);
    }

    if (!parsed.data.consent_accepted) {
      return jsonError("Privacy consent must be accepted.", "CONSENT_REQUIRED", 400);
    }

    const phone = normalizeIndianPhone(parsed.data.phone);
    if (!phone) {
      return jsonError("Invalid Indian phone number.", "INVALID_PHONE", 400);
    }

    const latestOtpRes = await dbQuery<{
      id: string;
      code_hash: string;
      expires_at: string;
      attempts: number;
      used_at: string | null;
    }>(
      `SELECT id, code_hash, expires_at, attempts, used_at
       FROM otp_codes
       WHERE phone = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [phone]
    );

    if (latestOtpRes.rows.length === 0) {
      return jsonError("No OTP requested for this number.", "OTP_NOT_FOUND", 400);
    }

    const otpRow = latestOtpRes.rows[0];
    if (otpRow.used_at) {
      return jsonError("This OTP has already been used. Request a new one.", "OTP_USED", 400);
    }
    if (new Date(otpRow.expires_at).getTime() < Date.now()) {
      return jsonError("OTP has expired. Please request a new OTP.", "OTP_EXPIRED", 400);
    }
    if (otpRow.attempts >= 5) {
      return jsonError("Too many incorrect OTP attempts. Request a new OTP.", "OTP_LOCKED", 429);
    }

    const expectedHash = hashOtp(parsed.data.otp, phone);
    if (expectedHash !== otpRow.code_hash) {
      await dbQuery(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1`, [otpRow.id]);
      return jsonError("Incorrect OTP. Please try again.", "OTP_MISMATCH", 400);
    }

    await dbQuery(`UPDATE otp_codes SET used_at = now() WHERE id = $1`, [otpRow.id]);

    // Upsert user by phone
    const existingRes = await dbQuery<{
      id: string;
      role: Role | null;
      phone: string;
      name: string | null;
      school_name: string | null;
      preferred_language: "mr" | "hi" | "en";
    }>(
      `SELECT id, role, phone, name, school_name, preferred_language
       FROM users
       WHERE phone = $1`,
      [phone]
    );

    let user = existingRes.rows[0];
    if (!user) {
      const insertRes = await dbQuery<{
        id: string;
        role: Role | null;
        phone: string;
        name: string | null;
        school_name: string | null;
        preferred_language: "mr" | "hi" | "en";
      }>(
        `INSERT INTO users (phone, preferred_language, consent_accepted_at)
         VALUES ($1, $2, now())
         RETURNING id, role, phone, name, school_name, preferred_language`,
        [phone, parsed.data.preferred_language]
      );
      user = insertRes.rows[0];
    }

    const token = await signSessionToken({
      userId: user.id,
      phone: user.phone,
      role: user.role,
    });

    const response = NextResponse.json({
      is_new_user: !user.role,
      role: user.role,
      user,
    });

    response.cookies.set({
      ...buildSessionCookieOptions(),
      value: token,
    });

    return response;
  } catch (err) {
    console.error("POST /api/auth/verify-otp error:", err);
    return jsonError("Failed to verify OTP.", "OTP_VERIFY_FAILED", 500);
  }
}
