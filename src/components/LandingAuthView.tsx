import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Lock,
  ShieldCheck,
  FileText,
  AlertTriangle,
  KeyRound,
  CheckCircle2,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Sparkles,
} from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import { ASSETS, type SystemStatus, type UserProfile } from "../lib/types";

interface LandingAuthViewProps {
  systemStatus: SystemStatus;
  darkMode: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (token: string, user: UserProfile, expiresAt: string) => void;
  onStatusRefresh: () => void;
}

type AuthTab = "staff" | "patient" | "setup";

const SAFETY_SIM_DRUGS = [
  { drug: "Amoxicillin 500 mg", className: "Penicillin", allergen: "Penicillin", severity: "Severe", blocked: true, note: "Beta-lactam cross-reactivity detected. Switch to Azithromycin or Doxycycline." },
  { drug: "Ibuprofen 400 mg", className: "NSAID", allergen: "Aspirin / NSAIDs", severity: "Moderate", blocked: true, note: "Shared COX-1 pathway sensitivity. Consider Paracetamol analgesia." },
  { drug: "Bactrim (TMP-SMX)", className: "Sulfa", allergen: "Sulfamethoxazole", severity: "Severe", blocked: true, note: "Sulfonamide hypersensitivity match. Prescribe non-sulfa alternative." },
  { drug: "Paracetamol 500 mg", className: "Analgesic", allergen: "Penicillin", severity: "Clear", blocked: false, note: "No pharmacological conflict found across recorded patient allergies." },
];

const MODULES = [
  { id: "MOD-01", title: "Auth & OTP Sessions", desc: "Constant-time scrypt authentication, 5-attempt 15-minute brute-force lockout, single-use 6-digit Patient OTP, and sliding 15-minute inactivity sessions." },
  { id: "MOD-02", title: "Live RBAC & Break-Glass", desc: "Database-backed role checks on every HTTP request plus audited 120-minute emergency doctor elevation requiring a 15-character clinical justification." },
  { id: "MOD-03", title: "Encrypted Patient Registry", desc: "Unique PHR IDs, AES-256-GCM field encryption, HMAC-SHA256 blind mobile search index, DPDP Act 2023 consent, and fuzzy duplicate detection." },
  { id: "MOD-04", title: "Scheduling & 24h Reminders", desc: "15-minute appointment slot conflict protection returning HTTP 409 on overlaps, plus idempotent 24-hour SMS/email reminder sweeps." },
  { id: "MOD-05", title: "Visits & Allergy Safety Gate", desc: "Structured vitals, prescriptions, 30-minute draft recovery, reverse-chronological timelines, and non-skippable HTTP 422 allergy blocking." },
  { id: "MOD-06", title: "AES-256-GCM Lab Vault", desc: "Binary magic-byte header validation (%PDF-, JPEG, PNG <= 10 MB), per-file DEK envelope encryption, and printable A4 Summary PDF generation." },
  { id: "MOD-07", title: "SHA-256 Audit & CSV Reports", desc: "Append-only hash-chained ledger with PHI redaction, cryptographic integrity verification, and formula-injection-neutralized CSV exports." },
];

export default function LandingAuthView({
  systemStatus,
  darkMode,
  onToggleTheme,
  onAuthenticated,
  onStatusRefresh,
}: LandingAuthViewProps) {
  const initialTab: AuthTab = systemStatus.requiresFirstRunSetup ? "setup" : "staff";
  const [tab, setTab] = useState<AuthTab>(initialTab);
  const [simIndex, setSimIndex] = useState(0);
  const [activeMod, setActiveMod] = useState(0);

  // Staff login state
  const [identifier, setIdentifier] = useState(systemStatus.adminUsername);
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);

  // First-run bootstrap state (Harshith K N)
  const [setupPwd, setSetupPwd] = useState("");
  const [setupConfirm, setSetupConfirm] = useState("");
  const [applyToStaff, setApplyToStaff] = useState(true);

  // Patient OTP state
  const [patientContact, setPatientContact] = useState("PHR-2026-000101");
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpMasked, setOtpMasked] = useState("");
  const [devPreviewOtp, setDevPreviewOtp] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const openPortal = (preferredTab?: AuthTab) => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (preferredTab) setTab(preferredTab);
    document.getElementById("access-portal")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (setupPwd.length < 8) {
      setErrorMsg("Choose a password with at least 8 characters.");
      return;
    }
    if (setupPwd !== setupConfirm) {
      setErrorMsg("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        accessToken: string;
        expiresAt: string;
        user: UserProfile;
      }>("/api/auth/bootstrap-admin", {
        method: "POST",
        body: JSON.stringify({
          password: setupPwd,
          applyToSeededStaff: applyToStaff,
        }),
      });
      onStatusRefresh();
      onAuthenticated(res.accessToken, res.user, res.expiresAt);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not initialize admin account.");
    } finally {
      setLoading(false);
    }
  };

  const handleStaffLogin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        accessToken: string;
        expiresAt: string;
        user: UserProfile;
      }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password }),
      });
      onAuthenticated(res.accessToken, res.user, res.expiresAt);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Sign-in failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        challengeId: string;
        contactMasked: string;
        devPreviewOtp?: string;
        patientNameHint: string;
      }>("/api/auth/patient/request-otp", {
        method: "POST",
        body: JSON.stringify({ contact: patientContact }),
      });
      setOtpChallengeId(res.challengeId);
      setOtpMasked(res.contactMasked);
      setDevPreviewOtp(res.devPreviewOtp || null);
      setInfoMsg(`Verification code prepared for ${res.patientNameHint} (${res.contactMasked}).`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not issue OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!otpChallengeId) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        accessToken: string;
        expiresAt: string;
        user: UserProfile;
      }>("/api/auth/patient/verify-otp", {
        method: "POST",
        body: JSON.stringify({ challengeId: otpChallengeId, otpCode }),
      });
      onAuthenticated(res.accessToken, res.user, res.expiresAt);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Invalid OTP code.");
    } finally {
      setLoading(false);
    }
  };

  const sim = SAFETY_SIM_DRUGS[simIndex];

  return (
    <div className="min-h-screen bg-[#F4F7F8] text-[#0F1D21] dark:bg-[#070E10] dark:text-[#ECF3F4] transition-colors">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-[#F4F7F8]/85 dark:bg-[#070E10]/85 backdrop-blur-xl border-b border-[#DDE3E6] dark:border-[#1A2B2F]">
        <div className="max-w-[1360px] mx-auto px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-extrabold tracking-tight text-[#0F1D21] dark:text-white whitespace-nowrap shrink-0"
          >
            PulseVault
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#43555B] dark:text-[#9BB0B6]">
            <a href="#safety-lab" className="hover:text-[#0B5E56] dark:hover:text-[#2DD4BF] transition-colors whitespace-nowrap shrink-0">
              Safety Gate
            </a>
            <a href="#modules" className="hover:text-[#0B5E56] dark:hover:text-[#2DD4BF] transition-colors whitespace-nowrap shrink-0">
              Architecture
            </a>
            <a href="#vault-showcase" className="hover:text-[#0B5E56] dark:hover:text-[#2DD4BF] transition-colors whitespace-nowrap shrink-0">
              Encryption
            </a>
            <a href="#governance" className="hover:text-[#0B5E56] dark:hover:text-[#2DD4BF] transition-colors whitespace-nowrap shrink-0">
              Governance
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle light or dark theme"
              className="p-2 rounded-lg text-[#43555B] dark:text-[#9BB0B6] hover:bg-[#E6ECEE] dark:hover:bg-[#142327] transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              onClick={() => openPortal(systemStatus.requiresFirstRunSetup ? "setup" : "staff")}
              className="px-5 py-2 text-sm font-semibold text-white bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:text-[#051412] dark:hover:bg-[#2DD4BF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {systemStatus.requiresFirstRunSetup ? "Setup Admin" : "Sign In"}
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Full-Bleed Cinematic Architectural Hero */}
        <section className="max-w-[1360px] mx-auto px-6 lg:px-10 pt-8 pb-10">
          <div className="relative rounded-2xl overflow-hidden border border-[#DDE3E6] dark:border-[#1E3338] min-h-[500px] lg:min-h-[580px] flex items-end bg-[#071012]">
            <img
              src={ASSETS.heroAtrium}
              alt="Futuristic curved glass hospital atrium at dusk illuminated by emerald architectural lighting"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#050B0D] via-[#050B0D]/55 to-[#050B0D]/15" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#050B0D]/85 via-[#050B0D]/35 to-transparent" />

            <div className="relative z-10 w-full p-8 sm:p-12 lg:p-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
              <div className="lg:col-span-8">
                <p className="text-xs font-semibold tracking-wider text-[#5EEAD4] mb-4">
                  Enterprise Clinical Records · DPDP Act 2023 Compliant
                </p>
                <h1
                  className="font-display font-extrabold tracking-tight text-white leading-[1.04]"
                  style={{ fontSize: "clamp(2.4rem, 4.6vw, 4.25rem)", textWrap: "balance" }}
                >
                  Next-generation clinical records, engineered to never fail.
                </h1>
                <p className="mt-5 text-base leading-relaxed text-[#D0DDE0] max-w-[54ch]">
                  Unified patient registries, automated drug-allergy cross-checking, AES-256-GCM
                  encrypted lab reports, SHA-256 hash-chained audit logs, and an embedded clinical
                  AI assistant built for modern care teams.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <button
                    onClick={() => openPortal(systemStatus.requiresFirstRunSetup ? "setup" : "staff")}
                    className="inline-flex items-center gap-2.5 px-6 py-3.5 text-sm font-bold text-[#051412] bg-[#2DD4BF] hover:bg-[#5EEAD4] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {systemStatus.requiresFirstRunSetup ? "Claim Admin Workspace" : "Launch Clinical Console"}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => openPortal("patient")}
                    className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold text-white bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/20 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Patient OTP Portal
                  </button>
                </div>
              </div>

              <div className="lg:col-span-4 hidden lg:flex justify-end">
                <div className="bg-[#091417]/75 backdrop-blur-xl border border-white/12 rounded-xl p-5 max-w-[290px]">
                  <img
                    src={ASSETS.aiCore}
                    alt="Sculptural glass and brushed titanium AI core prism"
                    referrerPolicy="no-referrer"
                    className="w-full h-36 object-cover rounded-lg mb-4"
                  />
                  <p className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#2DD4BF]" />
                    PulseVault AI Embedded
                  </p>
                  <p className="text-xs text-[#9BB0B6] mt-1 leading-relaxed">
                    Role-aware clinical Q&A, pharmacology cross-checks, and workflow guidance streaming in every workspace.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* 4-column Architectural Proof Strip */}
          <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { value: "7 Modules", label: "Auth, RBAC, Registry, Visits, Vault, Audit" },
              { value: "AES-256-GCM", label: "Per-file DEK encryption & blind mobile index" },
              { value: "SHA-256", label: "Tamper-evident append-only audit chain" },
              { value: "HTTP 422", label: "Non-skippable drug-allergy safety gate" },
            ].map((s) => (
              <div
                key={s.value}
                className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-xl p-5"
              >
                <p className="font-mono text-xl font-semibold text-[#0B5E56] dark:text-[#2DD4BF] tabular-nums">
                  {s.value}
                </p>
                <p className="text-xs text-[#43555B] dark:text-[#8BA3A9] mt-1.5 leading-relaxed">
                  {s.label}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Inline Access Portal — Dark Slate Studio Styling */}
        <section id="access-portal" className="max-w-[1360px] mx-auto px-6 lg:px-10 py-10">
          <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
            {/* Editorial vertical portrait scene */}
            <div className="lg:col-span-5 relative min-h-[300px] lg:min-h-[560px] bg-[#071012]">
              <img
                src={ASSETS.loginSuite}
                alt="Moody minimalist physician desk with matte black stethoscope and tablet"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#050B0D]/90 via-[#050B0D]/30 to-transparent" />
              <div className="absolute bottom-7 left-7 right-7">
                <p className="text-xs font-semibold tracking-wide text-[#5EEAD4] mb-2.5">
                  Zero-Trust Clinical Access
                </p>
                <div className="bg-[#071012]/72 backdrop-blur-md border border-white/12 rounded-xl p-4 space-y-2">
                  <p className="font-display text-base font-bold text-white leading-snug">
                    Every record view, prescription override, and emergency grant is verified and cryptographically logged.
                  </p>
                  <p className="text-xs text-[#A7BDC2] leading-relaxed">
                    Protected by sliding inactivity timeouts, live role enforcement, and field-level AES-256-GCM encryption.
                  </p>
                </div>
              </div>
            </div>

            {/* Auth Form Pane */}
            <div className="lg:col-span-7 p-7 sm:p-10 lg:p-12 flex flex-col justify-center">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#E9EEF0] dark:border-[#1A2B2F]">
                <div>
                  <h2 className="font-display text-2xl font-bold tracking-tight text-[#0F1D21] dark:text-white">
                    {tab === "setup"
                      ? "Initialize Admin Account"
                      : tab === "patient"
                      ? "Patient Self-Service OTP"
                      : "Staff Sign In"}
                  </h2>
                  <p className="text-sm text-[#43555B] dark:text-[#8BA3A9] mt-1">
                    {tab === "setup"
                      ? "Create the primary administrator password once to unlock the clinical console."
                      : tab === "patient"
                      ? "Read-only access to your prescriptions, labs, and health timeline."
                      : "Role-verified access with 5-attempt lockout protection."}
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-[#EEF2F3] dark:bg-[#132226] rounded-lg">
                  {systemStatus.requiresFirstRunSetup && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab("setup");
                        setErrorMsg(null);
                      }}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        tab === "setup"
                          ? "bg-white dark:bg-[#0B5E56] text-[#0F1D21] dark:text-white shadow-sm"
                          : "text-[#43555B] dark:text-[#8BA3A9]"
                      }`}
                    >
                      Admin Setup
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setTab("staff");
                      setErrorMsg(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      tab === "staff"
                        ? "bg-white dark:bg-[#0B5E56] text-[#0F1D21] dark:text-white shadow-sm"
                        : "text-[#43555B] dark:text-[#8BA3A9]"
                    }`}
                  >
                    Staff Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab("patient");
                      setErrorMsg(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      tab === "patient"
                        ? "bg-white dark:bg-[#0B5E56] text-[#0F1D21] dark:text-white shadow-sm"
                        : "text-[#43555B] dark:text-[#8BA3A9]"
                    }`}
                  >
                    Patient OTP
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div className="mt-5 p-3.5 rounded-lg bg-[#FEF2F2] dark:bg-[#2A1012] border border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5] text-sm flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div className="mt-5 p-3.5 rounded-lg bg-[#F0FDF4] dark:bg-[#0A251B] border border-[#BBF7D0] dark:border-[#14532D] text-[#15803D] dark:text-[#86EFAC] text-sm flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {tab === "setup" && systemStatus.requiresFirstRunSetup && (
                <form onSubmit={handleBootstrap} className="mt-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-[#F4F7F8] dark:bg-[#111F23] p-4 rounded-xl border border-[#E9EEF0] dark:border-[#1A2B2F]">
                    <div>
                      <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Admin Full Name</p>
                      <p className="font-semibold text-[#0F1D21] dark:text-white mt-0.5">Harshith K N</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Username · Email</p>
                      <p className="font-mono text-xs text-[#0B5E56] dark:text-[#5EEAD4] mt-1">
                        {systemStatus.adminUsername} · {systemStatus.adminEmail}
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1.5">
                      Choose Admin Password (min 8 characters)
                    </label>
                    <div className="relative">
                      <input
                        type={showPwd ? "text" : "password"}
                        value={setupPwd}
                        onChange={(e) => setSetupPwd(e.target.value)}
                        required
                        minLength={8}
                        placeholder="Create a strong password"
                        className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white dark:bg-[#070E10] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#2DD4BF]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64767C] cursor-pointer"
                      >
                        {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1.5">
                      Confirm Password
                    </label>
                    <input
                      type={showPwd ? "text" : "password"}
                      value={setupConfirm}
                      onChange={(e) => setSetupConfirm(e.target.value)}
                      required
                      minLength={8}
                      placeholder="Re-enter password"
                      className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#070E10] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#2DD4BF]"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-sm text-[#43555B] dark:text-[#9BB0B6] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyToStaff}
                      onChange={(e) => setApplyToStaff(e.target.checked)}
                      className="mt-1 accent-[#14B8A6]"
                    />
                    <span>
                      Also initialize this password for seeded clinical staff (<span className="font-mono text-xs text-[#0B5E56] dark:text-[#5EEAD4]">dr.meera</span>, <span className="font-mono text-xs text-[#0B5E56] dark:text-[#5EEAD4]">dr.arunkumar</span>, <span className="font-mono text-xs text-[#0B5E56] dark:text-[#5EEAD4]">lab.pasha</span>, <span className="font-mono text-xs text-[#0B5E56] dark:text-[#5EEAD4]">desk.rajesh</span>).
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:text-[#051412] dark:hover:bg-[#2DD4BF] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    {loading ? "Securing Workspace..." : "Save Password & Enter Admin Workspace"}
                  </button>
                </form>
              )}

              {tab === "staff" && (
                <form onSubmit={handleStaffLogin} className="mt-6 space-y-5">
                  <div>
                    <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1.5">
                      Username or Email
                    </label>
                    <input
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      required
                      placeholder="username or email"
                      className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#070E10] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#2DD4BF]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPwd ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        placeholder="Enter password"
                        className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white dark:bg-[#070E10] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#2DD4BF]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64767C] cursor-pointer"
                      >
                        {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:text-[#051412] dark:hover:bg-[#2DD4BF] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    {loading ? "Authenticating..." : "Sign In to PulseVault"}
                  </button>

                  <div className="pt-4 border-t border-[#E9EEF0] dark:border-[#1A2B2F]">
                    <p className="text-xs text-[#64767C] dark:text-[#8BA3A9] mb-2.5">Quick-fill staff account:</p>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { label: "Admin", id: "harshithkn" },
                        { label: "Doctor · Dr. Meera", id: "dr.meera" },
                        { label: "Lab · M. Pasha", id: "lab.pasha" },
                        { label: "Desk · Rajesh", id: "desk.rajesh" },
                      ].map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setIdentifier(item.id)}
                          className="px-3 py-1.5 text-xs font-medium text-[#43555B] dark:text-[#B3C5CA] bg-[#F4F7F8] dark:bg-[#132226] hover:bg-[#E6F2F0] dark:hover:bg-[#1B3338] border border-[#DDE3E6] dark:border-[#22363B] rounded-md transition-colors cursor-pointer"
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </form>
              )}

              {tab === "patient" && (
                <div className="mt-6 space-y-5">
                  {!otpChallengeId ? (
                    <form onSubmit={handleRequestOtp} className="space-y-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] mb-1.5">
                          Patient PHR ID or Mobile Number
                        </label>
                        <input
                          type="text"
                          value={patientContact}
                          onChange={(e) => setPatientContact(e.target.value)}
                          required
                          placeholder="PHR-2026-000101"
                          className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-[#070E10] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full px-5 py-3 text-sm font-bold text-white bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:text-[#051412] rounded-xl cursor-pointer"
                      >
                        {loading ? "Generating OTP..." : "Request 6-Digit Verification Code"}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyOtp} className="space-y-4">
                      {devPreviewOtp && (
                        <div className="p-3.5 rounded-xl bg-[#FFFBEB] dark:bg-[#2A200B] border border-[#FDE68A] dark:border-[#78350F] text-[#92400E] dark:text-[#FCD34D] text-sm">
                          <p className="text-xs">Sandbox SMS Preview ({otpMasked})</p>
                          <p className="font-mono text-2xl font-bold tracking-[0.25em] mt-1 tabular-nums">
                            {devPreviewOtp}
                          </p>
                        </div>
                      )}
                      <input
                        type="text"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        required
                        maxLength={6}
                        placeholder="000000"
                        className="w-full px-3.5 py-3 text-center text-xl font-mono tracking-[0.35em] bg-white dark:bg-[#070E10] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg tabular-nums"
                      />
                      <div className="flex gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setOtpChallengeId(null);
                            setOtpCode("");
                            setDevPreviewOtp(null);
                          }}
                          className="px-4 py-2.5 text-sm font-medium bg-[#EEF2F3] dark:bg-[#132226] rounded-lg cursor-pointer"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={loading || otpCode.length !== 6}
                          className="flex-1 px-5 py-2.5 text-sm font-bold text-white bg-[#0B5E56] dark:bg-[#14B8A6] dark:text-[#051412] rounded-lg cursor-pointer"
                        >
                          Verify & Open Record
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Interactive Drug-Allergy Safety Demo */}
        <section id="safety-lab" className="max-w-[1360px] mx-auto px-6 lg:px-10 py-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-5 bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-8 flex flex-col justify-between">
              <div>
                <p className="text-xs font-semibold text-[#0B5E56] dark:text-[#2DD4BF]">
                  Live Interactive Preview
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mt-2 text-[#0F1D21] dark:text-white">
                  Test the Allergy Cross-Check Engine.
                </h2>
                <p className="text-sm text-[#43555B] dark:text-[#8BA3A9] mt-3 leading-relaxed">
                  Select a prescription below to simulate how PulseVault evaluates pharmacological drug
                  classes against a patient’s recorded allergy profile before allowing a clinical save.
                </p>
              </div>
              <div className="mt-6 space-y-2">
                {SAFETY_SIM_DRUGS.map((item, i) => (
                  <button
                    key={item.drug}
                    type="button"
                    onClick={() => setSimIndex(i)}
                    className={`w-full text-left px-4 py-3 rounded-xl border text-sm font-medium transition-colors flex items-center justify-between cursor-pointer ${
                      simIndex === i
                        ? "bg-[#E6F2F0] dark:bg-[#122926] border-[#0B5E56] dark:border-[#2DD4BF] text-[#0F1D21] dark:text-white"
                        : "bg-[#F4F7F8] dark:bg-[#091215] border-[#DDE3E6] dark:border-[#1A2B2F] text-[#43555B] dark:text-[#8BA3A9] hover:border-[#0B5E56]/40"
                    }`}
                  >
                    <span>{item.drug}</span>
                    <span className="font-mono text-xs">{item.className}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-8 flex flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-[#E9EEF0] dark:border-[#1A2B2F]">
                  <div>
                    <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Evaluating Prescription</p>
                    <p className="font-display text-xl font-bold text-[#0F1D21] dark:text-white mt-0.5">
                      {sim.drug}
                    </p>
                  </div>
                  <span
                    className={`font-mono text-xs font-bold px-3 py-1.5 rounded-md ${
                      sim.blocked
                        ? "bg-[#FEF2F2] dark:bg-[#2A1012] text-[#B91C1C] dark:text-[#FCA5A5] border border-[#FECACA] dark:border-[#7F1D1D]"
                        : "bg-[#F0FDF4] dark:bg-[#0A251B] text-[#15803D] dark:text-[#86EFAC] border border-[#BBF7D0] dark:border-[#14532D]"
                    }`}
                  >
                    {sim.blocked ? "HTTP 422 · BLOCKED" : "HTTP 200 · SAFE"}
                  </span>
                </div>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                  <div className="p-4 rounded-xl bg-[#F4F7F8] dark:bg-[#091215] border border-[#E9EEF0] dark:border-[#1A2B2F]">
                    <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Matched Class</p>
                    <p className="font-semibold text-[#0F1D21] dark:text-white mt-1">{sim.className}</p>
                  </div>
                  <div className="p-4 rounded-xl bg-[#F4F7F8] dark:bg-[#091215] border border-[#E9EEF0] dark:border-[#1A2B2F]">
                    <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Allergy Profile</p>
                    <p className="font-semibold text-[#0F1D21] dark:text-white mt-1">{sim.allergen}</p>
                  </div>
                  <div className="p-4 rounded-xl bg-[#F4F7F8] dark:bg-[#091215] border border-[#E9EEF0] dark:border-[#1A2B2F]">
                    <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Severity</p>
                    <p className={`font-semibold mt-1 ${sim.blocked ? "text-[#B91C1C] dark:text-[#FCA5A5]" : "text-[#15803D] dark:text-[#86EFAC]"}`}>
                      {sim.severity}
                    </p>
                  </div>
                </div>

                <p className="mt-6 text-sm leading-relaxed text-[#43555B] dark:text-[#B3C5CA] p-5 rounded-xl bg-[#F4F7F8] dark:bg-[#091215] border border-[#E9EEF0] dark:border-[#1A2B2F]">
                  {sim.note}
                </p>
              </div>

              <div className="mt-6 pt-5 border-t border-[#E9EEF0] dark:border-[#1A2B2F] flex items-center justify-between text-xs text-[#64767C] dark:text-[#8BA3A9]">
                <span>Silent dismissal disabled by safety policy</span>
                <span className="font-mono">Allergy Safety Engine</span>
              </div>
            </div>
          </div>
        </section>

        {/* Encryption Vault & Interactive 7-Module Explorer */}
        <section id="vault-showcase" className="max-w-[1360px] mx-auto px-6 lg:px-10 py-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-[#DDE3E6] dark:border-[#1A2B2F] min-h-[340px] bg-[#071012]">
              <img
                src={ASSETS.labVault}
                alt="Layered translucent emerald glass and dark aluminum cryptographic vault"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#050B0D]/90 via-[#050B0D]/25 to-transparent" />
              <div className="absolute bottom-7 left-7 right-7 text-white">
                <p className="text-xs font-semibold text-[#5EEAD4]">Zero-Trust File Vault</p>
                <h3 className="font-display text-2xl font-bold mt-1">
                  AES-256-GCM envelope encryption with magic-byte validation.
                </h3>
                <p className="text-sm text-[#C3D2D6] mt-2 leading-relaxed">
                  Spoofed executables renamed to PDF are rejected via raw binary headers before storage. Every valid document receives a unique wrapped Data Encryption Key.
                </p>
              </div>
            </div>

            <div id="modules" className="lg:col-span-6 bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-7 flex flex-col justify-between">
              <div>
                <p className="text-xs font-semibold text-[#0B5E56] dark:text-[#2DD4BF]">
                  7 Core Clinical Modules
                </p>
                <h2 className="font-display text-2xl font-bold text-[#0F1D21] dark:text-white mt-1.5">
                  Interactive Architecture Explorer
                </h2>

                <div className="mt-5 flex flex-wrap gap-1.5">
                  {MODULES.map((m, idx) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setActiveMod(idx)}
                      className={`px-3 py-1.5 text-xs font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                        activeMod === idx
                          ? "bg-[#0B5E56] dark:bg-[#14B8A6] text-white dark:text-[#051412]"
                          : "bg-[#EEF2F3] dark:bg-[#132226] text-[#43555B] dark:text-[#8BA3A9] hover:text-[#0F1D21] dark:hover:text-white"
                      }`}
                    >
                      {m.id}
                    </button>
                  ))}
                </div>

                <div className="mt-6 p-6 rounded-xl bg-[#F4F7F8] dark:bg-[#091215] border border-[#E9EEF0] dark:border-[#1A2B2F]">
                  <p className="font-mono text-xs text-[#0B5E56] dark:text-[#5EEAD4]">
                    {MODULES[activeMod].id}
                  </p>
                  <h3 className="font-display text-xl font-bold text-[#0F1D21] dark:text-white mt-1">
                    {MODULES[activeMod].title}
                  </h3>
                  <p className="text-sm text-[#43555B] dark:text-[#9BB0B6] mt-2.5 leading-relaxed">
                    {MODULES[activeMod].desc}
                  </p>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-4 pt-4 border-t border-[#E9EEF0] dark:border-[#1A2B2F] text-xs text-[#43555B] dark:text-[#8BA3A9]">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#0B5E56] dark:text-[#2DD4BF]" />
                  <span>Fail-closed RBAC middleware</span>
                </div>
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#0B5E56] dark:text-[#2DD4BF]" />
                  <span>Printable A4 PDF summaries</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Clinical Governance & Trust Section */}
        <section id="governance" className="max-w-[1360px] mx-auto px-6 lg:px-10 py-10 pb-20">
          <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-8 lg:p-10">
            <div className="max-w-2xl mb-8">
              <p className="text-xs font-semibold text-[#0B5E56] dark:text-[#2DD4BF]">
                Clinical Governance & Compliance
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mt-2 text-[#0F1D21] dark:text-white">
                Built for regulated hospital environments.
              </h2>
              <p className="text-sm text-[#43555B] dark:text-[#9BB0B6] mt-2.5 leading-relaxed">
                Every workflow enforces least-privilege access, patient privacy consent, and tamper-evident traceability by default.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {[
                {
                  icon: <ShieldCheck className="w-5 h-5 text-[#0B5E56] dark:text-[#2DD4BF]" />,
                  title: "Live Role Enforcement",
                  desc: "Permission updates take effect on the very next request. Emergency Break-Glass elevation always requires clinical justification and post-hoc compliance sign-off.",
                },
                {
                  icon: <Lock className="w-5 h-5 text-[#0B5E56] dark:text-[#2DD4BF]" />,
                  title: "Field & File Encryption",
                  desc: "Sensitive demographics, phone numbers, and uploaded lab reports are encrypted at rest with AES-256-GCM and verified via raw binary file signatures.",
                },
                {
                  icon: <FileText className="w-5 h-5 text-[#0B5E56] dark:text-[#2DD4BF]" />,
                  title: "Immutable Audit Chain",
                  desc: "Every read, prescription override, export, and admin change appends to a SHA-256 hash-chained ledger with automatic PHI redaction.",
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="p-6 rounded-xl bg-[#F4F7F8] dark:bg-[#091215] border border-[#E9EEF0] dark:border-[#1A2B2F]"
                >
                  <div className="w-10 h-10 rounded-lg bg-[#E6F2F0] dark:bg-[#0D2E2B] flex items-center justify-center mb-4">
                    {item.icon}
                  </div>
                  <h3 className="font-display text-base font-bold text-[#0F1D21] dark:text-white">
                    {item.title}
                  </h3>
                  <p className="text-xs text-[#43555B] dark:text-[#9BB0B6] mt-2 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#DDE3E6] dark:border-[#1A2B2F] bg-white dark:bg-[#091114]">
        <div className="max-w-[1360px] mx-auto px-6 lg:px-10 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#64767C] dark:text-[#7E969C]">
          <span>PulseVault PHRMS · Clinical Health Record Platform</span>
          <span>DPDP Act 2023 · AES-256-GCM · SHA-256 Audit Ledger</span>
        </div>
      </footer>
    </div>
  );
}
