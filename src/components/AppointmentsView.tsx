import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CalendarPlus, Bell, X, LayoutGrid, List } from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import type { AppointmentItem, DoctorSummary, PatientView, UserProfile } from "../lib/types";

interface AppointmentsViewProps {
  user: UserProfile;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

function defaultFutureSlot(): string {
  const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AppointmentsView({ user, onNotify }: AppointmentsViewProps) {
  const [items, setItems] = useState<AppointmentItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"calendar" | "table">("calendar");
  const [loading, setLoading] = useState(true);
  const [showBook, setShowBook] = useState(false);
  const [patients, setPatients] = useState<PatientView[]>([]);
  const [doctors, setDoctors] = useState<DoctorSummary[]>([]);
  const [patientId, setPatientId] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const [slotLocal, setSlotLocal] = useState(defaultFutureSlot());
  const [reason, setReason] = useState("");
  const [bookError, setBookError] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ appointments: AppointmentItem[] }>(`/api/appointments?status=${statusFilter}`);
      setItems(res.appointments);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Failed to load appointments", "error");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, onNotify]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (user.role === "PATIENT") return;
    apiRequest<{ items: PatientView[] }>("/api/patients")
      .then((res) => { setPatients(res.items); if (res.items[0]) setPatientId(res.items[0].patientId); })
      .catch(() => {});
    apiRequest<{ doctors: DoctorSummary[] }>("/api/staff/doctors")
      .then((res) => { setDoctors(res.doctors); if (res.doctors[0]) setDoctorId(res.doctors[0].id); })
      .catch(() => {});
  }, [user.role]);

  const handleBook = async (e: FormEvent) => {
    e.preventDefault();
    setBookError(null);
    try {
      await apiRequest("/api/appointments", {
        method: "POST",
        body: JSON.stringify({ patientId, doctorId, slotStart: new Date(slotLocal).toISOString(), reason }),
      });
      onNotify("Appointment booked with atomic slot-conflict protection.");
      setShowBook(false);
      setReason("");
      void load();
    } catch (err) {
      setBookError(err instanceof ApiError ? err.message : "Booking failed.");
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await apiRequest(`/api/appointments/${id}/cancel`, {
        method: "PATCH",
        body: JSON.stringify({ reason: "Cancelled from schedule console" }),
      });
      onNotify("Appointment cancelled and doctor slot freed.");
      void load();
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Could not cancel", "error");
    }
  };

  const handleSweepReminders = async () => {
    setSweeping(true);
    try {
      const res = await apiRequest<{ sent: number }>("/api/appointments/reminders/sweep", { method: "POST" });
      onNotify(res.sent > 0 ? `Dispatched ${res.sent} 24-hour reminder(s).` : "No un-reminded appointments due within 24 hours.");
      void load();
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Reminder sweep failed", "error");
    } finally {
      setSweeping(false);
    }
  };

  const canBook = user.role === "ADMIN" || user.role === "RECEPTIONIST" || user.role === "DOCTOR";

  // Group items by date for the visual calendar grid
  const groupedByDay = items.reduce<Record<string, AppointmentItem[]>>((acc, a) => {
    const dayKey = new Date(a.slotStart).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
    if (!acc[dayKey]) acc[dayKey] = [];
    acc[dayKey].push(a);
    return acc;
  }, {});

  const inputCls = "w-full px-3 py-2 text-sm bg-white dark:bg-[#070E10] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg";

  return (
    <div className="space-y-6 animate-panel">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F1D21] dark:text-white">
            Appointments & Reminders
          </h1>
          <p className="text-sm text-[#43555B] dark:text-[#8BA3A9] mt-1">
            15-minute slot conflict prevention and idempotent 24-hour reminder sweeps.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {user.role !== "PATIENT" && (
            <button onClick={() => void handleSweepReminders()} disabled={sweeping} className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0F1D21] dark:text-white bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-lg cursor-pointer">
              <Bell className="w-4 h-4 text-[#0B5E56] dark:text-[#2DD4BF]" />
              {sweeping ? "Running..." : "24h Reminder Sweep"}
            </button>
          )}
          {canBook && (
            <button onClick={() => { setBookError(null); setShowBook(true); }} className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-[#0B5E56] dark:bg-[#14B8A6] dark:text-[#051412] rounded-lg cursor-pointer">
              <CalendarPlus className="w-4 h-4" />
              Book Slot
            </button>
          )}
        </div>
      </div>

      {/* Filters + Calendar/Table toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EEF2F3] dark:bg-[#111F23] rounded-lg">
          {["ALL", "BOOKED", "RESCHEDULED", "COMPLETED", "CANCELLED"].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                statusFilter === s
                  ? "bg-white dark:bg-[#0B5E56] text-[#0F1D21] dark:text-white shadow-sm"
                  : "text-[#43555B] dark:text-[#8BA3A9]"
              }`}
            >
              {s === "ALL" ? "All" : s.charAt(0) + s.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-[#EEF2F3] dark:bg-[#111F23] rounded-lg">
          <button
            type="button"
            onClick={() => setViewMode("calendar")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              viewMode === "calendar"
                ? "bg-white dark:bg-[#0B5E56] text-[#0F1D21] dark:text-white shadow-sm"
                : "text-[#43555B] dark:text-[#8BA3A9]"
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" /> Calendar
          </button>
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              viewMode === "table"
                ? "bg-white dark:bg-[#0B5E56] text-[#0F1D21] dark:text-white shadow-sm"
                : "text-[#43555B] dark:text-[#8BA3A9]"
            }`}
          >
            <List className="w-3.5 h-3.5" /> Table
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-[#64767C] dark:text-[#8BA3A9]">Loading schedule...</div>
      ) : viewMode === "calendar" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {Object.keys(groupedByDay).length === 0 ? (
            <div className="col-span-full py-12 text-center text-sm text-[#64767C] dark:text-[#8BA3A9] bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl">
              No appointments scheduled in this filter.
            </div>
          ) : (
            Object.entries(groupedByDay).map(([day, list]) => (
              <div key={day} className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between pb-3 border-b border-[#E9EEF0] dark:border-[#1A2B2F]">
                  <h2 className="font-display text-sm font-bold text-[#0F1D21] dark:text-white">{day}</h2>
                  <span className="font-mono text-xs text-[#0B5E56] dark:text-[#2DD4BF] tabular-nums">
                    {list.length} slot(s)
                  </span>
                </div>
                <div className="space-y-3">
                  {list.map((a) => (
                    <div key={a.id} className="p-3.5 rounded-xl bg-[#F4F7F8] dark:bg-[#091215] border border-[#E9EEF0] dark:border-[#1A2B2F] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[#0B5E56] dark:text-[#5EEAD4] tabular-nums">
                          {new Date(a.slotStart).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                        <span className={`text-[11px] font-semibold ${a.status === "CANCELLED" ? "text-[#B91C1C] dark:text-[#FCA5A5]" : "text-[#43555B] dark:text-[#9BB0B6]"}`}>
                          {a.status}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-[#0F1D21] dark:text-white">{a.patientName}</p>
                      <p className="text-xs text-[#64767C] dark:text-[#8BA3A9]">{a.doctorName} · {a.department}</p>
                      <p className="text-xs text-[#43555B] dark:text-[#B3C5CA]">{a.reason}</p>
                      <div className="pt-1 flex items-center justify-between text-[11px] text-[#64767C] dark:text-[#7E969C]">
                        <span>{a.reminderSentAt ? "Reminder sent" : "Reminder pending"}</span>
                        {canBook && ["BOOKED", "RESCHEDULED"].includes(a.status) && (
                          <button onClick={() => void handleCancel(a.id)} className="font-semibold text-[#B91C1C] dark:text-[#FCA5A5] hover:underline cursor-pointer">
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9EEF0] dark:border-[#1A2B2F] text-[11px] font-semibold text-[#64767C] dark:text-[#8BA3A9] bg-[#F4F7F8] dark:bg-[#091215]">
                  <th className="py-3 px-5">Scheduled Slot</th>
                  <th className="py-3 px-5">Patient</th>
                  <th className="py-3 px-5">Doctor · Dept</th>
                  <th className="py-3 px-5">Reason</th>
                  <th className="py-3 px-5">Status</th>
                  <th className="py-3 px-5">24h Reminder</th>
                  {canBook && <th className="py-3 px-5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9EEF0] dark:divide-[#162529] text-sm">
                {items.map((a) => (
                  <tr key={a.id} className="hover:bg-[#F4F7F8]/80 dark:hover:bg-[#111F23]">
                    <td className="py-3.5 px-5 font-mono text-xs tabular-nums whitespace-nowrap">
                      {new Date(a.slotStart).toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td className="py-3.5 px-5">
                      <p className="font-semibold text-[#0F1D21] dark:text-white">{a.patientName}</p>
                      <p className="font-mono text-[11px] text-[#0B5E56] dark:text-[#2DD4BF] tabular-nums">{a.patientId}</p>
                    </td>
                    <td className="py-3.5 px-5 text-xs">
                      <p className="font-semibold text-sm text-[#0F1D21] dark:text-white">{a.doctorName}</p>
                      <p className="text-[#64767C] dark:text-[#8BA3A9]">{a.department}</p>
                    </td>
                    <td className="py-3.5 px-5 text-xs text-[#43555B] dark:text-[#B3C5CA] max-w-[220px]">{a.reason}</td>
                    <td className="py-3.5 px-5 text-xs font-medium">{a.status}</td>
                    <td className="py-3.5 px-5 text-xs text-[#64767C] dark:text-[#8BA3A9] tabular-nums">
                      {a.reminderSentAt ? "Sent" : "Pending"}
                    </td>
                    {canBook && (
                      <td className="py-3.5 px-5 text-right">
                        {["BOOKED", "RESCHEDULED"].includes(a.status) && (
                          <button onClick={() => void handleCancel(a.id)} className="text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5] hover:underline cursor-pointer">
                            Cancel
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showBook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050B0D]/60 backdrop-blur-sm">
          <form onSubmit={handleBook} className="w-full max-w-md bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1E3338] rounded-2xl p-6 space-y-4 animate-panel">
            <div className="flex items-start justify-between">
              <h2 className="font-display text-lg font-bold text-[#0F1D21] dark:text-white">Book 15-Minute Slot</h2>
              <button type="button" onClick={() => setShowBook(false)} className="text-[#64767C] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {bookError && <div className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2A1012] text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{bookError}</div>}
            <select required value={patientId} onChange={(e) => setPatientId(e.target.value)} className={inputCls}>
              {patients.map((p) => <option key={p.patientId} value={p.patientId}>{p.fullName} ({p.patientId})</option>)}
            </select>
            <select required value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className={inputCls}>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.fullName} · {d.department}</option>)}
            </select>
            <input type="datetime-local" required value={slotLocal} onChange={(e) => setSlotLocal(e.target.value)} className={inputCls} />
            <input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Consultation reason" className={inputCls} />
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setShowBook(false)} className="px-4 py-2 text-sm bg-[#EEF2F3] dark:bg-[#132226] rounded-lg cursor-pointer">Cancel</button>
              <button type="submit" className="px-5 py-2 text-sm font-bold text-white bg-[#0B5E56] dark:bg-[#14B8A6] dark:text-[#051412] rounded-lg cursor-pointer">Confirm Slot</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
