import PDFDocument from "pdfkit";
import { decryptField } from "../crypto.js";
import type { DocumentRecord, PatientRecord, VisitRecord } from "../types.js";

export interface SummaryPdfInput {
  patient: PatientRecord;
  visits: VisitRecord[];
  documents: DocumentRecord[];
  generatedBy: string;
}

export async function generatePatientSummaryPdf(input: SummaryPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margin: 48,
        info: {
          Title: `Patient Health Summary — ${input.patient.patientId}`,
          Author: "PulseVault PHRMS",
        },
      });

      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", (err) => reject(err));

      const teal = "#0B5E56";
      const ink = "#0F1D21";
      const muted = "#5C6E74";
      const line = "#DCE3E6";
      const alertRed = "#B91C1C";

      // Header bar
      doc.rect(0, 0, doc.page.width, 8).fill(teal);
      doc.fillColor(teal).fontSize(10).font("Helvetica-Bold").text("PULSEVAULT PHRMS", 48, 32);
      doc
        .fillColor(muted)
        .fontSize(9)
        .font("Helvetica")
        .text("Clinical Patient Health Summary · DPDP Act 2023 Compliant", 48, 46);

      doc
        .fillColor(ink)
        .fontSize(20)
        .font("Helvetica-Bold")
        .text(input.patient.fullName, 48, 72);

      doc
        .fillColor(teal)
        .fontSize(10)
        .font("Courier-Bold")
        .text(`PHR ID: ${input.patient.patientId}`, 48, 98);

      const generatedAt = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
      doc
        .fillColor(muted)
        .fontSize(8.5)
        .font("Helvetica")
        .text(`Generated: ${generatedAt}  |  Issued by: ${input.generatedBy}`, 300, 99, {
          align: "right",
          width: 247,
        });

      doc.moveTo(48, 120).lineTo(547, 120).strokeColor(line).lineWidth(1).stroke();

      // Demographics grid
      let y = 136;
      const safeDecrypt = (val: PatientRecord["mobileEncrypted"] | undefined) => {
        if (!val) return "—";
        try {
          return decryptField(val);
        } catch {
          return "[Protected]";
        }
      };

      const infoRows: [string, string, string, string][] = [
        ["Date of Birth", input.patient.dob, "Blood Group", input.patient.bloodGroup],
        ["Gender", input.patient.gender, "Record Status", input.patient.status],
        ["Mobile", safeDecrypt(input.patient.mobileEncrypted), "Emergency Contact", input.patient.emergencyContact],
        [
          "Address",
          safeDecrypt(input.patient.addressEncrypted),
          "DPDP Consent",
          input.patient.dpdpConsentAccepted ? "Verified" : "Pending",
        ],
      ];

      for (const [k1, v1, k2, v2] of infoRows) {
        doc.fillColor(muted).fontSize(8).font("Helvetica-Bold").text(k1.toUpperCase(), 48, y);
        doc.fillColor(ink).fontSize(9.5).font("Helvetica").text(v1, 48, y + 11, { width: 225 });
        doc.fillColor(muted).fontSize(8).font("Helvetica-Bold").text(k2.toUpperCase(), 300, y);
        doc.fillColor(ink).fontSize(9.5).font("Helvetica").text(v2, 300, y + 11, { width: 240 });
        y += 34;
      }

      // Allergy Safety Alert Box
      y += 6;
      doc.fillColor(alertRed).fontSize(10).font("Helvetica-Bold").text("RECORDED ALLERGIES & SAFETY ALERTS", 48, y);
      y += 16;
      if (input.patient.allergies.length === 0) {
        doc.rect(48, y, 499, 28).fillAndStroke("#F0FDF4", "#BBF7D0");
        doc
          .fillColor("#166534")
          .fontSize(9.5)
          .font("Helvetica")
          .text("No known drug or substance allergies recorded.", 58, y + 9);
        y += 40;
      } else {
        for (const al of input.patient.allergies) {
          doc.rect(48, y, 499, 28).fillAndStroke("#FEF2F2", "#FECACA");
          doc
            .fillColor(alertRed)
            .fontSize(9.5)
            .font("Helvetica-Bold")
            .text(`${al.substance} (${al.severity.replace("_", " ")})`, 58, y + 9, { width: 220 });
          doc
            .fillColor(ink)
            .fontSize(9)
            .font("Helvetica")
            .text(`Reaction: ${al.reaction}`, 290, y + 9, { width: 248 });
          y += 34;
        }
      }

      // Recent Visits & Prescriptions
      y += 12;
      doc.fillColor(teal).fontSize(11).font("Helvetica-Bold").text("CLINICAL VISITS & PRESCRIPTIONS", 48, y);
      y += 18;

      if (input.visits.length === 0) {
        doc.fillColor(muted).fontSize(9.5).font("Helvetica").text("No finalized clinical visits recorded.", 48, y);
        y += 20;
      } else {
        for (const v of input.visits.slice(0, 6)) {
          if (y > 690) {
            doc.addPage();
            y = 48;
          }
          doc
            .fillColor(ink)
            .fontSize(10)
            .font("Helvetica-Bold")
            .text(v.diagnosis, 48, y, { width: 340 });
          doc
            .fillColor(muted)
            .fontSize(8.5)
            .font("Courier")
            .text(v.finalizedAt.slice(0, 10), 420, y, { align: "right", width: 127 });
          y += 14;
          doc
            .fillColor(muted)
            .fontSize(8.5)
            .font("Helvetica")
            .text(
              `Clinician: ${v.doctorName} · Vitals: BP ${v.vitals.bpSystolic}/${v.vitals.bpDiastolic} mmHg · HR ${v.vitals.pulseBpm} bpm · Temp ${v.vitals.temperatureC}°C · SpO2 ${v.vitals.spo2Percent}%`,
              48,
              y,
              { width: 499 }
            );
          y += 13;
          doc.fillColor(ink).fontSize(9).font("Helvetica").text(`Symptoms: ${v.symptoms}`, 48, y, { width: 499 });
          y += 14;

          if (v.prescriptions.length > 0) {
            for (const rx of v.prescriptions) {
              doc
                .fillColor(teal)
                .fontSize(8.8)
                .font("Helvetica-Bold")
                .text(`Rx  ${rx.drugName}`, 60, y, { width: 180 });
              doc
                .fillColor(ink)
                .fontSize(8.8)
                .font("Helvetica")
                .text(`${rx.dosage} · ${rx.frequency} · ${rx.duration}`, 240, y, { width: 300 });
              y += 13;
            }
          }
          if (v.allergyOverrideReason) {
            doc
              .fillColor(alertRed)
              .fontSize(8)
              .font("Helvetica-Oblique")
              .text(`Documented Allergy Override: ${v.allergyOverrideReason}`, 60, y, { width: 480 });
            y += 13;
          }
          doc.moveTo(48, y + 3).lineTo(547, y + 3).strokeColor(line).lineWidth(0.6).stroke();
          y += 12;
        }
      }

      // Encrypted Lab Vault Index
      if (y > 680) {
        doc.addPage();
        y = 48;
      }
      y += 8;
      doc.fillColor(teal).fontSize(11).font("Helvetica-Bold").text("ENCRYPTED LAB REPORT VAULT INDEX", 48, y);
      y += 16;
      if (input.documents.length === 0) {
        doc.fillColor(muted).fontSize(9.5).font("Helvetica").text("No lab reports currently stored.", 48, y);
      } else {
        for (const d of input.documents.slice(0, 10)) {
          doc
            .fillColor(ink)
            .fontSize(9)
            .font("Helvetica-Bold")
            .text(d.title, 48, y, { width: 280 });
          doc
            .fillColor(muted)
            .fontSize(8.5)
            .font("Courier")
            .text(`${d.category} · ${d.uploadedAt.slice(0, 10)} · AES-256-GCM`, 320, y, {
              align: "right",
              width: 227,
            });
          y += 16;
        }
      }

      // Footer
      doc
        .fillColor(muted)
        .fontSize(7.5)
        .font("Helvetica")
        .text(
          "Confidential clinical summary generated by PulseVault PHRMS (SDD-PHRMS-001). Access and export events are permanently recorded in the SHA-256 hash-chained audit trail.",
          48,
          doc.page.height - 46,
          { align: "center", width: 499 }
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
