import PDFDocument from "pdfkit";

const TEAL = "#0B5E56";
const TEAL_BRIGHT = "#14B8A6";
const TEAL_TINT = "#E6F2F0";
const DARK = "#071012";
const INK = "#0F1D21";
const BODY = "#33474D";
const MUTED = "#5F7278";
const LINE = "#D7E0E3";
const SOFT_BG = "#F4F7F8";
const ALERT_BG = "#FEF2F2";
const ALERT_BORDER = "#FECACA";
const ALERT_TEXT = "#B91C1C";
const OK_BG = "#F0FDF4";
const OK_BORDER = "#BBF7D0";
const OK_TEXT = "#15803D";

const LEFT = 42;
const RIGHT = 553;
const WIDTH = RIGHT - LEFT; // 511 pt on A4 (595.28 x 841.89)
const MAX_Y = 782;

function drawPageHeader(doc: PDFKit.PDFDocument, sectionLabel: string) {
  doc.rect(0, 0, doc.page.width, 6).fill(TEAL);
  doc
    .fillColor(TEAL)
    .font("Helvetica-Bold")
    .fontSize(7.6)
    .text("PULSEVAULT PHRMS  ·  PROJECT EXPLANATION, TOOLS & VIVA GUIDE", LEFT, 20, {
      lineBreak: false,
    });
  doc
    .fillColor(MUTED)
    .font("Helvetica")
    .fontSize(7.6)
    .text(sectionLabel, LEFT, 20, { width: WIDTH, align: "right", lineBreak: false });
  doc.moveTo(LEFT, 33).lineTo(RIGHT, 33).strokeColor(LINE).lineWidth(0.75).stroke();
}

function drawFooter(doc: PDFKit.PDFDocument, pageNum: number, totalPages: number) {
  doc.moveTo(LEFT, 800).lineTo(RIGHT, 800).strokeColor(LINE).lineWidth(0.6).stroke();
  doc
    .fillColor(MUTED)
    .font("Helvetica")
    .fontSize(7.4)
    .text("PulseVault PHRMS  -  Presentation & Defense Handbook", LEFT, 808, {
      width: 340,
      lineBreak: false,
    });
  doc
    .fillColor(MUTED)
    .font("Helvetica-Bold")
    .fontSize(7.4)
    .text(`Page ${pageNum} of ${totalPages}`, RIGHT - 110, 808, {
      width: 110,
      align: "right",
      lineBreak: false,
    });
}

function sectionHeading(doc: PDFKit.PDFDocument, y: number, num: string, title: string): number {
  doc
    .fillColor(TEAL)
    .font("Helvetica-Bold")
    .fontSize(7.8)
    .text(num.toUpperCase(), LEFT, y, { lineBreak: false });
  y += 11;
  doc
    .fillColor(INK)
    .font("Helvetica-Bold")
    .fontSize(13)
    .text(title, LEFT, y, { width: WIDTH, lineBreak: false });
  y += 18;
  doc.moveTo(LEFT, y).lineTo(LEFT + 44, y).strokeColor(TEAL_BRIGHT).lineWidth(2).stroke();
  return y + 9;
}

export async function generateProjectGuidePdf(): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        // bottom: 0 prevents PDFKit auto-paging when stamping footers near y=808
        margins: { top: 40, bottom: 0, left: LEFT, right: 42 },
        bufferPages: true,
        info: {
          Title: "PulseVault PHRMS - Project Explanation, Tools & Viva Q&A Guide",
          Author: "PulseVault PHRMS",
          Subject:
            "Project walkthrough, technology stack, 5-minute demo script, and 18 Q&A defense handbook",
        },
      });

      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      // ============================================================
      // PAGE 1 — COVER & HOW TO EXPLAIN THE PROJECT
      // ============================================================
      doc.rect(0, 0, doc.page.width, 206).fill(DARK);
      doc.rect(0, 0, doc.page.width, 6).fill(TEAL_BRIGHT);

      doc.save();
      doc.circle(530, 102, 118).fillOpacity(0.1).fill(TEAL_BRIGHT);
      doc.circle(542, 106, 72).fillOpacity(0.12).fill("#2DD4BF");
      doc.restore();

      doc
        .fillColor("#5EEAD4")
        .font("Helvetica-Bold")
        .fontSize(8.2)
        .text("PRESENTATION & VIVA DEFENSE HANDBOOK", LEFT, 38, {
          characterSpacing: 0.7,
          lineBreak: false,
        });

      doc
        .fillColor("#FFFFFF")
        .font("Helvetica-Bold")
        .fontSize(26)
        .text("PulseVault PHRMS", LEFT, 58, { width: 460 });

      doc
        .fillColor("#D0E1E4")
        .font("Helvetica")
        .fontSize(12.2)
        .text("Patient Health Record Management System", LEFT, 92, { width: 460 });

      doc
        .fillColor("#94AEB4")
        .font("Helvetica")
        .fontSize(9)
        .text(
          "A complete guide covering how we built the project, the tools & technologies used, a 5-minute live demo script, and 18 expected viva questions with confident answers.",
          LEFT,
          118,
          { width: 430, lineGap: 2.5 }
        );

      // Cover meta strip
      doc.rect(LEFT, 162, WIDTH, 28).fillOpacity(0.16).fill("#FFFFFF").fillOpacity(1);
      doc.fillColor("#5EEAD4").font("Helvetica-Bold").fontSize(7).text("CORE MODULES", LEFT + 12, 168);
      doc.fillColor("#FFFFFF").font("Helvetica").fontSize(8.3).text("7 Integrated", LEFT + 12, 178);

      doc.fillColor("#5EEAD4").font("Helvetica-Bold").fontSize(7).text("ENCRYPTION", LEFT + 132, 168);
      doc.fillColor("#FFFFFF").font("Helvetica").fontSize(8.3).text("AES-256-GCM + SHA-256", LEFT + 132, 178);

      doc.fillColor("#5EEAD4").font("Helvetica-Bold").fontSize(7).text("AI ASSISTANT", LEFT + 300, 168);
      doc.fillColor("#FFFFFF").font("Helvetica").fontSize(8.3).text("Gemini Streaming Chat", LEFT + 300, 178);

      doc.fillColor("#5EEAD4").font("Helvetica-Bold").fontSize(7).text("COMPLIANCE", LEFT + 432, 168);
      doc.fillColor("#FFFFFF").font("Helvetica").fontSize(8.3).text("DPDP Act 2023", LEFT + 432, 178);

      let y = 224;

      // Section 01: Dynamically sized Spoken Pitch box
      y = sectionHeading(doc, y, "Section 01", "How to Explain This Project in 60 Seconds");

      const scriptText =
        '"We built PulseVault PHRMS - a secure, full-stack Patient Health Record Management System designed for real hospitals and clinics. Traditional paper files and basic CRUD apps leave patients exposed to duplicate records, accidental allergic prescriptions, unauthorized staff access, and spoofed file uploads. PulseVault solves all of these with seven integrated modules: constant-time login with brute-force lockout and patient OTP, live database-backed role permissions with emergency Break-Glass access, an encrypted patient registry with duplicate detection, conflict-free appointment scheduling, a non-skippable drug-allergy safety gate, an AES-256-GCM encrypted lab report vault verified by binary magic bytes, and an append-only SHA-256 audit chain. On top of that, we embedded a streaming clinical AI assistant and a modern dark/light dashboard that works in any browser."';

      doc.font("Helvetica").fontSize(8.8);
      const scriptH = doc.heightOfString(scriptText, { width: WIDTH - 30, lineGap: 2.3 });
      const pitchBoxH = scriptH + 34;

      doc.rect(LEFT, y, WIDTH, pitchBoxH).fillAndStroke(TEAL_TINT, "#BFE0DB");
      doc.rect(LEFT, y, 4, pitchBoxH).fill(TEAL);
      doc
        .fillColor(TEAL)
        .font("Helvetica-Bold")
        .fontSize(7.6)
        .text("SPOKEN SCRIPT  ·  READ THIS TO JUDGES OR EXAMINERS", LEFT + 16, y + 10);
      doc
        .fillColor(INK)
        .font("Helvetica")
        .fontSize(8.8)
        .text(scriptText, LEFT + 16, y + 23, { width: WIDTH - 30, lineGap: 2.3 });
      y += pitchBoxH + 18;

      // Section 02: Problem vs Solution
      y = sectionHeading(doc, y, "Section 02", "The Real-World Problem vs. Our Solution");

      const comparisons: Array<[string, string]> = [
        [
          "Accidental allergic drug prescriptions during busy clinic consultations.",
          "Automatic pharmacological class cross-check blocks saving with HTTP 422 unless the drug is changed or a 10+ char override reason is audited.",
        ],
        [
          "Duplicate patient profiles from spelling typos or changed formatting.",
          "Unique PHR IDs paired with HMAC-SHA256 blind mobile lookup and fuzzy Levenshtein name similarity warn staff before creating duplicates.",
        ],
        [
          "Unauthorized record viewing or stale JWT roles after demotion.",
          "Fail-closed RBAC middleware reads live role status on every HTTP request; doctors need audited Break-Glass reasons for unassigned patients.",
        ],
        [
          "Malicious or unencrypted lab PDF/image uploads stored in plain folders.",
          "Raw binary magic-byte checks (%PDF-, JPEG, PNG <= 10 MB) reject spoofed files (HTTP 415) and wrap each file in per-file AES-256-GCM encryption.",
        ],
        [
          "Silent tampering with database access logs after security incidents.",
          "Append-only SHA-256 hash-chained audit trail links every entry to the previous hash, making any retroactive modification immediately detectable.",
        ],
      ];

      doc.rect(LEFT, y, WIDTH, 21).fill(INK);
      doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(7.8);
      doc.text("REAL-WORLD HEALTHCARE PROBLEM", LEFT + 10, y + 7, { width: 224 });
      doc.text("HOW PULSEVAULT SOLVES IT", LEFT + 244, y + 7, { width: 256 });
      y += 21;

      comparisons.forEach(([prob, sol], i) => {
        const rowH = 38;
        doc.rect(LEFT, y, WIDTH, rowH).fillAndStroke(i % 2 === 0 ? "#FFFFFF" : SOFT_BG, LINE);
        doc
          .fillColor(ALERT_TEXT)
          .font("Helvetica-Bold")
          .fontSize(8)
          .text(prob, LEFT + 10, y + 8, { width: 220, lineGap: 1.8 });
        doc
          .fillColor(BODY)
          .font("Helvetica")
          .fontSize(8)
          .text(sol, LEFT + 244, y + 8, { width: 256, lineGap: 1.8 });
        y += rowH;
      });

      y += 18;

      const highlights = [
        { k: "5 Roles", v: "Admin, Doctor, Nurse/Lab, Receptionist, Patient" },
        { k: "10 Collections", v: "Indexed schema with MongoDB + preview fallback" },
        { k: "Zero Secrets", v: "API keys & auth stay strictly server-side" },
        { k: "One-Click Run", v: "start.bat / start.sh launch automatically" },
      ];
      const boxW = (WIDTH - 24) / 4;
      highlights.forEach((item, i) => {
        const bx = LEFT + i * (boxW + 8);
        doc.rect(bx, y, boxW, 54).fillAndStroke(SOFT_BG, LINE);
        doc
          .fillColor(TEAL)
          .font("Helvetica-Bold")
          .fontSize(11.5)
          .text(item.k, bx + 10, y + 10, { width: boxW - 20 });
        doc
          .fillColor(MUTED)
          .font("Helvetica")
          .fontSize(7.4)
          .text(item.v, bx + 10, y + 28, { width: boxW - 20, lineGap: 1.5 });
      });

      y += 72;
      doc.rect(LEFT, y, WIDTH, 46).fillAndStroke(OK_BG, OK_BORDER);
      doc.fillColor(OK_TEXT).font("Helvetica-Bold").fontSize(7.8).text("PRESENTATION TIP", LEFT + 12, y + 9);
      doc
        .fillColor(BODY)
        .font("Helvetica")
        .fontSize(8.2)
        .text(
          "Lead with patient safety and security - not just screens. Examiners remember systems that solve real clinical risks (allergy conflicts, break-glass emergencies, tampered logs, spoofed uploads) far more than plain CRUD forms.",
          LEFT + 12,
          y + 21,
          { width: WIDTH - 24, lineGap: 1.6 }
        );

      // ============================================================
      // PAGE 2 — ARCHITECTURE, BUILD PROCESS & 7 MODULES
      // ============================================================
      doc.addPage();
      drawPageHeader(doc, "Architecture & Engineering Process");
      y = 48;

      y = sectionHeading(doc, y, "Section 03", "3-Tier System Architecture");

      const diagY = y + 4;
      const tierW = 150;
      const tierH = 98;
      const gap = 30.5;

      const tiers = [
        {
          tag: "TIER 1  ·  CLIENT",
          title: "Presentation Layer",
          bg: "#F4F7F8",
          border: TEAL,
          dark: false,
          lines: [
            "- React 19 + TypeScript SPA",
            "- Tailwind CSS v4 Dual Theme",
            "- Recharts Vitals & KPIs",
            "- Printable Rx & PDF Viewer",
            "- In-Memory Bearer Auth",
          ],
        },
        {
          tag: "TIER 2  ·  API SERVER",
          title: "Application & Security",
          bg: "#E6F2F0",
          border: TEAL,
          dark: false,
          lines: [
            "- Node.js + Express REST API",
            "- Zod Input Validation",
            "- Live RBAC & Break-Glass",
            "- Allergy Cross-Check Engine",
            "- Gemini AI SSE Streaming",
          ],
        },
        {
          tag: "TIER 3  ·  PERSISTENCE",
          title: "Data & Vault Layer",
          bg: "#0F1D21",
          border: "#14B8A6",
          dark: true,
          lines: [
            "- MongoDB Driver v8 (Primary)",
            "- Auto In-Memory Fallback",
            "- AES-256-GCM File Vault",
            "- HMAC Blind Mobile Index",
            "- SHA-256 Audit Chain",
          ],
        },
      ];

      tiers.forEach((t, idx) => {
        const tx = LEFT + idx * (tierW + gap);
        doc.roundedRect(tx, diagY, tierW, tierH, 6).fillAndStroke(t.bg, t.border);
        doc
          .fillColor(t.dark ? "#5EEAD4" : TEAL)
          .font("Helvetica-Bold")
          .fontSize(7)
          .text(t.tag, tx + 11, diagY + 10);
        doc
          .fillColor(t.dark ? "#FFFFFF" : INK)
          .font("Helvetica-Bold")
          .fontSize(10)
          .text(t.title, tx + 11, diagY + 22);
        doc.font("Helvetica").fontSize(7.6).fillColor(t.dark ? "#D0E1E4" : BODY);
        t.lines.forEach((line, li) => {
          doc.text(line, tx + 11, diagY + 38 + li * 11, { width: tierW - 18 });
        });

        if (idx < 2) {
          const ax1 = tx + tierW + 4;
          const ax2 = tx + tierW + gap - 4;
          const ay = diagY + tierH / 2;
          doc.moveTo(ax1, ay).lineTo(ax2, ay).strokeColor(TEAL).lineWidth(1.5).stroke();
          doc.polygon([ax2, ay], [ax2 - 6, ay - 3.5], [ax2 - 6, ay + 3.5]).fill(TEAL);
        }
      });

      y = diagY + tierH + 10;
      doc
        .fillColor(MUTED)
        .font("Helvetica-Oblique")
        .fontSize(7.6)
        .text(
          "Request Flow:  Browser SPA  ->  Auth & Session Check  ->  Live RBAC Guard  ->  Domain Engine  ->  Audit Log  ->  Database / Vault",
          LEFT,
          y,
          { width: WIDTH, align: "center" }
        );
      y += 24;

      y = sectionHeading(doc, y, "Section 04", "How We Made This Project - Step by Step");

      const steps: Array<[string, string, string]> = [
        [
          "01",
          "Design & Component Blueprint",
          "Translated the clinical requirements into 7 isolated modules covering authentication, RBAC, patient registry, appointments, consultations, encrypted document vault, and immutable auditing.",
        ],
        [
          "02",
          "Security & Cryptography Core",
          "Built server/crypto.ts using Node's native crypto module: salted scrypt password hashing, AES-256-GCM authenticated encryption, HMAC-SHA256 blind indexing, and SHA-256 hash chaining.",
        ],
        [
          "03",
          "Database Adapter & Seeding",
          "Created a unified MongoDB adapter (server/db.ts) with automatic unique/search indexes across 10 collections plus a seamless in-memory fallback when local MongoDB isn't running.",
        ],
        [
          "04",
          "REST API & Safety Services",
          "Implemented Express routes with Zod validation, live role checks, 15-min appointment overlap locks, pharmacological drug-allergy expansion, magic-byte inspection, and PDFKit summary generation.",
        ],
        [
          "05",
          "Embedded AI Clinical Assistant",
          "Integrated the Gemini Interactions API server-side with Server-Sent Events (SSE) streaming, keeping API keys off the client and scoping context strictly to non-PHI aggregate counts.",
        ],
        [
          "06",
          "Dual-Theme Frontend & Polish",
          "Designed a production-grade React 19 + Tailwind v4 UI with Obsidian Dark and Porcelain Light themes, Recharts visualizations, live Rx print sheets, in-app decrypted PDF previews, and one-click launchers.",
        ],
      ];

      steps.forEach(([num, title, desc], i) => {
        const cardH = 36;
        doc.rect(LEFT, y, WIDTH, cardH).fillAndStroke(i % 2 === 0 ? "#FFFFFF" : SOFT_BG, LINE);
        doc.rect(LEFT + 8, y + 7, 22, 22).fill(TEAL_TINT);
        doc
          .fillColor(TEAL)
          .font("Helvetica-Bold")
          .fontSize(9)
          .text(num, LEFT + 8, y + 14, { width: 22, align: "center" });
        doc.fillColor(INK).font("Helvetica-Bold").fontSize(8.8).text(title, LEFT + 38, y + 5.5, { width: 460 });
        doc.fillColor(BODY).font("Helvetica").fontSize(7.8).text(desc, LEFT + 38, y + 17, { width: 460, lineGap: 1.3 });
        y += cardH + 3.5;
      });

      y += 10;

      y = sectionHeading(doc, y, "Section 05", "Summary of the 7 Core Modules");

      const modules: Array<[string, string, string]> = [
        ["MOD-01", "Auth & OTP Sessions", "Salted scrypt login, 5-attempt 15-min lockout, single-use 6-digit Patient OTP, sliding 15-min idle timeout."],
        ["MOD-02", "Live RBAC & Break-Glass", "Per-request live role check (no stale JWT claims) + 120-min audited emergency doctor elevation."],
        ["MOD-03", "Patient Registry", "Unique PHR IDs, encrypted contact fields, HMAC blind mobile search, DPDP consent, fuzzy duplicate warning."],
        ["MOD-04", "Appointments & Reminders", "15-min slot overlap lock returning HTTP 409 on conflicts, calendar/table view toggle, 24h reminder sweep."],
        ["MOD-05", "Visits & Allergy Gate", "Vitals trend chart, 30-min draft recovery, printable Rx sheet, mandatory HTTP 422 allergy conflict modal."],
        ["MOD-06", "Encrypted Lab Vault", "Magic-byte header validation (%PDF-, JPEG, PNG <= 10 MB), per-file DEK AES-256-GCM, in-app viewer & PDF export."],
        ["MOD-07", "Immutable Audit & CSV", "Append-only SHA-256 chained event log, PHI redaction, chain integrity verifier, formula-safe CSV exports."],
      ];

      doc.rect(LEFT, y, WIDTH, 20).fill(INK);
      doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(7.8);
      doc.text("MODULE", LEFT + 8, y + 6.5, { width: 52 });
      doc.text("COMPONENT", LEFT + 66, y + 6.5, { width: 128 });
      doc.text("KEY CAPABILITIES & SAFEGUARDS", LEFT + 198, y + 6.5, { width: 304 });
      y += 20;

      modules.forEach(([id, name, desc], i) => {
        const rh = 27;
        doc.rect(LEFT, y, WIDTH, rh).fillAndStroke(i % 2 === 0 ? "#FFFFFF" : SOFT_BG, LINE);
        doc.fillColor(TEAL).font("Courier-Bold").fontSize(7.6).text(id, LEFT + 8, y + 9.5, { width: 52 });
        doc.fillColor(INK).font("Helvetica-Bold").fontSize(8).text(name, LEFT + 66, y + 9, { width: 128 });
        doc.fillColor(BODY).font("Helvetica").fontSize(7.6).text(desc, LEFT + 198, y + 5.5, { width: 304, lineGap: 1.3 });
        y += rh;
      });

      // ============================================================
      // PAGE 3 — TOOLS USED & 5-MINUTE LIVE DEMO SCRIPT
      // ============================================================
      doc.addPage();
      drawPageHeader(doc, "Tools, Technologies & Demo Script");
      y = 48;

      y = sectionHeading(doc, y, "Section 06", "Tools, Libraries & Technologies Used");

      const toolRows: Array<[string, string, string]> = [
        ["Frontend UI", "React 19, TypeScript, Vite 8", "Component-driven SPA with strict typing and fast production bundling."],
        ["Styling & Icons", "Tailwind CSS v4, Lucide React", "Utility-first responsive layout, Obsidian/Light toggle, crisp vector icons."],
        ["Data Charts", "Recharts", "Daily Visits area chart, Doctor Workload bars, and Patient Vitals trend line."],
        ["Backend API", "Node.js 22+, Express 4, TSX", "REST API server with Vite middleware in dev and static serving in prod."],
        ["Validation", "Zod", "Schema-level input validation returning clear field-level HTTP 422 errors."],
        ["File Uploads", "Multer + Magic-Byte Check", "In-memory upload buffering (10 MB cap) and raw binary header verification."],
        ["Database", "MongoDB Driver v8", "Persistent indexed storage across 10 collections + auto preview fallback."],
        ["Cryptography", "Node.js native crypto", "scrypt, AES-256-GCM envelope encryption, HMAC blind index, SHA-256 chain."],
        ["AI Assistant", "@google/genai (Gemini API)", "Server-side SSE streaming for clinical Q&A, allergy classes, and compliance."],
        ["PDF & Bundle", "PDFKit, JSZip", "A4 patient summaries, this presentation guide, and secret-free ZIP export."],
        ["CSV Security", "RFC 4180 Sanitizer", "Escapes leading =, +, -, @ to block spreadsheet formula injection."],
        ["Local Launch", "start.bat / start.sh", "One-click launchers that auto-install packages and open localhost:3000."],
      ];

      doc.rect(LEFT, y, WIDTH, 20).fill(INK);
      doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(7.6);
      doc.text("LAYER", LEFT + 8, y + 6.5, { width: 82 });
      doc.text("TOOLS / PACKAGES", LEFT + 94, y + 6.5, { width: 148 });
      doc.text("WHY WE CHOSE IT", LEFT + 248, y + 6.5, { width: 254 });
      y += 20;

      toolRows.forEach(([layer, tools, why], i) => {
        const rh = 24;
        doc.rect(LEFT, y, WIDTH, rh).fillAndStroke(i % 2 === 0 ? "#FFFFFF" : SOFT_BG, LINE);
        doc.fillColor(TEAL).font("Helvetica-Bold").fontSize(7.5).text(layer, LEFT + 8, y + 8.2, { width: 82 });
        doc.fillColor(INK).font("Helvetica-Bold").fontSize(7.6).text(tools, LEFT + 94, y + 8.2, { width: 148 });
        doc.fillColor(BODY).font("Helvetica").fontSize(7.4).text(why, LEFT + 248, y + 4.8, { width: 254, lineGap: 1.2 });
        y += rh;
      });

      y += 18;

      y = sectionHeading(doc, y, "Section 07", "5-Minute Live Demo Flow (Exact Click Order)");

      const demoSteps: Array<[string, string, string]> = [
        ["0:00 - 0:45", "Landing Page & Safety Simulator", "Show the hero, toggle dark/light theme, test Amoxicillin vs. Paracetamol in the live Allergy Simulator, and click through the 7-Module Explorer."],
        ["0:45 - 1:15", "Admin Setup & Overview", "Sign in as Admin and walk through the KPI cards, 14-day visits area chart, and doctor workload bar chart."],
        ["1:15 - 2:00", "Patient Registry & Vitals Trend", "Open a patient drawer to show decrypted details, allergies, timeline, and Recharts vitals trend line. Click Summary PDF export."],
        ["2:00 - 3:00", "HTTP 422 Allergy Gate & Rx Print", "Pick Ananya Deshmukh (Penicillin allergy), type Amoxicillin, and submit to trigger the non-skippable HTTP 422 modal. Show Printable Rx Sheet."],
        ["3:00 - 3:45", "Lab Report Vault & Preview", "Upload a PDF/image (mention renaming .txt to .pdf triggers HTTP 415), then click Preview to decrypt and inspect the report in-app."],
        ["3:45 - 4:25", "Audit Trail & Staff Access", "Click Verify Hash Chain to confirm intact SHA-256 links, export CSV, and show instant role updates in Staff & Access."],
        ["4:25 - 5:00", "AI Assistant & Patient OTP", "Ask the AI Assistant a pharmacology question. Finish with the read-only Patient OTP portal using PHR-2026-000101."],
      ];

      demoSteps.forEach(([time, title, action], i) => {
        const rh = 34;
        doc.rect(LEFT, y, WIDTH, rh).fillAndStroke(i % 2 === 0 ? "#FFFFFF" : SOFT_BG, LINE);
        doc.rect(LEFT + 8, y + 8, 66, 18).fill(TEAL_TINT);
        doc.fillColor(TEAL).font("Courier-Bold").fontSize(7.2).text(time, LEFT + 8, y + 13.5, { width: 66, align: "center" });
        doc.fillColor(INK).font("Helvetica-Bold").fontSize(8.4).text(title, LEFT + 84, y + 5.5, { width: 416 });
        doc.fillColor(BODY).font("Helvetica").fontSize(7.6).text(action, LEFT + 84, y + 16.5, { width: 416, lineGap: 1.2 });
        y += rh + 4;
      });

      y += 10;
      doc.rect(LEFT, y, WIDTH, 48).fillAndStroke(ALERT_BG, ALERT_BORDER);
      doc.fillColor(ALERT_TEXT).font("Helvetica-Bold").fontSize(7.8).text("GOLDEN RULE DURING Q&A", LEFT + 12, y + 8.5);
      doc
        .fillColor(BODY)
        .font("Helvetica")
        .fontSize(8)
        .text(
          'If an examiner asks about something outside Phase 1 scope (e.g., insurance billing, DICOM X-ray streaming, or live telecom SMS), answer confidently: "That is intentionally outside Phase 1 scope - our architecture isolates external gateways behind clean service interfaces so Phase 2 can plug it in without rewriting core modules."',
          LEFT + 12,
          y + 20,
          { width: WIDTH - 24, lineGap: 1.5 }
        );

      // ============================================================
      // PAGES 4 & 5 — 18 VIVA & EXAMINER Q&A
      // ============================================================
      const renderQaGroup = (
        category: string,
        items: Array<{ q: string; a: string }>,
        startY: number
      ): number => {
        let cy = startY;
        doc.rect(LEFT, cy, WIDTH, 18).fill(TEAL_TINT);
        doc
          .fillColor(TEAL)
          .font("Helvetica-Bold")
          .fontSize(8.1)
          .text(category, LEFT + 10, cy + 5.2, { lineBreak: false });
        cy += 23;

        items.forEach((item) => {
          doc.font("Helvetica-Bold").fontSize(8.4);
          const qH = doc.heightOfString(item.q, { width: WIDTH - 22, lineGap: 1.3 });
          doc.font("Helvetica").fontSize(7.8);
          const aH = doc.heightOfString(item.a, { width: WIDTH - 22, lineGap: 1.7 });
          const totalH = qH + aH + 16;

          if (cy + totalH > MAX_Y) {
            doc.addPage();
            drawPageHeader(doc, "Viva & Examiner Q&A Cheat Sheet");
            cy = 48;
          }

          doc.rect(LEFT, cy, WIDTH, totalH).fillAndStroke("#FFFFFF", LINE);
          doc.rect(LEFT, cy, 3, totalH).fill(TEAL_BRIGHT);

          doc
            .fillColor(INK)
            .font("Helvetica-Bold")
            .fontSize(8.4)
            .text(item.q, LEFT + 11, cy + 6, { width: WIDTH - 22, lineGap: 1.3 });

          doc
            .fillColor(BODY)
            .font("Helvetica")
            .fontSize(7.8)
            .text(item.a, LEFT + 11, cy + 9 + qH, { width: WIDTH - 22, lineGap: 1.7 });

          cy += totalH + 6;
        });

        return cy + 6;
      };

      // PAGE 4: Part A & Part B
      doc.addPage();
      drawPageHeader(doc, "Viva & Examiner Q&A Cheat Sheet");
      y = 48;
      y = sectionHeading(doc, y, "Section 08", "Expected Questions & Strong Answers (Part 1 of 2)");

      y = renderQaGroup(
        "Part A  ·  Architecture & General Questions",
        [
          {
            q: "Q1. What is the main goal of PulseVault PHRMS, and who uses it?",
            a: "PulseVault centralizes patient health records while eliminating clinical safety risks and privacy leaks. Five distinct roles use it: Administrators (user & compliance governance), Doctors (consultations, prescriptions, emergency Break-Glass), Nurses/Lab Techs (vitals & lab uploads), Receptionists (patient registration & scheduling), and Patients (read-only OTP self-service portal).",
          },
          {
            q: "Q2. Why did you choose React, Express, and MongoDB?",
            a: "React 19 + TypeScript gives a fast, type-safe, modular SPA that works across desktop and mobile browsers. Node.js + Express runs cleanly with the same TypeScript language and supports Server-Sent Events (SSE) for AI streaming. MongoDB naturally stores flexible clinical documents (varying vitals, allergy lists, prescriptions, and audit metadata) with compound indexes for rapid search.",
          },
          {
            q: "Q3. What happens if MongoDB is not running on a laptop during a demo?",
            a: "Our database layer (server/db.ts) implements a unified adapter that connects to MongoDB automatically when available, builds all unique and search indexes, and gracefully falls back to an in-memory store mirroring the same collection operations if local mongod is unreachable. This guarantees smooth zero-crash demos everywhere.",
          },
          {
            q: "Q4. Why didn't you store auth tokens in localStorage?",
            a: "Tokens stored in localStorage can be stolen by XSS scripts. PulseVault keeps the short-lived Bearer token strictly in JavaScript memory with a sliding 15-minute inactivity timeout enforced server-side, paired with strict input validation and safe React rendering (no dangerouslySetInnerHTML).",
          },
        ],
        y
      );

      renderQaGroup(
        "Part B  ·  Security, RBAC & Privacy Compliance",
        [
          {
            q: "Q5. How do you prevent brute-force password attacks and username guessing?",
            a: "Staff passwords are hashed using salted scrypt via Node's crypto module. On unknown usernames, we execute a constant-time dummy hash check so response timing doesn't reveal valid accounts. After 5 consecutive failed logins, the account automatically locks for 15 minutes (HTTP 423) and requires either cooldown expiry or an Admin unlock.",
          },
          {
            q: "Q6. What makes your RBAC 'live' instead of standard JWT authorization?",
            a: "With plain JWTs, if an Admin demotes or deactivates a user, their old token still works until expiry. Our RBAC middleware looks up the user's current role and active flag from the database on every single HTTP request, so revocations and role changes take effect immediately on the very next call.",
          },
          {
            q: "Q7. What is Emergency Break-Glass access, and how do you stop abuse?",
            a: "Normally, doctors can only view assigned patients. In a life-threatening emergency, a doctor can request Break-Glass elevation on an unassigned record only by supplying a non-empty clinical justification (min 15 characters). The grant automatically expires in 120 minutes, every action is flagged [BG] in the audit log, and an Admin must sign off a post-incident compliance review.",
          },
          {
            q: "Q8. How does Patient OTP login stay secure?",
            a: "Patients enter their PHR ID or mobile number to trigger a random 6-digit single-use OTP hashed with a salt. The challenge expires after 5 minutes, burns immediately after 3 wrong guesses, and grants a strictly read-only session scoped exclusively to that patient's own record.",
          },
          {
            q: "Q9. How does the project align with India's DPDP Act 2023?",
            a: "Registration captures an explicit DPDP consent flag with timestamp; sensitive demographics are encrypted at rest; records are soft-archived rather than silently hard-deleted for statutory retention; every access event is auditable; and patients can inspect their own records and summaries anytime.",
          },
        ],
        y
      );

      // PAGE 5: Part C & Part D + Quick Run Footer Card
      doc.addPage();
      drawPageHeader(doc, "Viva & Examiner Q&A Cheat Sheet");
      y = 48;
      y = sectionHeading(doc, y, "Section 09", "Expected Questions & Strong Answers (Part 2 of 2)");

      y = renderQaGroup(
        "Part C  ·  Clinical Safety, Lab Vault & Encryption",
        [
          {
            q: "Q10. How does the Drug-Allergy Cross-Check Safety Gate work?",
            a: "It does more than exact string matching. Our engine expands pharmacological drug classes and synonyms (e.g., matching Amoxicillin to a recorded Penicillin allergy, or Ibuprofen to NSAID/Aspirin sensitivity). On conflict, the server blocks saving with HTTP 422. Clinicians must either change the medication or enter a documented clinical override reason (10+ characters), which is permanently audited.",
          },
          {
            q: "Q11. What happens if a doctor's session times out while typing a visit?",
            a: "Doctors can save an in-progress consultation draft with a 30-minute recovery TTL. Even if the 15-minute inactivity timer logs them out, they can sign back in and click 'Recover Draft' without losing vitals, notes, or prescriptions.",
          },
          {
            q: "Q12. If mobile numbers are encrypted, how can staff still search by phone number?",
            a: "Randomized AES-256-GCM ciphertext cannot be queried directly. We store a separate deterministic HMAC-SHA256 blind index computed using a server-side secret pepper. When searching or checking duplicates, the server hashes the normalized phone number with the same pepper and performs an indexed lookup without decrypting the whole table.",
          },
          {
            q: "Q13. Why check binary magic bytes on uploaded lab reports?",
            a: "File extensions and browser MIME headers can be spoofed - an attacker can rename malware.exe to report.pdf. Before saving, our server reads the raw first bytes (%PDF-, FF D8 FF for JPEG, 89 50 4E 47 for PNG) and rejects anything else with HTTP 415. Files over 10 MB are rejected with HTTP 413.",
          },
          {
            q: "Q14. How does envelope encryption protect the Lab Report Vault?",
            a: "Each valid file gets its own randomly generated 256-bit Data Encryption Key (DEK) and 96-bit GCM IV. The file is encrypted using AES-256-GCM (which also detects tampering via an auth tag), and the DEK is wrapped with a server Master Key. Files are decrypted strictly in memory when authorized users preview or download them.",
          },
        ],
        y
      );

      y = renderQaGroup(
        "Part D  ·  Audit Chain, AI Assistant & Scalability",
        [
          {
            q: "Q15. How do you prove nobody tampered with the audit logs?",
            a: "Every audit event includes the SHA-256 hash of the previous sequential record (starting from a Genesis hash). If someone alters or deletes even one character in a past log row, the recalculated hash no longer matches downstream entries. Clicking 'Verify Hash Chain' checks every link end-to-end and pinpoints the exact sequence number of any break.",
          },
          {
            q: "Q16. How is the AI clinical assistant kept safe and private?",
            a: "The Gemini API key never leaves the backend - requests stream over Server-Sent Events (SSE) through /api/ai/chat. The system prompt receives only non-PHI aggregate counts (never patient names, phones, or diagnoses), responses remind users to verify clinical decisions with a licensed physician, and every query is logged in the audit trail.",
          },
          {
            q: "Q17. Why sanitize CSV exports against formula injection?",
            a: "If a field starts with =, +, -, or @, Excel or Google Sheets can execute it as a formula when an Admin opens the report. Our exporter prefixes risky leading characters with a single quote per OWASP guidance so CSV reports always open safely as plain text.",
          },
          {
            q: "Q18. How would you scale PulseVault for a large hospital network?",
            a: "We already use indexed lookups, blind indexes, bounded pagination, and decoupled service modules. Next steps would be deploying MongoDB Atlas replica sets with backups, adding Redis for distributed session/draft caching, integrating real SMS/email gateways for OTP and 24h reminders, adding multi-factor authentication (TOTP), and supporting HL7 FHIR interoperability.",
          },
        ],
        y
      );

      // Closing Quick-Run Reminder Card
      if (y + 62 <= MAX_Y) {
        doc.rect(LEFT, y + 2, WIDTH, 56).fill(DARK);
        doc
          .fillColor("#5EEAD4")
          .font("Helvetica-Bold")
          .fontSize(7.8)
          .text("QUICK LOCAL RUN REMINDER", LEFT + 14, y + 11);
        doc
          .fillColor("#E6F2F0")
          .font("Helvetica")
          .fontSize(7.8)
          .text(
            "1. Install Node.js LTS from nodejs.org  ·  2. Unzip PulseVault-PHRMS.zip completely  ·  3. Double-click start.bat (Windows) or run ./start.sh (Mac/Linux)  ·  4. Browser opens http://localhost:3000 automatically (Admin setup on first visit; add GEMINI_API_KEY in .env for live AI chat).",
            LEFT + 14,
            y + 24,
            { width: WIDTH - 28, lineGap: 2.2 }
          );
      }

      // Stamp consistent footers on every page
      const range = doc.bufferedPageRange();
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(range.start + i);
        drawFooter(doc, i + 1, range.count);
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
