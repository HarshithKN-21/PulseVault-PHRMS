export type Role = "ADMIN" | "DOCTOR" | "NURSE_LAB_TECH" | "RECEPTIONIST" | "PATIENT";

export type PatientStatus = "ACTIVE" | "MERGED" | "ARCHIVED";

export type ApptStatus =
  | "BOOKED"
  | "RESCHEDULED"
  | "IN_CONSULTATION"
  | "COMPLETED"
  | "CANCELLED";

export type DocStatus = "ENCRYPTED_ACTIVE" | "SOFT_ARCHIVED";

export type AllergySeverity = "MILD" | "MODERATE" | "SEVERE" | "LIFE_THREATENING";

export type AuditAction =
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "LOGIN_BLOCKED_LOCKED"
  | "ACCOUNT_LOCKED"
  | "ACCOUNT_UNLOCKED"
  | "LOGOUT"
  | "ADMIN_BOOTSTRAP"
  | "OTP_REQUESTED"
  | "OTP_LOGIN_SUCCESS"
  | "OTP_LOGIN_FAILED"
  | "USER_CREATE"
  | "USER_UPDATE"
  | "ROLE_CHANGED"
  | "PASSWORD_RESET"
  | "ACCESS_DENIED"
  | "BREAK_GLASS_REQUESTED"
  | "BREAK_GLASS_REVIEWED"
  | "PATIENT_CREATE"
  | "PATIENT_VIEW"
  | "PATIENT_SEARCH"
  | "PATIENT_UPDATE"
  | "PATIENT_ARCHIVE"
  | "ALLERGY_ADDED"
  | "APPOINTMENT_CREATE"
  | "APPOINTMENT_RESCHEDULE"
  | "APPOINTMENT_CANCEL"
  | "APPOINTMENT_STATUS"
  | "REMINDER_SWEEP"
  | "VISIT_DRAFT_SAVE"
  | "VISIT_CREATE"
  | "VISIT_ALLERGY_OVERRIDE"
  | "TIMELINE_VIEW"
  | "DOCUMENT_UPLOAD"
  | "DOCUMENT_DOWNLOAD"
  | "DOCUMENT_ARCHIVE"
  | "SUMMARY_PDF_EXPORT"
  | "AUDIT_VIEW"
  | "AUDIT_VERIFY"
  | "REPORT_EXPORT"
  | "AI_CHAT_QUERY";

export interface EncryptedString {
  keyId: string;
  iv: string; // base64 12 bytes
  authTag: string; // base64 16 bytes
  ciphertext: string; // base64
}

export interface EncryptedEnvelope {
  keyId: string;
  wrappedDek: string; // base64
  dekIv: string; // base64
  dekAuthTag: string; // base64
  iv: string; // base64
  authTag: string; // base64
  ciphertext: string; // base64
}

export interface AllergyEntry {
  id: string;
  substance: string;
  severity: AllergySeverity;
  reaction: string;
  recordedAt: string;
  recordedBy: string;
}

export interface UserAccount {
  id: string;
  username: string;
  email: string;
  fullName: string;
  title: string;
  department?: string;
  role: Role;
  passwordHash: string | null;
  passwordSet: boolean;
  isActive: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  avatarUrl?: string;
}

export interface SessionRecord {
  sessionId: string;
  userId: string;
  role: Role;
  patientId?: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  ipAddress: string;
}

export interface OtpChallenge {
  challengeId: string;
  patientId: string;
  contactMasked: string;
  otpHash: string;
  salt: string;
  attempts: number;
  consumed: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface BreakGlassGrant {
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

export interface PatientRecord {
  patientId: string; // PHR-YYYY-NNNNNN
  fullName: string;
  fullNameNormalized: string;
  dob: string; // YYYY-MM-DD
  gender: "Female" | "Male" | "Other";
  bloodGroup: "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-";
  mobileBlindIndex: string;
  mobileEncrypted: EncryptedString;
  addressEncrypted: EncryptedString;
  emailEncrypted?: EncryptedString;
  emergencyContact: string;
  emergencyPhoneEncrypted: EncryptedString;
  allergies: AllergyEntry[];
  assignedDoctorIds: string[];
  dpdpConsentAccepted: boolean;
  dpdpConsentAt: string;
  status: PatientStatus;
  mergedIntoPatientId?: string;
  archivedAt?: string;
  archiveReason?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface AppointmentRecord {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  department: string;
  slotStart: string; // ISO UTC
  slotEnd: string; // ISO UTC
  status: ApptStatus;
  reason: string;
  reminderSentAt: string | null;
  cancelReason?: string;
  visitId?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface VitalsSnapshot {
  bpSystolic: number;
  bpDiastolic: number;
  temperatureC: number;
  pulseBpm: number;
  spo2Percent: number;
  weightKg?: number;
}

export interface PrescriptionItem {
  id: string;
  drugName: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions?: string;
}

export interface AllergyConflict {
  warningId: string;
  drugName: string;
  matchedAllergen: string;
  matchedClass: string;
  severity: AllergySeverity;
  guidance: string;
}

export interface VisitRecord {
  id: string;
  patientId: string;
  appointmentId?: string;
  doctorId: string;
  doctorName: string;
  symptoms: string;
  vitals: VitalsSnapshot;
  diagnosis: string;
  clinicalNotes: string;
  prescriptions: PrescriptionItem[];
  allergyOverrideReason: string | null;
  overriddenConflicts: AllergyConflict[];
  isBreakGlass: boolean;
  finalizedAt: string;
  createdAt: string;
}

export interface VisitDraft {
  key: string; // `${doctorId}:${patientId}`
  doctorId: string;
  patientId: string;
  appointmentId?: string;
  symptoms: string;
  vitals: VitalsSnapshot;
  diagnosis: string;
  clinicalNotes: string;
  prescriptions: PrescriptionItem[];
  savedAt: string;
  expiresAt: string; // +30 minutes
}

export interface DocumentRecord {
  docId: string;
  patientId: string;
  visitId?: string;
  title: string;
  category: "Lab Report" | "Imaging Summary" | "Discharge Note" | "Pathology" | "Prescription Scan";
  originalFilename: string;
  mimeType: "application/pdf" | "image/jpeg" | "image/png";
  sizeBytes: number;
  sha256Digest: string;
  envelope: EncryptedEnvelope;
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: string;
  status: DocStatus;
  archivedAt?: string;
}

export interface AuditEvent {
  seqId: number;
  id: string;
  timestampUtc: string;
  actorId: string | null;
  actorName: string;
  actorRole: Role | "SYSTEM" | "ANONYMOUS";
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  isBreakGlass: boolean;
  ipAddress: string;
  outcome: "ALLOWED" | "DENIED" | "ERROR";
  sanitizedContext: Record<string, string | number | boolean | null>;
  prevHash: string;
  entryHash: string;
}

export interface MetaCounter {
  key: string;
  value: number;
}
