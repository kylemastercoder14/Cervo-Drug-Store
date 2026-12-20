import crypto from "crypto";
import { NextResponse } from "next/server";

import {
  StorageUploadError,
  uploadBufferToPublicStorage,
} from "@/lib/server-upload";

export const runtime = "nodejs";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/svg+xml",
  "image/webp",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const sanitizeFileName = (name: string) =>
  name.replace(/[^a-zA-Z0-9._-]/g, "-").replace(/-+/g, "-");

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "A file is required." }, { status: 400 });
    }

    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "Files must be smaller than 10 MB." },
        { status: 400 },
      );
    }

    if (!ALLOWED_CONTENT_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Only JPG, PNG, WebP, SVG, PDF, DOC, and DOCX files are allowed." },
        { status: 400 },
      );
    }

    const fileName = sanitizeFileName(file.name) || "upload";
    const key = `uploads/${Date.now()}-${crypto.randomUUID()}-${fileName}`;
    const result = await uploadBufferToPublicStorage({
      buffer: Buffer.from(await file.arrayBuffer()),
      key,
      contentType: file.type,
    });

    return NextResponse.json({ url: result.url });
  } catch (error) {
    console.error("File upload failed:", error);
    return NextResponse.json(
      {
        error:
          error instanceof StorageUploadError
            ? error.message
            : "The upload service is unavailable. Please try again later.",
      },
      { status: 500 },
    );
  }
}
