import { NextRequest, NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import {
  buildStorageRelativePath,
  getMimeExtension,
  saveUploadedBuffer,
} from "@/lib/storage";
import { jsonError } from "@/lib/apiError";

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
]);

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return jsonError("Authentication required.", "UNAUTHORIZED", 401);
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return jsonError("Multipart form data is required.", "INVALID_FORM_DATA", 400);
    }

    const fileEntry = formData.get("file");
    if (!fileEntry || !(fileEntry instanceof File)) {
      return jsonError("File field is required.", "FILE_MISSING", 400);
    }

    const rawMime = (fileEntry.type || "application/octet-stream").split(";")[0].trim().toLowerCase();
    const arrayBuffer = await fileEntry.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let kind: "audio" | "image" | "pdf";
    if (ALLOWED_AUDIO_MIMES.has(rawMime) || rawMime.startsWith("audio/")) {
      if (!ALLOWED_AUDIO_MIMES.has(rawMime)) {
        return jsonError("Unsupported audio format.", "INVALID_MIME", 400);
      }
      if (buffer.length > MAX_AUDIO_BYTES) {
        return jsonError("Audio exceeds 5 MB limit.", "FILE_TOO_LARGE", 413);
      }
      kind = "audio";
    } else if (ALLOWED_IMAGE_MIMES.has(rawMime)) {
      if (buffer.length > MAX_IMAGE_BYTES) {
        return jsonError("Image exceeds 5 MB limit.", "FILE_TOO_LARGE", 413);
      }
      kind = "image";
    } else if (rawMime === "application/pdf") {
      if (buffer.length > MAX_PDF_BYTES) {
        return jsonError("PDF exceeds 10 MB limit.", "FILE_TOO_LARGE", 413);
      }
      kind = "pdf";
    } else {
      return jsonError("Unsupported file type.", "INVALID_MIME", 400);
    }

    const ext = getMimeExtension(rawMime, fileEntry.name);
    const relativePath = buildStorageRelativePath(kind, session.userId, ext);
    await saveUploadedBuffer(relativePath, buffer);

    return NextResponse.json(
      {
        path: relativePath,
        mime_type: rawMime,
        file_name: fileEntry.name || `upload${ext}`,
        url: `/api/files/${relativePath}`,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/storage/upload error:", err);
    return jsonError("File upload failed.", "UPLOAD_FAILED", 500);
  }
}
