import crypto from "crypto";
import { db } from "../db.js";
import { GENESIS_HASH, sha256Hex } from "../crypto.js";
import type { AuditAction, AuditEvent, Role } from "../types.js";

const PROHIBITED_PHI_KEYS = new Set([
  "password",
  "passwordhash",
  "otp",
  "otpcode",
  "diagnosis",
  "symptoms",
  "clinicalnotes",
  "drugname",
  "mobile",
  "phone",
  "address",
  "token",
  "accesstoken",
]);

function sanitizeContext(
  ctx: Record<string, unknown> | undefined
): Record<string, string | number | boolean | null> {
  if (!ctx) return {};
  const clean: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(ctx)) {
    if (PROHIBITED_PHI_KEYS.has(k.toLowerCase())) {
      clean[k] = "[REDACTED]";
    } else if (
      typeof v === "string" ||
      typeof v === "number" ||
      typeof v === "boolean" ||
      v === null
    ) {
      clean[k] = typeof v === "string" ? v.slice(0, 180) : v;
    } else {
      clean[k] = String(v).slice(0, 120);
    }
  }
  return clean;
}

export function computeEntryHash(
  seqId: number,
  timestampUtc: string,
  actorId: string | null,
  action: string,
  resourceId: string,
  isBreakGlass: boolean,
  prevHash: string
): string {
  const canonical = `${seqId}|${timestampUtc}|${actorId ?? "ANON"}|${action}|${resourceId}|${isBreakGlass ? "1" : "0"}|${prevHash}`;
  return sha256Hex(canonical);
}

// Simple async mutex to serialize audit tail writes inside a single process
let auditTailLock: Promise<unknown> = Promise.resolve();

export interface RecordAuditParams {
  actorId: string | null;
  actorName: string;
  actorRole: Role | "SYSTEM" | "ANONYMOUS";
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  isBreakGlass?: boolean;
  ipAddress: string;
  outcome: "ALLOWED" | "DENIED" | "ERROR";
  context?: Record<string, unknown>;
}

export async function recordAudit(params: RecordAuditParams): Promise<AuditEvent> {
  const run = async (): Promise<AuditEvent> => {
    const existing = await db.findAll("audit_logs");
    existing.sort((a, b) => a.seqId - b.seqId);
    const tail = existing[existing.length - 1];
    const seqId = tail ? tail.seqId + 1 : 1;
    const prevHash = tail ? tail.entryHash : GENESIS_HASH;
    const timestampUtc = new Date().toISOString();
    const isBreakGlass = Boolean(params.isBreakGlass);
    const entryHash = computeEntryHash(
      seqId,
      timestampUtc,
      params.actorId,
      params.action,
      params.resourceId,
      isBreakGlass,
      prevHash
    );

    const event: AuditEvent = {
      seqId,
      id: `aud-${crypto.randomBytes(6).toString("hex")}`,
      timestampUtc,
      actorId: params.actorId,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      isBreakGlass,
      ipAddress: params.ipAddress || "127.0.0.1",
      outcome: params.outcome,
      sanitizedContext: sanitizeContext(params.context),
      prevHash,
      entryHash,
    };

    await db.insertOne("audit_logs", event);
    return event;
  };

  const next = auditTailLock.then(run, run);
  auditTailLock = next.catch(() => {});
  return next;
}

export async function verifyAuditChain(): Promise<{
  valid: boolean;
  checkedCount: number;
  headSeqId: number;
  headHash: string;
  firstBrokenSeqId: number | null;
  verifiedAt: string;
}> {
  const events = await db.findAll("audit_logs");
  events.sort((a, b) => a.seqId - b.seqId);

  let expectedPrev = GENESIS_HASH;
  let firstBrokenSeqId: number | null = null;

  for (const ev of events) {
    const recomputed = computeEntryHash(
      ev.seqId,
      ev.timestampUtc,
      ev.actorId,
      ev.action,
      ev.resourceId,
      ev.isBreakGlass,
      expectedPrev
    );
    if (ev.prevHash !== expectedPrev || ev.entryHash !== recomputed) {
      firstBrokenSeqId = ev.seqId;
      break;
    }
    expectedPrev = ev.entryHash;
  }

  const head = events[events.length - 1];
  return {
    valid: firstBrokenSeqId === null,
    checkedCount: events.length,
    headSeqId: head ? head.seqId : 0,
    headHash: head ? head.entryHash : GENESIS_HASH,
    firstBrokenSeqId,
    verifiedAt: new Date().toISOString(),
  };
}

// OWASP CSV Formula-Injection Neutralization (MOD-07)
export function sanitizeCsvCell(raw: string | number | null | undefined): string {
  const str = String(raw ?? "");
  const trimmed = str.replace(/\r?\n/g, " ");
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  if (safe.includes(",") || safe.includes('"') || safe.includes("'")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
