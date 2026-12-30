import crypto from "crypto";
import { config } from "./config.js";
import type { EncryptedEnvelope, EncryptedString } from "./types.js";

const SCRYPT_KEYLEN = 64;
export const GENESIS_HASH = "0".repeat(64);

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(hashHex, "hex");
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

// Used to equalize timing when authenticating an unknown identifier (MOD-01)
export const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(24).toString("hex"));

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  // Normalize 10-digit Indian mobile numbers consistently
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  return digits;
}

export function normalizeName(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

export function blindIndexMobile(rawPhone: string): string {
  const normalized = normalizePhone(rawPhone);
  return crypto.createHmac("sha256", config.searchPepper).update(normalized).digest("hex");
}

export function encryptField(plaintext: string): EncryptedString {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", config.masterKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    keyId: config.masterKeyId,
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    ciphertext: encrypted.toString("base64"),
  };
}

export function decryptField(payload: EncryptedString): string {
  const iv = Buffer.from(payload.iv, "base64");
  const authTag = Buffer.from(payload.authTag, "base64");
  const ciphertext = Buffer.from(payload.ciphertext, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", config.masterKey, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

// MOD-06 Per-file DEK Envelope Encryption (AES-256-GCM)
export function encryptEnvelope(data: Buffer): EncryptedEnvelope {
  const dek = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", dek, iv);
  const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Wrap DEK with master KEK
  const dekIv = crypto.randomBytes(12);
  const wrapCipher = crypto.createCipheriv("aes-256-gcm", config.masterKey, dekIv);
  const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
  const dekAuthTag = wrapCipher.getAuthTag();

  return {
    keyId: config.masterKeyId,
    wrappedDek: wrappedDek.toString("base64"),
    dekIv: dekIv.toString("base64"),
    dekAuthTag: dekAuthTag.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

export function decryptEnvelope(env: EncryptedEnvelope): Buffer {
  const unwrapDecipher = crypto.createDecipheriv(
    "aes-256-gcm",
    config.masterKey,
    Buffer.from(env.dekIv, "base64")
  );
  unwrapDecipher.setAuthTag(Buffer.from(env.dekAuthTag, "base64"));
  const dek = Buffer.concat([
    unwrapDecipher.update(Buffer.from(env.wrappedDek, "base64")),
    unwrapDecipher.final(),
  ]);

  const decipher = crypto.createDecipheriv("aes-256-gcm", dek, Buffer.from(env.iv, "base64"));
  decipher.setAuthTag(Buffer.from(env.authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(env.ciphertext, "base64")),
    decipher.final(),
  ]);
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function hashOtp(code: string, salt: string): string {
  return crypto.createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

export function randomTokenHex(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

export function generateSixDigitOtp(): string {
  const num = crypto.randomInt(100000, 1000000);
  return String(num);
}

// Normalized Levenshtein similarity for duplicate detection (MOD-03)
export function normalizedLevenshtein(aRaw: string, bRaw: string): number {
  const a = normalizeName(aRaw);
  const b = normalizeName(bRaw);
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;

  const matrix: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  const dist = matrix[a.length][b.length];
  return 1 - dist / Math.max(a.length, b.length);
}
