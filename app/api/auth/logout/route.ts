import { NextResponse } from "next/server";
import { buildSessionCookieOptions } from "@/lib/auth";

export async function POST() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    ...buildSessionCookieOptions(0),
    value: "",
  });
  return response;
}
