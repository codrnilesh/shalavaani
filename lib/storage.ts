import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export function getUploadsRoot(): string {
  return path.resolve(process.env.UPLOADS_DIR || "/app/data/uploads");
}

export function resolveSafeUploadPath(relativePath: string): string | null {
  const root = getUploadsRoot();
  const normalized = path.posix.normalize(relativePath).replace(/^\/+/, "");
  if (!normalized || normalized.startsWith("..") || normalized.includes("\0")) {
    return null;
  }
  const abs = path.resolve(root, normalized);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    return null;
  }
  return abs;
}

export async function ensureUploadSubdir(relativeDir: string): Promise<string> {
  const abs = resolveSafeUploadPath(relativeDir);
  if (!abs) {
    throw new Error("Invalid upload directory path");
  }
  await fs.promises.mkdir(abs, { recursive: true });
  return abs;
}

export async function saveUploadedBuffer(
  relativePath: string,
  buffer: Buffer
): Promise<string> {
  const abs = resolveSafeUploadPath(relativePath);
  if (!abs) {
    throw new Error("Invalid storage path");
  }
  await fs.promises.mkdir(path.dirname(abs), { recursive: true });
  await fs.promises.writeFile(abs, buffer);
  return relativePath;
}

export async function readUploadedBuffer(relativePath: string): Promise<Buffer | null> {
  const abs = resolveSafeUploadPath(relativePath);
  if (!abs) return null;
  try {
    return await fs.promises.readFile(abs);
  } catch {
    return null;
  }
}

export async function uploadedFileExists(relativePath: string): Promise<boolean> {
  const abs = resolveSafeUploadPath(relativePath);
  if (!abs) return false;
  try {
    const stat = await fs.promises.stat(abs);
    return stat.isFile();
  } catch {
    return false;
  }
}

export function getMimeExtension(mimeType: string, originalName?: string): string {
  const baseMime = mimeType.split(";")[0].trim().toLowerCase();
  const map: Record<string, string> = {
    "audio/webm": ".webm",
    "audio/mp4": ".m4a",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
    "audio/ogg": ".ogg",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "application/pdf": ".pdf",
  };
  if (map[baseMime]) return map[baseMime];
  const ext = originalName ? path.extname(originalName).toLowerCase() : "";
  if (/^\.[a-z0-9]{2,5}$/.test(ext)) return ext;
  return ".bin";
}

export function getMimeFromRelativePath(relativePath: string): string {
  const ext = path.extname(relativePath).toLowerCase();
  switch (ext) {
    case ".wav":
      return "audio/wav";
    case ".webm":
      return "audio/webm";
    case ".m4a":
    case ".mp4":
      return "audio/mp4";
    case ".ogg":
      return "audio/ogg";
    case ".mp3":
      return "audio/mpeg";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".pdf":
      return "application/pdf";
    default:
      return "application/octet-stream";
  }
}

export function buildStorageRelativePath(
  kind: "audio" | "image" | "pdf",
  userId: string,
  ext: string
): string {
  const id = crypto.randomUUID();
  if (kind === "audio") {
    return `audio-files/originals/${userId}/${id}${ext}`;
  }
  return `attachments/${userId}/${id}${ext}`;
}
