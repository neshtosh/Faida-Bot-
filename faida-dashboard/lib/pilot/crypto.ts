/**
 * Hashing and encryption compatible with the bot (faida-export/src/lib/privacy.js).
 * FAIDA_HASH_SALT and FAIDA_ENCRYPTION_KEY must have the same values in both apps,
 * or the dashboard and the bot won't recognise the same person.
 */
import crypto from "crypto";

const salt = () => process.env.FAIDA_HASH_SALT || "faida-privacy-salt";

/** Same as the bot's hashUserId(userId). */
export function hashUserId(userId: string): string {
  return crypto.createHash("sha256").update(`${salt()}:${userId}`).digest("hex");
}

/** The WhatsApp user ID the bot sees for a phone number in international form (2547…). */
export function userIdForPhone(phone: string): string {
  return `${phone.replace(/\D/g, "")}@s.whatsapp.net`;
}

function key(): Buffer | null {
  const secret = process.env.FAIDA_ENCRYPTION_KEY || process.env.REMINDER_ENCRYPTION_KEY;
  return secret ? crypto.createHash("sha256").update(secret).digest() : null;
}

export function isEncryptionConfigured(): boolean {
  return !!key();
}

export function encryptString(plaintext: string | null | undefined): string | null {
  const k = key();
  if (!k || plaintext == null) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", k, iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((b) => b.toString("base64")).join(".");
}

export function decryptString(payload: string | null | undefined): string | null {
  const k = key();
  if (!k || !payload) return null;
  try {
    const [iv, tag, ciphertext] = payload.split(".").map((p) => Buffer.from(p, "base64"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", k, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function encryptJson(value: unknown): string | null {
  return encryptString(JSON.stringify(value));
}

export function decryptJson<T = any>(payload: string | null | undefined): T | null {
  const text = decryptString(payload);
  if (text == null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
