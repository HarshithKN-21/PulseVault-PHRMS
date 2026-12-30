import crypto from "crypto";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";

dotenv.config();

interface LocalKeysFile {
  masterKeyHex: string;
  searchPepperHex: string;
  createdAt: string;
}

const LOCAL_DATA_DIR = path.resolve(process.cwd(), "data");
const LOCAL_KEYS_PATH = path.join(LOCAL_DATA_DIR, "local-keys.json");

function isValidHexKey(val: string | undefined): val is string {
  return Boolean(val && /^[0-9a-fA-F]{64}$/.test(val.trim()));
}

function loadOrCreateLocalKeys(): { masterKeyHex: string; searchPepperHex: string } {
  try {
    if (fs.existsSync(LOCAL_KEYS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_KEYS_PATH, "utf8")) as Partial<LocalKeysFile>;
      if (isValidHexKey(parsed.masterKeyHex) && isValidHexKey(parsed.searchPepperHex)) {
        return {
          masterKeyHex: parsed.masterKeyHex.trim(),
          searchPepperHex: parsed.searchPepperHex.trim(),
        };
      }
    }
  } catch {
    // Regenerate below if file is unreadable or malformed
  }

  const generated: LocalKeysFile = {
    masterKeyHex: crypto.randomBytes(32).toString("hex"),
    searchPepperHex: crypto.randomBytes(32).toString("hex"),
    createdAt: new Date().toISOString(),
  };

  try {
    fs.mkdirSync(LOCAL_DATA_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_KEYS_PATH, JSON.stringify(generated, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // Fall back to in-memory generated keys if directory is read-only
  }

  return {
    masterKeyHex: generated.masterKeyHex,
    searchPepperHex: generated.searchPepperHex,
  };
}

function resolveKeyPair(): {
  masterKey: Buffer;
  masterKeyId: string;
  searchPepper: Buffer;
} {
  const envMaster = process.env.PHRMS_MASTER_KEY;
  const envPepper = process.env.PHRMS_SEARCH_PEPPER;

  if (isValidHexKey(envMaster) && isValidHexKey(envPepper)) {
    return {
      masterKey: Buffer.from(envMaster.trim(), "hex"),
      masterKeyId: "env-k1",
      searchPepper: Buffer.from(envPepper.trim(), "hex"),
    };
  }

  const localKeys = loadOrCreateLocalKeys();
  return {
    masterKey: isValidHexKey(envMaster)
      ? Buffer.from(envMaster.trim(), "hex")
      : Buffer.from(localKeys.masterKeyHex, "hex"),
    masterKeyId: isValidHexKey(envMaster) ? "env-k1" : "local-k1",
    searchPepper: isValidHexKey(envPepper)
      ? Buffer.from(envPepper.trim(), "hex")
      : Buffer.from(localKeys.searchPepperHex, "hex"),
  };
}

const keyPair = resolveKeyPair();

export const config = {
  port: Number(process.env.PORT || 3000),
  mongodbUri: process.env.MONGODB_URI?.trim() || "mongodb://127.0.0.1:27017/phrms",
  mongodbDbName: process.env.MONGODB_DB_NAME?.trim() || "phrms",
  adminInitialPassword: process.env.ADMIN_INITIAL_PASSWORD?.trim() || "",
  masterKey: keyPair.masterKey,
  masterKeyId: keyPair.masterKeyId,
  searchPepper: keyPair.searchPepper,
  localDataDir: LOCAL_DATA_DIR,
  sessionInactivityMs: 15 * 60 * 1000, // 15 minutes (NFR-S-01)
  lockoutMaxFailures: 5, // FR-002
  lockoutDurationMs: 15 * 60 * 1000, // 15 minutes (FR-002)
  otpTtlMs: 300 * 1000, // 5 minutes (MOD-01)
  otpMaxAttempts: 3, // MOD-01
  breakGlassTtlMs: 120 * 60 * 1000, // 120 minutes (MOD-02)
  draftTtlMs: 30 * 60 * 1000, // 30 minutes (MOD-05)
  maxUploadBytes: 10 * 1024 * 1024, // 10 MB (FR-010)
  geminiApiKey:
    process.env.GEMINI_API_KEY?.trim() &&
    process.env.GEMINI_API_KEY.trim() !== "MY_GEMINI_API_KEY"
      ? process.env.GEMINI_API_KEY.trim()
      : "",
  adminEmail: "harshithkn2005@gmail.com",
  adminUsername: "harshithkn",
};
