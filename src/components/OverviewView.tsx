import { useEffect, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { ArrowUpRight, AlertTriangle, ShieldCheck, MessageSquare } from "lucide-react";
import { apiRequest } from "../lib/api";
import { ASSETS, type OverviewResponse, type UserProfile } from "../lib/types";

interface OverviewViewProps {
  user: UserProfile;
  darkMode: boolean;
  onNavigate: (view: string) => void;
  onOpenAi: () => void;
}

export default function OverviewView({ user, darkMode, onNavigate, onOpenAi }: OverviewViewProps) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest<OverviewResponse>("/api/reports/overview")
      .then((res) => {
        if (active) setData(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="h-44 rounded-2xl bg-[#E9EEF0] dark:bg-[#111F23] animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 rounded-xl bg-[#E9EEF0] dark:bg-[#111F23] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const axisColor = darkMode ? "#8BA3A9" : "#64767C";
  const gridColor = darkMode ? "#1A2B2F" : "#E9EEF0";
  const accentColor = darkMode ? "#2DD4BF" : "#0B5E56";
  const tooltipStyle = darkMode
    ? { backgroundColor: "#0C1619", border: "1px solid #22363B", borderRadius: 10, fontSize: 12, color: "#ECF3F4" }
    : { backgroundColor: "#FFFFFF", border: "1px solid #DDE3E6", borderRadius: 10, fontSize: 12, color: "#0F1D21" };

  const kpis = [
    { label: "Active Patients", value: data.kpis.activePatients, sub: "AES-256-GCM registry", target: "patients" },
    { label: "Upcoming Slots", value: data.kpis.upcomingAppointments, sub: `${data.kpis.dueReminders} due for 24h reminder`, target: "appointments" },
    { label: "Finalized Visits", value: data.kpis.totalVisits, sub: `${data.kpis.allergyOverrides} allergy override(s)`, target: user.role === "RECEPTIONIST" ? "appointments" : "consultations" },
    { label: "Encrypted Lab Files", value: data.kpis.encryptedDocuments, sub: "Envelope-encrypted vault", target: user.role === "RECEPTIONIST" ? "patients" : "vault" },
  ];

  return (
    <div className="space-y-7 animate-panel">
      {/* Cinematic Twilight Atrium Header */}
      <div className="relative rounded-2xl overflow-hidden border border-[#DDE3E6] dark:border-[#1E3338] bg-[#071012] min-h-[196px] flex items-end">
        <img
          src={ASSETS.heroAtrium}
          alt="PulseVault clinical sanctuary atrium"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#050B0D]/92 via-[#050B0D]/68 to-[#050B0D]/25" />
        <div className="relative z-10 w-full p-6 sm:p-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#5EEAD4]">
              {user.role.replace("_", " ")} Workspace · {user.department}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight mt-1">
              Welcome back, {user.fullName}
            </h1>
            <p className="text-sm text-[#C3D2D6] mt-1.5 flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[#2DD4BF] shrink-0" />
              <span>Encrypted clinical records, live allergy safety checks, and audited care workflows.</span>
            </p>
          </div>
          <button
            onClick={onOpenAi}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-[#051412] bg-[#2DD4BF] hover:bg-[#5EEAD4] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
            Ask AI Assistant
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onNavigate(item.target)}
            className="text-left bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] hover:border-[#0B5E56]/60 dark:hover:border-[#2DD4BF]/60 rounded-xl p-5 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#64767C] dark:text-[#8BA3A9]">{item.label}</span>
              <ArrowUpRight className="w-4 h-4 text-[#9FB0B5] dark:text-[#4F686E] group-hover:text-[#0B5E56] dark:group-hover:text-[#2DD4BF] transition-colors" />
            </div>
            <p className="font-mono text-3xl font-semibold text-[#0F1D21] dark:text-white mt-2.5 tabular-nums">
              {item.value}
            </p>
            <p className="text-xs text-[#64767C] dark:text-[#7E969C] mt-1.5">{item.sub}</p>
          </button>
        ))}
      </div>

      {/* Active Break-Glass Alerts */}
      {data.recentAlerts.length > 0 && (
        <div className="bg-[#FEF2F2] dark:bg-[#2A1012] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl p-5">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2 text-[#B91C1C] dark:text-[#FCA5A5]">
              <AlertTriangle className="w-4 h-4" />
              <h2 className="font-display text-sm font-bold">
                Active Emergency Break-Glass Grants ({data.recentAlerts.length})
              </h2>
            </div>
            {user.role === "ADMIN" && (
              <button
                type="button"
                onClick={() => onNavigate("audit")}
                className="text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5] hover:underline cursor-pointer"
              >
                Review in Audit Log
              </button>
            )}
          </div>
          <div className="divide-y divide-[#FECACA]/70 dark:divide-[#7F1D1D]/60">
            {data.recentAlerts.map((a) => (
              <div key={a.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <span className="font-semibold text-[#0F1D21] dark:text-white">{a.doctorName}</span>
                  <span className="text-[#64767C] mx-2">·</span>
                  <span className="font-mono text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{a.patientId}</span>
                  <p className="text-xs text-[#43555B] dark:text-[#E5B8BC] mt-0.5">{a.reason}</p>
                </div>
                <span className="font-mono text-xs text-[#64767C] dark:text-[#D1A3A7] tabular-nums">
                  Expires {new Date(a.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-display text-base font-bold text-[#0F1D21] dark:text-white">
                Daily Clinical Visits
              </h2>
              <p className="text-xs text-[#64767C] dark:text-[#8BA3A9] mt-0.5">Last 14 calendar days</p>
            </div>
            <span className="font-mono text-xs text-[#0B5E56] dark:text-[#2DD4BF] tabular-nums">
              {data.kpis.totalVisits} total
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.charts.dailyVisitsSeries}>
                <defs>
                  <linearGradient id="visitFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={accentColor} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={accentColor} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: axisColor }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: axisColor }} axisLine={false} tickLine={false} width={28} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="visits" stroke={accentColor} strokeWidth={2.5} fill="url(#visitFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-6">
          <div className="mb-5">
            <h2 className="font-display text-base font-bold text-[#0F1D21] dark:text-white">
              Doctor Workload
            </h2>
            <p className="text-xs text-[#64767C] dark:text-[#8BA3A9] mt-0.5">
              Assigned patients vs finalized visits
            </p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.charts.doctorWorkload}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="doctor" tick={{ fontSize: 11, fill: axisColor }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: axisColor }} axisLine={false} tickLine={false} width={28} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="patients" name="Patients" fill={accentColor} radius={[5, 5, 0, 0]} />
                <Bar dataKey="visits" name="Visits" fill={darkMode ? "#1E5F59" : "#8ED6CC"} radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Compliance Strip */}
      <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
        <div>
          <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Chained Audit Events</p>
          <p className="font-mono text-2xl font-semibold text-[#0F1D21] dark:text-white mt-1 tabular-nums">{data.kpis.auditEvents}</p>
        </div>
        <div>
          <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Active Break-Glass</p>
          <p className="font-mono text-2xl font-semibold text-[#0F1D21] dark:text-white mt-1 tabular-nums">{data.kpis.activeBreakGlass}</p>
        </div>
        <div>
          <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Pending Reviews</p>
          <p className="font-mono text-2xl font-semibold text-[#0F1D21] dark:text-white mt-1 tabular-nums">{data.kpis.pendingBreakGlassReview}</p>
        </div>
        <div>
          <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">Locked Staff Accounts</p>
          <p className="font-mono text-2xl font-semibold text-[#0F1D21] dark:text-white mt-1 tabular-nums">{data.kpis.lockedUsers}</p>
        </div>
      </div>
    </div>
  );
}
