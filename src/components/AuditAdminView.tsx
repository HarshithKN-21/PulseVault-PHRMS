import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ShieldCheck,
  Download,
  UserPlus,
  Unlock,
  KeyRound,
  Database,
  CheckCircle2,
  AlertTriangle,
  FileText,
  X,
} from "lucide-react";
import { apiRequest, ApiError, downloadProtectedFile } from "../lib/api";
import type { AuditEntry, BreakGlassItem, Role, UserProfile } from "../lib/types";

interface AuditAdminViewProps {
  mode: "audit" | "admin";
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

const INPUT_CLASS =
  "w-full px-3 py-2 text-sm bg-[#F8FAFB] dark:bg-[#091215] text-[#0F1D21] dark:text-[#ECF3F4] placeholder:text-[#64767C] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#14B8A6] transition-colors";

export default function AuditAdminView({ mode, onNotify }: AuditAdminViewProps) {
  // Audit state
  const [events, setEvents] = useState<AuditEntry[]>([]);
  const [bgGrants, setBgGrants] = useState<BreakGlassItem[]>([]);
  const [auditQuery, setAuditQuery] = useState("");
  const [onlyBreakGlass, setOnlyBreakGlass] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    checkedCount: number;
    headSeqId: number;
    headHash: string;
    firstBrokenSeqId: number | null;
  } | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");

  // Admin Users & MongoDB state
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [mongoInfo, setMongoInfo] = useState<{
    dbStatus: { engine: string; dbName: string; uriLabel: string; lastError?: string };
    collections: Array<{ name: string; index: string }>;
  } | null>(null);
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUser, setNewUser] = useState({
    username: "",
    email: "",
    fullName: "",
    title: "",
    department: "Internal Medicine",
    role: "DOCTOR" as Role,
    password: "",
  });
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPwd, setResetPwd] = useState("");
  const [exportingZip, setExportingZip] = useState(false);
  const [exportingGuide, setExportingGuide] = useState(false);

  const loadAudit = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (auditQuery.trim()) qs.set("q", auditQuery.trim());
      if (onlyBreakGlass) qs.set("breakGlass", "true");
      const [aud, bg] = await Promise.all([
        apiRequest<{ events: AuditEntry[] }>(`/api/audit?${qs.toString()}`),
        apiRequest<{ grants: BreakGlassItem[] }>("/api/break-glass"),
      ]);
      setEvents(aud.events);
      setBgGrants(bg.grants);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Could not load audit trail", "error");
    }
  }, [auditQuery, onlyBreakGlass, onNotify]);

  const loadAdmin = useCallback(async () => {
    try {
      const [uRes, mRes] = await Promise.all([
        apiRequest<{ users: UserProfile[] }>("/api/users"),
        apiRequest<typeof mongoInfo>("/api/local-setup/info"),
      ]);
      setUsers(uRes.users);
      setMongoInfo(mRes);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Could not load staff directory", "error");
    }
  }, [onNotify]);

  useEffect(() => {
    if (mode === "audit") {
      void loadAudit();
    } else {
      void loadAdmin();
    }
  }, [mode, loadAudit, loadAdmin]);

  const handleVerifyChain = async () => {
    try {
      const res = await apiRequest<NonNullable<typeof verifyResult>>("/api/audit/verify-chain");
      setVerifyResult(res);
      onNotify(
        res.valid
          ? `Cryptographic SHA-256 chain verified intact across ${res.checkedCount} events.`
          : `Chain break detected at sequence #${res.firstBrokenSeqId}!`,
        res.valid ? "success" : "error"
      );
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Chain verify failed", "error");
    }
  };

  const handleExportCsv = async (type: "DAILY_VISITS" | "PATIENTS_PER_DOCTOR") => {
    try {
      await downloadProtectedFile(
        `/api/reports/export-csv?type=${type}`,
        `PHRMS_${type.toLowerCase()}.csv`
      );
      onNotify(`Exported formula-safe ${type.replaceAll("_", " ")} CSV report.`);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Export failed", "error");
    }
  };

  const handleReviewGrant = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewingId) return;
    try {
      await apiRequest(`/api/break-glass/${reviewingId}/review`, {
        method: "POST",
        body: JSON.stringify({ notes: reviewNotes }),
      });
      setReviewingId(null);
      setReviewNotes("");
      onNotify("Break-Glass compliance review closed & archived in audit log.");
      void loadAudit();
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Review failed", "error");
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/users", {
        method: "POST",
        body: JSON.stringify(newUser),
      });
      setShowCreateUser(false);
      setNewUser({
        username: "",
        email: "",
        fullName: "",
        title: "",
        department: "Internal Medicine",
        role: "DOCTOR",
        password: "",
      });
      onNotify("New staff account created.");
      void loadAdmin();
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Create user failed", "error");
    }
  };

  const handleChangeRole = async (id: string, role: Role) => {
    try {
      await apiRequest(`/api/users/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      });
      onNotify("Role updated — permissions take effect immediately on the next request.");
      void loadAdmin();
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Role update failed", "error");
    }
  };

  const handleToggleActive = async (u: UserProfile) => {
    try {
      await apiRequest(`/api/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      onNotify(`${u.fullName} ${!u.isActive ? "activated" : "deactivated"}.`);
      void loadAdmin();
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Update failed", "error");
    }
  };

  const handleUnlock = async (u: UserProfile) => {
    try {
      await apiRequest(`/api/users/${u.id}/unlock`, { method: "POST" });
      onNotify(`Unlocked ${u.fullName}.`);
      void loadAdmin();
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Unlock failed", "error");
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetUserId) return;
    try {
      await apiRequest(`/api/users/${resetUserId}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password: resetPwd }),
      });
      setResetUserId(null);
      setResetPwd("");
      onNotify("Staff password updated and account unlocked.");
      void loadAdmin();
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Reset failed", "error");
    }
  };

  const handleDownloadZip = async () => {
    setExportingZip(true);
    try {
      await downloadProtectedFile("/api/export/project-zip", "PulseVault-PHRMS.zip");
      onNotify("Downloaded PulseVault-PHRMS.zip — unzip and run start.bat or ./start.sh.");
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Could not download ZIP", "error");
    } finally {
      setExportingZip(false);
    }
  };

  const handleDownloadGuide = async () => {
    setExportingGuide(true);
    try {
      await downloadProtectedFile(
        "/api/export/project-guide-pdf",
        "PulseVault-PHRMS-Guide.pdf"
      );
      onNotify("Downloaded PulseVault-PHRMS-Guide.pdf (Project Guide, Tools & 18 Viva Q&As).");
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Could not download PDF guide", "error");
    } finally {
      setExportingGuide(false);
    }
  };

  if (mode === "audit") {
    return (
      <div className="space-y-6 animate-panel">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F1D21] dark:text-[#ECF3F4]">
              Immutable Audit Trail & CSV Reports
            </h1>
            <p className="text-sm text-[#43555B] dark:text-[#94A8AE] mt-1">
              Append-only SHA-256 hash-chained log with automatic PHI redaction.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void handleVerifyChain()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-white dark:text-[#051412] bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] rounded-lg cursor-pointer transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              Verify Hash Chain
            </button>
            <button
              onClick={() => void handleExportCsv("DAILY_VISITS")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[#0F1D21] dark:text-[#ECF3F4] bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] hover:bg-[#EEF2F3] dark:hover:bg-[#132226] rounded-lg cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> Daily Visits CSV
            </button>
            <button
              onClick={() => void handleExportCsv("PATIENTS_PER_DOCTOR")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[#0F1D21] dark:text-[#ECF3F4] bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] hover:bg-[#EEF2F3] dark:hover:bg-[#132226] rounded-lg cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> Doctor Load CSV
            </button>
          </div>
        </div>

        {verifyResult && (
          <div
            className={`p-4 rounded-xl border text-sm flex flex-wrap items-center justify-between gap-3 ${
              verifyResult.valid
                ? "bg-[#F0FDF4] dark:bg-[#0A251B] border-[#BBF7D0] dark:border-[#14532D] text-[#15803D] dark:text-[#86EFAC]"
                : "bg-[#FEF2F2] dark:bg-[#2A1012] border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5]"
            }`}
          >
            <div className="flex items-center gap-2.5 font-semibold">
              {verifyResult.valid ? (
                <CheckCircle2 className="w-5 h-5 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 shrink-0" />
              )}
              <span>
                {verifyResult.valid
                  ? `Chain Verified Intact — ${verifyResult.checkedCount} sequential entries`
                  : `Integrity Violation at seqId #${verifyResult.firstBrokenSeqId}`}
              </span>
            </div>
            <span className="font-mono text-xs tabular-nums">
              HEAD #{verifyResult.headSeqId} · {verifyResult.headHash.slice(0, 18)}…
            </span>
          </div>
        )}

        {/* Break-Glass Compliance Review */}
        {bgGrants.length > 0 && (
          <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold text-[#0F1D21] dark:text-[#ECF3F4]">
              Emergency Break-Glass Compliance Queue ({bgGrants.length})
            </h2>
            <div className="divide-y divide-[#E9EEF0] dark:divide-[#1A2B2F]">
              {bgGrants.map((g) => (
                <div
                  key={g.id}
                  className="py-3 flex flex-wrap items-start justify-between gap-3 text-sm"
                >
                  <div>
                    <p className="font-semibold text-[#0F1D21] dark:text-[#ECF3F4]">
                      {g.doctorName} ·{" "}
                      <span className="font-mono text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
                        {g.patientId}
                      </span>{" "}
                      ·{" "}
                      <span className="text-xs font-medium text-[#43555B] dark:text-[#94A8AE]">
                        {g.status}
                      </span>
                    </p>
                    <p className="text-xs text-[#43555B] dark:text-[#C7D6DA] mt-0.5">{g.reason}</p>
                    {g.reviewNotes && (
                      <p className="text-xs text-[#15803D] dark:text-[#86EFAC] mt-1">
                        Reviewed by {g.reviewedBy}: {g.reviewNotes}
                      </p>
                    )}
                  </div>
                  {g.status !== "REVIEWED" && (
                    <button
                      onClick={() => setReviewingId(g.id)}
                      className="px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md cursor-pointer transition-colors"
                    >
                      Sign Off Review
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={auditQuery}
            onChange={(e) => setAuditQuery(e.target.value)}
            placeholder="Filter by actor, action, or resource ID..."
            className="flex-1 min-w-[240px] px-3.5 py-2 text-sm bg-white dark:bg-[#0C1619] text-[#0F1D21] dark:text-[#ECF3F4] placeholder:text-[#64767C] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#14B8A6]"
          />
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#43555B] dark:text-[#C7D6DA] bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] px-3.5 py-2 rounded-lg cursor-pointer whitespace-nowrap shrink-0">
            <input
              type="checkbox"
              checked={onlyBreakGlass}
              onChange={(e) => setOnlyBreakGlass(e.target.checked)}
              className="accent-[#B91C1C]"
            />
            Break-Glass Only
          </label>
        </div>

        {/* Audit Table */}
        <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9EEF0] dark:border-[#1A2B2F] text-[11px] font-semibold text-[#64767C] dark:text-[#7E949A] bg-[#F6F8F9] dark:bg-[#091215]">
                  <th className="py-3.5 px-4">Seq</th>
                  <th className="py-3.5 px-4">Timestamp (UTC)</th>
                  <th className="py-3.5 px-4">Actor · Role</th>
                  <th className="py-3.5 px-4">Action</th>
                  <th className="py-3.5 px-4">Resource</th>
                  <th className="py-3.5 px-4">Outcome</th>
                  <th className="py-3.5 px-4">SHA-256 Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9EEF0] dark:divide-[#162529] text-xs">
                {events.map((ev) => (
                  <tr
                    key={ev.id}
                    className={
                      ev.isBreakGlass
                        ? "bg-[#FEF2F2]/70 dark:bg-[#2A1012]/60"
                        : "hover:bg-[#F6F8F9]/70 dark:hover:bg-[#101F23] transition-colors"
                    }
                  >
                    <td className="py-3 px-4 font-mono font-semibold text-[#0F1D21] dark:text-[#ECF3F4] tabular-nums">
                      #{ev.seqId}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#43555B] dark:text-[#94A8AE] whitespace-nowrap tabular-nums">
                      {ev.timestampUtc.replace("T", " ").slice(0, 19)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-semibold text-[#0F1D21] dark:text-[#ECF3F4]">
                        {ev.actorName}
                      </span>
                      <span className="text-[#64767C] dark:text-[#7E949A] ml-1.5">
                        · {ev.actorRole}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono font-medium text-[#0B5E56] dark:text-[#2DD4BF] whitespace-nowrap">
                      {ev.action}
                      {ev.isBreakGlass && (
                        <span className="ml-1.5 text-[#B91C1C] dark:text-[#FCA5A5]">[BG]</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#43555B] dark:text-[#C7D6DA]">
                      {ev.resourceId}
                    </td>
                    <td
                      className={`py-3 px-4 font-semibold whitespace-nowrap ${
                        ev.outcome === "DENIED"
                          ? "text-[#B91C1C] dark:text-[#FCA5A5]"
                          : "text-[#15803D] dark:text-[#86EFAC]"
                      }`}
                    >
                      {ev.outcome}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64767C] dark:text-[#7E949A] tabular-nums">
                      {ev.entryHash.slice(0, 14)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Compliance Review Modal */}
        {reviewingId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#04090A]/75 backdrop-blur-sm">
            <form
              onSubmit={handleReviewGrant}
              className="w-full max-w-md bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-6 space-y-4 animate-panel"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#0F1D21] dark:text-[#ECF3F4]">
                  Sign Off Break-Glass Review
                </h3>
                <button
                  type="button"
                  onClick={() => setReviewingId(null)}
                  className="text-[#64767C] hover:text-[#0F1D21] dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <textarea
                required
                minLength={5}
                rows={3}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Confirm emergency justification verified with department head..."
                className={INPUT_CLASS}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewingId(null)}
                  className="px-4 py-2 text-sm font-medium text-[#0F1D21] dark:text-[#ECF3F4] bg-[#EEF2F3] dark:bg-[#132226] hover:bg-[#DDE3E6] dark:hover:bg-[#1A2E33] rounded-lg cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-semibold text-white dark:text-[#051412] bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] rounded-lg cursor-pointer transition-colors"
                >
                  Close Compliance Flag
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-panel">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F1D21] dark:text-[#ECF3F4]">
            Staff & Access Management
          </h1>
          <p className="text-sm text-[#43555B] dark:text-[#94A8AE] mt-1">
            Manage staff accounts, live role permissions, and account lockouts. Changes apply immediately on the next request.
          </p>
        </div>
        <button
          onClick={() => setShowCreateUser(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0 text-white dark:text-[#051412] bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] rounded-lg cursor-pointer transition-colors"
        >
          <UserPlus className="w-4 h-4" />
          Add Staff Account
        </button>
      </div>

      {/* Staff Accounts Table */}
      <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E9EEF0] dark:border-[#1A2B2F] text-[11px] font-semibold text-[#64767C] dark:text-[#7E949A] bg-[#F6F8F9] dark:bg-[#091215]">
                <th className="py-3.5 px-5">Staff Member</th>
                <th className="py-3.5 px-5">Username · Email</th>
                <th className="py-3.5 px-5">Live Role</th>
                <th className="py-3.5 px-5">State</th>
                <th className="py-3.5 px-5 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9EEF0] dark:divide-[#162529] text-sm">
              {users.map((u) => {
                const isLocked = u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now();
                return (
                  <tr
                    key={u.id}
                    className="hover:bg-[#F6F8F9]/70 dark:hover:bg-[#101F23] transition-colors"
                  >
                    <td className="py-3.5 px-5">
                      <p className="font-semibold text-[#0F1D21] dark:text-[#ECF3F4]">
                        {u.fullName}
                      </p>
                      <p className="text-xs text-[#64767C] dark:text-[#7E949A]">{u.title}</p>
                    </td>
                    <td className="py-3.5 px-5 font-mono text-xs text-[#43555B] dark:text-[#C7D6DA]">
                      {u.username} · {u.email}
                    </td>
                    <td className="py-3.5 px-5">
                      <select
                        value={u.role}
                        onChange={(e) => void handleChangeRole(u.id, e.target.value as Role)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-[#0F1D21] dark:text-[#ECF3F4] border border-[#DDE3E6] dark:border-[#22363B] rounded-md bg-white dark:bg-[#091215] focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#14B8A6]"
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="DOCTOR">DOCTOR</option>
                        <option value="NURSE_LAB_TECH">NURSE_LAB_TECH</option>
                        <option value="RECEPTIONIST">RECEPTIONIST</option>
                      </select>
                    </td>
                    <td className="py-3.5 px-5 text-xs whitespace-nowrap">
                      {!u.isActive ? (
                        <span className="text-[#B91C1C] dark:text-[#FCA5A5] font-semibold">
                          Deactivated
                        </span>
                      ) : isLocked ? (
                        <span className="text-[#B91C1C] dark:text-[#FCA5A5] font-semibold">
                          Locked (5 fails)
                        </span>
                      ) : !u.passwordSet ? (
                        <span className="text-[#92400E] dark:text-[#FCD34D] font-medium">
                          Needs Password
                        </span>
                      ) : (
                        <span className="text-[#15803D] dark:text-[#86EFAC] font-medium">
                          Active
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap space-x-3">
                      {isLocked && (
                        <button
                          onClick={() => void handleUnlock(u)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B5E56] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                        >
                          <Unlock className="w-3.5 h-3.5" /> Unlock
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setResetUserId(u.id);
                          setResetPwd("");
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#43555B] dark:text-[#94A8AE] hover:text-[#0F1D21] dark:hover:text-[#ECF3F4] cursor-pointer transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5" /> Password
                      </button>
                      <button
                        onClick={() => void handleToggleActive(u)}
                        className="text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5] hover:underline cursor-pointer"
                      >
                        {u.isActive ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Data Store & Index Schema */}
      {mongoInfo && (
        <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#E6F2F0] dark:bg-[#0D2E2B] flex items-center justify-center shrink-0">
                <Database className="w-5 h-5 text-[#0B5E56] dark:text-[#14B8A6]" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-[#0F1D21] dark:text-[#ECF3F4]">
                  Data Store & Index Schema
                </h2>
                <p className="text-xs text-[#64767C] dark:text-[#94A8AE] font-mono mt-0.5">
                  Database: {mongoInfo.dbStatus.dbName} · Mode:{" "}
                  {mongoInfo.dbStatus.engine === "mongodb" ? "Persistent Cluster" : "Preview Memory"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={exportingGuide}
                onClick={() => void handleDownloadGuide()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[#0B5E56] dark:text-[#2DD4BF] bg-[#E6F2F0] dark:bg-[#0D2E2B] border border-[#CBE4DF] dark:border-[#164E48] hover:bg-[#D1E8E4] dark:hover:bg-[#123D39] disabled:opacity-60 rounded-lg cursor-pointer transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                {exportingGuide ? "Generating PDF..." : "Download Guide PDF"}
              </button>
              <button
                type="button"
                disabled={exportingZip}
                onClick={() => void handleDownloadZip()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-white dark:text-[#051412] bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] disabled:opacity-60 rounded-lg cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingZip ? "Packaging ZIP..." : "Download Project ZIP"}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {mongoInfo.collections.map((c) => (
              <div
                key={c.name}
                className="p-3.5 rounded-xl bg-[#F6F8F9] dark:bg-[#091215] border border-[#E9EEF0] dark:border-[#1A2B2F] flex justify-between gap-3"
              >
                <span className="font-mono font-semibold text-[#0B5E56] dark:text-[#2DD4BF]">
                  {c.name}
                </span>
                <span className="text-[#64767C] dark:text-[#7E949A] truncate">{c.index}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create Staff Modal */}
      {showCreateUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#04090A]/75 backdrop-blur-sm">
          <form
            onSubmit={handleCreateUser}
            className="w-full max-w-lg bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-6 space-y-4 animate-panel"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#0F1D21] dark:text-[#ECF3F4]">
                Add Staff Account
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                className="text-[#64767C] hover:text-[#0F1D21] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="Full Name"
                value={newUser.fullName}
                onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
                className={`col-span-2 ${INPUT_CLASS}`}
              />
              <input
                required
                placeholder="Username"
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                className={`${INPUT_CLASS} font-mono`}
              />
              <input
                required
                type="email"
                placeholder="Email"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                className={INPUT_CLASS}
              />
              <input
                required
                placeholder="Title"
                value={newUser.title}
                onChange={(e) => setNewUser({ ...newUser, title: e.target.value })}
                className={INPUT_CLASS}
              />
              <input
                required
                placeholder="Department"
                value={newUser.department}
                onChange={(e) => setNewUser({ ...newUser, department: e.target.value })}
                className={INPUT_CLASS}
              />
              <select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value as Role })}
                className={INPUT_CLASS}
              >
                <option value="DOCTOR">DOCTOR</option>
                <option value="NURSE_LAB_TECH">NURSE_LAB_TECH</option>
                <option value="RECEPTIONIST">RECEPTIONIST</option>
                <option value="ADMIN">ADMIN</option>
              </select>
              <input
                required
                type="password"
                minLength={8}
                placeholder="Password (min 8 chars)"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                className="px-4 py-2 text-sm font-medium text-[#0F1D21] dark:text-[#ECF3F4] bg-[#EEF2F3] dark:bg-[#132226] hover:bg-[#DDE3E6] dark:hover:bg-[#1A2E33] rounded-lg cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-sm font-semibold text-white dark:text-[#051412] bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] rounded-lg cursor-pointer transition-colors"
              >
                Create Account
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetUserId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#04090A]/75 backdrop-blur-sm">
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-sm bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-6 space-y-4 animate-panel"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#0F1D21] dark:text-[#ECF3F4]">
                Set Staff Password
              </h3>
              <button
                type="button"
                onClick={() => setResetUserId(null)}
                className="text-[#64767C] hover:text-[#0F1D21] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="password"
              required
              minLength={8}
              value={resetPwd}
              onChange={(e) => setResetPwd(e.target.value)}
              placeholder="New password (min 8 characters)"
              className={INPUT_CLASS}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetUserId(null)}
                className="px-4 py-2 text-sm font-medium text-[#0F1D21] dark:text-[#ECF3F4] bg-[#EEF2F3] dark:bg-[#132226] hover:bg-[#DDE3E6] dark:hover:bg-[#1A2E33] rounded-lg cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold text-white dark:text-[#051412] bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] rounded-lg cursor-pointer transition-colors"
              >
                Save Password
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
