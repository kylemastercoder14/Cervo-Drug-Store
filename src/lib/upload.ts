export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UploadError";
  }
}

/**
 * Uploads through the application server so storage credentials remain on the
 * server and are read at request time instead of being bundled into the admin
 * browser session.
 */
export async function upload(
  file: File,
  progressCallback?: (progress: number) => void,
) {
  const formData = new FormData();
  formData.set("file", file);
  progressCallback?.(0);

  let response: Response;
  try {
    response = await fetch("/api/upload", {
      method: "POST",
      body: formData,
    });
  } catch {
    throw new UploadError(
      "Unable to reach the upload service. Please check your connection and try again.",
    );
  }

  const result = (await response.json().catch(() => null)) as {
    error?: string;
    url?: string;
  } | null;

  if (!response.ok || !result?.url) {
    throw new UploadError(
      result?.error || "We could not upload your file right now. Please try again.",
    );
  }

  progressCallback?.(100);
  return { url: result.url };
}
