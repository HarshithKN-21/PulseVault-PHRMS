import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Search,
  UserPlus,
  Download,
  AlertTriangle,
  ShieldAlert,
  Archive,
  X,
  Plus,
  CheckCircle2,
  FileText,
  Pill,
  Stethoscope,
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { apiRequest, ApiError, downloadProtectedFile } from "../lib/api";
import type {
  DoctorSummary,
  DuplicateCandidate,
  PatientView,
  TimelineEntry,
  UserProfile,
} from "../lib/types";

interface PatientsViewProps {
  user: UserProfile;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

export default function PatientsView({ user, onNotify }: PatientsViewProps) {
  const [patients, setPatients] = useState<PatientView[]>([]);
  const [doctors, setDoctors] = useState<DoctorSummary[]>([]);
  const [query, setQuery] = useState("");
  const [queryMs, setQueryMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [includeArchived, setIncludeArchived] = useState(false);

  const [selected, setSelected] = useState<PatientView | null>(null);
  const [accessMode, setAccessMode] = useState<"STANDARD" | "BREAK_GLASS">("STANDARD");
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [allVisitsForChart, setAllVisitsForChart] = useState<
    Array<{ date: string; sys: number; dia: number; pulse: number; spo2: number }>
  >([]);
  const [timelineFilter, setTimelineFilter] = useState<"ALL" | "VISIT" | "PRESCRIPTION" | "LAB">("ALL");
  const [detailError, setDetailError] = useState<string | null>(null);
  const [blockedPatientId, setBlockedPatientId] = useState<string | null>(null);

  const [showRegister, setShowRegister] = useState(false);
  const [form, setForm] = useState({
    fullName: "",
    dob: "1994-05-12",
    gender: "Female" as PatientView["gender"],
    bloodGroup: "O+" as PatientView["bloodGroup"],
    mobile: "",
    address: "",
    emergencyContact: "",
    emergencyPhone: "",
    assignedDoctorId: "usr-doc-meera",
    allergySubstance: "",
    allergySeverity: "MODERATE" as "MILD" | "MODERATE" | "SEVERE" | "LIFE_THREATENING",
    allergyReaction: "",
    dpdpConsentAccepted: false,
  });
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[] | null>(null);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [showBreakGlass, setShowBreakGlass] = useState(false);
  const [bgReason, setBgReason] = useState("");

  const [showAddAllergy, setShowAddAllergy] = useState(false);
  const [algSub, setAlgSub] = useState("");
  const [algSev, setAlgSev] = useState<"MILD" | "MODERATE" | "SEVERE" | "LIFE_THREATENING">("MODERATE");
  const [algRxn, setAlgRxn] = useState("");

  const loadPatients = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set("q", query.trim());
      if (includeArchived) qs.set("includeArchived", "true");
      const res = await apiRequest<{ items: PatientView[]; queryDurationMs: number }>(
        `/api/patients?${qs.toString()}`
      );
      setPatients(res.items);
      setQueryMs(res.queryDurationMs);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Failed to load patients", "error");
    } finally {
      setLoading(false);
    }
  }, [query, includeArchived, onNotify]);

  useEffect(() => {
    const t = setTimeout(() => void loadPatients(), 180);
    return () => clearTimeout(t);
  }, [loadPatients]);

  useEffect(() => {
    apiRequest<{ doctors: DoctorSummary[] }>("/api/staff/doctors")
      .then((res) => setDoctors(res.doctors))
      .catch(() => {});
  }, []);

  const openPatient = async (patientId: string, filter: "ALL" | "VISIT" | "PRESCRIPTION" | "LAB" = "ALL") => {
    setDetailError(null);
    setBlockedPatientId(null);
    setShowBreakGlass(false);
    try {
      const res = await apiRequest<{ patient: PatientView; accessMode: "STANDARD" | "BREAK_GLASS" }>(
        `/api/patients/${patientId}`
      );
      setSelected(res.patient);
      setAccessMode(res.accessMode);
      setTimelineFilter(filter);

      if (user.role !== "RECEPTIONIST") {
        const tl = await apiRequest<{ entries: TimelineEntry[] }>(
          `/api/patients/${patientId}/timeline?type=${filter}`
        );
        setTimeline(tl.entries);

        const allVisitRes = await apiRequest<{ entries: TimelineEntry[] }>(
          `/api/patients/${patientId}/timeline?type=VISIT`
        );
        const pts = allVisitRes.entries
          .slice()
          .reverse()
          .map((e) => {
            const v = (e.details as { vitals?: { bpSystolic: number; bpDiastolic: number; pulseBpm: number; spo2Percent: number } }).vitals;
            return {
              date: e.timestamp.slice(5, 10),
              sys: v?.bpSystolic || 120,
              dia: v?.bpDiastolic || 80,
              pulse: v?.pulseBpm || 72,
              spo2: v?.spo2Percent || 98,
            };
          });
        setAllVisitsForChart(pts);
      } else {
        setTimeline([]);
        setAllVisitsForChart([]);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "PATIENT_NOT_ASSIGNED_USE_BREAK_GLASS") {
        setSelected(null);
        setBlockedPatientId(patientId);
        setDetailError(err.message);
      } else {
        onNotify(err instanceof ApiError ? err.message : "Could not open record", "error");
      }
    }
  };

  const changeTimelineFilter = async (next: "ALL" | "VISIT" | "PRESCRIPTION" | "LAB") => {
    setTimelineFilter(next);
    if (!selected || user.role === "RECEPTIONIST") return;
    try {
      const tl = await apiRequest<{ entries: TimelineEntry[] }>(
        `/api/patients/${selected.patientId}/timeline?type=${next}`
      );
      setTimeline(tl.entries);
    } catch {
      // silent
    }
  };

  const submitRegistration = async (confirmNew: boolean) => {
    setRegisterError(null);
    setSubmitting(true);
    try {
      const allergies = form.allergySubstance.trim()
        ? [{
            substance: form.allergySubstance.trim(),
            severity: form.allergySeverity,
            reaction: form.allergyReaction.trim() || "Reported hypersensitivity",
          }]
        : [];
      const res = await apiRequest<{ patient: PatientView }>("/api/patients", {
        method: "POST",
        body: JSON.stringify({
          fullName: form.fullName,
          dob: form.dob,
          gender: form.gender,
          bloodGroup: form.bloodGroup,
          mobile: form.mobile,
          address: form.address,
          emergencyContact: form.emergencyContact,
          emergencyPhone: form.emergencyPhone,
          assignedDoctorId: form.assignedDoctorId,
          dpdpConsentAccepted: form.dpdpConsentAccepted,
          allergies,
          confirmNew,
        }),
      });
      onNotify(`Registered ${res.patient.fullName} (${res.patient.patientId})`);
      setShowRegister(false);
      setDuplicates(null);
      setForm({ ...form, fullName: "", mobile: "", address: "", emergencyContact: "", emergencyPhone: "", allergySubstance: "", allergyReaction: "", dpdpConsentAccepted: false });
      void loadPatients();
    } catch (err) {
      if (err instanceof ApiError && err.code === "PATIENT_DUPLICATE_DETECTED") {
        setDuplicates((err.data.candidates as DuplicateCandidate[]) || []);
      } else {
        setRegisterError(err instanceof ApiError ? err.message : "Registration failed");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitRegistration(false);
  };

  const handleBreakGlass = async (e: FormEvent) => {
    e.preventDefault();
    if (!blockedPatientId) return;
    try {
      await apiRequest("/api/break-glass/request", {
        method: "POST",
        body: JSON.stringify({ patientId: blockedPatientId, reason: bgReason }),
      });
      onNotify(`Emergency Break-Glass granted for ${blockedPatientId} (120 min, audited).`);
      setBgReason("");
      setShowBreakGlass(false);
      await openPatient(blockedPatientId);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Break-Glass denied", "error");
    }
  };

  const handleAddAllergy = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    try {
      const res = await apiRequest<{ patient: PatientView }>(
        `/api/patients/${selected.patientId}/allergies`,
        {
          method: "POST",
          body: JSON.stringify({ substance: algSub, severity: algSev, reaction: algRxn }),
        }
      );
      setSelected(res.patient);
      setAlgSub("");
      setAlgRxn("");
      setShowAddAllergy(false);
      onNotify(`Allergy recorded for ${res.patient.fullName}.`);
      void loadPatients();
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Could not add allergy", "error");
    }
  };

  const handleDownloadPdf = async (patientId: string) => {
    try {
      await downloadProtectedFile(`/api/patients/${patientId}/summary-pdf`, `${patientId}_Summary.pdf`);
      onNotify(`Downloaded printable summary PDF for ${patientId}.`);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "PDF export failed", "error");
    }
  };

  const handleArchive = async (patientId: string) => {
    try {
      await apiRequest(`/api/patients/${patientId}/archive`, {
        method: "POST",
        body: JSON.stringify({ reason: `Archived by ${user.fullName}` }),
      });
      setSelected(null);
      onNotify(`Patient ${patientId} soft-archived (retained per 5-year policy).`);
      void loadPatients();
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Archive failed", "error");
    }
  };

  const canRegister = user.role === "ADMIN" || user.role === "RECEPTIONIST";
  const inputCls = "w-full px-3 py-2 text-sm bg-white dark:bg-[#070E10] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#2DD4BF]";

  return (
    <div className="space-y-6 animate-panel">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F1D21] dark:text-white">
            {user.role === "PATIENT" ? "My Health Record" : "Patient Registry"}
          </h1>
          <p className="text-sm text-[#43555B] dark:text-[#8BA3A9] mt-1">
            AES-256-GCM encrypted demographics, HMAC blind mobile index, and duplicate prevention.
          </p>
        </div>

        {canRegister && (
          <button
            onClick={() => { setDuplicates(null); setRegisterError(null); setShowRegister(true); }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:text-[#051412] dark:hover:bg-[#2DD4BF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Register Patient
          </button>
        )}
      </div>

      {user.role !== "PATIENT" && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[260px]">
            <Search className="w-4 h-4 text-[#64767C] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by PHR ID, full name, or 10-digit mobile..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#2DD4BF]"
            />
          </div>
          {user.role === "ADMIN" && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#43555B] dark:text-[#9BB0B6] bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] px-3.5 py-2.5 rounded-lg cursor-pointer">
              <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} className="accent-[#14B8A6]" />
              Show Archived
            </label>
          )}
          {queryMs !== null && (
            <span className="font-mono text-xs text-[#64767C] dark:text-[#8BA3A9] tabular-nums">
              {patients.length} record(s) · {queryMs} ms
            </span>
          )}
        </div>
      )}

      {detailError && blockedPatientId && (
        <div className="bg-[#FEF2F2] dark:bg-[#2A1012] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-[#B91C1C] dark:text-[#FCA5A5] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-[#B91C1C] dark:text-[#FCA5A5]">Unassigned Patient Record ({blockedPatientId})</p>
              <p className="text-sm text-[#43555B] dark:text-[#E5B8BC] mt-0.5">{detailError}</p>
            </div>
          </div>
          <button
            onClick={() => setShowBreakGlass(true)}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            Request Break-Glass Access
          </button>
        </div>
      )}

      <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E9EEF0] dark:border-[#1A2B2F] text-[11px] font-semibold text-[#64767C] dark:text-[#8BA3A9] bg-[#F4F7F8] dark:bg-[#091215]">
                <th className="py-3 px-5">Patient ID</th>
                <th className="py-3 px-5">Name</th>
                <th className="py-3 px-5">DOB · Gender</th>
                <th className="py-3 px-5">Blood</th>
                <th className="py-3 px-5">Allergies</th>
                <th className="py-3 px-5">Status</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9EEF0] dark:divide-[#162529] text-sm">
              {loading ? (
                <tr><td colSpan={7} className="py-10 text-center text-[#64767C] dark:text-[#8BA3A9]">Loading patient registry...</td></tr>
              ) : patients.length === 0 ? (
                <tr><td colSpan={7} className="py-12 text-center text-[#64767C] dark:text-[#8BA3A9]">No matching patients found.</td></tr>
              ) : (
                patients.map((p) => (
                  <tr key={p.patientId} className="hover:bg-[#F4F7F8]/80 dark:hover:bg-[#111F23] transition-colors">
                    <td className="py-3.5 px-5 font-mono text-xs font-medium text-[#0B5E56] dark:text-[#2DD4BF] tabular-nums whitespace-nowrap">{p.patientId}</td>
                    <td className="py-3.5 px-5">
                      <p className="font-semibold text-[#0F1D21] dark:text-white">{p.fullName}</p>
                      <p className="text-xs text-[#64767C] dark:text-[#7E969C] font-mono tabular-nums">{p.mobile}</p>
                    </td>
                    <td className="py-3.5 px-5 text-[#43555B] dark:text-[#9BB0B6] whitespace-nowrap">
                      <span className="font-mono text-xs tabular-nums">{p.dob}</span>
                      <span className="mx-1.5 opacity-50">·</span>
                      <span className="text-xs">{p.gender}</span>
                    </td>
                    <td className="py-3.5 px-5 font-mono text-xs font-semibold text-[#0F1D21] dark:text-white">{p.bloodGroup}</td>
                    <td className="py-3.5 px-5 text-xs">
                      {user.role === "RECEPTIONIST" ? (
                        <span className="text-[#64767C] dark:text-[#8BA3A9] tabular-nums">{p.allergyCount} recorded</span>
                      ) : p.allergies.length === 0 ? (
                        <span className="text-[#64767C] dark:text-[#8BA3A9]">None known</span>
                      ) : (
                        <span className="text-[#B91C1C] dark:text-[#FCA5A5] font-medium">
                          {p.allergies.map((a) => a.substance).join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-[#43555B] dark:text-[#9BB0B6]">
                      {p.status}
                      {user.role === "DOCTOR" && !p.isAssignedToMe && (
                        <span className="text-[#B45309] dark:text-[#FCD34D] ml-1.5">· Unassigned</span>
                      )}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <button
                        onClick={() => void openPatient(p.patientId)}
                        className="text-xs font-semibold text-[#0B5E56] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                      >
                        Open Record
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Patient Detail Drawer with Vitals Trend Chart */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#050B0D]/55 backdrop-blur-sm">
          <div className="w-full max-w-[640px] h-full bg-white dark:bg-[#0C1619] border-l border-[#DDE3E6] dark:border-[#1A2B2F] shadow-2xl overflow-y-auto animate-panel">
            <div className="sticky top-0 bg-white dark:bg-[#091215] border-b border-[#E9EEF0] dark:border-[#1A2B2F] px-6 py-4 flex items-center justify-between gap-4 z-10">
              <div>
                <p className="font-mono text-xs text-[#0B5E56] dark:text-[#2DD4BF] tabular-nums">
                  {selected.patientId}
                  {accessMode === "BREAK_GLASS" && <span className="ml-2 text-[#B91C1C] dark:text-[#FCA5A5] font-semibold">· BREAK-GLASS</span>}
                </p>
                <h2 className="font-display text-xl font-bold text-[#0F1D21] dark:text-white">{selected.fullName}</h2>
              </div>
              <button onClick={() => setSelected(null)} className="p-2 text-[#64767C] hover:bg-[#EEF2F3] dark:hover:bg-[#132226] rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              <div className="flex flex-wrap gap-2.5">
                {user.role !== "RECEPTIONIST" && (
                  <button
                    onClick={() => void handleDownloadPdf(selected.patientId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#0B5E56] dark:bg-[#14B8A6] dark:text-[#051412] rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Summary PDF
                  </button>
                )}
                {(user.role === "DOCTOR" || user.role === "NURSE_LAB_TECH" || user.role === "ADMIN") && (
                  <button
                    onClick={() => setShowAddAllergy((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F1D21] dark:text-white bg-[#EEF2F3] dark:bg-[#132226] rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Allergy
                  </button>
                )}
                {user.role === "ADMIN" && selected.status === "ACTIVE" && (
                  <button
                    onClick={() => void handleArchive(selected.patientId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1012] rounded-lg cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    Archive Record
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4 text-sm border-t border-b border-[#E9EEF0] dark:border-[#1A2B2F] py-4">
                <div>
                  <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Date of Birth · Gender</p>
                  <p className="font-medium mt-0.5 tabular-nums">{selected.dob} · {selected.gender}</p>
                </div>
                <div>
                  <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Blood Group</p>
                  <p className="font-mono font-semibold mt-0.5">{selected.bloodGroup}</p>
                </div>
                <div>
                  <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Mobile (Decrypted)</p>
                  <p className="font-mono text-xs mt-0.5 tabular-nums">{selected.mobile}</p>
                </div>
                <div>
                  <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">DPDP Act 2023 Consent</p>
                  <p className="text-xs font-medium text-[#15803D] dark:text-[#86EFAC] mt-0.5 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Address</p>
                  <p className="text-sm mt-0.5">{selected.address}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Emergency Contact</p>
                  <p className="text-sm mt-0.5">
                    {selected.emergencyContact} · <span className="font-mono text-xs tabular-nums">{selected.emergencyPhone}</span>
                  </p>
                </div>
              </div>

              {/* Vitals Trend Chart */}
              {user.role !== "RECEPTIONIST" && allVisitsForChart.length > 0 && (
                <div className="p-4 rounded-xl bg-[#F4F7F8] dark:bg-[#091215] border border-[#DDE3E6] dark:border-[#1A2B2F]">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-display text-sm font-bold text-[#0F1D21] dark:text-white">
                      Vitals Snapshot & Trend
                    </h3>
                    <span className="text-[11px] font-mono text-[#64767C] dark:text-[#8BA3A9]">
                      BP Systolic / Pulse / SpO2
                    </span>
                  </div>
                  <div className="h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={allVisitsForChart}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1E3338" opacity={0.35} vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#8BA3A9" }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: "#8BA3A9" }} axisLine={false} tickLine={false} width={28} />
                        <Tooltip
                          contentStyle={{ backgroundColor: "#0C1619", border: "1px solid #22363B", borderRadius: 8, fontSize: 11, color: "#ECF3F4" }}
                        />
                        <Line type="monotone" dataKey="sys" name="BP Sys" stroke="#2DD4BF" strokeWidth={2} dot={{ r: 3 }} />
                        <Line type="monotone" dataKey="pulse" name="Pulse" stroke="#F59E0B" strokeWidth={2} dot={{ r: 3 }} />
                        <Line type="monotone" dataKey="spo2" name="SpO2 %" stroke="#60A5FA" strokeWidth={2} dot={{ r: 3 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Allergies */}
              {user.role !== "RECEPTIONIST" && (
                <div>
                  <h3 className="font-display text-sm font-bold text-[#0F1D21] dark:text-white mb-3">
                    Recorded Allergies & Safety Alerts
                  </h3>
                  {showAddAllergy && (
                    <form onSubmit={handleAddAllergy} className="mb-4 p-4 rounded-xl bg-[#F4F7F8] dark:bg-[#091215] border border-[#DDE3E6] dark:border-[#1A2B2F] space-y-3">
                      <input type="text" required value={algSub} onChange={(e) => setAlgSub(e.target.value)} placeholder="Allergen (e.g. Penicillin, Aspirin)" className={inputCls} />
                      <div className="grid grid-cols-2 gap-3">
                        <select value={algSev} onChange={(e) => setAlgSev(e.target.value as typeof algSev)} className={inputCls}>
                          <option value="MILD">Mild</option>
                          <option value="MODERATE">Moderate</option>
                          <option value="SEVERE">Severe</option>
                          <option value="LIFE_THREATENING">Life-Threatening</option>
                        </select>
                        <input type="text" required value={algRxn} onChange={(e) => setAlgRxn(e.target.value)} placeholder="Observed reaction" className={inputCls} />
                      </div>
                      <button type="submit" className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B5E56] dark:bg-[#14B8A6] dark:text-[#051412] rounded-md cursor-pointer">
                        Save Allergy
                      </button>
                    </form>
                  )}
                  {selected.allergies.length === 0 ? (
                    <p className="text-sm text-[#15803D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0A251B] border border-[#BBF7D0] dark:border-[#14532D] px-4 py-3 rounded-lg">
                      No known drug or substance allergies recorded.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {selected.allergies.map((a) => (
                        <div key={a.id} className="p-3.5 rounded-xl bg-[#FEF2F2] dark:bg-[#2A1012] border border-[#FECACA] dark:border-[#7F1D1D] flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-bold text-[#B91C1C] dark:text-[#FCA5A5]">
                              {a.substance} · {a.severity.replace("_", " ")}
                            </p>
                            <p className="text-xs text-[#43555B] dark:text-[#E5B8BC] mt-0.5">{a.reaction}</p>
                          </div>
                          <span className="font-mono text-[11px] text-[#64767C] dark:text-[#D1A3A7] shrink-0">{a.recordedAt.slice(0, 10)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Timeline */}
              {user.role !== "RECEPTIONIST" && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <h3 className="font-display text-sm font-bold text-[#0F1D21] dark:text-white">Patient Timeline</h3>
                    <div className="flex items-center gap-1 p-1 bg-[#EEF2F3] dark:bg-[#132226] rounded-lg">
                      {(["ALL", "VISIT", "PRESCRIPTION", "LAB"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => void changeTimelineFilter(t)}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                            timelineFilter === t
                              ? "bg-white dark:bg-[#0B5E56] text-[#0F1D21] dark:text-white shadow-sm"
                              : "text-[#43555B] dark:text-[#8BA3A9]"
                          }`}
                        >
                          {t === "ALL" ? "All" : t === "VISIT" ? "Visits" : t === "PRESCRIPTION" ? "Rx" : "Labs"}
                        </button>
                      ))}
                    </div>
                  </div>
                  {timeline.length === 0 ? (
                    <p className="text-sm text-[#64767C] dark:text-[#8BA3A9]">No timeline entries for this filter.</p>
                  ) : (
                    <div className="divide-y divide-[#E9EEF0] dark:divide-[#1A2B2F] border-t border-b border-[#E9EEF0] dark:border-[#1A2B2F]">
                      {timeline.map((item) => (
                        <div key={item.id} className="py-3.5 flex items-start gap-3">
                          <div className="w-8 h-8 rounded-lg bg-[#F4F7F8] dark:bg-[#111F23] border border-[#DDE3E6] dark:border-[#1E3338] text-[#0B5E56] dark:text-[#2DD4BF] flex items-center justify-center shrink-0 mt-0.5">
                            {item.type === "VISIT" ? <Stethoscope className="w-4 h-4" /> : item.type === "PRESCRIPTION" ? <Pill className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-[#0F1D21] dark:text-white">{item.title}</p>
                            <p className="text-xs text-[#43555B] dark:text-[#8BA3A9] mt-0.5">{item.subtitle}</p>
                          </div>
                          <span className="font-mono text-[11px] text-[#64767C] dark:text-[#7E969C] tabular-nums shrink-0">{item.timestamp.slice(0, 10)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Break-Glass Modal */}
      {showBreakGlass && blockedPatientId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050B0D]/60 backdrop-blur-sm">
          <form onSubmit={handleBreakGlass} className="w-full max-w-md bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1E3338] rounded-2xl p-6 space-y-4 animate-panel">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-[#B91C1C] dark:text-[#FCA5A5]">Emergency Break-Glass Access</h3>
                <p className="text-xs text-[#43555B] dark:text-[#8BA3A9] mt-0.5">Patient: <span className="font-mono">{blockedPatientId}</span> · 120-min grant</p>
              </div>
              <button type="button" onClick={() => setShowBreakGlass(false)} className="text-[#64767C] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <textarea required minLength={15} rows={3} value={bgReason} onChange={(e) => setBgReason(e.target.value)} placeholder="Minimum 15-character clinical justification..." className={inputCls} />
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setShowBreakGlass(false)} className="px-4 py-2 text-sm bg-[#EEF2F3] dark:bg-[#132226] rounded-lg cursor-pointer">Cancel</button>
              <button type="submit" disabled={bgReason.trim().length < 15} className="px-4 py-2 text-sm font-semibold text-white bg-[#B91C1C] rounded-lg cursor-pointer">Confirm & Unlock</button>
            </div>
          </form>
        </div>
      )}

      {/* Register Modal */}
      {showRegister && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050B0D]/60 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1E3338] rounded-2xl p-6 animate-panel">
            <div className="flex items-start justify-between pb-4 border-b border-[#E9EEF0] dark:border-[#1A2B2F]">
              <div>
                <h2 className="font-display text-xl font-bold text-[#0F1D21] dark:text-white">Register New Patient</h2>
                <p className="text-xs text-[#64767C] dark:text-[#8BA3A9] mt-0.5">Checks encrypted mobile number and fuzzy name similarity to prevent duplicates.</p>
              </div>
              <button onClick={() => setShowRegister(false)} className="p-1.5 text-[#64767C] cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            {registerError && <div className="mt-4 p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2A1012] text-sm text-[#B91C1C] dark:text-[#FCA5A5]">{registerError}</div>}

            {duplicates && (
              <div className="mt-4 p-4 rounded-xl bg-[#FFFBEB] dark:bg-[#2A200B] border border-[#FDE68A] dark:border-[#78350F] space-y-3">
                <div className="flex items-start gap-2 text-[#92400E] dark:text-[#FCD34D]">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-bold">Potential Duplicate Detected (HTTP 409)</p>
                    <p className="text-xs mt-0.5">Review matching record(s) or confirm new creation.</p>
                  </div>
                </div>
                {duplicates.map((c) => (
                  <div key={c.patientId} className="bg-white dark:bg-[#0C1619] p-3 rounded-lg border border-[#FDE68A]/50 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold">{c.fullName} · {c.bloodGroup}</p>
                      <p className="font-mono text-[#64767C]">{c.patientId} · DOB {c.dob} · {c.matchType}</p>
                    </div>
                    <button type="button" onClick={() => { setShowRegister(false); setDuplicates(null); void openPatient(c.patientId); }} className="font-semibold text-[#0B5E56] dark:text-[#2DD4BF] hover:underline cursor-pointer">Open Existing</button>
                  </div>
                ))}
                <button type="button" disabled={submitting} onClick={() => void submitRegistration(true)} className="px-4 py-2 text-xs font-semibold text-white bg-[#B45309] rounded-lg cursor-pointer">
                  Confirmed Non-Duplicate — Create Anyway
                </button>
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1">Full Name</label>
                <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1">Date of Birth</label>
                <input type="date" required value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} className={inputCls} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1">Gender</label>
                  <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as PatientView["gender"] })} className={inputCls}>
                    <option value="Female">Female</option><option value="Male">Male</option><option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1">Blood</label>
                  <select value={form.bloodGroup} onChange={(e) => setForm({ ...form, bloodGroup: e.target.value as PatientView["bloodGroup"] })} className={inputCls}>
                    {["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"].map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1">Mobile</label>
                <input required placeholder="9845011223" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1">Assigned Doctor</label>
                <select value={form.assignedDoctorId} onChange={(e) => setForm({ ...form, assignedDoctorId: e.target.value })} className={inputCls}>
                  {doctors.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1">Address</label>
                <input required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1">Emergency Contact</label>
                <input required value={form.emergencyContact} onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1">Emergency Phone</label>
                <input required value={form.emergencyPhone} onChange={(e) => setForm({ ...form, emergencyPhone: e.target.value })} className={inputCls} />
              </div>
              <label className="sm:col-span-2 flex items-start gap-2.5 text-xs text-[#43555B] dark:text-[#9BB0B6] cursor-pointer">
                <input type="checkbox" required checked={form.dpdpConsentAccepted} onChange={(e) => setForm({ ...form, dpdpConsentAccepted: e.target.checked })} className="mt-0.5 accent-[#14B8A6]" />
                <span>I confirm patient consent was obtained for encrypted storage under the DPDP Act 2023.</span>
              </label>
              <div className="sm:col-span-2 flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowRegister(false)} className="px-4 py-2 text-sm bg-[#EEF2F3] dark:bg-[#132226] rounded-lg cursor-pointer">Cancel</button>
                <button type="submit" disabled={submitting} className="px-5 py-2 text-sm font-bold text-white bg-[#0B5E56] dark:bg-[#14B8A6] dark:text-[#051412] rounded-lg cursor-pointer">
                  {submitting ? "Checking..." : "Register Patient"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
