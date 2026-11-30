import crypto from "node:crypto";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import type { Role } from "./types";

export const SESSION_COOKIE_NAME = "shalavaani_session";
const DEFAULT_JWT_SECRET = "shalavaani-local-dev-secret-change-in-prod";

export interface SessionPayload {
  userId: string;
  phone: string;
  role: Role | null;
}

let warnedDefaultSecret = false;

export function getJwtSecretString(): string {
  const configured = (process.env.JWT_SECRET || "").trim();
  if (!configured || configured === DEFAULT_JWT_SECRET) {
    if (process.env.NODE_ENV === "production" && !warnedDefaultSecret) {
      warnedDefaultSecret = true;
      console.warn(
        "[Security] JWT_SECRET is using the default development secret in production. Set a strong JWT_SECRET in .env."
      );
    }
    return DEFAULT_JWT_SECRET;
  }
  return configured;
}

function getJwtSecretBytes(): Uint8Array {
  return new TextEncoder().encode(getJwtSecretString());
}

export function normalizeIndianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `+91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith("91") && /^91[6-9]\d{9}$/.test(digits)) {
    return `+${digits}`;
  }
  return null;
}

export function hashOtp(otp: string, phone: string): string {
  return crypto
    .createHmac("sha256", getJwtSecretString())
    .update(`${otp}:${phone}`)
    .digest("hex");
}

export function verifyOtpHash(otp: string, phone: string, expectedHash: string): boolean {
  const actualBuf = Buffer.from(hashOtp(otp, phone), "hex");
  const expectedBuf = Buffer.from(expectedHash, "hex");
  if (actualBuf.length === 0 || actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({
    userId: payload.userId,
    phone: payload.phone,
    role: payload.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getJwtSecretBytes());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes(), {
      algorithms: ["HS256"],
    });
    if (typeof payload.userId !== "string" || typeof payload.phone !== "string") {
      return null;
    }
    const role =
      payload.role === "teacher" || payload.role === "parent" ? payload.role : null;
    return {
      userId: payload.userId,
      phone: payload.phone,
      role,
    };
  } catch {
    return null;
  }
}

export async function getSessionFromCookies(): Promise<SessionPayload | null> {
  const cookieStore = cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export function buildSessionCookieOptions(
  req?: { headers?: { get(name: string): string | null }; nextUrl?: { protocol: string } },
  maxAgeSeconds = 7 * 24 * 60 * 60
) {
  const forwardedProto = req?.headers?.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const isHttps =
    forwardedProto === "https" ||
    req?.nextUrl?.protocol === "https:";
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production" && isHttps,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
