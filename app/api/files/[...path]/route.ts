import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import { canAccessStoredFile } from "@/lib/authz";
import { getMimeFromRelativePath, resolveSafeUploadPath } from "@/lib/storage";
import { jsonError } from "@/lib/apiError";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: { path: string[] } }
) {
  try {
    const segments = params.path || [];
    const relativePath = path.posix.normalize(segments.join("/"));
    if (!relativePath || relativePath.startsWith("..")) {
      return jsonError("Invalid file path.", "INVALID_PATH", 400);
    }

    const absPath = resolveSafeUploadPath(relativePath);
    if (!absPath) {
      return jsonError("Invalid file path.", "INVALID_PATH", 400);
    }

    // UI audio cache is readable without login so the OTP landing page speaker button works
    const isPublicUiAudio = relativePath.startsWith("audio-files/ui-cache/");
    if (!isPublicUiAudio) {
      const session = await getSessionFromCookies();
      if (!session) {
        return jsonError("Authentication required.", "UNAUTHORIZED", 401);
      }
      const allowed = await canAccessStoredFile(session, relativePath);
      if (!allowed) {
        return jsonError("Access denied.", "FORBIDDEN", 403);
      }
    }

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(absPath);
      if (!stat.isFile()) {
        return jsonError("File not found.", "NOT_FOUND", 404);
      }
    } catch {
      return jsonError("File not found.", "NOT_FOUND", 404);
    }

    const totalSize = stat.size;
    const contentType = getMimeFromRelativePath(relativePath);
    const rangeHeader = req.headers.get("range");

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${totalSize}` },
        });
      }
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(Number.parseInt(match[2], 10), totalSize - 1) : totalSize - 1;

      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${totalSize}` },
        });
      }

      const chunkSize = end - start + 1;
      const fileHandle = await fs.promises.open(absPath, "r");
      const buffer = Buffer.alloc(chunkSize);
      try {
        await fileHandle.read(buffer, 0, chunkSize, start);
      } finally {
        await fileHandle.close();
      }

      return new NextResponse(buffer, {
        status: 206,
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(chunkSize),
          "Content-Range": `bytes ${start}-${end}/${totalSize}`,
          "Accept-Ranges": "bytes",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=3600",
        },
      });
    }

    const fileBuffer = await fs.promises.readFile(absPath);
    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(totalSize),
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": isPublicUiAudio ? "public, max-age=86400" : "private, max-age=3600",
      },
    });
  } catch (err) {
    console.error("GET /api/files error:", err);
    return jsonError("Failed to read file.", "FILE_READ_FAILED", 500);
  }
}
