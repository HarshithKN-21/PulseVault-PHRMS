import PDFDocument from "pdfkit";
import { db } from "./db.js";
import { config } from "./config.js";
import {
  blindIndexMobile,
  encryptEnvelope,
  encryptField,
  hashPassword,
  normalizeName,
  sha256Hex,
} from "./crypto.js";
import { recordAudit } from "./services/auditService.js";
import type {
  AppointmentRecord,
  DocumentRecord,
  PatientRecord,
  UserAccount,
  VisitRecord,
} from "./types.js";

function makeSampleLabPdf(title: string, patientName: string, phrId: string, lines: string[]): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: "A4", margin: 52 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.rect(0, 0, doc.page.width, 8).fill("#0B5E56");
    doc.fillColor("#0B5E56").fontSize(10).font("Helvetica-Bold").text("PULSEVAULT DIAGNOSTIC LABORATORY", 52, 34);
    doc.fillColor("#0F1D21").fontSize(18).font("Helvetica-Bold").text(title, 52, 58);
    doc.fillColor("#5C6E74").fontSize(10).font("Courier").text(`Patient: ${patientName}   |   ID: ${phrId}`, 52, 86);
    doc.moveTo(52, 108).lineTo(543, 108).strokeColor("#DCE3E6").stroke();
    let y = 130;
    doc.fillColor("#0F1D21").fontSize(10.5).font("Helvetica");
    for (const line of lines) {
      doc.text(line, 52, y, { width: 490 });
      y += 22;
    }
    doc.fillColor("#64767C").fontSize(8.5).text("Stored encrypted via AES-256-GCM envelope encryption (MOD-06).", 52, 740);
    doc.end();
  });
}

export async function seedIfEmpty(): Promise<void> {
  await db.init();
  const userCount = await db.count("users");
  if (userCount > 0) return;

  const now = new Date();
  const nowIso = now.toISOString();
  const adminHasEnvPassword = config.adminInitialPassword.length >= 6;

  // 1. Seed Staff Accounts (Admin: Harshith K N)
  const users: UserAccount[] = [
    {
      id: "usr-admin-harshith",
      username: config.adminUsername,
      email: config.adminEmail,
      fullName: "Harshith K N",
      title: "Lead Systems Administrator",
      department: "Platform & Security Governance",
      role: "ADMIN",
      passwordHash: adminHasEnvPassword ? hashPassword(config.adminInitialPassword) : null,
      passwordSet: adminHasEnvPassword,
      isActive: true,
      failedAttempts: 0,
      lockedUntil: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      avatarUrl: "/src/assets/images/admin_portrait_pro_1798641089640.jpg",
    },
    {
      id: "usr-doc-meera",
      username: "dr.meera",
      email: "meera.iyer@pulsevault.org",
      fullName: "Dr. Meera Iyer",
      title: "Senior Consultant — Internal Medicine",
      department: "Internal Medicine",
      role: "DOCTOR",
      passwordHash: null,
      passwordSet: false,
      isActive: true,
      failedAttempts: 0,
      lockedUntil: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      avatarUrl: "/src/assets/images/avatar_doctor_lead_1798640249430.jpg",
    },
    {
      id: "usr-doc-arun",
      username: "dr.arunkumar",
      email: "arunkumar@pulsevault.org",
      fullName: "Dr. Arunkumar S",
      title: "Attending Cardiologist",
      department: "Cardiology",
      role: "DOCTOR",
      passwordHash: null,
      passwordSet: false,
      isActive: true,
      failedAttempts: 0,
      lockedUntil: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "usr-lab-pasha",
      username: "lab.pasha",
      email: "mahammad.pasha@pulsevault.org",
      fullName: "Mahammad Pasha",
      title: "Senior Clinical Lab Technologist",
      department: "Pathology & Diagnostics",
      role: "NURSE_LAB_TECH",
      passwordHash: null,
      passwordSet: false,
      isActive: true,
      failedAttempts: 0,
      lockedUntil: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "usr-desk-rajesh",
      username: "desk.rajesh",
      email: "rajesh.narayan@pulsevault.org",
      fullName: "Rajesh Narayan",
      title: "Front Desk Coordinator",
      department: "Patient Registration",
      role: "RECEPTIONIST",
      passwordHash: null,
      passwordSet: false,
      isActive: true,
      failedAttempts: 0,
      lockedUntil: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  for (const u of users) {
    await db.insertOne("users", u);
  }

  // 2. Seed Patients with AES-256-GCM encrypted fields & blind HMAC mobile index
  const seedPatients: Array<{
    patientId: string;
    fullName: string;
    dob: string;
    gender: PatientRecord["gender"];
    bloodGroup: PatientRecord["bloodGroup"];
    mobile: string;
    address: string;
    emergencyContact: string;
    emergencyPhone: string;
    assignedDoctorIds: string[];
    allergies: PatientRecord["allergies"];
  }> = [
    {
      patientId: "PHR-2026-000101",
      fullName: "Ananya Deshmukh",
      dob: "1991-04-18",
      gender: "Female",
      bloodGroup: "O+",
      mobile: "9845011223",
      address: "14 Indiranagar 100ft Rd, Bengaluru 560038",
      emergencyContact: "Rohan Deshmukh (Spouse)",
      emergencyPhone: "9845011224",
      assignedDoctorIds: ["usr-doc-meera"],
      allergies: [
        {
          id: "alg-101",
          substance: "Penicillin",
          severity: "SEVERE",
          reaction: "Generalized urticaria & throat tightness",
          recordedAt: "2026-08-14T09:30:00.000Z",
          recordedBy: "Dr. Meera Iyer",
        },
      ],
    },
    {
      patientId: "PHR-2026-000102",
      fullName: "Karthik Subramanian",
      dob: "1978-11-02",
      gender: "Male",
      bloodGroup: "A+",
      mobile: "9900123456",
      address: "22 KR Puram Lake View, Bengaluru 560036",
      emergencyContact: "Lakshmi Subramanian (Sister)",
      emergencyPhone: "9900123457",
      assignedDoctorIds: ["usr-doc-arun"],
      allergies: [
        {
          id: "alg-102",
          substance: "NSAIDs (Ibuprofen / Aspirin)",
          severity: "MODERATE",
          reaction: "Gastric distress & bronchospasm",
          recordedAt: "2026-09-04T11:15:00.000Z",
          recordedBy: "Dr. Arunkumar S",
        },
      ],
    },
    {
      patientId: "PHR-2026-000103",
      fullName: "Zoya Siddiqui",
      dob: "1998-07-29",
      gender: "Female",
      bloodGroup: "B+",
      mobile: "9740988776",
      address: "8 Whitefield Main Rd, Bengaluru 560066",
      emergencyContact: "Imran Siddiqui (Father)",
      emergencyPhone: "9740988775",
      assignedDoctorIds: ["usr-doc-meera"],
      allergies: [
        {
          id: "alg-103",
          substance: "Sulfa (Sulfamethoxazole)",
          severity: "SEVERE",
          reaction: "Acute maculopapular rash",
          recordedAt: "2026-10-01T08:40:00.000Z",
          recordedBy: "Dr. Meera Iyer",
        },
      ],
    },
    {
      patientId: "PHR-2026-000104",
      fullName: "Prakash Gowda",
      dob: "1964-02-11",
      gender: "Male",
      bloodGroup: "AB+",
      mobile: "9886543210",
      address: "41 Jayanagar 4th Block, Bengaluru 560011",
      emergencyContact: "Savitha Gowda (Spouse)",
      emergencyPhone: "9886543211",
      assignedDoctorIds: ["usr-doc-arun", "usr-doc-meera"],
      allergies: [
        {
          id: "alg-104",
          substance: "Contrast Dye (Iodinated)",
          severity: "LIFE_THREATENING",
          reaction: "Anaphylactic hypotension during prior CT scan",
          recordedAt: "2026-05-20T14:20:00.000Z",
          recordedBy: "Dr. Arunkumar S",
        },
      ],
    },
    {
      patientId: "PHR-2026-000105",
      fullName: "Nivedita Menon",
      dob: "1986-09-09",
      gender: "Female",
      bloodGroup: "O-",
      mobile: "9611223344",
      address: "77 Koramangala 3rd Block, Bengaluru 560034",
      emergencyContact: "Arvind Menon (Brother)",
      emergencyPhone: "9611223345",
      assignedDoctorIds: ["usr-doc-meera"],
      allergies: [],
    },
    {
      patientId: "PHR-2026-000106",
      fullName: "Vikramaditya Rao",
      dob: "2001-12-15",
      gender: "Male",
      bloodGroup: "A-",
      mobile: "9538776655",
      address: "5 Hebbal Ring Rd, Bengaluru 560024",
      emergencyContact: "Suresh Rao (Father)",
      emergencyPhone: "9538776654",
      assignedDoctorIds: ["usr-doc-arun"],
      allergies: [
        {
          id: "alg-106",
          substance: "Azithromycin",
          severity: "MILD",
          reaction: "Mild pruritus after second dose",
          recordedAt: "2026-11-02T16:10:00.000Z",
          recordedBy: "Dr. Arunkumar S",
        },
      ],
    },
  ];

  await db.upsertOne("counters", "key", "patient_seq_2026", {
    key: "patient_seq_2026",
    value: 106,
  });

  for (const p of seedPatients) {
    const record: PatientRecord = {
      patientId: p.patientId,
      fullName: p.fullName,
      fullNameNormalized: normalizeName(p.fullName),
      dob: p.dob,
      gender: p.gender,
      bloodGroup: p.bloodGroup,
      mobileBlindIndex: blindIndexMobile(p.mobile),
      mobileEncrypted: encryptField(p.mobile),
      addressEncrypted: encryptField(p.address),
      emergencyContact: p.emergencyContact,
      emergencyPhoneEncrypted: encryptField(p.emergencyPhone),
      allergies: p.allergies,
      assignedDoctorIds: p.assignedDoctorIds,
      dpdpConsentAccepted: true,
      dpdpConsentAt: nowIso,
      status: "ACTIVE",
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: "Rajesh Narayan",
    };
    await db.insertOne("patients", record);
  }

  // 3. Seed Appointments (including 2 inside next 24h window for reminder sweep!)
  const slot = (offsetHours: number) => {
    const d = new Date(now.getTime() + offsetHours * 60 * 60 * 1000);
    d.setMinutes(Math.floor(d.getMinutes() / 15) * 15, 0, 0);
    const end = new Date(d.getTime() + 15 * 60 * 1000);
    return { start: d.toISOString(), end: end.toISOString() };
  };

  const s1 = slot(2);
  const s2 = slot(4);
  const s3 = slot(23.5);
  const s4 = slot(23.75);
  const s5 = slot(48);
  const sPast = slot(-26);

  const appointments: AppointmentRecord[] = [
    {
      id: "apt-2001",
      patientId: "PHR-2026-000101",
      patientName: "Ananya Deshmukh",
      doctorId: "usr-doc-meera",
      doctorName: "Dr. Meera Iyer",
      department: "Internal Medicine",
      slotStart: s1.start,
      slotEnd: s1.end,
      status: "BOOKED",
      reason: "Persistent sinus congestion & low-grade fever",
      reminderSentAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: "Rajesh Narayan",
    },
    {
      id: "apt-2002",
      patientId: "PHR-2026-000102",
      patientName: "Karthik Subramanian",
      doctorId: "usr-doc-arun",
      doctorName: "Dr. Arunkumar S",
      department: "Cardiology",
      slotStart: s2.start,
      slotEnd: s2.end,
      status: "BOOKED",
      reason: "Quarterly blood pressure & lipid review",
      reminderSentAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: "Rajesh Narayan",
    },
    {
      id: "apt-2003",
      patientId: "PHR-2026-000103",
      patientName: "Zoya Siddiqui",
      doctorId: "usr-doc-meera",
      doctorName: "Dr. Meera Iyer",
      department: "Internal Medicine",
      slotStart: s3.start,
      slotEnd: s3.end,
      status: "BOOKED",
      reason: "Follow-up after thyroid panel",
      reminderSentAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: "Rajesh Narayan",
    },
    {
      id: "apt-2004",
      patientId: "PHR-2026-000104",
      patientName: "Prakash Gowda",
      doctorId: "usr-doc-arun",
      doctorName: "Dr. Arunkumar S",
      department: "Cardiology",
      slotStart: s4.start,
      slotEnd: s4.end,
      status: "RESCHEDULED",
      reason: "Non-contrast cardiac echo clearance",
      reminderSentAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: "Rajesh Narayan",
    },
    {
      id: "apt-2005",
      patientId: "PHR-2026-000105",
      patientName: "Nivedita Menon",
      doctorId: "usr-doc-meera",
      doctorName: "Dr. Meera Iyer",
      department: "Internal Medicine",
      slotStart: s5.start,
      slotEnd: s5.end,
      status: "BOOKED",
      reason: "Annual preventive wellness consultation",
      reminderSentAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: "Rajesh Narayan",
    },
    {
      id: "apt-2006",
      patientId: "PHR-2026-000106",
      patientName: "Vikramaditya Rao",
      doctorId: "usr-doc-arun",
      doctorName: "Dr. Arunkumar S",
      department: "Cardiology",
      slotStart: sPast.start,
      slotEnd: sPast.end,
      status: "COMPLETED",
      reason: "Athletic ECG baseline evaluation",
      reminderSentAt: new Date(now.getTime() - 50 * 3600 * 1000).toISOString(),
      visitId: "vst-3004",
      createdAt: new Date(now.getTime() - 72 * 3600 * 1000).toISOString(),
      updatedAt: nowIso,
      createdBy: "Rajesh Narayan",
    },
  ];
  for (const a of appointments) await db.insertOne("appointments", a);

  // 4. Seed Clinical Visits & Prescriptions
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000).toISOString();
  const visits: VisitRecord[] = [
    {
      id: "vst-3001",
      patientId: "PHR-2026-000101",
      doctorId: "usr-doc-meera",
      doctorName: "Dr. Meera Iyer",
      symptoms: "Dry cough, fatigue, nasal congestion for 4 days.",
      vitals: { bpSystolic: 118, bpDiastolic: 76, temperatureC: 37.8, pulseBpm: 84, spo2Percent: 98, weightKg: 59 },
      diagnosis: "Acute Viral Upper Respiratory Infection",
      clinicalNotes: "Avoided beta-lactam antibiotics due to documented severe Penicillin allergy. Supportive care advised.",
      prescriptions: [
        { id: "rx-1", drugName: "Paracetamol", dosage: "500 mg", frequency: "TID PRN", duration: "4 days", instructions: "After meals" },
        { id: "rx-2", drugName: "Cetirizine", dosage: "10 mg", frequency: "ODHS", duration: "5 days", instructions: "At bedtime" },
      ],
      allergyOverrideReason: null,
      overriddenConflicts: [],
      isBreakGlass: false,
      finalizedAt: daysAgo(12),
      createdAt: daysAgo(12),
    },
    {
      id: "vst-3002",
      patientId: "PHR-2026-000102",
      doctorId: "usr-doc-arun",
      doctorName: "Dr. Arunkumar S",
      symptoms: "Intermittent morning headache; monitoring home BP readings.",
      vitals: { bpSystolic: 138, bpDiastolic: 88, temperatureC: 36.7, pulseBpm: 74, spo2Percent: 99, weightKg: 78 },
      diagnosis: "Stage 1 Essential Hypertension — Controlled Follow-up",
      clinicalNotes: "NSAID analgesia strictly avoided per allergy alert. Dietary sodium reduction reinforced.",
      prescriptions: [
        { id: "rx-3", drugName: "Amlodipine", dosage: "5 mg", frequency: "OD", duration: "30 days", instructions: "Morning with water" },
      ],
      allergyOverrideReason: null,
      overriddenConflicts: [],
      isBreakGlass: false,
      finalizedAt: daysAgo(8),
      createdAt: daysAgo(8),
    },
    {
      id: "vst-3003",
      patientId: "PHR-2026-000103",
      doctorId: "usr-doc-meera",
      doctorName: "Dr. Meera Iyer",
      symptoms: "Routine TSH & fatigue follow-up.",
      vitals: { bpSystolic: 112, bpDiastolic: 72, temperatureC: 36.6, pulseBpm: 68, spo2Percent: 99, weightKg: 54 },
      diagnosis: "Subclinical Hypothyroidism Monitoring",
      clinicalNotes: "TSH trending stable at 4.1 mIU/L. Continue low-dose supplementation and repeat panel in 12 weeks.",
      prescriptions: [
        { id: "rx-4", drugName: "Levothyroxine", dosage: "25 mcg", frequency: "OD", duration: "60 days", instructions: "Empty stomach 30 min before breakfast" },
      ],
      allergyOverrideReason: null,
      overriddenConflicts: [],
      isBreakGlass: false,
      finalizedAt: daysAgo(5),
      createdAt: daysAgo(5),
    },
    {
      id: "vst-3004",
      patientId: "PHR-2026-000104",
      doctorId: "usr-doc-arun",
      doctorName: "Dr. Arunkumar S",
      symptoms: "Mild exertional dyspnea during brisk incline walking.",
      vitals: { bpSystolic: 132, bpDiastolic: 82, temperatureC: 36.8, pulseBpm: 79, spo2Percent: 97, weightKg: 81 },
      diagnosis: "Exertional Dyspnea Evaluation — Non-Contrast Pathway",
      clinicalNotes: "CRITICAL: Iodinated contrast strictly prohibited due to prior anaphylaxis. Scheduled non-contrast echocardiogram.",
      prescriptions: [
        { id: "rx-5", drugName: "Atorvastatin", dosage: "10 mg", frequency: "ODHS", duration: "30 days", instructions: "Evening after dinner" },
      ],
      allergyOverrideReason: null,
      overriddenConflicts: [],
      isBreakGlass: false,
      finalizedAt: daysAgo(2),
      createdAt: daysAgo(2),
    },
    {
      id: "vst-3005",
      patientId: "PHR-2026-000106",
      appointmentId: "apt-2006",
      doctorId: "usr-doc-arun",
      doctorName: "Dr. Arunkumar S",
      symptoms: "Pre-marathon cardiac clearance request.",
      vitals: { bpSystolic: 116, bpDiastolic: 74, temperatureC: 36.5, pulseBpm: 60, spo2Percent: 100, weightKg: 69 },
      diagnosis: "Normal Sinus Rhythm — Cleared for Endurance Sport",
      clinicalNotes: "Resting 12-lead ECG normal with healthy bradycardia consistent with athletic conditioning.",
      prescriptions: [],
      allergyOverrideReason: null,
      overriddenConflicts: [],
      isBreakGlass: false,
      finalizedAt: daysAgo(1),
      createdAt: daysAgo(1),
    },
  ];
  for (const v of visits) await db.insertOne("visits", v);

  // 5. Seed Encrypted Lab Reports (real valid PDF binary encrypted with AES-256-GCM envelope)
  const pdf1 = await makeSampleLabPdf(
    "Complete Blood Count (CBC) Panel",
    "Ananya Deshmukh",
    "PHR-2026-000101",
    [
      "Hemoglobin:             13.4 g/dL   (Ref: 12.0 - 15.5)",
      "WBC Total Count:        7.2 x10^9/L (Ref: 4.5 - 11.0)",
      "Platelet Count:         248 x10^9/L (Ref: 150 - 400)",
      "Hematocrit (PCV):       40.1 %      (Ref: 36.0 - 46.0)",
      "ESR:                    12 mm/hr    (Ref: 0 - 20)",
      "Reviewed by: Mahammad Pasha, Senior Clinical Lab Technologist",
    ]
  );

  const pdf2 = await makeSampleLabPdf(
    "Fasting Lipid & HbA1c Profile",
    "Karthik Subramanian",
    "PHR-2026-000102",
    [
      "Total Cholesterol:      192 mg/dL   (Desirable: < 200)",
      "LDL Cholesterol:        118 mg/dL   (Optimal: < 100)",
      "HDL Cholesterol:        46 mg/dL    (Target: > 40)",
      "Triglycerides:          138 mg/dL   (Normal: < 150)",
      "HbA1c:                  5.6 %       (Normal: < 5.7)",
      "Reviewed by: Dr. Arunkumar S, Cardiology",
    ]
  );

  const pdf3 = await makeSampleLabPdf(
    "Thyroid Function Panel (TSH / T3 / T4)",
    "Zoya Siddiqui",
    "PHR-2026-000103",
    [
      "TSH (Ultrasensitive):   4.12 mIU/L  (Ref: 0.45 - 4.50)",
      "Free T4:                1.18 ng/dL  (Ref: 0.80 - 1.80)",
      "Free T3:                3.02 pg/mL  (Ref: 2.30 - 4.20)",
      "Reviewed by: Dr. Meera Iyer, Internal Medicine",
    ]
  );

  const docsSeed: Array<{
    docId: string;
    patientId: string;
    visitId?: string;
    title: string;
    category: DocumentRecord["category"];
    filename: string;
    bytes: Buffer;
    uploadedAt: string;
  }> = [
    {
      docId: "doc-5001",
      patientId: "PHR-2026-000101",
      visitId: "vst-3001",
      title: "Complete Blood Count (CBC) Panel",
      category: "Lab Report",
      filename: "ananya_cbc_2026.pdf",
      bytes: pdf1,
      uploadedAt: daysAgo(12),
    },
    {
      docId: "doc-5002",
      patientId: "PHR-2026-000102",
      visitId: "vst-3002",
      title: "Fasting Lipid & HbA1c Profile",
      category: "Pathology",
      filename: "karthik_lipid_hba1c_2026.pdf",
      bytes: pdf2,
      uploadedAt: daysAgo(8),
    },
    {
      docId: "doc-5003",
      patientId: "PHR-2026-000103",
      visitId: "vst-3003",
      title: "Thyroid Function Panel (TSH / Free T4)",
      category: "Lab Report",
      filename: "zoya_thyroid_panel_2026.pdf",
      bytes: pdf3,
      uploadedAt: daysAgo(5),
    },
  ];

  for (const d of docsSeed) {
    await db.insertOne("documents", {
      docId: d.docId,
      patientId: d.patientId,
      visitId: d.visitId,
      title: d.title,
      category: d.category,
      originalFilename: d.filename,
      mimeType: "application/pdf",
      sizeBytes: d.bytes.length,
      sha256Digest: sha256Hex(d.bytes),
      envelope: encryptEnvelope(d.bytes),
      uploadedBy: "usr-lab-pasha",
      uploadedByName: "Mahammad Pasha",
      uploadedAt: d.uploadedAt,
      status: "ENCRYPTED_ACTIVE",
    });
  }

  // 6. Seed Chained Immutable Audit Trail
  await recordAudit({
    actorId: null,
    actorName: "PulseVault Boot",
    actorRole: "SYSTEM",
    action: "USER_CREATE",
    resourceType: "SYSTEM_BOOTSTRAP",
    resourceId: "PHRMS-SDD-001",
    ipAddress: "127.0.0.1",
    outcome: "ALLOWED",
    context: { module: "INIT", seededPatients: 6, adminAccount: "harshithkn" },
  });
  await recordAudit({
    actorId: "usr-desk-rajesh",
    actorName: "Rajesh Narayan",
    actorRole: "RECEPTIONIST",
    action: "PATIENT_CREATE",
    resourceType: "PATIENT",
    resourceId: "PHR-2026-000101",
    ipAddress: "127.0.0.1",
    outcome: "ALLOWED",
    context: { dpdpConsent: true },
  });
  await recordAudit({
    actorId: "usr-doc-meera",
    actorName: "Dr. Meera Iyer",
    actorRole: "DOCTOR",
    action: "VISIT_CREATE",
    resourceType: "VISIT",
    resourceId: "vst-3001",
    ipAddress: "127.0.0.1",
    outcome: "ALLOWED",
    context: { allergyCheck: "PASS", rxCount: 2 },
  });
  await recordAudit({
    actorId: "usr-lab-pasha",
    actorName: "Mahammad Pasha",
    actorRole: "NURSE_LAB_TECH",
    action: "DOCUMENT_UPLOAD",
    resourceType: "DOCUMENT",
    resourceId: "doc-5001",
    ipAddress: "127.0.0.1",
    outcome: "ALLOWED",
    context: { mimeType: "application/pdf", encryption: "AES-256-GCM" },
  });
  await recordAudit({
    actorId: "usr-doc-arun",
    actorName: "Dr. Arunkumar S",
    actorRole: "DOCTOR",
    action: "VISIT_CREATE",
    resourceType: "VISIT",
    resourceId: "vst-3004",
    ipAddress: "127.0.0.1",
    outcome: "ALLOWED",
    context: { allergyCheck: "PASS", rxCount: 1 },
  });
}
