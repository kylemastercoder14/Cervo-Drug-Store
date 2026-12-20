import fs from "fs/promises";
import path from "path";

export class StorageUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageUploadError";
  }
}

// Files written to `public` after `next build` are not reliably served by every
// production deployment. Keep uploaded files outside the build instead; the
// `/media/uploads/*` route serves this directory at runtime.
const UPLOADS_DIR = path.join(process.cwd(), "storage", "uploads");

export async function uploadBufferToVpsStorage({
  buffer,
  key,
}: {
  buffer: Buffer;
  key: string;
}) {
  const normalizedKey = key.replace(/^\/+/, "").replace(/\\/g, "/");
  const safeSegments = normalizedKey
    .split("/")
    .filter((segment) => segment && segment !== "." && segment !== "..");
  const safeKey = safeSegments.join("/");

  if (!safeKey.startsWith("uploads/") || safeSegments.length < 2) {
    throw new StorageUploadError("Uploads must be stored inside the uploads directory.");
  }

  const storagePath = path.join(UPLOADS_DIR, ...safeSegments.slice(1));

  try {
    await fs.mkdir(path.dirname(storagePath), { recursive: true });
    await fs.writeFile(storagePath, buffer);
  } catch (error) {
    console.error("Failed to write upload to VPS storage:", error);
    throw new StorageUploadError(
      "The VPS storage directory is not writable. Contact your developer to check disk space and folder permissions.",
    );
  }

  return { url: `/media/${safeKey}` };
}
