import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UPLOADS_DIR = path.join(process.cwd(), "storage", "uploads");
const LEGACY_UPLOADS_DIR = path.join(process.cwd(), "public", "uploads");

const CONTENT_TYPES: Record<string, string> = {
  ".avi": "video/x-msvideo",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".mov": "video/quicktime",
  ".mp4": "video/mp4",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webm": "video/webm",
  ".webp": "image/webp",
};

export async function GET(
  request: Request,
  { params }: { params: { path: string[] } },
) {
  const pathSegments = params.path;

  if (
    !pathSegments.length ||
    pathSegments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        segment.includes("\\") ||
        segment.includes("\0"),
    )
  ) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  const filePath = path.join(UPLOADS_DIR, ...pathSegments);
  const relativePath = path.relative(UPLOADS_DIR, filePath);

  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  try {
    try {
      await fs.access(filePath);
    } catch {
      // Files from the first VPS implementation may still be in public/uploads.
      // Move each one into persistent storage the first time it is requested.
      const legacyPath = path.join(LEGACY_UPLOADS_DIR, ...pathSegments);
      const legacyRelativePath = path.relative(LEGACY_UPLOADS_DIR, legacyPath);

      if (
        legacyRelativePath.startsWith("..") ||
        path.isAbsolute(legacyRelativePath)
      ) {
        return NextResponse.json({ error: "File not found." }, { status: 404 });
      }

      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.copyFile(legacyPath, filePath);
      await fs.unlink(legacyPath).catch(() => undefined);
    }

    const fileStats = await fs.stat(filePath);
    if (!fileStats.isFile()) {
      return NextResponse.json({ error: "File not found." }, { status: 404 });
    }

    const contentType =
      CONTENT_TYPES[path.extname(filePath).toLowerCase()] ??
      "application/octet-stream";
    const range = request.headers.get("range");
    let start = 0;
    let end = fileStats.size - 1;
    let status = 200;

    if (range) {
      const matches = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!matches) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${fileStats.size}` },
        });
      }

      const [, startValue, endValue] = matches;
      if (!startValue && !endValue) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${fileStats.size}` },
        });
      }

      if (startValue) {
        start = Number.parseInt(startValue, 10);
        end = endValue ? Number.parseInt(endValue, 10) : end;
      } else {
        const suffixLength = Number.parseInt(endValue, 10);
        start = Math.max(fileStats.size - suffixLength, 0);
      }

      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        start >= fileStats.size ||
        end < start
      ) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${fileStats.size}` },
        });
      }

      end = Math.min(end, fileStats.size - 1);
      status = 206;
    }

    const length = end - start + 1;
    let file: Buffer;
    if (status === 206) {
      file = Buffer.alloc(length);
      const handle = await fs.open(filePath, "r");
      try {
        await handle.read(file, 0, length, start);
      } finally {
        await handle.close();
      }
    } else {
      file = await fs.readFile(filePath);
    }

    // Copy into an ArrayBuffer because Node's Buffer type is not a Web
    // Response BodyInit, even though it contains the uploaded bytes.
    const body = new Uint8Array(file).buffer;

    return new NextResponse(body, {
      status,
      headers: {
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Length": String(length),
        ...(status === 206
          ? { "Content-Range": `bytes ${start}-${end}/${fileStats.size}` }
          : {}),
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }
}
