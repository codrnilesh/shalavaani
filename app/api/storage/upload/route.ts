import { NextRequest, NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import {
  buildStorageRelativePath,
  getMimeExtension,
  matchesMagicSignature,
  saveUploadedBuffer,
} from "@/lib/storage";
import { jsonError } from "@/lib/apiError";

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/aac",
  "audio/x-matroska",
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

    if (fileEntry.size === 0) {
      return jsonError("Uploaded file is empty.", "EMPTY_FILE", 400);
    }

    const rawMime = (fileEntry.type || "application/octet-stream").split(";")[0].trim().toLowerCase();

    let kind: "audio" | "image" | "pdf";
    let maxBytes: number;
    if (ALLOWED_AUDIO_MIMES.has(rawMime) || rawMime.startsWith("audio/")) {
      if (!ALLOWED_AUDIO_MIMES.has(rawMime)) {
        return jsonError("Unsupported audio format.", "INVALID_MIME", 400);
      }
      kind = "audio";
      maxBytes = MAX_AUDIO_BYTES;
    } else if (ALLOWED_IMAGE_MIMES.has(rawMime)) {
      kind = "image";
      maxBytes = MAX_IMAGE_BYTES;
    } else if (rawMime === "application/pdf") {
      kind = "pdf";
      maxBytes = MAX_PDF_BYTES;
    } else {
      return jsonError("Unsupported file type.", "INVALID_MIME", 400);
    }

    if (fileEntry.size > maxBytes) {
      return jsonError(
        `File exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
        "FILE_TOO_LARGE",
        413
      );
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length === 0) {
      return jsonError("Uploaded file is empty.", "EMPTY_FILE", 400);
    }
    if (buffer.length > maxBytes) {
      return jsonError(
        `File exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
        "FILE_TOO_LARGE",
        413
      );
    }

    if (kind === "image") {
      const magicOk =
        (rawMime === "image/png" && matchesMagicSignature(buffer, "png")) ||
        ((rawMime === "image/jpeg" || rawMime === "image/jpg") &&
          matchesMagicSignature(buffer, "jpeg")) ||
        (rawMime === "image/webp" && matchesMagicSignature(buffer, "webp"));
      if (!magicOk) {
        return jsonError("Uploaded image content does not match its format.", "INVALID_FILE_CONTENT", 400);
      }
    } else if (kind === "pdf") {
      if (!matchesMagicSignature(buffer, "pdf")) {
        return jsonError("Uploaded file is not a valid PDF.", "INVALID_FILE_CONTENT", 400);
      }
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
