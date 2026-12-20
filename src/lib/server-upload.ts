import AWS from "aws-sdk";
import fs from "fs/promises";
import path from "path";

const S3_REGION = process.env.S3_REGION || "ap-southeast-2";
const S3_ACCESS_KEY_ID =
  process.env.S3_ACCESS_KEY_ID || process.env.NEXT_PUBLIC_S3_ACCESS_KEY_ID;
const S3_SECRET_ACCESS_KEY =
  process.env.S3_SECRET_ACCESS_KEY || process.env.NEXT_PUBLIC_S3_SECRET_ACCESS_KEY;
const S3_BUCKET_NAME =
  process.env.S3_BUCKET_NAME || process.env.NEXT_PUBLIC_S3_BUCKET_NAME;

export class StorageUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageUploadError";
  }
}

const hasS3Config = () =>
  Boolean(S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY && S3_BUCKET_NAME);

const createS3Client = () => {
  AWS.config.update({
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
  });

  return new AWS.S3({
    params: {
      Bucket: S3_BUCKET_NAME,
    },
    region: S3_REGION,
  });
};

export async function uploadBufferToPublicStorage({
  buffer,
  key,
  contentType,
}: {
  buffer: Buffer;
  key: string;
  contentType?: string;
}) {
  const normalizedKey = key.replace(/^\/+/, "").replace(/\\/g, "/");

  if (hasS3Config()) {
    const s3 = createS3Client();

    try {
      await s3
        .putObject({
          Bucket: S3_BUCKET_NAME!,
          Key: normalizedKey,
          Body: buffer,
          ContentType: contentType,
        })
        .promise();
    } catch (error) {
      const awsError = error as { code?: string; statusCode?: number };

      if (
        awsError.code === "CredentialsError" ||
        awsError.code === "InvalidAccessKeyId" ||
        awsError.code === "SignatureDoesNotMatch"
      ) {
        throw new StorageUploadError(
          "S3 credentials could not be verified. Update the server S3 credentials and restart the application.",
        );
      }

      if (awsError.code === "AccessDenied" || awsError.statusCode === 403) {
        throw new StorageUploadError(
          "The S3 account does not have permission to upload to this bucket. Grant s3:PutObject for the uploads/* path.",
        );
      }

      if (
        awsError.code === "NetworkingError" ||
        awsError.code === "TimeoutError" ||
        awsError.statusCode === 408
      ) {
        throw new StorageUploadError(
          "The server could not reach S3. Check the VPS network connection and S3 region.",
        );
      }

      throw new StorageUploadError(
        "S3 rejected the upload. Check the server logs for the storage error code.",
      );
    }

    return {
      url: `https://${S3_BUCKET_NAME}.s3.${S3_REGION}.amazonaws.com/${normalizedKey}`,
    };
  }

  const publicPath = path.join(process.cwd(), "public", normalizedKey);
  await fs.mkdir(path.dirname(publicPath), { recursive: true });
  await fs.writeFile(publicPath, buffer);

  return {
    url: `/${normalizedKey}`,
  };
}
