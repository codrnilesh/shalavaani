import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery } from "@/lib/db";
import { hashOtp, normalizeIndianPhone } from "@/lib/auth";
import { sendOtpSms } from "@/lib/providers/sms";
import { jsonError } from "@/lib/apiError";

const SendOtpSchema = z.object({
  phone: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = SendOtpSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Phone number is required.", "INVALID_INPUT", 400);
    }

    const phone = normalizeIndianPhone(parsed.data.phone);
    if (!phone) {
      return jsonError(
        "Please enter a valid 10-digit Indian mobile number (+91).",
        "INVALID_PHONE",
        400
      );
    }

    // Enforce 30-second resend cooldown per phone
    const recentRes = await dbQuery<{ created_at: string }>(
      `SELECT created_at FROM otp_codes
       WHERE phone = $1
         AND created_at > now() - interval '30 seconds'
       ORDER BY created_at DESC
       LIMIT 1`,
      [phone]
    );

    if (recentRes.rows.length > 0) {
      return jsonError(
        "Please wait 30 seconds before requesting another OTP.",
        "OTP_COOLDOWN",
        429
      );
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const codeHash = hashOtp(otp, phone);

    await dbQuery(
      `INSERT INTO otp_codes (phone, code_hash, expires_at, attempts)
       VALUES ($1, $2, now() + interval '5 minutes', 0)`,
      [phone, codeHash]
    );

    const delivery = await sendOtpSms(phone, otp);

    return NextResponse.json({
      sent: delivery.sent,
      phone,
      ...(delivery.demo_otp ? { demo_otp: delivery.demo_otp } : {}),
    });
  } catch (err) {
    console.error("POST /api/auth/send-otp error:", err);
    return jsonError("Failed to send OTP.", "OTP_SEND_FAILED", 500);
  }
}
