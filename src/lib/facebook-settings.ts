import crypto from "crypto";
import db from "@/lib/db";

const FACEBOOK_SETTINGS_ID = "default";
const ENCRYPTED_TOKEN_PREFIX = "v1:";

const getEncryptionKey = () => {
  const secret =
    process.env.FACEBOOK_TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.JWT_SECRET?.trim();

  if (!secret) {
    throw new Error(
      "Facebook token encryption requires FACEBOOK_TOKEN_ENCRYPTION_KEY or JWT_SECRET.",
    );
  }

  return crypto.createHash("sha256").update(secret).digest();
};

const encryptToken = (token: string) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_TOKEN_PREFIX}${iv.toString("base64url")}.${authTag.toString("base64url")}.${encrypted.toString("base64url")}`;
};

const decryptToken = (value: string) => {
  if (!value.startsWith(ENCRYPTED_TOKEN_PREFIX)) {
    // Allows a one-time seamless migration if a token was previously stored
    // before encryption was introduced.
    return value;
  }

  const [ivValue, authTagValue, encryptedValue] = value
    .slice(ENCRYPTED_TOKEN_PREFIX.length)
    .split(".");

  if (!ivValue || !authTagValue || !encryptedValue) {
    throw new Error("The stored Facebook access token is malformed.");
  }

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(ivValue, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(authTagValue, "base64url"));

  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");
};

/**
 * Returns only whether an admin-managed Page token exists. The token itself
 * must stay server-side and must never be sent to a client component.
 */
export async function getFacebookTokenConfiguration() {
  const settings = await db.facebookSettings.findUnique({
    where: { id: FACEBOOK_SETTINGS_ID },
    select: { pageAccessToken: true, updatedAt: true },
  });

  return {
    databaseTokenConfigured: Boolean(settings?.pageAccessToken?.trim()),
    databaseTokenUpdatedAt: settings?.updatedAt ?? null,
  };
}

export async function getDatabaseFacebookPageAccessToken() {
  const settings = await db.facebookSettings.findUnique({
    where: { id: FACEBOOK_SETTINGS_ID },
    select: { pageAccessToken: true },
  });

  return settings?.pageAccessToken
    ? decryptToken(settings.pageAccessToken).trim() || undefined
    : undefined;
}

export async function saveFacebookPageAccessToken(token: string) {
  return db.facebookSettings.upsert({
    where: { id: FACEBOOK_SETTINGS_ID },
    create: { id: FACEBOOK_SETTINGS_ID, pageAccessToken: encryptToken(token) },
    update: { pageAccessToken: encryptToken(token) },
    select: { updatedAt: true },
  });
}
