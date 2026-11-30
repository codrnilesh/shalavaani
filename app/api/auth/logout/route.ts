import { NextRequest, NextResponse } from "next/server";
import { buildSessionCookieOptions } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    ...buildSessionCookieOptions(req, 0),
    value: "",
  });
  return response;
}
