import fs from "fs";
import path from "path";
import { MongoClient, type Db, type Collection } from "mongodb";
import { config } from "./config.js";
import type {
  AppointmentRecord,
  AuditEvent,
  BreakGlassGrant,
  DocumentRecord,
  MetaCounter,
  OtpChallenge,
  PatientRecord,
  SessionRecord,
  UserAccount,
  VisitDraft,
  VisitRecord,
} from "./types.js";

export type StoreEngine = "mongodb" | "local-memory";

export interface DatabaseStatus {
  engine: StoreEngine;
  connected: boolean;
  dbName: string;
  uriLabel: string;
  lastError?: string;
}

interface CollectionMap {
  users: UserAccount;
  sessions: SessionRecord;
  otp_challenges: OtpChallenge;
  break_glass: BreakGlassGrant;
  patients: PatientRecord;
  appointments: AppointmentRecord;
  visits: VisitRecord;
  visit_drafts: VisitDraft;
  documents: DocumentRecord;
  audit_logs: AuditEvent;
  counters: MetaCounter;
}

export type CollectionName = keyof CollectionMap;

// Structured local store mirroring MongoDB collection operations.
// Used automatically when local mongod is not reachable; persisted atomically
// to data/phrms-store.json so accounts and records survive restarts.
class LocalCollections {
  users: UserAccount[] = [];
  sessions: SessionRecord[] = [];
  otp_challenges: OtpChallenge[] = [];
  break_glass: BreakGlassGrant[] = [];
  patients: PatientRecord[] = [];
  appointments: AppointmentRecord[] = [];
  visits: VisitRecord[] = [];
  visit_drafts: VisitDraft[] = [];
  documents: DocumentRecord[] = [];
  audit_logs: AuditEvent[] = [];
  counters: MetaCounter[] = [];
}

const LOCAL_STORE_PATH = path.join(config.localDataDir, "phrms-store.json");

class PhrmsDatabase {
  private client: MongoClient | null = null;
  private db: Db | null = null;
  private engine: StoreEngine = "local-memory";
  private lastError: string | undefined;
  private memory = new LocalCollections();
  private initPromise: Promise<void> | null = null;
  private flushTimer: NodeJS.Timeout | null = null;
  private shutdownHookRegistered = false;

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.connect();
    return this.initPromise;
  }

  private redactUri(uri: string): string {
    try {
      const parsed = new URL(uri);
      if (parsed.password) parsed.password = "***";
      if (parsed.username) parsed.username = "***";
      return parsed.toString();
    } catch {
      return "mongodb://127.0.0.1:27017/phrms";
    }
  }

  private loadLocalStore(): boolean {
    try {
      if (!fs.existsSync(LOCAL_STORE_PATH)) return false;
      const raw = JSON.parse(fs.readFileSync(LOCAL_STORE_PATH, "utf8")) as Partial<LocalCollections>;
      const next = new LocalCollections();
      (Object.keys(next) as CollectionName[]).forEach((key) => {
        if (Array.isArray(raw[key])) {
          (next as unknown as Record<string, unknown[]>)[key] = raw[key] as unknown[];
        }
      });
      this.memory = next;
      return true;
    } catch {
      return false;
    }
  }

  private flushLocalStoreSync(): void {
    if (this.engine !== "local-memory") return;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    try {
      fs.mkdirSync(config.localDataDir, { recursive: true });
      const tmpPath = `${LOCAL_STORE_PATH}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.memory), { encoding: "utf8", mode: 0o600 });
      fs.renameSync(tmpPath, LOCAL_STORE_PATH);
    } catch {
      // Ignore write failures in read-only environments
    }
  }

  private schedulePersist(): void {
    if (this.engine !== "local-memory") return;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushLocalStoreSync();
    }, 150);
  }

  private registerShutdownHook(): void {
    if (this.shutdownHookRegistered) return;
    this.shutdownHookRegistered = true;
    process.once("beforeExit", () => this.flushLocalStoreSync());
    process.once("SIGINT", () => {
      this.flushLocalStoreSync();
      process.exit(0);
    });
    process.once("SIGTERM", () => {
      this.flushLocalStoreSync();
      process.exit(0);
    });
  }

  private async connect(): Promise<void> {
    try {
      const client = new MongoClient(config.mongodbUri, {
        serverSelectionTimeoutMS: 2500,
        connectTimeoutMS: 2500,
      });
      await client.connect();
      await client.db(config.mongodbDbName).command({ ping: 1 });
      this.client = client;
      this.db = client.db(config.mongodbDbName);
      this.engine = "mongodb";
      this.lastError = undefined;
      await this.ensureIndexes();
      console.log(`[PHRMS DB] Connected to MongoDB (${this.redactUri(config.mongodbUri)})`);
    } catch (err) {
      this.client = null;
      this.db = null;
      this.engine = "local-memory";
      this.lastError = err instanceof Error ? err.message : "MongoDB unreachable";
      const loaded = this.loadLocalStore();
      this.registerShutdownHook();
      console.log(
        loaded
          ? `[PHRMS DB] Loaded persistent local store (${LOCAL_STORE_PATH}).`
          : `[PHRMS DB] Using persistent local store (${LOCAL_STORE_PATH}).`
      );
    }
  }

  private async ensureIndexes(): Promise<void> {
    if (!this.db) return;
    await Promise.all([
      this.db.collection("users").createIndex({ username: 1 }, { unique: true }),
      this.db.collection("users").createIndex({ email: 1 }, { unique: true }),
      this.db.collection("sessions").createIndex({ sessionId: 1 }, { unique: true }),
      this.db.collection("otp_challenges").createIndex({ challengeId: 1 }, { unique: true }),
      this.db.collection("patients").createIndex({ patientId: 1 }, { unique: true }),
      this.db.collection("patients").createIndex({ mobileBlindIndex: 1, dob: 1 }),
      this.db.collection("patients").createIndex({ fullNameNormalized: 1 }),
      this.db.collection("appointments").createIndex({ doctorId: 1, slotStart: 1 }),
      this.db.collection("visits").createIndex({ patientId: 1, finalizedAt: -1 }),
      this.db.collection("visit_drafts").createIndex({ key: 1 }, { unique: true }),
      this.db.collection("documents").createIndex({ docId: 1 }, { unique: true }),
      this.db.collection("documents").createIndex({ patientId: 1, uploadedAt: -1 }),
      this.db.collection("audit_logs").createIndex({ seqId: 1 }, { unique: true }),
      this.db.collection("audit_logs").createIndex({ timestampUtc: -1 }),
      this.db.collection("counters").createIndex({ key: 1 }, { unique: true }),
    ]);
  }

  getStatus(): DatabaseStatus {
    return {
      engine: this.engine,
      connected: true,
      dbName: config.mongodbDbName,
      uriLabel: this.redactUri(config.mongodbUri),
      lastError: this.engine === "local-memory" ? this.lastError : undefined,
    };
  }

  isMongo(): boolean {
    return this.engine === "mongodb" && this.db !== null;
  }

  private col<K extends CollectionName>(name: K): Collection<CollectionMap[K]> {
    if (!this.db) throw new Error("MongoDB is not connected");
    return this.db.collection<CollectionMap[K]>(name);
  }

  async findAll<K extends CollectionName>(name: K): Promise<CollectionMap[K][]> {
    await this.init();
    if (this.isMongo()) {
      const docs = await this.col(name).find({}, { projection: { _id: 0 } }).toArray();
      return docs as unknown as CollectionMap[K][];
    }
    return structuredClone(this.memory[name]) as CollectionMap[K][];
  }

  async findOne<K extends CollectionName>(
    name: K,
    predicate: (doc: CollectionMap[K]) => boolean,
    mongoFilter?: Record<string, unknown>
  ): Promise<CollectionMap[K] | null> {
    await this.init();
    if (this.isMongo() && mongoFilter) {
      const doc = await this.col(name).findOne(mongoFilter as never, {
        projection: { _id: 0 },
      });
      return doc ? (doc as unknown as CollectionMap[K]) : null;
    }
    const all = await this.findAll(name);
    const match = all.find(predicate);
    return match ? structuredClone(match) : null;
  }

  async insertOne<K extends CollectionName>(name: K, doc: CollectionMap[K]): Promise<void> {
    await this.init();
    if (this.isMongo()) {
      await this.col(name).insertOne(structuredClone(doc) as never);
      return;
    }
    (this.memory[name] as CollectionMap[K][]).push(structuredClone(doc));
    this.schedulePersist();
  }

  async replaceOne<K extends CollectionName>(
    name: K,
    matchKey: keyof CollectionMap[K],
    matchValue: string | number,
    doc: CollectionMap[K]
  ): Promise<boolean> {
    await this.init();
    if (this.isMongo()) {
      const res = await this.col(name).replaceOne(
        { [matchKey]: matchValue } as never,
        structuredClone(doc) as never,
        { upsert: false }
      );
      return res.matchedCount > 0;
    }
    const arr = this.memory[name] as CollectionMap[K][];
    const idx = arr.findIndex((item) => item[matchKey] === matchValue);
    if (idx === -1) return false;
    arr[idx] = structuredClone(doc);
    this.schedulePersist();
    return true;
  }

  async upsertOne<K extends CollectionName>(
    name: K,
    matchKey: keyof CollectionMap[K],
    matchValue: string | number,
    doc: CollectionMap[K]
  ): Promise<void> {
    await this.init();
    if (this.isMongo()) {
      await this.col(name).replaceOne(
        { [matchKey]: matchValue } as never,
        structuredClone(doc) as never,
        { upsert: true }
      );
      return;
    }
    const arr = this.memory[name] as CollectionMap[K][];
    const idx = arr.findIndex((item) => item[matchKey] === matchValue);
    if (idx === -1) {
      arr.push(structuredClone(doc));
    } else {
      arr[idx] = structuredClone(doc);
    }
    this.schedulePersist();
  }

  async deleteOne<K extends CollectionName>(
    name: K,
    matchKey: keyof CollectionMap[K],
    matchValue: string | number
  ): Promise<boolean> {
    await this.init();
    if (this.isMongo()) {
      const res = await this.col(name).deleteOne({ [matchKey]: matchValue } as never);
      return res.deletedCount > 0;
    }
    const arr = this.memory[name] as CollectionMap[K][];
    const idx = arr.findIndex((item) => item[matchKey] === matchValue);
    if (idx === -1) return false;
    arr.splice(idx, 1);
    this.schedulePersist();
    return true;
  }

  async nextSequence(key: string, startAt = 1): Promise<number> {
    await this.init();
    if (this.isMongo()) {
      const res = await this.col("counters").findOneAndUpdate(
        { key } as never,
        { $inc: { value: 1 } } as never,
        { upsert: true, returnDocument: "after", projection: { _id: 0 } }
      );
      if (res && typeof (res as unknown as MetaCounter).value === "number") {
        const val = (res as unknown as MetaCounter).value;
        if (val < startAt) {
          await this.col("counters").updateOne({ key } as never, { $set: { value: startAt } } as never);
          return startAt;
        }
        return val;
      }
      return startAt;
    }
    const existing = this.memory.counters.find((c) => c.key === key);
    if (!existing) {
      this.memory.counters.push({ key, value: startAt });
      this.schedulePersist();
      return startAt;
    }
    existing.value += 1;
    this.schedulePersist();
    return existing.value;
  }

  async count<K extends CollectionName>(name: K): Promise<number> {
    await this.init();
    if (this.isMongo()) {
      return this.col(name).countDocuments();
    }
    return this.memory[name].length;
  }
}

export const db = new PhrmsDatabase();
