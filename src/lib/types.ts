export type Role = "ADMIN" | "DOCTOR" | "NURSE_LAB_TECH" | "RECEPTIONIST" | "PATIENT";

export const ASSETS = {
  heroAtrium: "/src/assets/images/hero_futuristic_phrms_1798641088338.jpg",
  loginSuite: "/src/assets/images/futuristic_clinic_desk_1798641089805.jpg",
  adminAvatar: "/src/assets/images/admin_portrait_pro_1798641089640.jpg",
  doctorAvatar: "/src/assets/images/avatar_doctor_lead_1798640249430.jpg",
  labVault: "/src/assets/images/cyber_vault_encryption_1798641089047.jpg",
  aiCore: "/src/assets/images/ai_assistant_core_1798641088615.jpg",
} as const;

export interface SystemStatus {
  appName: string;
  adminName: string;
  adminUsername: string;
  adminEmail: string;
  adminClaimed: boolean;
  requiresFirstRunSetup: boolean;
  dbEngine: "mongodb" | "local-memory";
  dbName: string;
  aiConfigured: boolean;
}

export interface UserProfile {
  id: string;
  username: string;
  email: string;
  fullName: string;
  title: string;
  department: string;
  role: Role;
  patientId?: string;
  passwordSet: boolean;
  isActive: boolean;
  failedAttempts?: number;
  lockedUntil?: string | null;
  avatarUrl?: string | null;
}

export interface AllergyEntry {
  id: string;
  substance: string;
  severity: "MILD" | "MODERATE" | "SEVERE" | "LIFE_THREATENING";
  reaction: string;
  recordedAt: string;
  recordedBy: string;
}

export interface PatientView {
  patientId: string;
  fullName: string;
  dob: string;
  gender: "Female" | "Male" | "Other";
  bloodGroup: "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-";
  mobile: string;
  address: string;
  emergencyContact: string;
  emergencyPhone: string;
  allergies: AllergyEntry[];
  allergyCount: number;
  assignedDoctorIds: string[];
  dpdpConsentAccepted: boolean;
  dpdpConsentAt: string;
  status: "ACTIVE" | "MERGED" | "ARCHIVED";
  isAssignedToMe?: boolean;
  createdAt: string;
}

export interface DuplicateCandidate {
  patientId: string;
  fullName: string;
  dob: string;
  gender: string;
  bloodGroup: string;
  matchType: "EXACT_MOBILE_DOB" | "FUZZY_NAME_DOB";
}

export interface DoctorSummary {
  id: string;
  fullName: string;
  title: string;
  department: string;
  avatarUrl: string | null;
}

export interface AppointmentItem {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  department: string;
  slotStart: string;
  slotEnd: string;
  status: "BOOKED" | "RESCHEDULED" | "IN_CONSULTATION" | "COMPLETED" | "CANCELLED";
  reason: string;
  reminderSentAt: string | null;
}

export interface AllergyConflict {
  warningId: string;
  drugName: string;
  matchedAllergen: string;
  matchedClass: string;
  severity: "MILD" | "MODERATE" | "SEVERE" | "LIFE_THREATENING";
  guidance: string;
}

export interface PrescriptionInput {
  drugName: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions?: string;
}

export interface TimelineEntry {
  id: string;
  type: "VISIT" | "PRESCRIPTION" | "LAB";
  timestamp: string;
  title: string;
  subtitle: string;
  details: Record<string, unknown>;
}

export interface VaultDocument {
  docId: string;
  patientId: string;
  visitId?: string;
  title: string;
  category: "Lab Report" | "Imaging Summary" | "Discharge Note" | "Pathology" | "Prescription Scan";
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256Digest: string;
  uploadedByName: string;
  uploadedAt: string;
  status: string;
}

export interface AuditEntry {
  seqId: number;
  id: string;
  timestampUtc: string;
  actorId: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  isBreakGlass: boolean;
  ipAddress: string;
  outcome: "ALLOWED" | "DENIED" | "ERROR";
  sanitizedContext: Record<string, string | number | boolean | null>;
  prevHash: string;
  entryHash: string;
}

export interface BreakGlassItem {
  id: string;
  doctorId: string;
  doctorName: string;
  patientId: string;
  reason: string;
  status: "ACTIVE_EMERGENCY" | "EXPIRED_PENDING_REVIEW" | "REVIEWED";
  grantedAt: string;
  expiresAt: string;
  auditEventId: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNotes?: string;
}

export interface OverviewResponse {
  role: Role;
  kpis: {
    activePatients: number;
    upcomingAppointments: number;
    dueReminders: number;
    totalVisits: number;
    encryptedDocuments: number;
    activeBreakGlass: number;
    pendingBreakGlassReview: number;
    auditEvents: number;
    lockedUsers: number;
    allergyOverrides: number;
  };
  charts: {
    dailyVisitsSeries: Array<{ date: string; visits: number }>;
    doctorWorkload: Array<{ doctor: string; patients: number; visits: number }>;
  };
  dbStatus: {
    engine: "mongodb" | "local-memory";
    connected: boolean;
    dbName: string;
    uriLabel: string;
  };
  recentAlerts: Array<{
    id: string;
    patientId: string;
    doctorName: string;
    reason: string;
    expiresAt: string;
  }>;
}
