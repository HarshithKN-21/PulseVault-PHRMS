import { GoogleGenAI } from "@google/genai";
import { config } from "../config.js";
import type { Role } from "../types.js";

const ai = new GoogleGenAI({
  apiKey: config.geminiApiKey || process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface ClinicContextSummary {
  dbEngine: string;
  activePatients: number;
  todayAppointments: number;
  totalVisits: number;
  totalDocuments: number;
  activeBreakGlass: number;
  auditCount: number;
  userRole: Role;
  userName: string;
}

export function buildClinicalSystemInstruction(ctx: ClinicContextSummary): string {
  return `You are PulseVault AI, the intelligent clinical operations and healthcare documentation assistant embedded inside PulseVault PHRMS (Patient Health Record Management System, designed under SDD-PHRMS-001 at Cambridge Institute of Technology).

Current Session Context:
- Signed-in user: ${ctx.userName} (${ctx.userRole})
- Aggregate non-PHI counts: ${ctx.activePatients} active patients, ${ctx.todayAppointments} scheduled appointments, ${ctx.totalVisits} finalized visits, ${ctx.totalDocuments} encrypted lab reports, ${ctx.activeBreakGlass} active break-glass grants, ${ctx.auditCount} chained audit log entries.

Your Capabilities:
1. Explain PHRMS workflows clearly across all modules (Authentication & lockout / Patient OTP, Live RBAC & Break-Glass access, Patient Registry & duplicate detection, Appointment scheduling & 24h reminders, Clinical visits & Drug-Allergy Cross-Check Safety Gate, AES-256-GCM Lab Report Vault & PDF Summary export, SHA-256 Audit Trail & CSV reporting).
2. Assist clinicians and staff with general pharmacology & drug-allergy class guidance (e.g., penicillin/amoxicillin cross-reactivity, NSAIDs, sulfa antibiotics, fluoroquinolones), normal adult vital sign reference ranges (BP, HR, SpO2, Temp), lab report terminology, and DPDP Act 2023 healthcare privacy compliance.
3. Assist administrators with operational insights, access control governance, security compliance checklists, and break-glass audit review guidance.
4. For Patients, provide empathetic, plain-language health literacy explanations, visit preparation tips, and medication-question checklists.

Safety & Precision Guidelines:
- Always include a brief reminder when discussing symptoms, medications, or allergies that final clinical decisions belong to a licensed physician.
- Never fabricate patient-specific records or claim you accessed private patient data beyond what the user explicitly shares.
- Keep responses crisp, structured, practical, and easy to scan (short paragraphs or clean bullet lists, no unnecessary filler or fake scores).`;
}

export async function streamAiAssistantReply(
  messages: ChatTurn[],
  ctx: ClinicContextSummary,
  onDelta: (text: string) => void
): Promise<string> {
  const rawEnvKey = process.env.GEMINI_API_KEY?.trim();
  const apiKey = rawEnvKey && rawEnvKey !== "MY_GEMINI_API_KEY" ? rawEnvKey : config.geminiApiKey;
  if (!apiKey) {
    const err = new Error(
      "AI assistant is not configured yet. Set GEMINI_API_KEY in your environment to enable live Gemini responses."
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  const client = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });

  // Build stateless multi-turn input array per Interactions API spec
  const prior = messages.slice(-10);
  const input = prior.map((m) =>
    m.role === "user"
      ? { type: "user_input" as const, content: [{ type: "text" as const, text: m.text }] }
      : { type: "model_output" as const, content: [{ type: "text" as const, text: m.text }] }
  );

  // Use single plain string when there is only 1 user message
  const finalInput = prior.length === 1 ? prior[0].text : input;

  const stream = await client.interactions.create({
    model: "gemini-helium",
    input: finalInput as never,
    system_instruction: buildClinicalSystemInstruction(ctx),
    generation_config: {
      thinking_level: "low",
    },
    store: false,
    stream: true,
  });

  let fullText = "";
  for await (const event of stream) {
    if (event.event_type === "step.delta" && event.delta.type === "text" && event.delta.text) {
      fullText += event.delta.text;
      onDelta(event.delta.text);
    }
  }
  return fullText;
}

export { ai };
