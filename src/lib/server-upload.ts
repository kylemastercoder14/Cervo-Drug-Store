import fs from "fs/promises";
import path from "path";

export class StorageUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageUploadError";
  }
}

const PUBLIC_DIR = path.join(process.cwd(), "public");

export async function uploadBufferToPublicStorage({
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

  if (!safeKey.startsWith("uploads/")) {
    throw new StorageUploadError("Uploads must be stored inside public/uploads.");
  }

  const publicPath = path.join(PUBLIC_DIR, ...safeSegments);

  try {
    await fs.mkdir(path.dirname(publicPath), { recursive: true });
    await fs.writeFile(publicPath, buffer);
  } catch (error) {
    console.error("Failed to write upload to VPS storage:", error);
    throw new StorageUploadError(
      "The VPS storage directory is not writable. Contact your developer to check disk space and folder permissions.",
    );
  }

  return { url: `/${safeKey}` };
}
