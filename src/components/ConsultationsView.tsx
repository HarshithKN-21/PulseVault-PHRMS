import { useEffect, useState, type FormEvent } from "react";
import {
  Plus,
  Trash2,
  AlertTriangle,
  Save,
  ShieldCheck,
  CheckCircle2,
  Printer,
  FileText,
  X,
} from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import type { AllergyConflict, PatientView, PrescriptionInput, UserProfile } from "../lib/types";

interface ConsultationsViewProps {
  user: UserProfile;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

const INPUT_CLASS =
  "w-full px-3.5 py-2.5 text-sm bg-[#F8FAFB] dark:bg-[#091215] text-[#0F1D21] dark:text-[#ECF3F4] placeholder:text-[#64767C] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#14B8A6] transition-colors";

const RX_INPUT_CLASS =
  "w-full px-3 py-2 text-sm bg-[#F8FAFB] dark:bg-[#091215] text-[#0F1D21] dark:text-[#ECF3F4] placeholder:text-[#64767C] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#14B8A6] transition-colors";

export default function ConsultationsView({ user, onNotify }: ConsultationsViewProps) {
  const [patients, setPatients] = useState<PatientView[]>([]);
  const [patientId, setPatientId] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [clinicalNotes, setClinicalNotes] = useState("");
  const [vitals, setVitals] = useState({
    bpSystolic: 120,
    bpDiastolic: 78,
    temperatureC: 36.8,
    pulseBpm: 74,
    spo2Percent: 98,
    weightKg: 66,
  });
  const [prescriptions, setPrescriptions] = useState<PrescriptionInput[]>([
    { drugName: "", dosage: "500 mg", frequency: "BD", duration: "5 days" },
  ]);

  const [liveConflicts, setLiveConflicts] = useState<AllergyConflict[]>([]);
  const [modalConflicts, setModalConflicts] = useState<AllergyConflict[] | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [showRxPreview, setShowRxPreview] = useState(true);

  const canWrite = user.role === "DOCTOR";

  useEffect(() => {
    apiRequest<{ items: PatientView[] }>("/api/patients")
      .then((res) => {
        setPatients(res.items);
        if (res.items[0]) setPatientId(res.items[0].patientId);
      })
      .catch(() => {});
  }, []);

  const selectedPatient = patients.find((p) => p.patientId === patientId) || null;
  const activeRx = prescriptions.filter((r) => r.drugName.trim().length > 0);
  const issuedDate = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  // Live allergy cross-check preview as doctor enters prescriptions
  useEffect(() => {
    if (!patientId || user.role === "RECEPTIONIST" || user.role === "PATIENT") return;
    const drugNames = prescriptions.map((r) => r.drugName.trim()).filter(Boolean);
    if (drugNames.length === 0) {
      setLiveConflicts([]);
      return;
    }
    const timer = setTimeout(() => {
      apiRequest<{ conflicts: AllergyConflict[] }>("/api/visits/check-allergies", {
        method: "POST",
        body: JSON.stringify({ patientId, drugNames }),
      })
        .then((res) => setLiveConflicts(res.conflicts))
        .catch(() => setLiveConflicts([]));
    }, 260);
    return () => clearTimeout(timer);
  }, [patientId, prescriptions, user.role]);

  const addRxRow = () => {
    setPrescriptions((prev) => [
      ...prev,
      { drugName: "", dosage: "500 mg", frequency: "OD", duration: "5 days" },
    ]);
  };

  const updateRx = (idx: number, patch: Partial<PrescriptionInput>) => {
    setPrescriptions((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const removeRx = (idx: number) => {
    setPrescriptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const saveDraft = async () => {
    if (!patientId || !canWrite) return;
    try {
      await apiRequest("/api/visits/draft", {
        method: "POST",
        body: JSON.stringify({
          patientId,
          symptoms,
          vitals,
          diagnosis,
          clinicalNotes,
          prescriptions: prescriptions.filter((r) => r.drugName.trim()),
        }),
      });
      onNotify("Visit draft saved securely (30-minute recovery TTL).");
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Could not save draft", "error");
    }
  };

  const loadDraft = async () => {
    if (!patientId || !canWrite) return;
    try {
      const res = await apiRequest<{
        draft: {
          symptoms: string;
          diagnosis: string;
          clinicalNotes: string;
          vitals: typeof vitals;
          prescriptions: PrescriptionInput[];
        } | null;
      }>(`/api/visits/draft/${patientId}`);
      if (!res.draft) {
        onNotify("No active 30-minute draft found for this patient.");
        return;
      }
      setSymptoms(res.draft.symptoms);
      setDiagnosis(res.draft.diagnosis);
      setClinicalNotes(res.draft.clinicalNotes);
      setVitals(res.draft.vitals);
      setPrescriptions(res.draft.prescriptions.length ? res.draft.prescriptions : prescriptions);
      onNotify("Recovered saved consultation draft.");
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Failed to load draft", "error");
    }
  };

  const finalizeVisit = async (withOverride?: boolean) => {
    setSaving(true);
    try {
      const cleanRx = prescriptions.filter((r) => r.drugName.trim());
      await apiRequest("/api/visits", {
        method: "POST",
        body: JSON.stringify({
          patientId,
          symptoms,
          vitals,
          diagnosis,
          clinicalNotes,
          prescriptions: cleanRx,
          override: withOverride
            ? {
                acknowledgedWarningIds: modalConflicts?.map((c) => c.warningId) || [],
                clinicalReason: overrideReason,
              }
            : undefined,
        }),
      });
      onNotify(
        withOverride
          ? "Visit finalized with documented allergy override & audit alert."
          : "Clinical visit finalized and added to patient timeline."
      );
      setModalConflicts(null);
      setOverrideReason("");
      setSymptoms("");
      setDiagnosis("");
      setClinicalNotes("");
      setPrescriptions([{ drugName: "", dosage: "500 mg", frequency: "BD", duration: "5 days" }]);
    } catch (err) {
      if (err instanceof ApiError && err.code === "ALLERGY_CONFLICT_BLOCKED") {
        setModalConflicts((err.data.conflicts as AllergyConflict[]) || []);
      } else {
        onNotify(err instanceof ApiError ? err.message : "Could not finalize visit", "error");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void finalizeVisit(false);
  };

  const handlePrintRx = () => {
    setShowRxPreview(true);
    setTimeout(() => window.print(), 60);
  };

  return (
    <div className="space-y-6 animate-panel">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F1D21] dark:text-[#ECF3F4]">
            Clinical Visits & Allergy Safety Gate
          </h1>
          <p className="text-sm text-[#43555B] dark:text-[#94A8AE] mt-1">
            Structured vitals, live printable Rx sheet, 30-minute draft recovery, and mandatory drug-allergy cross-checking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRxPreview((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[#43555B] dark:text-[#C7D6DA] bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] hover:bg-[#EEF2F3] dark:hover:bg-[#132226] rounded-lg cursor-pointer transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            {showRxPreview ? "Hide Rx Sheet" : "Show Rx Sheet"}
          </button>
          <button
            type="button"
            onClick={handlePrintRx}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[#0B5E56] dark:text-[#2DD4BF] bg-[#E6F2F0] dark:bg-[#0D2E2B] border border-[#CBE4DF] dark:border-[#164E48] hover:bg-[#D1E8E4] dark:hover:bg-[#123D39] rounded-lg cursor-pointer transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Rx
          </button>
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => void loadDraft()}
                className="px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[#43555B] dark:text-[#C7D6DA] bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] hover:bg-[#EEF2F3] dark:hover:bg-[#132226] rounded-lg cursor-pointer transition-colors"
              >
                Recover Draft
              </button>
              <button
                type="button"
                onClick={() => void saveDraft()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[#0F1D21] dark:text-[#ECF3F4] bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] hover:bg-[#EEF2F3] dark:hover:bg-[#132226] rounded-lg cursor-pointer transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                Save 30m Draft
              </button>
            </>
          )}
        </div>
      </div>

      {!canWrite && (
        <div className="p-4 rounded-xl bg-[#FFFBEB] dark:bg-[#2A200B] border border-[#FDE68A] dark:border-[#78350F] text-sm text-[#92400E] dark:text-[#FCD34D]">
          Only <strong>Doctor</strong> accounts can create or finalize clinical visits and prescriptions. You can still test live drug-allergy cross-checks and preview printable Rx sheets below.
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Structured Consultation Form */}
        <div className="lg:col-span-7 bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-6 space-y-5">
          <div>
            <label className="block text-xs font-semibold text-[#43555B] dark:text-[#94A8AE] mb-1.5">
              Select Patient
            </label>
            <select
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className={INPUT_CLASS}
            >
              {patients.map((p) => (
                <option key={p.patientId} value={p.patientId}>
                  {p.fullName} ({p.patientId}) — {p.allergies.length} allergy(ies)
                </option>
              ))}
            </select>
          </div>

          {/* Vitals */}
          <div>
            <p className="text-xs font-semibold text-[#43555B] dark:text-[#94A8AE] mb-2">
              Vitals Snapshot
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] text-[#64767C] dark:text-[#7E949A] mb-1">
                  BP Sys
                </label>
                <input
                  type="number"
                  value={vitals.bpSystolic}
                  onChange={(e) => setVitals({ ...vitals, bpSystolic: Number(e.target.value) })}
                  className={`${RX_INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#64767C] dark:text-[#7E949A] mb-1">
                  BP Dia
                </label>
                <input
                  type="number"
                  value={vitals.bpDiastolic}
                  onChange={(e) => setVitals({ ...vitals, bpDiastolic: Number(e.target.value) })}
                  className={`${RX_INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#64767C] dark:text-[#7E949A] mb-1">
                  Pulse bpm
                </label>
                <input
                  type="number"
                  value={vitals.pulseBpm}
                  onChange={(e) => setVitals({ ...vitals, pulseBpm: Number(e.target.value) })}
                  className={`${RX_INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#64767C] dark:text-[#7E949A] mb-1">
                  Temp °C
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={vitals.temperatureC}
                  onChange={(e) => setVitals({ ...vitals, temperatureC: Number(e.target.value) })}
                  className={`${RX_INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#64767C] dark:text-[#7E949A] mb-1">
                  SpO2 %
                </label>
                <input
                  type="number"
                  value={vitals.spo2Percent}
                  onChange={(e) => setVitals({ ...vitals, spo2Percent: Number(e.target.value) })}
                  className={`${RX_INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#43555B] dark:text-[#94A8AE] mb-1">
                Chief Symptoms
              </label>
              <textarea
                rows={3}
                required
                value={symptoms}
                onChange={(e) => setSymptoms(e.target.value)}
                placeholder="Describe presenting symptoms & duration..."
                className={RX_INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#43555B] dark:text-[#94A8AE] mb-1">
                Clinical Diagnosis
              </label>
              <textarea
                rows={3}
                required
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                placeholder="Primary clinical impression..."
                className={RX_INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#43555B] dark:text-[#94A8AE] mb-1">
              Clinical Notes
            </label>
            <textarea
              rows={2}
              value={clinicalNotes}
              onChange={(e) => setClinicalNotes(e.target.value)}
              placeholder="Follow-up plan, lifestyle guidance, or diagnostic orders..."
              className={RX_INPUT_CLASS}
            />
          </div>

          {/* Prescriptions */}
          <div className="pt-4 border-t border-[#E9EEF0] dark:border-[#1A2B2F]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <p className="text-sm font-bold text-[#0F1D21] dark:text-[#ECF3F4]">
                  Prescriptions
                </p>
                <p className="text-xs text-[#64767C] dark:text-[#7E949A]">
                  Try typing{" "}
                  <span className="font-mono text-[#0B5E56] dark:text-[#2DD4BF]">Amoxicillin</span>{" "}
                  for Ananya Deshmukh (Penicillin allergy) to trigger the live safety gate.
                </p>
              </div>
              <button
                type="button"
                onClick={addRxRow}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 text-[#0B5E56] dark:text-[#2DD4BF] bg-[#E6F2F0] dark:bg-[#0D2E2B] hover:bg-[#D1E8E4] dark:hover:bg-[#123D39] rounded-md cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Add Drug
              </button>
            </div>
            <div className="space-y-2.5">
              {prescriptions.map((rx, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    placeholder="Drug name (e.g. Amoxicillin)"
                    value={rx.drugName}
                    onChange={(e) => updateRx(idx, { drugName: e.target.value })}
                    className={`col-span-5 ${RX_INPUT_CLASS}`}
                  />
                  <input
                    placeholder="Dose"
                    value={rx.dosage}
                    onChange={(e) => updateRx(idx, { dosage: e.target.value })}
                    className={`col-span-2 ${RX_INPUT_CLASS}`}
                  />
                  <input
                    placeholder="Freq"
                    value={rx.frequency}
                    onChange={(e) => updateRx(idx, { frequency: e.target.value })}
                    className={`col-span-2 ${RX_INPUT_CLASS}`}
                  />
                  <input
                    placeholder="Duration"
                    value={rx.duration}
                    onChange={(e) => updateRx(idx, { duration: e.target.value })}
                    className={`col-span-2 ${RX_INPUT_CLASS}`}
                  />
                  <button
                    type="button"
                    onClick={() => removeRx(idx)}
                    disabled={prescriptions.length === 1}
                    className="col-span-1 flex justify-center text-[#64767C] dark:text-[#7E949A] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] disabled:opacity-30 cursor-pointer transition-colors"
                    aria-label="Remove prescription row"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {canWrite && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0 text-white dark:text-[#051412] bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] disabled:opacity-50 rounded-lg cursor-pointer transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                {saving ? "Running Safety Gate..." : "Run Safety Check & Finalize Visit"}
              </button>
            </div>
          )}
        </div>

        {/* Right Side: Live Allergy Safety Panel & Printable Rx Preview */}
        <div className="lg:col-span-5 space-y-4">
          {/* Allergy Profile */}
          <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-5">
            <h2 className="font-display text-sm font-bold text-[#0F1D21] dark:text-[#ECF3F4]">
              Patient Allergy Profile
            </h2>
            {selectedPatient ? (
              <div className="mt-3 space-y-2.5">
                <p className="text-xs text-[#64767C] dark:text-[#94A8AE]">
                  {selectedPatient.fullName} · Blood Group{" "}
                  <span className="font-mono font-semibold text-[#0F1D21] dark:text-[#ECF3F4]">
                    {selectedPatient.bloodGroup}
                  </span>
                </p>
                {selectedPatient.allergies.length === 0 ? (
                  <div className="p-3 rounded-lg bg-[#F0FDF4] dark:bg-[#0A251B] border border-[#BBF7D0] dark:border-[#14532D] text-xs text-[#15803D] dark:text-[#86EFAC] flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    No known allergies recorded.
                  </div>
                ) : (
                  selectedPatient.allergies.map((a) => (
                    <div
                      key={a.id}
                      className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2A1012] border border-[#FECACA] dark:border-[#7F1D1D]"
                    >
                      <p className="text-xs font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                        {a.substance} · {a.severity.replace("_", " ")}
                      </p>
                      <p className="text-[11px] text-[#43555B] dark:text-[#E5B8B8] mt-0.5">
                        {a.reaction}
                      </p>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <p className="text-xs text-[#64767C] dark:text-[#7E949A] mt-2">Select a patient.</p>
            )}
          </div>

          {/* Live Drug-Allergy Cross-Check */}
          <div
            className={`border rounded-2xl p-5 transition-colors ${
              liveConflicts.length > 0
                ? "bg-[#FEF2F2] dark:bg-[#2A1012] border-[#FECACA] dark:border-[#7F1D1D]"
                : "bg-white dark:bg-[#0C1619] border-[#DDE3E6] dark:border-[#1A2B2F]"
            }`}
          >
            <div className="flex items-center gap-2">
              {liveConflicts.length > 0 ? (
                <AlertTriangle className="w-4 h-4 text-[#B91C1C] dark:text-[#FCA5A5]" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#0B5E56] dark:text-[#14B8A6]" />
              )}
              <h2
                className={`font-display text-sm font-bold ${
                  liveConflicts.length > 0
                    ? "text-[#B91C1C] dark:text-[#FCA5A5]"
                    : "text-[#0F1D21] dark:text-[#ECF3F4]"
                }`}
              >
                Live Drug-Allergy Cross-Check
              </h2>
            </div>

            {liveConflicts.length === 0 ? (
              <p className="text-xs text-[#64767C] dark:text-[#94A8AE] mt-2">
                No pharmacological class conflicts detected for entered prescriptions.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {liveConflicts.map((c) => (
                  <div
                    key={c.warningId}
                    className="text-xs bg-white dark:bg-[#091215] border border-[#FECACA] dark:border-[#7F1D1D] p-3 rounded-lg"
                  >
                    <p className="font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                      {c.drugName} ↔ {c.matchedAllergen}
                    </p>
                    <p className="text-[#43555B] dark:text-[#C7D6DA] mt-1">
                      Class: {c.matchedClass} · {c.severity.replace("_", " ")}
                    </p>
                    <p className="text-[#43555B] dark:text-[#94A8AE] mt-1">{c.guidance}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live Formatted Printable Prescription Preview */}
          {showRxPreview && (
            <div
              id="printable-prescription"
              className="bg-white dark:bg-[#091215] print:bg-white border border-[#DDE3E6] dark:border-[#1A2B2F] print:border-[#DDE3E6] rounded-2xl p-6 space-y-4 text-[#0F1D21] dark:text-[#ECF3F4] print:text-[#0F1D21]"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[#DDE3E6] dark:border-[#1A2B2F] print:border-[#DDE3E6] pb-3.5">
                <div>
                  <p className="font-display text-base font-bold tracking-tight text-[#0B5E56] dark:text-[#2DD4BF] print:text-[#0B5E56]">
                    PulseVault PHRMS
                  </p>
                  <p className="text-[11px] text-[#64767C] dark:text-[#7E949A] print:text-[#64767C]">
                    Outpatient Prescription Sheet · Verified Record
                  </p>
                </div>
                <div className="text-right text-[11px] text-[#43555B] dark:text-[#94A8AE] print:text-[#43555B] font-mono tabular-nums">
                  <p>{issuedDate}</p>
                  <p>{selectedPatient?.patientId || "PHR-PENDING"}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[#64767C] dark:text-[#7E949A]">
                    Patient
                  </p>
                  <p className="font-semibold mt-0.5">
                    {selectedPatient?.fullName || "No patient selected"}
                  </p>
                  <p className="text-[11px] text-[#43555B] dark:text-[#94A8AE]">
                    {selectedPatient
                      ? `${selectedPatient.gender} · Blood Group ${selectedPatient.bloodGroup}`
                      : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[#64767C] dark:text-[#7E949A]">
                    Known Allergies
                  </p>
                  <p
                    className={`font-semibold mt-0.5 ${
                      selectedPatient && selectedPatient.allergies.length > 0
                        ? "text-[#B91C1C] dark:text-[#FCA5A5] print:text-[#B91C1C]"
                        : "text-[#15803D] dark:text-[#86EFAC] print:text-[#15803D]"
                    }`}
                  >
                    {selectedPatient && selectedPatient.allergies.length > 0
                      ? selectedPatient.allergies.map((a) => a.substance).join(", ")
                      : "None documented"}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums py-2 px-3 rounded-lg bg-[#F4F7F8] dark:bg-[#0C1619] print:bg-[#F4F7F8] border border-[#E9EEF0] dark:border-[#1A2B2F] print:border-[#E9EEF0]">
                <span>
                  BP {vitals.bpSystolic}/{vitals.bpDiastolic}
                </span>
                <span>HR {vitals.pulseBpm} bpm</span>
                <span>Temp {vitals.temperatureC}°C</span>
                <span>SpO2 {vitals.spo2Percent}%</span>
              </div>

              {diagnosis.trim() && (
                <div className="text-xs">
                  <p className="text-[10px] uppercase tracking-wider text-[#64767C] dark:text-[#7E949A]">
                    Diagnosis
                  </p>
                  <p className="font-medium mt-0.5">{diagnosis}</p>
                </div>
              )}

              <div>
                <p className="font-display text-sm font-bold mb-2">℞ Medications</p>
                {activeRx.length === 0 ? (
                  <p className="text-xs text-[#64767C] dark:text-[#7E949A] italic py-3 border-y border-dashed border-[#DDE3E6] dark:border-[#1A2B2F]">
                    Entered prescriptions appear here live for printing.
                  </p>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#DDE3E6] dark:border-[#1A2B2F] text-[10px] uppercase tracking-wider text-[#64767C] dark:text-[#7E949A]">
                        <th className="py-1.5 pr-2">Medication</th>
                        <th className="py-1.5 px-2">Dose</th>
                        <th className="py-1.5 px-2">Freq</th>
                        <th className="py-1.5 pl-2 text-right">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E9EEF0] dark:divide-[#162529]">
                      {activeRx.map((r, i) => (
                        <tr key={i}>
                          <td className="py-2 pr-2 font-semibold">{r.drugName}</td>
                          <td className="py-2 px-2 font-mono tabular-nums">{r.dosage}</td>
                          <td className="py-2 px-2 font-mono">{r.frequency}</td>
                          <td className="py-2 pl-2 text-right font-mono tabular-nums">
                            {r.duration}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {clinicalNotes.trim() && (
                <div className="text-xs">
                  <p className="text-[10px] uppercase tracking-wider text-[#64767C] dark:text-[#7E949A]">
                    Advice / Notes
                  </p>
                  <p className="text-[#43555B] dark:text-[#C7D6DA] print:text-[#43555B] mt-0.5">
                    {clinicalNotes}
                  </p>
                </div>
              )}

              <div className="pt-4 border-t border-[#E9EEF0] dark:border-[#1A2B2F] flex items-end justify-between gap-4">
                <div className="text-[11px] text-[#64767C] dark:text-[#7E949A]">
                  <p className="font-semibold text-[#0F1D21] dark:text-[#ECF3F4] print:text-[#0F1D21]">
                    {user.fullName}
                  </p>
                  <p>
                    {user.title} · {user.department}
                  </p>
                </div>
                <div className="text-right">
                  <div className="w-28 border-b border-[#64767C]/60 mb-1" />
                  <p className="text-[10px] text-[#64767C] dark:text-[#7E949A]">
                    Authorized Signature
                  </p>
                </div>
              </div>

              <div className="flex justify-end print:hidden pt-1">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-white dark:text-[#051412] bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] rounded-lg cursor-pointer transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print This Prescription
                </button>
              </div>
            </div>
          )}
        </div>
      </form>

      {/* Non-Skippable HTTP 422 Allergy Safety Gate Modal */}
      {modalConflicts && modalConflicts.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#04090A]/75 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-white dark:bg-[#0C1619] border-2 border-[#B91C1C] dark:border-[#EF4444] rounded-2xl p-6 space-y-4 animate-panel">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 text-[#B91C1C] dark:text-[#FCA5A5]">
                <AlertTriangle className="w-6 h-6 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-lg font-bold">
                    Allergy Conflict Blocked Save (HTTP 422)
                  </h2>
                  <p className="text-xs text-[#43555B] dark:text-[#C7D6DA] mt-1">
                    Allergy alerts cannot be silently dismissed. Remove the offending medication or document a clinical override justification below.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalConflicts(null)}
                className="text-[#64767C] hover:text-[#0F1D21] dark:hover:text-white cursor-pointer"
                aria-label="Close allergy warning dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-48 overflow-y-auto">
              {modalConflicts.map((c) => (
                <div
                  key={c.warningId}
                  className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2A1012] border border-[#FECACA] dark:border-[#7F1D1D] text-xs"
                >
                  <p className="font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                    {c.drugName} conflicts with {c.matchedAllergen} ({c.severity.replace("_", " ")})
                  </p>
                  <p className="text-[#43555B] dark:text-[#E5B8B8] mt-1">{c.guidance}</p>
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#43555B] dark:text-[#C7D6DA] mb-1">
                Explicit Clinical Override Justification (min 10 chars)
              </label>
              <textarea
                rows={3}
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Document risk-benefit rationale, prior tolerance, or emergency indication..."
                className="w-full px-3 py-2 text-sm bg-[#F8FAFB] dark:bg-[#091215] text-[#0F1D21] dark:text-[#ECF3F4] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#B91C1C] dark:focus:border-[#EF4444]"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setModalConflicts(null)}
                className="px-4 py-2 text-sm font-semibold whitespace-nowrap shrink-0 text-[#0F1D21] dark:text-[#ECF3F4] bg-[#EEF2F3] dark:bg-[#132226] hover:bg-[#DDE3E6] dark:hover:bg-[#1A2E33] rounded-lg cursor-pointer transition-colors"
              >
                Return & Modify Rx
              </button>
              <button
                type="button"
                disabled={saving || overrideReason.trim().length < 10}
                onClick={() => void finalizeVisit(true)}
                className="px-4 py-2 text-sm font-semibold whitespace-nowrap shrink-0 text-white bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-50 rounded-lg cursor-pointer transition-colors"
              >
                Document Override & Finalize
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
