import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  LayoutDashboard,
  Users,
  Calendar,
  Stethoscope,
  FolderLock,
  ShieldCheck,
  UserCog,
  MessageSquare,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  Menu,
  X,
  Sun,
  Moon,
} from "lucide-react";
import { apiRequest, setAuthToken, setOnUnauthorized } from "./lib/api";
import type { Role, SystemStatus, UserProfile } from "./lib/types";
import LandingAuthView from "./components/LandingAuthView";
import OverviewView from "./components/OverviewView";
import PatientsView from "./components/PatientsView";
import AppointmentsView from "./components/AppointmentsView";
import ConsultationsView from "./components/ConsultationsView";
import LabVaultView from "./components/LabVaultView";
import AuditAdminView from "./components/AuditAdminView";
import AiChatDrawer from "./components/AiChatDrawer";

type NavItem = {
  id: string;
  label: string;
  icon: ReactNode;
  roles: Role[];
};

const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", icon: <LayoutDashboard className="w-4 h-4" />, roles: ["ADMIN", "DOCTOR", "NURSE_LAB_TECH", "RECEPTIONIST"] },
  { id: "patients", label: "Patients", icon: <Users className="w-4 h-4" />, roles: ["ADMIN", "DOCTOR", "NURSE_LAB_TECH", "RECEPTIONIST", "PATIENT"] },
  { id: "appointments", label: "Appointments", icon: <Calendar className="w-4 h-4" />, roles: ["ADMIN", "DOCTOR", "NURSE_LAB_TECH", "RECEPTIONIST", "PATIENT"] },
  { id: "consultations", label: "Visits & Rx", icon: <Stethoscope className="w-4 h-4" />, roles: ["ADMIN", "DOCTOR", "NURSE_LAB_TECH"] },
  { id: "vault", label: "Lab Vault", icon: <FolderLock className="w-4 h-4" />, roles: ["ADMIN", "DOCTOR", "NURSE_LAB_TECH", "PATIENT"] },
  { id: "audit", label: "Audit & Reports", icon: <ShieldCheck className="w-4 h-4" />, roles: ["ADMIN"] },
  { id: "admin", label: "Staff & Access", icon: <UserCog className="w-4 h-4" />, roles: ["ADMIN"] },
  { id: "ai", label: "AI Assistant", icon: <MessageSquare className="w-4 h-4" />, roles: ["ADMIN", "DOCTOR", "NURSE_LAB_TECH", "RECEPTIONIST", "PATIENT"] },
];

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeView, setActiveView] = useState<string>("overview");
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: "success" | "error" } | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add("dark");
    else root.classList.remove("dark");
  }, [darkMode]);

  const loadStatus = useCallback(() => {
    apiRequest<SystemStatus>("/api/system/status")
      .then((res) => setSystemStatus(res))
      .catch(() => {
        setSystemStatus({
          appName: "PulseVault PHRMS",
          adminName: "Harshith K N",
          adminUsername: "harshithkn",
          adminEmail: "harshithkn2005@gmail.com",
          adminClaimed: false,
          requiresFirstRunSetup: true,
          dbEngine: "local-memory",
          dbName: "phrms",
          aiConfigured: true,
        });
      });
  }, []);

  useEffect(() => {
    loadStatus();
    setOnUnauthorized(() => {
      setAuthToken(null);
      setUser(null);
      setToast({ msg: "Session expired after inactivity. Please sign in again.", tone: "error" });
    });
    return () => setOnUnauthorized(null);
  }, [loadStatus]);

  const notify = useCallback((msg: string, tone: "success" | "error" = "success") => {
    setToast({ msg, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 4500);
  }, []);

  const handleAuthenticated = (token: string, profile: UserProfile) => {
    setAuthToken(token);
    setUser(profile);
    setActiveView(profile.role === "PATIENT" ? "patients" : "overview");
    notify(`Signed in as ${profile.fullName} (${profile.role.replace("_", " ")}).`);
  };

  const handleLogout = async () => {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore logout error
    }
    setAuthToken(null);
    setUser(null);
    setAiDrawerOpen(false);
    setActiveView("overview");
  };

  if (!systemStatus) {
    return (
      <div className="min-h-screen bg-[#070E10] flex items-center justify-center text-sm text-[#8BA3A9]">
        Loading PulseVault PHRMS...
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LandingAuthView
          systemStatus={systemStatus}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onAuthenticated={handleAuthenticated}
          onStatusRefresh={loadStatus}
        />
        {toast && (
          <div
            className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl shadow-xl border text-sm flex items-center gap-2.5 ${
              toast.tone === "error"
                ? "bg-[#FEF2F2] dark:bg-[#2A1012] border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5]"
                : "bg-[#0F1D21] border-[#1E3338] text-white"
            }`}
          >
            {toast.tone === "error" ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0 text-[#2DD4BF]" />}
            <span>{toast.msg}</span>
          </div>
        )}
      </>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const currentTitle = visibleNav.find((n) => n.id === activeView)?.label || "Workspace";

  const sidebarContent = (
    <div className="h-full flex flex-col justify-between bg-white dark:bg-[#091215] border-r border-[#DDE3E6] dark:border-[#1A2B2F]">
      <div>
        <div className="h-16 px-6 flex items-center justify-between border-b border-[#E9EEF0] dark:border-[#1A2B2F]">
          <span className="font-display text-lg font-extrabold tracking-tight text-[#0F1D21] dark:text-white">
            PulseVault
          </span>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-[#64767C] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="p-3.5 space-y-1">
          {visibleNav.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-[#E6F2F0] dark:bg-[#112A27] text-[#0B5E56] dark:text-[#2DD4BF] font-semibold"
                    : "text-[#43555B] dark:text-[#8BA3A9] hover:bg-[#F4F7F8] dark:hover:bg-[#111F23] hover:text-[#0F1D21] dark:hover:text-white"
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-[#E9EEF0] dark:border-[#1A2B2F] space-y-3">
        <div className="flex items-center gap-3">
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.fullName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-lg object-cover border border-[#DDE3E6] dark:border-[#22363B] shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-[#E6F2F0] dark:bg-[#122B28] text-[#0B5E56] dark:text-[#2DD4BF] font-display font-bold text-xs flex items-center justify-center shrink-0">
              {user.fullName
                .split(" ")
                .map((p) => p[0])
                .slice(0, 2)
                .join("")}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#0F1D21] dark:text-white truncate">{user.fullName}</p>
            <p className="text-[11px] text-[#64767C] dark:text-[#8BA3A9] truncate">
              {user.role.replace("_", " ")}
            </p>
          </div>
        </div>
        <button
          onClick={() => void handleLogout()}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#43555B] dark:text-[#9BB0B6] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] bg-[#F4F7F8] dark:bg-[#111F23] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1012] border border-[#DDE3E6] dark:border-[#1E3338] rounded-lg transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F7F8] dark:bg-[#070E10] text-[#0F1D21] dark:text-[#ECF3F4] flex transition-colors">
      <aside className="hidden lg:block w-[252px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[260px] h-full">{sidebarContent}</div>
          <div className="flex-1 bg-[#050B0D]/55" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-16 bg-[#F4F7F8]/88 dark:bg-[#070E10]/88 backdrop-blur-xl border-b border-[#DDE3E6] dark:border-[#1A2B2F] px-5 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 text-[#43555B] dark:text-[#9BB0B6] hover:bg-[#EEF2F3] dark:hover:bg-[#132226] rounded-lg cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <p className="text-sm text-[#64767C] dark:text-[#8BA3A9] truncate">
              PulseVault <span className="mx-1.5 text-[#9FB0B5] dark:text-[#425A60]">/</span>{" "}
              <span className="font-semibold text-[#0F1D21] dark:text-white">{currentTitle}</span>
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle theme"
              className="p-2 rounded-lg text-[#43555B] dark:text-[#9BB0B6] hover:bg-[#E6ECEE] dark:hover:bg-[#132226] transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {activeView !== "ai" && (
              <button
                onClick={() => setAiDrawerOpen(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-white bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:text-[#051412] dark:hover:bg-[#2DD4BF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                AI Assistant
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 lg:p-8 max-w-[1380px] w-full mx-auto">
          {activeView === "overview" && (
            <OverviewView
              user={user}
              darkMode={darkMode}
              onNavigate={(v) => setActiveView(v)}
              onOpenAi={() => setAiDrawerOpen(true)}
            />
          )}
          {activeView === "patients" && <PatientsView user={user} onNotify={notify} />}
          {activeView === "appointments" && <AppointmentsView user={user} onNotify={notify} />}
          {activeView === "consultations" && <ConsultationsView user={user} onNotify={notify} />}
          {activeView === "vault" && <LabVaultView user={user} onNotify={notify} />}
          {activeView === "audit" && <AuditAdminView mode="audit" onNotify={notify} />}
          {activeView === "admin" && <AuditAdminView mode="admin" onNotify={notify} />}
          {activeView === "ai" && (
            <AiChatDrawer userName={user.fullName} userRole={user.role} mode="page" />
          )}
        </main>
      </div>

      {aiDrawerOpen && activeView !== "ai" && (
        <AiChatDrawer
          userName={user.fullName}
          userRole={user.role}
          mode="panel"
          onClose={() => setAiDrawerOpen(false)}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl shadow-xl border text-sm flex items-center gap-2.5 animate-panel ${
            toast.tone === "error"
              ? "bg-[#FEF2F2] dark:bg-[#2A1012] border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5]"
              : "bg-[#0F1D21] border-[#1E3338] text-white"
          }`}
        >
          {toast.tone === "error" ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#2DD4BF]" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
