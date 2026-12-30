import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import express, { type Request, type Response, type NextFunction } from "express";
import JSZip from "jszip";
import multer from "multer";
import { z } from "zod";
import { db } from "./db.js";
import { config } from "./config.js";
import {
  DUMMY_PASSWORD_HASH,
  blindIndexMobile,
  decryptEnvelope,
  decryptField,
  encryptEnvelope,
  encryptField,
  generateSixDigitOtp,
  hashOtp,
  hashPassword,
  normalizeName,
  normalizePhone,
  normalizedLevenshtein,
  randomTokenHex,
  sha256Hex,
  verifyPassword,
} from "./crypto.js";
import { evaluateAllergyConflicts } from "./services/allergyEngine.js";
import { recordAudit, sanitizeCsvCell, verifyAuditChain } from "./services/auditService.js";
import { inspectMagicBytes } from "./services/magicBytes.js";
import { generatePatientSummaryPdf } from "./services/pdfSummary.js";
import { generateProjectGuidePdf } from "./services/projectGuidePdf.js";
import { streamAiAssistantReply, type ChatTurn } from "./services/aiAssistant.js";
import type {
  AppointmentRecord,
  DocumentRecord,
  PatientRecord,
  Role,
  SessionRecord,
  UserAccount,
  VisitDraft,
  VisitRecord,
} from "./types.js";

// Express request augmentation
interface AuthContext {
  session: SessionRecord;
  user: UserAccount | null; // null when PATIENT OTP session
  role: Role;
  actorId: string;
  actorName: string;
  patientId?: string;
}

type AuthedRequest = Request & { auth?: AuthContext };

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes },
});

function getIp(req: Request): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) {
    return fwd.split(",")[0].trim().slice(0, 64);
  }
  return req.socket.remoteAddress || "127.0.0.1";
}

function zodErrorPayload(err: z.ZodError) {
  return {
    error: "VALIDATION_FAILED",
    message: err.issues[0]?.message || "Invalid input fields",
    fields: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  };
}

function toPublicUser(u: UserAccount) {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    fullName: u.fullName,
    title: u.title,
    department: u.department || "General",
    role: u.role,
    passwordSet: u.passwordSet,
    isActive: u.isActive,
    failedAttempts: u.failedAttempts,
    lockedUntil: u.lockedUntil,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    avatarUrl: u.avatarUrl || null,
  };
}

function safeDecrypt(payload: PatientRecord["mobileEncrypted"] | undefined): string {
  if (!payload) return "";
  try {
    return decryptField(payload);
  } catch {
    return "[Encrypted]";
  }
}

function toPatientView(p: PatientRecord, role: Role) {
  const includeClinical = role !== "RECEPTIONIST";
  return {
    patientId: p.patientId,
    fullName: p.fullName,
    dob: p.dob,
    gender: p.gender,
    bloodGroup: p.bloodGroup,
    mobile: safeDecrypt(p.mobileEncrypted),
    address: safeDecrypt(p.addressEncrypted),
    emergencyContact: p.emergencyContact,
    emergencyPhone: safeDecrypt(p.emergencyPhoneEncrypted),
    allergies: includeClinical ? p.allergies : [],
    allergyCount: p.allergies.length,
    assignedDoctorIds: p.assignedDoctorIds,
    dpdpConsentAccepted: p.dpdpConsentAccepted,
    dpdpConsentAt: p.dpdpConsentAt,
    status: p.status,
    archivedAt: p.archivedAt || null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

// ---------- MOD-02 Live RBAC Permission Matrix ----------
const ROLE_PERMISSIONS: Record<Role, Set<string>> = {
  ADMIN: new Set([
    "USER:MANAGE",
    "PATIENT:READ",
    "PATIENT:WRITE",
    "PATIENT:ARCHIVE",
    "APPT:READ",
    "APPT:WRITE",
    "VISIT:READ", // Admin cannot create/edit clinical visits (SDD-PHRMS-001 MOD-02 boundary)
    "DOC:READ",
    "DOC:ARCHIVE",
    "AUDIT:READ",
    "REPORT:EXPORT",
    "BREAK_GLASS:REVIEW",
    "AI:CHAT",
  ]),
  DOCTOR: new Set([
    "PATIENT:READ",
    "APPT:READ",
    "APPT:WRITE",
    "VISIT:READ",
    "VISIT:WRITE",
    "DOC:READ",
    "DOC:WRITE",
    "BREAK_GLASS:REQUEST",
    "AI:CHAT",
  ]),
  NURSE_LAB_TECH: new Set([
    "PATIENT:READ",
    "APPT:READ",
    "VISIT:READ",
    "DOC:READ",
    "DOC:WRITE",
    "AI:CHAT",
  ]),
  RECEPTIONIST: new Set([
    "PATIENT:READ",
    "PATIENT:WRITE",
    "APPT:READ",
    "APPT:WRITE",
    "AI:CHAT",
  ]),
  PATIENT: new Set([
    "PATIENT:OWN_READ",
    "APPT:OWN_READ",
    "VISIT:OWN_READ",
    "DOC:OWN_READ",
    "AI:CHAT",
  ]),
};

function hasPermission(role: Role, perm: string): boolean {
  return ROLE_PERMISSIONS[role]?.has(perm) ?? false;
}

async function hasActiveBreakGlass(doctorId: string, patientId: string): Promise<boolean> {
  const grants = await db.findAll("break_glass");
  const nowMs = Date.now();
  return grants.some(
    (g) =>
      g.doctorId === doctorId &&
      g.patientId === patientId &&
      g.status === "ACTIVE_EMERGENCY" &&
      new Date(g.expiresAt).getTime() > nowMs
  );
}

// ---------- MOD-01 & MOD-02 Live Session & RBAC Middleware ----------
async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      res.status(401).json({ error: "AUTH_REQUIRED", message: "Please sign in to continue." });
      return;
    }

    const session = await db.findOne(
      "sessions",
      (s) => s.sessionId === token,
      { sessionId: token }
    );
    if (!session) {
      res.status(401).json({ error: "SESSION_INVALID", message: "Session not found or revoked." });
      return;
    }

    const now = Date.now();
    if (new Date(session.expiresAt).getTime() <= now) {
      await db.deleteOne("sessions", "sessionId", session.sessionId);
      res.status(401).json({
        error: "SESSION_EXPIRED",
        message: "Your session expired after 15 minutes of inactivity. Please sign in again.",
      });
      return;
    }

    // Extend sliding 15-minute inactivity window (NFR-S-01)
    session.lastActiveAt = new Date(now).toISOString();
    session.expiresAt = new Date(now + config.sessionInactivityMs).toISOString();
    await db.replaceOne("sessions", "sessionId", session.sessionId, session);

    if (session.role === "PATIENT" && session.patientId) {
      const patient = await db.findOne(
        "patients",
        (p) => p.patientId === session.patientId,
        { patientId: session.patientId }
      );
      if (!patient || patient.status === "ARCHIVED") {
        res.status(403).json({ error: "PATIENT_INACTIVE", message: "Patient portal access unavailable." });
        return;
      }
      req.auth = {
        session,
        user: null,
        role: "PATIENT",
        actorId: patient.patientId,
        actorName: patient.fullName,
        patientId: patient.patientId,
      };
      next();
      return;
    }

    // Live role lookup ensures FR-003 immediate effect on next HTTP request
    const liveUser = await db.findOne(
      "users",
      (u) => u.id === session.userId,
      { id: session.userId }
    );
    if (!liveUser || !liveUser.isActive) {
      await db.deleteOne("sessions", "sessionId", session.sessionId);
      await recordAudit({
        actorId: session.userId,
        actorName: liveUser?.fullName || "Unknown",
        actorRole: session.role,
        action: "ACCESS_DENIED",
        resourceType: "SESSION",
        resourceId: session.sessionId,
        ipAddress: getIp(req),
        outcome: "DENIED",
        context: { reason: "RBAC_ROLE_REVOKED" },
      });
      res.status(403).json({
        error: "RBAC_ROLE_REVOKED",
        message: "Account deactivated or role revoked.",
      });
      return;
    }

    req.auth = {
      session,
      user: liveUser,
      role: liveUser.role, // Live role from DB!
      actorId: liveUser.id,
      actorName: liveUser.fullName,
    };
    next();
  } catch (err) {
    console.error("[AUTH MIDDLEWARE]", err);
    res.status(500).json({ error: "AUTH_ERROR", message: "Authentication check failed." });
  }
}

function requirePerm(perm: string) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({ error: "AUTH_REQUIRED" });
      return;
    }
    if (!hasPermission(auth.role, perm)) {
      await recordAudit({
        actorId: auth.actorId,
        actorName: auth.actorName,
        actorRole: auth.role,
        action: "ACCESS_DENIED",
        resourceType: perm.split(":")[0],
        resourceId: req.params.id || req.params.patientId || "ENDPOINT",
        ipAddress: getIp(req),
        outcome: "DENIED",
        context: { requiredPermission: perm },
      });
      res.status(403).json({
        error: "RBAC_PERMISSION_DENIED",
        message: `Role ${auth.role} does not have permission for ${perm}.`,
      });
      return;
    }
    next();
  };
}

// ---------- Public System Status (for First-Run Admin Claim UI) ----------
router.get("/system/status", async (_req, res) => {
  await db.init();
  const admin = await db.findOne(
    "users",
    (u) => u.username === config.adminUsername,
    { username: config.adminUsername }
  );
  const dbStatus = db.getStatus();
  res.json({
    appName: "PulseVault PHRMS",
    adminName: "Harshith K N",
    adminUsername: config.adminUsername,
    adminEmail: config.adminEmail,
    adminClaimed: Boolean(admin?.passwordSet),
    requiresFirstRunSetup: Boolean(admin && !admin.passwordSet && !config.adminInitialPassword),
    dbEngine: dbStatus.engine,
    dbName: dbStatus.dbName,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim() || config.geminiApiKey),
  });
});

// One-time atomic first-run admin claim for Harshith K N
const bootstrapSchema = z.object({
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  applyToSeededStaff: z.boolean().optional(),
});

router.post("/auth/bootstrap-admin", async (req, res) => {
  if (config.adminInitialPassword) {
    res.status(409).json({
      error: "BOOTSTRAP_LOCKED",
      message: "Admin password is already configured via server environment.",
    });
    return;
  }
  const parsed = bootstrapSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const admin = await db.findOne(
    "users",
    (u) => u.username === config.adminUsername,
    { username: config.adminUsername }
  );
  if (!admin) {
    res.status(404).json({ error: "ADMIN_NOT_FOUND" });
    return;
  }
  if (admin.passwordSet) {
    res.status(409).json({
      error: "BOOTSTRAP_LOCKED",
      message: "The administrator password has already been initialized.",
    });
    return;
  }

  const nowIso = new Date().toISOString();
  admin.passwordHash = hashPassword(parsed.data.password);
  admin.passwordSet = true;
  admin.updatedAt = nowIso;
  await db.replaceOne("users", "id", admin.id, admin);

  if (parsed.data.applyToSeededStaff) {
    const allUsers = await db.findAll("users");
    for (const u of allUsers) {
      if (u.id !== admin.id && !u.passwordSet) {
        u.passwordHash = hashPassword(parsed.data.password);
        u.passwordSet = true;
        u.updatedAt = nowIso;
        await db.replaceOne("users", "id", u.id, u);
      }
    }
  }

  const session: SessionRecord = {
    sessionId: randomTokenHex(32),
    userId: admin.id,
    role: admin.role,
    createdAt: nowIso,
    lastActiveAt: nowIso,
    expiresAt: new Date(Date.now() + config.sessionInactivityMs).toISOString(),
    ipAddress: getIp(req),
  };
  await db.insertOne("sessions", session);

  await recordAudit({
    actorId: admin.id,
    actorName: admin.fullName,
    actorRole: admin.role,
    action: "ADMIN_BOOTSTRAP",
    resourceType: "USER",
    resourceId: admin.id,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { staffInitialized: Boolean(parsed.data.applyToSeededStaff) },
  });

  res.status(201).json({
    accessToken: session.sessionId,
    expiresAt: session.expiresAt,
    user: toPublicUser(admin),
  });
});

// ---------- MOD-01 Staff Authentication & Brute-Force Lockout ----------
const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Enter username or email").max(120),
  password: z.string().min(1, "Enter password").max(128),
});

router.post("/auth/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }

  const identifier = parsed.data.identifier.toLowerCase();
  const ip = getIp(req);
  const allUsers = await db.findAll("users");
  const user = allUsers.find(
    (u) => u.username.toLowerCase() === identifier || u.email.toLowerCase() === identifier
  );

  if (!user) {
    // Equalize response timing (MOD-01)
    verifyPassword(parsed.data.password, DUMMY_PASSWORD_HASH);
    await recordAudit({
      actorId: null,
      actorName: "Unknown",
      actorRole: "ANONYMOUS",
      action: "LOGIN_FAILED",
      resourceType: "AUTH",
      resourceId: identifier,
      ipAddress: ip,
      outcome: "DENIED",
    });
    res.status(401).json({
      error: "AUTH_INVALID_CREDENTIALS",
      message: "Invalid username/email or password.",
    });
    return;
  }

  // Check active brute-force lockout (FR-002)
  if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
    const retryAfterSeconds = Math.ceil(
      (new Date(user.lockedUntil).getTime() - Date.now()) / 1000
    );
    await recordAudit({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: "LOGIN_BLOCKED_LOCKED",
      resourceType: "USER",
      resourceId: user.id,
      ipAddress: ip,
      outcome: "DENIED",
      context: { retryAfterSeconds },
    });
    res.status(423).json({
      error: "AUTH_ACCOUNT_LOCKED",
      message: `Account locked for 15 minutes after 5 failed attempts. Try again in ${Math.ceil(retryAfterSeconds / 60)} min.`,
      retryAfterSeconds,
    });
    return;
  }

  if (!user.isActive) {
    await recordAudit({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: "ACCESS_DENIED",
      resourceType: "USER",
      resourceId: user.id,
      ipAddress: ip,
      outcome: "DENIED",
      context: { reason: "AUTH_USER_DEACTIVATED" },
    });
    res.status(403).json({
      error: "AUTH_USER_DEACTIVATED",
      message: "This account has been deactivated by the administrator.",
    });
    return;
  }

  if (!user.passwordSet || !user.passwordHash) {
    res.status(403).json({
      error: "PASSWORD_NOT_INITIALIZED",
      message:
        user.username === config.adminUsername
          ? "Complete the first-run administrator setup to choose your password."
          : "Ask your system administrator to initialize a password for this account.",
    });
    return;
  }

  const matched = verifyPassword(parsed.data.password, user.passwordHash);
  if (!matched) {
    user.failedAttempts += 1;
    user.updatedAt = new Date().toISOString();

    if (user.failedAttempts >= config.lockoutMaxFailures) {
      user.lockedUntil = new Date(Date.now() + config.lockoutDurationMs).toISOString();
      await db.replaceOne("users", "id", user.id, user);
      await recordAudit({
        actorId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        action: "ACCOUNT_LOCKED",
        resourceType: "USER",
        resourceId: user.id,
        ipAddress: ip,
        outcome: "DENIED",
        context: { failedAttempts: user.failedAttempts, lockoutMinutes: 15 },
      });
      res.status(423).json({
        error: "AUTH_ACCOUNT_LOCKED",
        message: "Account locked for 15 minutes after 5 consecutive failed login attempts.",
        retryAfterSeconds: Math.floor(config.lockoutDurationMs / 1000),
      });
      return;
    }

    await db.replaceOne("users", "id", user.id, user);
    await recordAudit({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: "LOGIN_FAILED",
      resourceType: "USER",
      resourceId: user.id,
      ipAddress: ip,
      outcome: "DENIED",
      context: { failedAttempts: user.failedAttempts },
    });
    res.status(401).json({
      error: "AUTH_INVALID_CREDENTIALS",
      message: `Invalid credentials. ${config.lockoutMaxFailures - user.failedAttempts} attempt(s) remaining before 15-minute lockout.`,
      remainingAttempts: config.lockoutMaxFailures - user.failedAttempts,
    });
    return;
  }

  // Successful login resets failure counters
  user.failedAttempts = 0;
  user.lockedUntil = null;
  user.updatedAt = new Date().toISOString();
  await db.replaceOne("users", "id", user.id, user);

  const nowIso = new Date().toISOString();
  const session: SessionRecord = {
    sessionId: randomTokenHex(32),
    userId: user.id,
    role: user.role,
    createdAt: nowIso,
    lastActiveAt: nowIso,
    expiresAt: new Date(Date.now() + config.sessionInactivityMs).toISOString(),
    ipAddress: ip,
  };
  await db.insertOne("sessions", session);

  await recordAudit({
    actorId: user.id,
    actorName: user.fullName,
    actorRole: user.role,
    action: "LOGIN_SUCCESS",
    resourceType: "USER",
    resourceId: user.id,
    ipAddress: ip,
    outcome: "ALLOWED",
  });

  res.json({
    accessToken: session.sessionId,
    expiresAt: session.expiresAt,
    user: toPublicUser(user),
  });
});

// ---------- MOD-01 Patient Self-Service 6-Digit OTP ----------
const otpReqSchema = z.object({
  contact: z.string().trim().min(4, "Enter your PHR ID or registered 10-digit mobile number"),
});

router.post("/auth/patient/request-otp", async (req, res) => {
  const parsed = otpReqSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const input = parsed.data.contact.trim();
  const allPatients = await db.findAll("patients");
  let patient: PatientRecord | undefined;

  if (/^PHR-/i.test(input)) {
    patient = allPatients.find(
      (p) => p.patientId.toLowerCase() === input.toLowerCase() && p.status === "ACTIVE"
    );
  } else {
    const blind = blindIndexMobile(input);
    patient = allPatients.find((p) => p.mobileBlindIndex === blind && p.status === "ACTIVE");
  }

  if (!patient) {
    res.status(404).json({
      error: "PATIENT_NOT_FOUND",
      message: "No active patient record matched that PHR ID or mobile number.",
    });
    return;
  }

  const code = generateSixDigitOtp();
  const salt = randomTokenHex(8);
  const challengeId = `otp-${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + config.otpTtlMs).toISOString();
  const plainMobile = safeDecrypt(patient.mobileEncrypted);
  const contactMasked = plainMobile.length >= 4 ? `••••••${plainMobile.slice(-4)}` : "registered phone";

  await db.insertOne("otp_challenges", {
    challengeId,
    patientId: patient.patientId,
    contactMasked,
    otpHash: hashOtp(code, salt),
    salt,
    attempts: 0,
    consumed: false,
    createdAt: nowIso,
    expiresAt,
  });

  await recordAudit({
    actorId: patient.patientId,
    actorName: patient.fullName,
    actorRole: "PATIENT",
    action: "OTP_REQUESTED",
    resourceType: "OTP_CHALLENGE",
    resourceId: challengeId,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { ttlSeconds: 300 },
  });

  // In local dev without Twilio/SMS gateway, return devPreviewOtp so the user can test FR-013 end-to-end
  res.json({
    challengeId,
    contactMasked,
    expiresAt,
    ttlSeconds: 300,
    patientNameHint: patient.fullName,
    devPreviewOtp: code,
  });
});

const otpVerifySchema = z.object({
  challengeId: z.string().min(4),
  otpCode: z.string().regex(/^\d{6}$/, "Enter the 6-digit numeric OTP"),
});

router.post("/auth/patient/verify-otp", async (req, res) => {
  const parsed = otpVerifySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }

  const challenge = await db.findOne(
    "otp_challenges",
    (c) => c.challengeId === parsed.data.challengeId,
    { challengeId: parsed.data.challengeId }
  );

  if (!challenge || challenge.consumed || new Date(challenge.expiresAt).getTime() <= Date.now()) {
    res.status(410).json({
      error: "OTP_EXPIRED_OR_USED",
      message: "This OTP challenge has expired or was already used. Request a new code.",
    });
    return;
  }

  if (challenge.attempts >= config.otpMaxAttempts) {
    challenge.consumed = true;
    await db.replaceOne("otp_challenges", "challengeId", challenge.challengeId, challenge);
    res.status(429).json({
      error: "OTP_ATTEMPTS_EXCEEDED",
      message: "Too many wrong OTP entries. Request a new verification code.",
    });
    return;
  }

  const computed = hashOtp(parsed.data.otpCode, challenge.salt);
  const match =
    computed.length === challenge.otpHash.length &&
    crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(challenge.otpHash));

  if (!match) {
    challenge.attempts += 1;
    if (challenge.attempts >= config.otpMaxAttempts) {
      challenge.consumed = true;
    }
    await db.replaceOne("otp_challenges", "challengeId", challenge.challengeId, challenge);
    await recordAudit({
      actorId: challenge.patientId,
      actorName: challenge.patientId,
      actorRole: "PATIENT",
      action: "OTP_LOGIN_FAILED",
      resourceType: "OTP_CHALLENGE",
      resourceId: challenge.challengeId,
      ipAddress: getIp(req),
      outcome: "DENIED",
      context: { attempts: challenge.attempts },
    });
    res.status(challenge.attempts >= config.otpMaxAttempts ? 429 : 401).json({
      error: challenge.attempts >= config.otpMaxAttempts ? "OTP_ATTEMPTS_EXCEEDED" : "OTP_INVALID",
      message:
        challenge.attempts >= config.otpMaxAttempts
          ? "Maximum attempts exceeded. Challenge burned; request a new OTP."
          : `Incorrect OTP. ${config.otpMaxAttempts - challenge.attempts} attempt(s) left.`,
    });
    return;
  }

  challenge.consumed = true;
  await db.replaceOne("otp_challenges", "challengeId", challenge.challengeId, challenge);

  const patient = await db.findOne(
    "patients",
    (p) => p.patientId === challenge.patientId,
    { patientId: challenge.patientId }
  );
  if (!patient) {
    res.status(404).json({ error: "PATIENT_NOT_FOUND" });
    return;
  }

  const nowIso = new Date().toISOString();
  const session: SessionRecord = {
    sessionId: randomTokenHex(32),
    userId: patient.patientId,
    role: "PATIENT",
    patientId: patient.patientId,
    createdAt: nowIso,
    lastActiveAt: nowIso,
    expiresAt: new Date(Date.now() + config.sessionInactivityMs).toISOString(),
    ipAddress: getIp(req),
  };
  await db.insertOne("sessions", session);

  await recordAudit({
    actorId: patient.patientId,
    actorName: patient.fullName,
    actorRole: "PATIENT",
    action: "OTP_LOGIN_SUCCESS",
    resourceType: "PATIENT",
    resourceId: patient.patientId,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
  });

  res.json({
    accessToken: session.sessionId,
    expiresAt: session.expiresAt,
    user: {
      id: patient.patientId,
      username: patient.patientId,
      email: "",
      fullName: patient.fullName,
      title: "Patient Self-Service Portal",
      department: "Personal Health Record",
      role: "PATIENT" as Role,
      patientId: patient.patientId,
      isActive: true,
      passwordSet: true,
    },
  });
});

router.post("/auth/logout", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  await db.deleteOne("sessions", "sessionId", auth.session.sessionId);
  await recordAudit({
    actorId: auth.actorId,
    actorName: auth.actorName,
    actorRole: auth.role,
    action: "LOGOUT",
    resourceType: "SESSION",
    resourceId: auth.session.sessionId,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
  });
  res.json({ ok: true });
});

router.get("/auth/me", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  if (auth.role === "PATIENT" && auth.patientId) {
    res.json({
      expiresAt: auth.session.expiresAt,
      user: {
        id: auth.patientId,
        username: auth.patientId,
        email: "",
        fullName: auth.actorName,
        title: "Patient Self-Service Portal",
        department: "Personal Health Record",
        role: "PATIENT",
        patientId: auth.patientId,
        isActive: true,
        passwordSet: true,
      },
    });
    return;
  }
  res.json({ expiresAt: auth.session.expiresAt, user: toPublicUser(auth.user!) });
});

// ---------- Staff Directory (doctors list for appointments) ----------
router.get("/staff/doctors", requireAuth, async (_req, res) => {
  const users = await db.findAll("users");
  const doctors = users
    .filter((u) => u.role === "DOCTOR" && u.isActive)
    .map((u) => ({
      id: u.id,
      fullName: u.fullName,
      title: u.title,
      department: u.department || "General Medicine",
      avatarUrl: u.avatarUrl || null,
    }));
  res.json({ doctors });
});

// ---------- Admin User CRUD & Live Role Control (FR-003) ----------
router.get("/users", requireAuth, requirePerm("USER:MANAGE"), async (_req, res) => {
  const users = await db.findAll("users");
  users.sort((a, b) => a.fullName.localeCompare(b.fullName));
  res.json({ users: users.map(toPublicUser) });
});

const createUserSchema = z.object({
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/),
  email: z.string().trim().email(),
  fullName: z.string().trim().min(2).max(80),
  title: z.string().trim().min(2).max(80),
  department: z.string().trim().min(2).max(80),
  role: z.enum(["ADMIN", "DOCTOR", "NURSE_LAB_TECH", "RECEPTIONIST"]),
  password: z.string().min(8).max(128),
});

router.post("/users", requireAuth, requirePerm("USER:MANAGE"), async (req: AuthedRequest, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const existing = await db.findAll("users");
  if (
    existing.some(
      (u) =>
        u.username.toLowerCase() === parsed.data.username.toLowerCase() ||
        u.email.toLowerCase() === parsed.data.email.toLowerCase()
    )
  ) {
    res.status(409).json({ error: "USER_EXISTS", message: "Username or email already exists." });
    return;
  }
  const nowIso = new Date().toISOString();
  const user: UserAccount = {
    id: `usr-${crypto.randomBytes(5).toString("hex")}`,
    username: parsed.data.username.toLowerCase(),
    email: parsed.data.email.toLowerCase(),
    fullName: parsed.data.fullName,
    title: parsed.data.title,
    department: parsed.data.department,
    role: parsed.data.role,
    passwordHash: hashPassword(parsed.data.password),
    passwordSet: true,
    isActive: true,
    failedAttempts: 0,
    lockedUntil: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await db.insertOne("users", user);
  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "USER_CREATE",
    resourceType: "USER",
    resourceId: user.id,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { assignedRole: user.role },
  });
  res.status(201).json({ user: toPublicUser(user) });
});

const patchUserSchema = z.object({
  role: z.enum(["ADMIN", "DOCTOR", "NURSE_LAB_TECH", "RECEPTIONIST"]).optional(),
  isActive: z.boolean().optional(),
  title: z.string().trim().min(2).max(80).optional(),
  department: z.string().trim().min(2).max(80).optional(),
});

router.patch("/users/:id", requireAuth, requirePerm("USER:MANAGE"), async (req: AuthedRequest, res) => {
  const parsed = patchUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const target = await db.findOne("users", (u) => u.id === req.params.id, { id: req.params.id });
  if (!target) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }
  // Prevent self-deactivation lock-out
  if (target.id === req.auth!.actorId && parsed.data.isActive === false) {
    res.status(400).json({ error: "CANNOT_DEACTIVATE_SELF", message: "You cannot deactivate your own Admin account." });
    return;
  }
  const oldRole = target.role;
  if (parsed.data.role) target.role = parsed.data.role;
  if (typeof parsed.data.isActive === "boolean") target.isActive = parsed.data.isActive;
  if (parsed.data.title) target.title = parsed.data.title;
  if (parsed.data.department) target.department = parsed.data.department;
  target.updatedAt = new Date().toISOString();
  await db.replaceOne("users", "id", target.id, target);

  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: parsed.data.role && parsed.data.role !== oldRole ? "ROLE_CHANGED" : "USER_UPDATE",
    resourceType: "USER",
    resourceId: target.id,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { fromRole: oldRole, toRole: target.role, isActive: target.isActive },
  });
  res.json({ user: toPublicUser(target) });
});

router.post("/users/:id/unlock", requireAuth, requirePerm("USER:MANAGE"), async (req: AuthedRequest, res) => {
  const target = await db.findOne("users", (u) => u.id === req.params.id, { id: req.params.id });
  if (!target) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }
  target.failedAttempts = 0;
  target.lockedUntil = null;
  target.updatedAt = new Date().toISOString();
  await db.replaceOne("users", "id", target.id, target);
  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "ACCOUNT_UNLOCKED",
    resourceType: "USER",
    resourceId: target.id,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
  });
  res.json({ user: toPublicUser(target) });
});

router.post("/users/:id/reset-password", requireAuth, requirePerm("USER:MANAGE"), async (req: AuthedRequest, res) => {
  const parsed = z.object({ password: z.string().min(8).max(128) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const target = await db.findOne("users", (u) => u.id === req.params.id, { id: req.params.id });
  if (!target) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }
  target.passwordHash = hashPassword(parsed.data.password);
  target.passwordSet = true;
  target.failedAttempts = 0;
  target.lockedUntil = null;
  target.updatedAt = new Date().toISOString();
  await db.replaceOne("users", "id", target.id, target);
  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "PASSWORD_RESET",
    resourceType: "USER",
    resourceId: target.id,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
  });
  res.json({ user: toPublicUser(target) });
});

// ---------- MOD-02 Break-Glass Emergency Elevation (FR-016) ----------
router.get("/break-glass", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  if (auth.role !== "ADMIN" && auth.role !== "DOCTOR") {
    res.status(403).json({ error: "RBAC_PERMISSION_DENIED" });
    return;
  }
  const grants = await db.findAll("break_glass");
  const nowMs = Date.now();
  const normalized = [];
  for (const g of grants) {
    if (g.status === "ACTIVE_EMERGENCY" && new Date(g.expiresAt).getTime() <= nowMs) {
      g.status = "EXPIRED_PENDING_REVIEW";
      await db.replaceOne("break_glass", "id", g.id, g);
    }
    if (auth.role === "ADMIN" || g.doctorId === auth.actorId) {
      normalized.push(g);
    }
  }
  normalized.sort((a, b) => b.grantedAt.localeCompare(a.grantedAt));
  res.json({ grants: normalized });
});

const breakGlassSchema = z.object({
  patientId: z.string().trim().min(5),
  reason: z.string().trim().min(15, "Provide a clinical emergency justification of at least 15 characters.").max(500),
});

router.post(
  "/break-glass/request",
  requireAuth,
  requirePerm("BREAK_GLASS:REQUEST"),
  async (req: AuthedRequest, res) => {
    const parsed = breakGlassSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "BREAK_GLASS_REASON_REQUIRED",
        message: parsed.error.issues[0]?.message || "Minimum 15-character clinical reason required.",
      });
      return;
    }

    const patient = await db.findOne(
      "patients",
      (p) => p.patientId === parsed.data.patientId,
      { patientId: parsed.data.patientId }
    );
    if (!patient) {
      res.status(404).json({ error: "PATIENT_NOT_FOUND" });
      return;
    }

    // Fail-closed: audit event must commit before grant is issued
    const auditEvent = await recordAudit({
      actorId: req.auth!.actorId,
      actorName: req.auth!.actorName,
      actorRole: req.auth!.role,
      action: "BREAK_GLASS_REQUESTED",
      resourceType: "PATIENT",
      resourceId: patient.patientId,
      isBreakGlass: true,
      ipAddress: getIp(req),
      outcome: "ALLOWED",
      context: { ttlMinutes: 120, justificationLength: parsed.data.reason.length },
    });

    const nowIso = new Date().toISOString();
    const grant = {
      id: `bg-${crypto.randomBytes(5).toString("hex")}`,
      doctorId: req.auth!.actorId,
      doctorName: req.auth!.actorName,
      patientId: patient.patientId,
      reason: parsed.data.reason,
      status: "ACTIVE_EMERGENCY" as const,
      grantedAt: nowIso,
      expiresAt: new Date(Date.now() + config.breakGlassTtlMs).toISOString(),
      auditEventId: auditEvent.id,
    };
    await db.insertOne("break_glass", grant);
    res.status(201).json({ grant });
  }
);

router.post(
  "/break-glass/:id/review",
  requireAuth,
  requirePerm("BREAK_GLASS:REVIEW"),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ notes: z.string().trim().min(5).max(400) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json(zodErrorPayload(parsed.error));
      return;
    }
    const grant = await db.findOne("break_glass", (g) => g.id === req.params.id, {
      id: req.params.id,
    });
    if (!grant) {
      res.status(404).json({ error: "GRANT_NOT_FOUND" });
      return;
    }
    grant.status = "REVIEWED";
    grant.reviewedBy = req.auth!.actorName;
    grant.reviewedAt = new Date().toISOString();
    grant.reviewNotes = parsed.data.notes;
    await db.replaceOne("break_glass", "id", grant.id, grant);

    await recordAudit({
      actorId: req.auth!.actorId,
      actorName: req.auth!.actorName,
      actorRole: req.auth!.role,
      action: "BREAK_GLASS_REVIEWED",
      resourceType: "BREAK_GLASS",
      resourceId: grant.id,
      isBreakGlass: true,
      ipAddress: getIp(req),
      outcome: "ALLOWED",
      context: { outcome: "COMPLIANCE_CLOSED" },
    });

    res.json({ grant });
  }
);

// ---------- MOD-03 Patient Registry & Duplicate Detection ----------
router.get("/patients", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  if (auth.role === "PATIENT") {
    const own = await db.findOne("patients", (p) => p.patientId === auth.patientId, {
      patientId: auth.patientId,
    });
    res.json({
      items: own ? [toPatientView(own, auth.role)] : [],
      totalCount: own ? 1 : 0,
      queryDurationMs: 1,
    });
    return;
  }

  const started = Date.now();
  const term = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const includeArchived = req.query.includeArchived === "true" && auth.role === "ADMIN";
  const all = await db.findAll("patients");

  let filtered = all.filter((p) => (includeArchived ? true : p.status === "ACTIVE"));
  if (term.length > 0) {
    const termLower = term.toLowerCase();
    const termDigits = normalizePhone(term);
    const blind = termDigits.length >= 10 ? blindIndexMobile(termDigits) : null;

    filtered = filtered.filter((p) => {
      if (p.patientId.toLowerCase().includes(termLower)) return true;
      if (p.fullNameNormalized.includes(termLower)) return true;
      if (blind && p.mobileBlindIndex === blind) return true;
      if (termDigits.length >= 4 && safeDecrypt(p.mobileEncrypted).includes(termDigits)) return true;
      return false;
    });

    await recordAudit({
      actorId: auth.actorId,
      actorName: auth.actorName,
      actorRole: auth.role,
      action: "PATIENT_SEARCH",
      resourceType: "PATIENT_INDEX",
      resourceId: "SEARCH",
      ipAddress: getIp(req),
      outcome: "ALLOWED",
      context: { resultCount: filtered.length, termLength: term.length },
    });
  }

  filtered.sort((a, b) => a.patientId.localeCompare(b.patientId));
  const items = filtered.map((p) => {
    const base = toPatientView(p, auth.role);
    const isAssigned =
      auth.role !== "DOCTOR" || p.assignedDoctorIds.includes(auth.actorId);
    return { ...base, isAssignedToMe: isAssigned };
  });

  res.json({
    items,
    totalCount: items.length,
    queryDurationMs: Math.max(1, Date.now() - started),
  });
});

const createPatientSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format"),
  gender: z.enum(["Female", "Male", "Other"]),
  bloodGroup: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]),
  mobile: z.string().trim().min(10, "Enter valid 10-digit mobile number").max(16),
  address: z.string().trim().min(4).max(240),
  emergencyContact: z.string().trim().min(2).max(100),
  emergencyPhone: z.string().trim().min(10).max(16),
  assignedDoctorId: z.string().optional(),
  dpdpConsentAccepted: z.literal(true, {
    message: "DPDP Act 2023 patient consent is mandatory",
  }),
  allergies: z
    .array(
      z.object({
        substance: z.string().trim().min(2).max(80),
        severity: z.enum(["MILD", "MODERATE", "SEVERE", "LIFE_THREATENING"]),
        reaction: z.string().trim().max(160).optional(),
      })
    )
    .optional(),
  confirmNew: z.boolean().optional(),
});

router.post("/patients", requireAuth, requirePerm("PATIENT:WRITE"), async (req: AuthedRequest, res) => {
  const parsed = createPatientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const dto = parsed.data;
  if (new Date(dto.dob).getTime() > Date.now()) {
    res.status(422).json({ error: "INVALID_PATIENT_PAYLOAD", message: "Date of birth cannot be in the future." });
    return;
  }

  const mobileHash = blindIndexMobile(dto.mobile);
  const all = await db.findAll("patients");

  // Duplicate Detection: exact (mobileHash + dob) OR fuzzy name >= 0.85 on same DOB
  const exactMatches = all.filter(
    (p) => p.status === "ACTIVE" && p.mobileBlindIndex === mobileHash && p.dob === dto.dob
  );
  const fuzzyMatches =
    exactMatches.length === 0
      ? all.filter(
          (p) =>
            p.status === "ACTIVE" &&
            p.dob === dto.dob &&
            normalizedLevenshtein(p.fullName, dto.fullName) >= 0.85
        )
      : [];
  const candidates = [...exactMatches, ...fuzzyMatches];

  if (candidates.length > 0 && !dto.confirmNew) {
    res.status(409).json({
      error: "PATIENT_DUPLICATE_DETECTED",
      message: "Potential duplicate patient found. Review matching record(s) or confirm new registration.",
      candidates: candidates.map((c) => ({
        patientId: c.patientId,
        fullName: c.fullName,
        dob: c.dob,
        gender: c.gender,
        bloodGroup: c.bloodGroup,
        matchType: exactMatches.includes(c) ? "EXACT_MOBILE_DOB" : "FUZZY_NAME_DOB",
      })),
    });
    return;
  }

  const year = new Date().getFullYear();
  const seq = await db.nextSequence(`patient_seq_${year}`, 107);
  const patientId = `PHR-${year}-${String(seq).padStart(6, "0")}`;
  const nowIso = new Date().toISOString();

  const patient: PatientRecord = {
    patientId,
    fullName: dto.fullName,
    fullNameNormalized: normalizeName(dto.fullName),
    dob: dto.dob,
    gender: dto.gender,
    bloodGroup: dto.bloodGroup,
    mobileBlindIndex: mobileHash,
    mobileEncrypted: encryptField(normalizePhone(dto.mobile)),
    addressEncrypted: encryptField(dto.address),
    emergencyContact: dto.emergencyContact,
    emergencyPhoneEncrypted: encryptField(normalizePhone(dto.emergencyPhone)),
    allergies: (dto.allergies || []).map((a) => ({
      id: `alg-${crypto.randomBytes(4).toString("hex")}`,
      substance: a.substance,
      severity: a.severity,
      reaction: a.reaction || "Reported hypersensitivity",
      recordedAt: nowIso,
      recordedBy: req.auth!.actorName,
    })),
    assignedDoctorIds: dto.assignedDoctorId ? [dto.assignedDoctorId] : ["usr-doc-meera"],
    dpdpConsentAccepted: true,
    dpdpConsentAt: nowIso,
    status: "ACTIVE",
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: req.auth!.actorName,
  };

  await db.insertOne("patients", patient);
  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "PATIENT_CREATE",
    resourceType: "PATIENT",
    resourceId: patientId,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { overrideDuplicate: Boolean(dto.confirmNew), dpdpConsent: true },
  });

  res.status(201).json({ status: "CREATED", patient: toPatientView(patient, req.auth!.role) });
});

router.get("/patients/:id", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  const patient = await db.findOne("patients", (p) => p.patientId === req.params.id, {
    patientId: req.params.id,
  });
  if (!patient) {
    res.status(404).json({ error: "PATIENT_NOT_FOUND", message: "Patient record not found." });
    return;
  }
  if (auth.role === "PATIENT" && auth.patientId !== patient.patientId) {
    await recordAudit({
      actorId: auth.actorId,
      actorName: auth.actorName,
      actorRole: auth.role,
      action: "ACCESS_DENIED",
      resourceType: "PATIENT",
      resourceId: patient.patientId,
      ipAddress: getIp(req),
      outcome: "DENIED",
      context: { reason: "PATIENT_SCOPE_VIOLATION" },
    });
    res.status(403).json({ error: "PATIENT_SCOPE_VIOLATION", message: "Patients can view only their own record." });
    return;
  }

  let accessMode: "STANDARD" | "BREAK_GLASS" = "STANDARD";
  if (auth.role === "DOCTOR" && !patient.assignedDoctorIds.includes(auth.actorId)) {
    const bg = await hasActiveBreakGlass(auth.actorId, patient.patientId);
    if (!bg) {
      res.status(403).json({
        error: "PATIENT_NOT_ASSIGNED_USE_BREAK_GLASS",
        message: "This patient is not assigned to your care team. Request emergency Break-Glass access with a clinical reason to view full chart.",
        patientBasic: {
          patientId: patient.patientId,
          fullName: patient.fullName,
          dob: patient.dob,
          bloodGroup: patient.bloodGroup,
        },
      });
      return;
    }
    accessMode = "BREAK_GLASS";
  }

  await recordAudit({
    actorId: auth.actorId,
    actorName: auth.actorName,
    actorRole: auth.role,
    action: "PATIENT_VIEW",
    resourceType: "PATIENT",
    resourceId: patient.patientId,
    isBreakGlass: accessMode === "BREAK_GLASS",
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { accessMode },
  });

  res.json({ patient: toPatientView(patient, auth.role), accessMode });
});

router.post("/patients/:id/allergies", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  if (auth.role !== "DOCTOR" && auth.role !== "NURSE_LAB_TECH" && auth.role !== "ADMIN") {
    res.status(403).json({ error: "RBAC_PERMISSION_DENIED" });
    return;
  }
  const parsed = z
    .object({
      substance: z.string().trim().min(2).max(80),
      severity: z.enum(["MILD", "MODERATE", "SEVERE", "LIFE_THREATENING"]),
      reaction: z.string().trim().min(2).max(160),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const patient = await db.findOne("patients", (p) => p.patientId === req.params.id, {
    patientId: req.params.id,
  });
  if (!patient) {
    res.status(404).json({ error: "PATIENT_NOT_FOUND" });
    return;
  }
  const entry = {
    id: `alg-${crypto.randomBytes(4).toString("hex")}`,
    substance: parsed.data.substance,
    severity: parsed.data.severity,
    reaction: parsed.data.reaction,
    recordedAt: new Date().toISOString(),
    recordedBy: auth.actorName,
  };
  patient.allergies.push(entry);
  patient.updatedAt = new Date().toISOString();
  await db.replaceOne("patients", "patientId", patient.patientId, patient);

  await recordAudit({
    actorId: auth.actorId,
    actorName: auth.actorName,
    actorRole: auth.role,
    action: "ALLERGY_ADDED",
    resourceType: "PATIENT",
    resourceId: patient.patientId,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { severity: entry.severity },
  });

  res.status(201).json({ allergy: entry, patient: toPatientView(patient, auth.role) });
});

router.post(
  "/patients/:id/archive",
  requireAuth,
  requirePerm("PATIENT:ARCHIVE"),
  async (req: AuthedRequest, res) => {
    const patient = await db.findOne("patients", (p) => p.patientId === req.params.id, {
      patientId: req.params.id,
    });
    if (!patient) {
      res.status(404).json({ error: "PATIENT_NOT_FOUND" });
      return;
    }
    patient.status = "ARCHIVED";
    patient.archivedAt = new Date().toISOString();
    patient.archiveReason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 200) : "Soft-archived per 5-year retention policy";
    patient.updatedAt = patient.archivedAt;
    await db.replaceOne("patients", "patientId", patient.patientId, patient);

    await recordAudit({
      actorId: req.auth!.actorId,
      actorName: req.auth!.actorName,
      actorRole: req.auth!.role,
      action: "PATIENT_ARCHIVE",
      resourceType: "PATIENT",
      resourceId: patient.patientId,
      ipAddress: getIp(req),
      outcome: "ALLOWED",
    });

    res.json({ patient: toPatientView(patient, req.auth!.role) });
  }
);

// ---------- MOD-04 Appointment Scheduling & 24h Reminders ----------
router.get("/appointments", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  let items = await db.findAll("appointments");
  if (auth.role === "PATIENT") {
    items = items.filter((a) => a.patientId === auth.patientId);
  } else if (auth.role === "DOCTOR" && req.query.scope === "mine") {
    items = items.filter((a) => a.doctorId === auth.actorId);
  }
  if (typeof req.query.status === "string" && req.query.status !== "ALL") {
    items = items.filter((a) => a.status === req.query.status);
  }
  items.sort((a, b) => a.slotStart.localeCompare(b.slotStart));
  res.json({ appointments: items });
});

const bookApptSchema = z.object({
  patientId: z.string().trim().min(5),
  doctorId: z.string().trim().min(3),
  slotStart: z.string().datetime({ offset: true }).or(z.string().min(10)),
  reason: z.string().trim().min(3).max(200),
});

function slotsOverlap(startA: number, endA: number, startB: number, endB: number) {
  return startA < endB && startB < endA;
}

router.post("/appointments", requireAuth, requirePerm("APPT:WRITE"), async (req: AuthedRequest, res) => {
  const parsed = bookApptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const startDate = new Date(parsed.data.slotStart);
  if (Number.isNaN(startDate.getTime()) || startDate.getTime() <= Date.now()) {
    res.status(400).json({
      error: "INVALID_PAST_SLOT",
      message: "Appointments must be scheduled in a future time slot.",
    });
    return;
  }
  const endDate = new Date(startDate.getTime() + 15 * 60 * 1000);

  const patient = await db.findOne("patients", (p) => p.patientId === parsed.data.patientId, {
    patientId: parsed.data.patientId,
  });
  if (!patient || patient.status !== "ACTIVE") {
    res.status(404).json({ error: "PATIENT_NOT_FOUND", message: "Select an active patient." });
    return;
  }
  const doctor = await db.findOne("users", (u) => u.id === parsed.data.doctorId && u.role === "DOCTOR");
  if (!doctor) {
    res.status(404).json({ error: "DOCTOR_NOT_FOUND", message: "Select an active doctor." });
    return;
  }

  // Transactional slot conflict guard (FR-006)
  const existing = await db.findAll("appointments");
  const conflict = existing.find(
    (a) =>
      a.doctorId === doctor.id &&
      ["BOOKED", "RESCHEDULED", "IN_CONSULTATION"].includes(a.status) &&
      slotsOverlap(
        startDate.getTime(),
        endDate.getTime(),
        new Date(a.slotStart).getTime(),
        new Date(a.slotEnd).getTime()
      )
  );
  if (conflict) {
    res.status(409).json({
      error: "SLOT_CONFLICT_DOUBLE_BOOKING",
      message: `${doctor.fullName} already has a consultation booked at that slot (${new Date(conflict.slotStart).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}). Choose another 15-minute slot.`,
    });
    return;
  }

  const nowIso = new Date().toISOString();
  const appt: AppointmentRecord = {
    id: `apt-${crypto.randomBytes(4).toString("hex")}`,
    patientId: patient.patientId,
    patientName: patient.fullName,
    doctorId: doctor.id,
    doctorName: doctor.fullName,
    department: doctor.department || "Internal Medicine",
    slotStart: startDate.toISOString(),
    slotEnd: endDate.toISOString(),
    status: "BOOKED",
    reason: parsed.data.reason,
    reminderSentAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: req.auth!.actorName,
  };
  await db.insertOne("appointments", appt);

  // Assign doctor to patient care team automatically if not already assigned
  if (!patient.assignedDoctorIds.includes(doctor.id)) {
    patient.assignedDoctorIds.push(doctor.id);
    await db.replaceOne("patients", "patientId", patient.patientId, patient);
  }

  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "APPOINTMENT_CREATE",
    resourceType: "APPOINTMENT",
    resourceId: appt.id,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { doctorId: doctor.id, patientId: patient.patientId },
  });

  res.status(201).json({ appointment: appt });
});

router.patch("/appointments/:id/reschedule", requireAuth, requirePerm("APPT:WRITE"), async (req: AuthedRequest, res) => {
  const parsed = z.object({ slotStart: z.string().min(10) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const appt = await db.findOne("appointments", (a) => a.id === req.params.id, { id: req.params.id });
  if (!appt) {
    res.status(404).json({ error: "APPT_NOT_FOUND" });
    return;
  }
  const startDate = new Date(parsed.data.slotStart);
  if (Number.isNaN(startDate.getTime()) || startDate.getTime() <= Date.now()) {
    res.status(400).json({ error: "INVALID_PAST_SLOT", message: "Choose a future slot." });
    return;
  }
  const endDate = new Date(startDate.getTime() + 15 * 60 * 1000);
  const all = await db.findAll("appointments");
  const conflict = all.find(
    (a) =>
      a.id !== appt.id &&
      a.doctorId === appt.doctorId &&
      ["BOOKED", "RESCHEDULED", "IN_CONSULTATION"].includes(a.status) &&
      slotsOverlap(
        startDate.getTime(),
        endDate.getTime(),
        new Date(a.slotStart).getTime(),
        new Date(a.slotEnd).getTime()
      )
  );
  if (conflict) {
    res.status(409).json({
      error: "SLOT_CONFLICT_DOUBLE_BOOKING",
      message: "Selected reschedule slot overlaps an existing booking.",
    });
    return;
  }
  appt.slotStart = startDate.toISOString();
  appt.slotEnd = endDate.toISOString();
  appt.status = "RESCHEDULED";
  appt.reminderSentAt = null;
  appt.updatedAt = new Date().toISOString();
  await db.replaceOne("appointments", "id", appt.id, appt);

  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "APPOINTMENT_RESCHEDULE",
    resourceType: "APPOINTMENT",
    resourceId: appt.id,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
  });
  res.json({ appointment: appt });
});

router.patch("/appointments/:id/cancel", requireAuth, requirePerm("APPT:WRITE"), async (req: AuthedRequest, res) => {
  const appt = await db.findOne("appointments", (a) => a.id === req.params.id, { id: req.params.id });
  if (!appt) {
    res.status(404).json({ error: "APPT_NOT_FOUND" });
    return;
  }
  appt.status = "CANCELLED";
  appt.cancelReason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 160) : "Cancelled by staff";
  appt.updatedAt = new Date().toISOString();
  await db.replaceOne("appointments", "id", appt.id, appt);

  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "APPOINTMENT_CANCEL",
    resourceType: "APPOINTMENT",
    resourceId: appt.id,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
  });
  res.json({ appointment: appt });
});

router.post("/appointments/reminders/sweep", requireAuth, async (req: AuthedRequest, res) => {
  if (req.auth!.role === "PATIENT") {
    res.status(403).json({ error: "RBAC_PERMISSION_DENIED" });
    return;
  }
  const now = Date.now();
  const windowEnd = now + 24 * 60 * 60 * 1000;
  const all = await db.findAll("appointments");
  const dispatched: string[] = [];

  for (const a of all) {
    const startMs = new Date(a.slotStart).getTime();
    if (
      ["BOOKED", "RESCHEDULED"].includes(a.status) &&
      !a.reminderSentAt &&
      startMs > now &&
      startMs <= windowEnd
    ) {
      a.reminderSentAt = new Date(now).toISOString();
      a.updatedAt = a.reminderSentAt;
      await db.replaceOne("appointments", "id", a.id, a);
      dispatched.push(a.id);
    }
  }

  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "REMINDER_SWEEP",
    resourceType: "REMINDER_ENGINE",
    resourceId: "24H_WINDOW",
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { sentCount: dispatched.length },
  });

  res.json({ sent: dispatched.length, failed: 0, dispatchedAppointmentIds: dispatched });
});

// ---------- MOD-05 Clinical Visit, Allergy Safety Gate & Timeline ----------
router.post("/visits/check-allergies", requireAuth, async (req: AuthedRequest, res) => {
  if (req.auth!.role === "PATIENT" || req.auth!.role === "RECEPTIONIST") {
    res.status(403).json({ error: "RBAC_PERMISSION_DENIED" });
    return;
  }
  const parsed = z
    .object({
      patientId: z.string().min(5),
      drugNames: z.array(z.string()).max(30),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const patient = await db.findOne("patients", (p) => p.patientId === parsed.data.patientId, {
    patientId: parsed.data.patientId,
  });
  if (!patient) {
    res.status(404).json({ error: "PATIENT_NOT_FOUND" });
    return;
  }
  const conflicts = evaluateAllergyConflicts(
    patient.allergies,
    parsed.data.drugNames.map((drugName) => ({ drugName }))
  );
  res.json({ conflicts, allergyCount: patient.allergies.length });
});

const rxItemSchema = z.object({
  drugName: z.string().trim().min(2).max(100),
  dosage: z.string().trim().min(1).max(40),
  frequency: z.string().trim().min(1).max(40),
  duration: z.string().trim().min(1).max(40),
  instructions: z.string().trim().max(120).optional(),
});

const vitalsSchema = z.object({
  bpSystolic: z.number().min(50).max(260),
  bpDiastolic: z.number().min(30).max(160),
  temperatureC: z.number().min(32).max(43),
  pulseBpm: z.number().min(25).max(240),
  spo2Percent: z.number().min(50).max(100),
  weightKg: z.number().min(1).max(300).optional(),
});

router.post("/visits/draft", requireAuth, requirePerm("VISIT:WRITE"), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      patientId: z.string().min(5),
      appointmentId: z.string().optional(),
      symptoms: z.string().max(1000),
      vitals: vitalsSchema,
      diagnosis: z.string().max(400),
      clinicalNotes: z.string().max(2000),
      prescriptions: z.array(rxItemSchema).max(20),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const key = `${req.auth!.actorId}:${parsed.data.patientId}`;
  const now = Date.now();
  const draft: VisitDraft = {
    key,
    doctorId: req.auth!.actorId,
    patientId: parsed.data.patientId,
    appointmentId: parsed.data.appointmentId,
    symptoms: parsed.data.symptoms,
    vitals: parsed.data.vitals,
    diagnosis: parsed.data.diagnosis,
    clinicalNotes: parsed.data.clinicalNotes,
    prescriptions: parsed.data.prescriptions.map((r) => ({
      ...r,
      id: `rx-${crypto.randomBytes(3).toString("hex")}`,
    })),
    savedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + config.draftTtlMs).toISOString(),
  };
  await db.upsertOne("visit_drafts", "key", key, draft);
  res.json({ draft });
});

router.get("/visits/draft/:patientId", requireAuth, requirePerm("VISIT:WRITE"), async (req: AuthedRequest, res) => {
  const key = `${req.auth!.actorId}:${req.params.patientId}`;
  const draft = await db.findOne("visit_drafts", (d) => d.key === key, { key });
  if (!draft || new Date(draft.expiresAt).getTime() <= Date.now()) {
    res.json({ draft: null });
    return;
  }
  res.json({ draft });
});

const finalizeVisitSchema = z.object({
  patientId: z.string().min(5),
  appointmentId: z.string().optional(),
  symptoms: z.string().trim().min(3, "Record chief symptoms").max(1000),
  vitals: vitalsSchema,
  diagnosis: z.string().trim().min(3, "Record clinical diagnosis").max(400),
  clinicalNotes: z.string().trim().max(2000).optional(),
  prescriptions: z.array(rxItemSchema).max(20),
  override: z
    .object({
      acknowledgedWarningIds: z.array(z.string()).optional(),
      clinicalReason: z.string().trim(),
    })
    .optional(),
});

router.post("/visits", requireAuth, requirePerm("VISIT:WRITE"), async (req: AuthedRequest, res) => {
  const parsed = finalizeVisitSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }
  const dto = parsed.data;
  const patient = await db.findOne("patients", (p) => p.patientId === dto.patientId, {
    patientId: dto.patientId,
  });
  if (!patient) {
    res.status(404).json({ error: "PATIENT_NOT_FOUND" });
    return;
  }

  let isBreakGlass = false;
  if (!patient.assignedDoctorIds.includes(req.auth!.actorId)) {
    const bg = await hasActiveBreakGlass(req.auth!.actorId, patient.patientId);
    if (!bg) {
      res.status(403).json({
        error: "PATIENT_NOT_ASSIGNED_USE_BREAK_GLASS",
        message: "Request Break-Glass access before recording a visit for an unassigned patient.",
      });
      return;
    }
    isBreakGlass = true;
  }

  // Mandatory Non-Skippable Drug-Allergy Cross-Check Safety Gate (FR-009, NFR-SF-01)
  const conflicts = evaluateAllergyConflicts(patient.allergies, dto.prescriptions);
  let overrideReason: string | null = null;
  if (conflicts.length > 0) {
    const reason = dto.override?.clinicalReason?.trim() || "";
    if (!dto.override || reason.length < 10) {
      res.status(422).json({
        error: "ALLERGY_CONFLICT_BLOCKED",
        message:
          conflicts.length === 1
            ? `Safety gate blocked save: ${conflicts[0].drugName} conflicts with recorded ${conflicts[0].matchedAllergen} allergy. Remove the drug or provide an explicit clinical override reason (min 10 chars).`
            : `Safety gate blocked save: ${conflicts.length} drug-allergy conflicts detected. Remove offending drug(s) or document a clinical override justification.`,
        conflicts,
      });
      return;
    }
    overrideReason = reason;
  }

  const nowIso = new Date().toISOString();
  const visit: VisitRecord = {
    id: `vst-${crypto.randomBytes(4).toString("hex")}`,
    patientId: patient.patientId,
    appointmentId: dto.appointmentId,
    doctorId: req.auth!.actorId,
    doctorName: req.auth!.actorName,
    symptoms: dto.symptoms,
    vitals: dto.vitals,
    diagnosis: dto.diagnosis,
    clinicalNotes: dto.clinicalNotes || "",
    prescriptions: dto.prescriptions.map((r) => ({
      ...r,
      id: `rx-${crypto.randomBytes(3).toString("hex")}`,
    })),
    allergyOverrideReason: overrideReason,
    overriddenConflicts: overrideReason ? conflicts : [],
    isBreakGlass,
    finalizedAt: nowIso,
    createdAt: nowIso,
  };

  await db.insertOne("visits", visit);
  await db.deleteOne("visit_drafts", "key", `${req.auth!.actorId}:${patient.patientId}`);

  if (dto.appointmentId) {
    const appt = await db.findOne("appointments", (a) => a.id === dto.appointmentId, {
      id: dto.appointmentId,
    });
    if (appt) {
      appt.status = "COMPLETED";
      appt.visitId = visit.id;
      appt.updatedAt = nowIso;
      await db.replaceOne("appointments", "id", appt.id, appt);
    }
  }

  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: overrideReason ? "VISIT_ALLERGY_OVERRIDE" : "VISIT_CREATE",
    resourceType: "VISIT",
    resourceId: visit.id,
    isBreakGlass,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: {
      patientId: patient.patientId,
      rxCount: visit.prescriptions.length,
      overrideConflictCount: overrideReason ? conflicts.length : 0,
    },
  });

  res.status(201).json({ visit });
});

router.get("/patients/:id/timeline", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  if (auth.role === "RECEPTIONIST") {
    res.status(403).json({
      error: "RBAC_PERMISSION_DENIED",
      message: "Receptionists can access demographics and appointments only.",
    });
    return;
  }
  const patient = await db.findOne("patients", (p) => p.patientId === req.params.id, {
    patientId: req.params.id,
  });
  if (!patient) {
    res.status(404).json({ error: "PATIENT_NOT_FOUND" });
    return;
  }
  if (auth.role === "PATIENT" && auth.patientId !== patient.patientId) {
    res.status(403).json({ error: "PATIENT_SCOPE_VIOLATION" });
    return;
  }
  if (auth.role === "DOCTOR" && !patient.assignedDoctorIds.includes(auth.actorId)) {
    const bg = await hasActiveBreakGlass(auth.actorId, patient.patientId);
    if (!bg) {
      res.status(403).json({ error: "PATIENT_NOT_ASSIGNED_USE_BREAK_GLASS" });
      return;
    }
  }

  const filter = typeof req.query.type === "string" ? req.query.type.toUpperCase() : "ALL";
  const visits = (await db.findAll("visits")).filter((v) => v.patientId === patient.patientId);
  const docs = (await db.findAll("documents")).filter(
    (d) => d.patientId === patient.patientId && d.status === "ENCRYPTED_ACTIVE"
  );

  type TimelineItem = {
    id: string;
    type: "VISIT" | "PRESCRIPTION" | "LAB";
    timestamp: string;
    title: string;
    subtitle: string;
    details: unknown;
  };

  const entries: TimelineItem[] = [];
  if (filter === "ALL" || filter === "VISIT") {
    for (const v of visits) {
      entries.push({
        id: v.id,
        type: "VISIT",
        timestamp: v.finalizedAt,
        title: v.diagnosis,
        subtitle: `${v.doctorName} · BP ${v.vitals.bpSystolic}/${v.vitals.bpDiastolic} · SpO2 ${v.vitals.spo2Percent}%`,
        details: v,
      });
    }
  }
  if (filter === "ALL" || filter === "PRESCRIPTION") {
    for (const v of visits) {
      for (const rx of v.prescriptions) {
        entries.push({
          id: `${v.id}:${rx.id}`,
          type: "PRESCRIPTION",
          timestamp: v.finalizedAt,
          title: `${rx.drugName} ${rx.dosage}`,
          subtitle: `${rx.frequency} · ${rx.duration} · Prescribed by ${v.doctorName}`,
          details: { ...rx, visitId: v.id, diagnosis: v.diagnosis },
        });
      }
    }
  }
  if (filter === "ALL" || filter === "LAB") {
    for (const d of docs) {
      entries.push({
        id: d.docId,
        type: "LAB",
        timestamp: d.uploadedAt,
        title: d.title,
        subtitle: `${d.category} · ${(d.sizeBytes / 1024).toFixed(1)} KB · AES-256-GCM`,
        details: {
          docId: d.docId,
          category: d.category,
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes,
          originalFilename: d.originalFilename,
          uploadedByName: d.uploadedByName,
          sha256Digest: d.sha256Digest,
        },
      });
    }
  }

  entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  await recordAudit({
    actorId: auth.actorId,
    actorName: auth.actorName,
    actorRole: auth.role,
    action: "TIMELINE_VIEW",
    resourceType: "PATIENT",
    resourceId: patient.patientId,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { filter, entryCount: entries.length },
  });

  res.json({ patientId: patient.patientId, entries });
});

// ---------- MOD-06 Lab Report Vault (Magic Bytes + AES-256-GCM Envelope) ----------
router.get("/documents/patient/:patientId", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  if (auth.role === "RECEPTIONIST") {
    res.status(403).json({ error: "RBAC_PERMISSION_DENIED" });
    return;
  }
  if (auth.role === "PATIENT" && auth.patientId !== req.params.patientId) {
    res.status(403).json({ error: "PATIENT_SCOPE_VIOLATION" });
    return;
  }
  const all = await db.findAll("documents");
  const docs = all
    .filter((d) => d.patientId === req.params.patientId && d.status === "ENCRYPTED_ACTIVE")
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))
    .map(({ envelope: _env, ...meta }) => meta);
  res.json({ documents: docs });
});

router.get("/documents", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  if (auth.role === "RECEPTIONIST") {
    res.status(403).json({ error: "RBAC_PERMISSION_DENIED" });
    return;
  }
  const all = await db.findAll("documents");
  const filtered = all
    .filter((d) =>
      auth.role === "PATIENT"
        ? d.patientId === auth.patientId && d.status === "ENCRYPTED_ACTIVE"
        : d.status === "ENCRYPTED_ACTIVE"
    )
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))
    .map(({ envelope: _env, ...meta }) => meta);
  res.json({ documents: filtered });
});

router.post(
  "/documents/upload",
  requireAuth,
  requirePerm("DOC:WRITE"),
  (req: Request, res: Response, next: NextFunction) => {
    upload.single("file")(req, res, (err: unknown) => {
      if (err && typeof err === "object" && "code" in err && (err as { code?: string }).code === "LIMIT_FILE_SIZE") {
        res.status(413).json({
          error: "FILE_SIZE_EXCEEDS_10MB",
          message: "Uploaded file exceeds the 10 MB security limit (FR-010).",
        });
        return;
      }
      if (err) {
        res.status(400).json({ error: "UPLOAD_ERROR", message: "Could not read uploaded file." });
        return;
      }
      next();
    });
  },
  async (req: AuthedRequest, res) => {
    const file = req.file;
    if (!file || file.buffer.length === 0) {
      res.status(400).json({ error: "FILE_REQUIRED", message: "Attach a PDF, JPG, or PNG file." });
      return;
    }
    const detectedMime = inspectMagicBytes(file.buffer);
    if (!detectedMime) {
      await recordAudit({
        actorId: req.auth!.actorId,
        actorName: req.auth!.actorName,
        actorRole: req.auth!.role,
        action: "DOCUMENT_UPLOAD",
        resourceType: "DOCUMENT",
        resourceId: "REJECTED_SIGNATURE",
        ipAddress: getIp(req),
        outcome: "DENIED",
        context: { reason: "UNSUPPORTED_FILE_SIGNATURE", byteLength: file.buffer.length },
      });
      res.status(415).json({
        error: "UNSUPPORTED_FILE_SIGNATURE",
        message: "Binary header check failed. Only genuine PDF (%PDF-), JPEG, or PNG files are accepted (spoofed extensions blocked).",
      });
      return;
    }

    const parsed = z
      .object({
        patientId: z.string().trim().min(5),
        title: z.string().trim().min(3).max(120),
        category: z.enum(["Lab Report", "Imaging Summary", "Discharge Note", "Pathology", "Prescription Scan"]),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json(zodErrorPayload(parsed.error));
      return;
    }

    const patient = await db.findOne("patients", (p) => p.patientId === parsed.data.patientId, {
      patientId: parsed.data.patientId,
    });
    if (!patient) {
      res.status(404).json({ error: "PATIENT_NOT_FOUND" });
      return;
    }

    const envelope = encryptEnvelope(file.buffer);
    const record: DocumentRecord = {
      docId: `doc-${crypto.randomBytes(4).toString("hex")}`,
      patientId: patient.patientId,
      title: parsed.data.title,
      category: parsed.data.category,
      originalFilename: file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80),
      mimeType: detectedMime,
      sizeBytes: file.buffer.length,
      sha256Digest: sha256Hex(file.buffer),
      envelope,
      uploadedBy: req.auth!.actorId,
      uploadedByName: req.auth!.actorName,
      uploadedAt: new Date().toISOString(),
      status: "ENCRYPTED_ACTIVE",
    };

    await db.insertOne("documents", record);
    await recordAudit({
      actorId: req.auth!.actorId,
      actorName: req.auth!.actorName,
      actorRole: req.auth!.role,
      action: "DOCUMENT_UPLOAD",
      resourceType: "DOCUMENT",
      resourceId: record.docId,
      ipAddress: getIp(req),
      outcome: "ALLOWED",
      context: { mimeType: detectedMime, sizeBytes: record.sizeBytes, encryption: "AES-256-GCM" },
    });

    const { envelope: _env, ...meta } = record;
    res.status(201).json({ document: meta });
  }
);

router.get("/documents/:docId/download", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  if (auth.role === "RECEPTIONIST") {
    res.status(403).json({ error: "RBAC_PERMISSION_DENIED" });
    return;
  }
  const doc = await db.findOne("documents", (d) => d.docId === req.params.docId, {
    docId: req.params.docId,
  });
  if (!doc) {
    res.status(404).json({ error: "DOCUMENT_NOT_FOUND" });
    return;
  }
  if (auth.role === "PATIENT" && auth.patientId !== doc.patientId) {
    res.status(403).json({ error: "PATIENT_SCOPE_VIOLATION" });
    return;
  }
  try {
    const plain = decryptEnvelope(doc.envelope);
    await recordAudit({
      actorId: auth.actorId,
      actorName: auth.actorName,
      actorRole: auth.role,
      action: "DOCUMENT_DOWNLOAD",
      resourceType: "DOCUMENT",
      resourceId: doc.docId,
      ipAddress: getIp(req),
      outcome: "ALLOWED",
      context: { patientId: doc.patientId },
    });
    res.setHeader("Content-Type", doc.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${doc.originalFilename}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(plain);
  } catch {
    res.status(500).json({ error: "DECRYPTION_FAILED", message: "Could not decrypt vault document." });
  }
});

// Printable Patient Summary PDF (FR-018)
router.get("/patients/:id/summary-pdf", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  if (auth.role === "RECEPTIONIST") {
    res.status(403).json({ error: "RBAC_PERMISSION_DENIED" });
    return;
  }
  const patient = await db.findOne("patients", (p) => p.patientId === req.params.id, {
    patientId: req.params.id,
  });
  if (!patient) {
    res.status(404).json({ error: "PATIENT_NOT_FOUND" });
    return;
  }
  if (auth.role === "PATIENT" && auth.patientId !== patient.patientId) {
    res.status(403).json({ error: "PATIENT_SCOPE_VIOLATION" });
    return;
  }

  const visits = (await db.findAll("visits"))
    .filter((v) => v.patientId === patient.patientId)
    .sort((a, b) => b.finalizedAt.localeCompare(a.finalizedAt));
  const documents = (await db.findAll("documents"))
    .filter((d) => d.patientId === patient.patientId && d.status === "ENCRYPTED_ACTIVE")
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));

  const pdfBuffer = await generatePatientSummaryPdf({
    patient,
    visits,
    documents,
    generatedBy: `${auth.actorName} (${auth.role})`,
  });

  await recordAudit({
    actorId: auth.actorId,
    actorName: auth.actorName,
    actorRole: auth.role,
    action: "SUMMARY_PDF_EXPORT",
    resourceType: "PATIENT",
    resourceId: patient.patientId,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { visitCount: visits.length, docCount: documents.length },
  });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${patient.patientId}_Summary.pdf"`);
  res.send(pdfBuffer);
});

// ---------- MOD-07 Audit Trail, Integrity Verifier & Reports ----------
router.get("/audit", requireAuth, requirePerm("AUDIT:READ"), async (req: AuthedRequest, res) => {
  const events = await db.findAll("audit_logs");
  let filtered = events;
  if (typeof req.query.action === "string" && req.query.action !== "ALL") {
    filtered = filtered.filter((e) => e.action === req.query.action);
  }
  if (req.query.breakGlass === "true") {
    filtered = filtered.filter((e) => e.isBreakGlass);
  }
  if (typeof req.query.q === "string" && req.query.q.trim()) {
    const q = req.query.q.trim().toLowerCase();
    filtered = filtered.filter(
      (e) =>
        e.actorName.toLowerCase().includes(q) ||
        e.resourceId.toLowerCase().includes(q) ||
        e.action.toLowerCase().includes(q)
    );
  }
  filtered.sort((a, b) => b.seqId - a.seqId);

  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "AUDIT_VIEW",
    resourceType: "AUDIT_LOG",
    resourceId: "QUERY",
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { returnedRows: filtered.length },
  });

  res.json({ events: filtered.slice(0, 200), total: filtered.length });
});

router.get("/audit/verify-chain", requireAuth, requirePerm("AUDIT:READ"), async (req: AuthedRequest, res) => {
  const result = await verifyAuditChain();
  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "AUDIT_VERIFY",
    resourceType: "AUDIT_CHAIN",
    resourceId: `HEAD-${result.headSeqId}`,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { valid: result.valid, checkedCount: result.checkedCount },
  });
  res.json(result);
});

router.get("/reports/overview", requireAuth, async (req: AuthedRequest, res) => {
  const auth = req.auth!;
  const [patients, appts, visits, docs, bg, audits, users] = await Promise.all([
    db.findAll("patients"),
    db.findAll("appointments"),
    db.findAll("visits"),
    db.findAll("documents"),
    db.findAll("break_glass"),
    db.findAll("audit_logs"),
    db.findAll("users"),
  ]);

  const activePatients = patients.filter((p) => p.status === "ACTIVE");
  const nowMs = Date.now();
  const activeBg = bg.filter(
    (g) => g.status === "ACTIVE_EMERGENCY" && new Date(g.expiresAt).getTime() > nowMs
  );
  const pendingBgReview = bg.filter((g) => g.status === "EXPIRED_PENDING_REVIEW").length;
  const dueReminders = appts.filter((a) => {
    const startMs = new Date(a.slotStart).getTime();
    return (
      ["BOOKED", "RESCHEDULED"].includes(a.status) &&
      !a.reminderSentAt &&
      startMs > nowMs &&
      startMs <= nowMs + 24 * 60 * 60 * 1000
    );
  }).length;

  // Daily visits chart (last 14 days grouped)
  const dayBuckets = new Map<string, number>();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(nowMs - i * 86400000).toISOString().slice(5, 10);
    dayBuckets.set(d, 0);
  }
  for (const v of visits) {
    const key = v.finalizedAt.slice(5, 10);
    if (dayBuckets.has(key)) dayBuckets.set(key, (dayBuckets.get(key) || 0) + 1);
  }
  const dailyVisitsSeries = Array.from(dayBuckets.entries()).map(([date, count]) => ({
    date,
    visits: count,
  }));

  // Patients per doctor
  const doctorMap = new Map<string, { doctor: string; patients: number; visits: number }>();
  for (const u of users.filter((x) => x.role === "DOCTOR")) {
    doctorMap.set(u.id, { doctor: u.fullName.replace("Dr. ", ""), patients: 0, visits: 0 });
  }
  for (const p of activePatients) {
    for (const dId of p.assignedDoctorIds) {
      const entry = doctorMap.get(dId);
      if (entry) entry.patients += 1;
    }
  }
  for (const v of visits) {
    const entry = doctorMap.get(v.doctorId);
    if (entry) entry.visits += 1;
  }

  const lockedUsers = users.filter(
    (u) => u.lockedUntil && new Date(u.lockedUntil).getTime() > nowMs
  ).length;

  res.json({
    role: auth.role,
    kpis: {
      activePatients: activePatients.length,
      upcomingAppointments: appts.filter((a) => ["BOOKED", "RESCHEDULED"].includes(a.status)).length,
      dueReminders,
      totalVisits: visits.length,
      encryptedDocuments: docs.filter((d) => d.status === "ENCRYPTED_ACTIVE").length,
      activeBreakGlass: activeBg.length,
      pendingBreakGlassReview: pendingBgReview,
      auditEvents: audits.length,
      lockedUsers,
      allergyOverrides: visits.filter((v) => v.allergyOverrideReason !== null).length,
    },
    charts: {
      dailyVisitsSeries,
      doctorWorkload: Array.from(doctorMap.values()),
    },
    dbStatus: db.getStatus(),
    recentAlerts:
      auth.role === "ADMIN" || auth.role === "DOCTOR"
        ? activeBg.slice(0, 4).map((g) => ({
            id: g.id,
            patientId: g.patientId,
            doctorName: g.doctorName,
            reason: g.reason,
            expiresAt: g.expiresAt,
          }))
        : [],
  });
});

router.get("/reports/export-csv", requireAuth, requirePerm("REPORT:EXPORT"), async (req: AuthedRequest, res) => {
  const type = req.query.type === "PATIENTS_PER_DOCTOR" ? "PATIENTS_PER_DOCTOR" : "DAILY_VISITS";
  const [visits, patients, users] = await Promise.all([
    db.findAll("visits"),
    db.findAll("patients"),
    db.findAll("users"),
  ]);

  let csv = "";
  if (type === "DAILY_VISITS") {
    const map = new Map<string, number>();
    for (const v of visits) {
      const day = v.finalizedAt.slice(0, 10);
      map.set(day, (map.get(day) || 0) + 1);
    }
    csv = "Date,Finalized Visits\n";
    for (const [day, count] of Array.from(map.entries()).sort()) {
      csv += `${sanitizeCsvCell(day)},${sanitizeCsvCell(count)}\n`;
    }
  } else {
    csv = "Doctor,Department,Assigned Patients,Completed Visits\n";
    for (const u of users.filter((x) => x.role === "DOCTOR")) {
      const pCount = patients.filter((p) => p.status === "ACTIVE" && p.assignedDoctorIds.includes(u.id)).length;
      const vCount = visits.filter((v) => v.doctorId === u.id).length;
      csv += `${sanitizeCsvCell(u.fullName)},${sanitizeCsvCell(u.department || "General")},${sanitizeCsvCell(pCount)},${sanitizeCsvCell(vCount)}\n`;
    }
  }

  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "REPORT_EXPORT",
    resourceType: "CSV_REPORT",
    resourceId: type,
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { formulaSanitized: true },
  });

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="PHRMS_${type.toLowerCase()}.csv"`);
  res.send(csv);
});

// ---------- Local MongoDB Info Helper (Admin) ----------
router.get("/local-setup/info", requireAuth, requirePerm("USER:MANAGE"), async (_req, res) => {
  const status = db.getStatus();
  res.json({
    dbStatus: status,
    collections: [
      { name: "users", index: "username (unique), email (unique)" },
      { name: "patients", index: "patientId (unique), {mobileBlindIndex, dob}, fullNameNormalized" },
      { name: "appointments", index: "{doctorId, slotStart}" },
      { name: "visits", index: "{patientId, finalizedAt: -1}" },
      { name: "visit_drafts", index: "key (unique)" },
      { name: "documents", index: "docId (unique), {patientId, uploadedAt: -1}" },
      { name: "audit_logs", index: "seqId (unique), timestampUtc (-1)" },
      { name: "break_glass", index: "doctorId, patientId, status" },
      { name: "sessions", index: "sessionId (unique)" },
      { name: "otp_challenges", index: "challengeId (unique)" },
    ],
  });
});

// ---------- AI Clinical & Operations Assistant Chatbot (SSE Streaming) ----------
const aiChatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().trim().min(1).max(3000),
      })
    )
    .min(1)
    .max(24),
});

router.post("/ai/chat", requireAuth, requirePerm("AI:CHAT"), async (req: AuthedRequest, res) => {
  const parsed = aiChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json(zodErrorPayload(parsed.error));
    return;
  }

  const [patients, appts, visits, docs, bg, audits] = await Promise.all([
    db.findAll("patients"),
    db.findAll("appointments"),
    db.findAll("visits"),
    db.findAll("documents"),
    db.findAll("break_glass"),
    db.findAll("audit_logs"),
  ]);

  const ctx = {
    dbEngine: db.getStatus().engine,
    activePatients: patients.filter((p) => p.status === "ACTIVE").length,
    todayAppointments: appts.filter((a) => ["BOOKED", "RESCHEDULED"].includes(a.status)).length,
    totalVisits: visits.length,
    totalDocuments: docs.filter((d) => d.status === "ENCRYPTED_ACTIVE").length,
    activeBreakGlass: bg.filter((g) => g.status === "ACTIVE_EMERGENCY").length,
    auditCount: audits.length,
    userRole: req.auth!.role,
    userName: req.auth!.actorName,
  };

  await recordAudit({
    actorId: req.auth!.actorId,
    actorName: req.auth!.actorName,
    actorRole: req.auth!.role,
    action: "AI_CHAT_QUERY",
    resourceType: "AI_ASSISTANT",
    resourceId: "GEMINI_HELIUM",
    ipAddress: getIp(req),
    outcome: "ALLOWED",
    context: { turnCount: parsed.data.messages.length },
  });

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");

  try {
    await streamAiAssistantReply(parsed.data.messages as ChatTurn[], ctx, (delta) => {
      res.write(`data: ${JSON.stringify({ type: "delta", text: delta })}\n\n`);
    });
    res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
    res.end();
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Could not generate response from Gemini AI assistant.";
    console.error("[AI CHAT]", err);
    res.write(`data: ${JSON.stringify({ type: "error", message: msg })}\n\n`);
    res.end();
  }
});

// ---------- Project Source ZIP Export (Admin Only, Secret-Free) ----------
const ZIP_EXCLUDE_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".git",
  ".aistudio",
  "data",
]);

function shouldIncludeInZip(relPosixPath: string): boolean {
  const base = path.posix.basename(relPosixPath);
  if (base === ".DS_Store" || base.endsWith(".log")) return false;
  if (base.startsWith(".env") && base !== ".env.example") return false;
  return true;
}

function addDirectoryToZip(zipFolder: JSZip, absDir: string, relPrefix: string) {
  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const absPath = path.join(absDir, entry.name);
    const relPosix = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (ZIP_EXCLUDE_DIRS.has(entry.name)) continue;
      addDirectoryToZip(zipFolder, absPath, relPosix);
    } else if (entry.isFile() && shouldIncludeInZip(relPosix)) {
      const content = fs.readFileSync(absPath);
      zipFolder.file(relPosix, content, {
        unixPermissions: entry.name === "start.sh" ? 0o755 : 0o644,
      });
    }
  }
}

router.get(
  "/export/project-zip",
  requireAuth,
  requirePerm("USER:MANAGE"),
  async (req: AuthedRequest, res) => {
    try {
      const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
      const zip = new JSZip();
      const rootFolder = zip.folder("PulseVault-PHRMS");
      if (!rootFolder) {
        throw new Error("Could not initialize ZIP archive.");
      }

      addDirectoryToZip(rootFolder, projectRoot, "");

      const buffer = await zip.generateAsync({
        type: "nodebuffer",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
        platform: "UNIX",
      });

      await recordAudit({
        actorId: req.auth!.actorId,
        actorName: req.auth!.actorName,
        actorRole: req.auth!.role,
        action: "REPORT_EXPORT",
        resourceType: "PROJECT_BUNDLE",
        resourceId: "PulseVault-PHRMS.zip",
        ipAddress: getIp(req),
        outcome: "ALLOWED",
        context: { sizeBytes: buffer.byteLength },
      });

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="PulseVault-PHRMS.zip"');
      res.setHeader("Content-Length", String(buffer.byteLength));
      res.setHeader("Cache-Control", "no-store");
      res.send(buffer);
    } catch (err) {
      console.error("[PROJECT ZIP EXPORT]", err);
      res.status(500).json({
        error: "ZIP_EXPORT_FAILED",
        message: "Could not package the project ZIP file.",
      });
    }
  }
);

// ---------- Presentation & Viva Q&A Guide PDF Export (Admin Only) ----------
router.get(
  "/export/project-guide-pdf",
  requireAuth,
  requirePerm("USER:MANAGE"),
  async (req: AuthedRequest, res) => {
    try {
      const pdfBuffer = await generateProjectGuidePdf();

      await recordAudit({
        actorId: req.auth!.actorId,
        actorName: req.auth!.actorName,
        actorRole: req.auth!.role,
        action: "REPORT_EXPORT",
        resourceType: "PROJECT_GUIDE_PDF",
        resourceId: "PulseVault-PHRMS-Guide.pdf",
        ipAddress: getIp(req),
        outcome: "ALLOWED",
        context: { sizeBytes: pdfBuffer.byteLength },
      });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="PulseVault-PHRMS-Guide.pdf"'
      );
      res.setHeader("Content-Length", String(pdfBuffer.byteLength));
      res.setHeader("Cache-Control", "no-store");
      res.send(pdfBuffer);
    } catch (err) {
      console.error("[PROJECT GUIDE PDF EXPORT]", err);
      res.status(500).json({
        error: "GUIDE_PDF_FAILED",
        message: "Could not generate the presentation guide PDF.",
      });
    }
  }
);

export default router;
