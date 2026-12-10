import { useEffect, useMemo, useState } from "react";
import {
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Cloud,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  CaseEventRecord,
  CaseEventType,
  CaseRecord,
  ConsentPurposeRecord,
  GoogleAuthStatus,
  SuggestedHearingDate,
  deleteCaseEvent,
  isTauriRuntime,
  saveCaseEvent,
  suggestCaseHearingDates,
  syncGoogleCalendar,
} from "../lib/tauri";

interface HearingsCalendarViewProps {
  activeCase: CaseRecord | null;
  cases: CaseRecord[];
  events: CaseEventRecord[];
  googleAuth: GoogleAuthStatus | null;
  consents: ConsentPurposeRecord[];
  onRefreshEvents: () => Promise<void>;
  onNavigatePrivacy: () => void;
  onNotify: (msg: string) => void;
}

const EVENT_TYPES: { id: CaseEventType; label: string }[] = [
  { id: "hearing", label: "Court Hearing" },
  { id: "argument", label: "Arguments (Plaintiff / Defence)" },
  { id: "filing", label: "Filing / Reply Deadline" },
  { id: "evidence", label: "Evidence / Cross-Examination" },
  { id: "conference", label: "Client / Counsel Conference" },
];

const REMINDER_OPTIONS = [
  { minutes: 0, label: "None" },
  { minutes: 120, label: "2 hours before" },
  { minutes: 1440, label: "1 day before (24h)" },
  { minutes: 2880, label: "2 days before (48h)" },
  { minutes: 4320, label: "3 days before (72h)" },
  { minutes: 10080, label: "1 week before" },
];

function formatReminderLabel(minutes: number): string {
  return REMINDER_OPTIONS.find((r) => r.minutes === minutes)?.label ?? `${minutes} min before`;
}

function daysBadge(isoDate: string): { label: string; cls: string } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) {
    return { label: isoDate, cls: "badge-navy" };
  }
  const diff = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diff < 0) {
    return { label: `${Math.abs(diff)}d ago`, cls: "badge-navy" };
  }
  if (diff === 0) {
    return { label: "Today", cls: "badge-crimson" };
  }
  if (diff === 1) {
    return { label: "Tomorrow", cls: "badge-amber" };
  }
  if (diff <= 3) {
    return { label: `In ${diff} days`, cls: "badge-gold" };
  }
  return { label: `In ${diff} days`, cls: "badge-emerald" };
}

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function toISODate(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

function startOfWeekMonday(d: Date): Date {
  return addDays(d, -((d.getDay() + 6) % 7));
}

/**
 * Displays scheduled case hearings, argument dates, ledger date suggestions, and Google Calendar reminder sync.
 */
export function HearingsCalendarView({
  activeCase,
  cases,
  events,
  googleAuth,
  consents,
  onRefreshEvents,
  onNavigatePrivacy,
  onNotify,
}: HearingsCalendarViewProps) {
  const [scopeFilter, setScopeFilter] = useState<"active" | "all">("active");
  const [suggestions, setSuggestions] = useState<SuggestedHearingDate[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [caseId, setCaseId] = useState<number>(activeCase?.id ?? cases[0]?.id ?? 1);
  const [title, setTitle] = useState("");
  const [eventType, setEventType] = useState<CaseEventType>("hearing");
  const [eventDate, setEventDate] = useState("");
  const [startTime, setStartTime] = useState("10:30");
  const [endTime, setEndTime] = useState("11:30");
  const [courtHall, setCourtHall] = useState("");
  const [notes, setNotes] = useState("");
  const [primaryReminder, setPrimaryReminder] = useState(2880);
  const [secondaryReminder, setSecondaryReminder] = useState(1440);
  const [syncToCalendar, setSyncToCalendar] = useState(true);
  const [piiMinimized, setPiiMinimized] = useState(true);
  const [busySave, setBusySave] = useState(false);
  const [busySync, setBusySync] = useState(false);
  const [calMode, setCalMode] = useState<"day" | "week" | "month">("month");
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const calendarConsented = consents.some((c) => c.purpose === "google_calendar" && c.consented);

  useEffect(() => {
    if (activeCase && editingId === null) {
      setCaseId(activeCase.id);
    }
  }, [activeCase, editingId]);

  useEffect(() => {
    if (!activeCase || !isTauriRuntime()) {
      setSuggestions([]);
      return;
    }
    suggestCaseHearingDates(activeCase.id)
      .then(setSuggestions)
      .catch(() => setSuggestions([]));
  }, [activeCase]);

  const visibleEvents = useMemo(() => {
    if (scopeFilter === "all" || !activeCase) {
      return events;
    }
    return events.filter((e) => e.case_id === activeCase.id);
  }, [events, scopeFilter, activeCase]);

  const detailDate = selectedDate ?? toISODate(cursorDate);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CaseEventRecord[]>();
    for (const ev of visibleEvents) {
      const list = map.get(ev.event_date) ?? [];
      list.push(ev);
      map.set(ev.event_date, list);
    }
    return map;
  }, [visibleEvents]);

  const monthCells = useMemo(() => {
    const first = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
    const gridStart = startOfWeekMonday(first);
    return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  }, [cursorDate]);

  const weekDays = useMemo(() => {
    const s = startOfWeekMonday(cursorDate);
    return Array.from({ length: 7 }, (_, i) => addDays(s, i));
  }, [cursorDate]);

  const periodLabel = useMemo(() => {
    if (calMode === "month") {
      return cursorDate.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
    }
    if (calMode === "week") {
      const s = startOfWeekMonday(cursorDate);
      const e = addDays(s, 6);
      return `${s.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ${e.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`;
    }
    return new Date(`${detailDate}T00:00:00`).toLocaleDateString("en-IN", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }, [calMode, cursorDate, detailDate]);

  const dayDetailEvents = eventsByDate.get(detailDate) ?? [];

  function navigateCal(dir: number) {
    setSelectedDate(null);
    if (calMode === "month") {
      setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() + dir, 1));
    } else if (calMode === "week") {
      setCursorDate(addDays(cursorDate, dir * 7));
    } else {
      setCursorDate(addDays(cursorDate, dir));
    }
  }

  function goToday() {
    const now = new Date();
    setCursorDate(now);
    setSelectedDate(toISODate(now));
  }

  function resetForm() {
    setEditingId(null);
    setScheduleOpen(false);
    setCaseId(activeCase?.id ?? cases[0]?.id ?? 1);
    setTitle("");
    setEventType("hearing");
    setEventDate("");
    setStartTime("10:30");
    setEndTime("11:30");
    setCourtHall("");
    setNotes("");
    setPrimaryReminder(2880);
    setSecondaryReminder(1440);
    setSyncToCalendar(true);
  }

  function startEdit(ev: CaseEventRecord) {
    setEditingId(ev.id);
    setScheduleOpen(true);
    setCaseId(ev.case_id);
    setTitle(ev.title);
    setEventType(ev.event_type);
    setEventDate(ev.event_date);
    setStartTime(ev.start_time || "10:30");
    setEndTime(ev.end_time || "11:30");
    setCourtHall(ev.court_hall);
    setNotes(ev.notes);
    setPrimaryReminder(ev.reminder_minutes_primary);
    setSecondaryReminder(ev.reminder_minutes_secondary);
    setSyncToCalendar(ev.sync_to_calendar);
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !eventDate.trim()) {
      onNotify("Enter an event title and hearing date.");
      return;
    }
    setBusySave(true);
    try {
      await saveCaseEvent({
        id: editingId,
        case_id: caseId,
        title: title.trim(),
        event_type: eventType,
        event_date: eventDate,
        start_time: startTime,
        end_time: endTime,
        court_hall: courtHall.trim(),
        notes: notes.trim(),
        reminder_minutes_primary: primaryReminder,
        reminder_minutes_secondary: secondaryReminder,
        sync_to_calendar: syncToCalendar,
      });
      await onRefreshEvents();
      onNotify(editingId ? "Hearing updated." : "Hearing scheduled.");
      resetForm();
    } catch (err) {
      onNotify(`Failed to save event: ${String(err)}`);
    } finally {
      setBusySave(false);
    }
  }

  async function handleDelete(eventId: number) {
    try {
      await deleteCaseEvent(eventId);
      await onRefreshEvents();
      if (editingId === eventId) {
        resetForm();
      }
      onNotify("Hearing removed from docket.");
    } catch (err) {
      onNotify(`Delete failed: ${String(err)}`);
    }
  }

  async function handleCalendarSync() {
    if (!googleAuth?.connected) {
      onNotify("Connect your Google account in Privacy & Data first.");
      onNavigatePrivacy();
      return;
    }
    if (!calendarConsented) {
      onNotify("Grant Google Calendar consent in Privacy & Data first.");
      onNavigatePrivacy();
      return;
    }
    setBusySync(true);
    try {
      const report = await syncGoogleCalendar(
        scopeFilter === "active" && activeCase ? activeCase.id : null,
        piiMinimized,
      );
      await onRefreshEvents();
      if (report.errors.length > 0) {
        onNotify(
          `Calendar sync completed with issues: ${report.created} created, ${report.updated} updated (${report.errors[0]})`,
        );
      } else {
        onNotify(
          `Google Calendar synced: ${report.created} created, ${report.updated} updated, ${report.deleted} deleted.`,
        );
      }
    } catch (err) {
      onNotify(`Calendar sync failed: ${String(err)}`);
    } finally {
      setBusySync(false);
    }
  }

  return (
    <div className="screen-stack settings-workspace">
      <div className="workspace-intro"><span className="workspace-kicker">Schedule</span><h2>Hearings &amp; deadlines</h2><p>Manage court appearances, reminders and matter events.</p></div>
      <section className="card gold-top-accent">
        <div className="card-header" style={{ flexWrap: "wrap", gap: "10px" }}>
          <div>
            <h3 className="card-title">Google Calendar &amp; Hearing Reminders</h3>
            <div className="muted-caption">
              Sync hearing dates, argument schedules, and 1–2 day popup &amp; email alerts directly to your Google Calendar
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span className={`badge ${googleAuth?.connected ? "badge-emerald" : "badge-amber"}`}>
              <Cloud size={12} />
              <span>{googleAuth?.connected ? googleAuth.email || "Google Connected" : "Google Not Connected"}</span>
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: "12px", padding: "5px 10px" }}
              onClick={() => {
                resetForm();
                setScheduleOpen(true);
              }}
              title="Open the hearing / argument date scheduler"
            >
              <Plus size={14} />
              <span>Schedule Hearing</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busySync || !isTauriRuntime()}
              onClick={handleCalendarSync}
            >
              <RefreshCw size={15} />
              <span>{busySync ? "Syncing Calendar..." : "Sync to Google Calendar"}</span>
            </button>
          </div>
        </div>
        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={piiMinimized}
                onChange={(e) => setPiiMinimized(e.target.checked)}
              />
              <ShieldCheck size={15} color="var(--emerald)" />
              <span>Minimize client PII in Google Calendar events (DPDP Act 2023 recommended)</span>
            </label>
            {(!googleAuth?.connected || !calendarConsented) && (
              <button type="button" className="btn btn-secondary" style={{ fontSize: "12px" }} onClick={onNavigatePrivacy}>
                Configure Google &amp; Consent
              </button>
            )}
          </div>
        </div>
      </section>

      {scheduleOpen && (
        <div
          className="modal-scrim"
          role="dialog"
          aria-modal="true"
          aria-label="Schedule Hearing or Argument Date"
          onClick={() => setScheduleOpen(false)}
        >
          <section
            className="modal-panel"
            id="hearing-form-card"
            style={{ maxWidth: "640px", maxHeight: "88vh", overflowY: "auto" }}
            onClick={(e) => e.stopPropagation()}
          >
        <div className="card-header">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Plus size={18} color="var(--gold-dark)" />
            <h3 className="card-title">{editingId ? "Edit Scheduled Hearing" : "Schedule Hearing / Argument Date"}</h3>
          </div>
          {editingId && (
            <button type="button" className="btn btn-ghost" onClick={resetForm}>
              Cancel Edit
            </button>
          )}
        </div>
        <form onSubmit={handleSaveEvent} className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {suggestions.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", padding: "10px 12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 600, color: "var(--navy)" }}>
                <Sparkles size={14} color="var(--gold-dark)" />
                <span>Dates detected in {activeCase?.name} ledger (tap to prefill):</span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {suggestions.map((s) => (
                  <button
                    key={s.iso_date}
                    type="button"
                    className="filter-pill"
                    onClick={() => {
                      setEventDate(s.iso_date);
                      if (!title.trim()) {
                        setTitle(`Hearing (${s.doc_title})`);
                      }
                    }}
                  >
                    <span>{s.iso_date}</span>
                    <span className="filter-pill-count">{s.doc_title.slice(0, 18)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px" }}>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>Case Matter</label>
              <select
                className="select-field"
                value={caseId}
                onChange={(e) => setCaseId(Number(e.target.value))}
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>Stage / Type</label>
              <select
                className="select-field"
                value={eventType}
                onChange={(e) => setEventType(e.target.value as CaseEventType)}
              >
                {EVENT_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>Title / Purpose</label>
              <input
                className="input-field"
                placeholder="e.g., Plaintiff Arguments — Injunction IA"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "12px" }}>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>Date</label>
              <input
                type="date"
                className="input-field"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                required
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>Start Time</label>
              <input
                type="time"
                className="input-field"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>End Time</label>
              <input
                type="time"
                className="input-field"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>Court Hall / Bench</label>
              <input
                className="input-field"
                placeholder="e.g., Courtroom 4, High Court"
                value={courtHall}
                onChange={(e) => setCourtHall(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px" }}>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>Primary Alert (Popup + Email)</label>
              <select
                className="select-field"
                value={primaryReminder}
                onChange={(e) => setPrimaryReminder(Number(e.target.value))}
              >
                {REMINDER_OPTIONS.map((r) => (
                  <option key={r.minutes} value={r.minutes}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>Follow-up Alert (Popup + Email)</label>
              <select
                className="select-field"
                value={secondaryReminder}
                onChange={(e) => setSecondaryReminder(Number(e.target.value))}
              >
                {REMINDER_OPTIONS.map((r) => (
                  <option key={r.minutes} value={r.minutes}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>Preparation Notes (Synced E2EE across your devices)</label>
            <textarea
              className="textarea-field"
              rows={2}
              placeholder="Points for argument, witnesses, or documents to carry..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={syncToCalendar}
                onChange={(e) => setSyncToCalendar(e.target.checked)}
              />
              <span>Include in Google Calendar sync</span>
            </label>
            <button type="submit" className="btn btn-primary" disabled={busySave || !isTauriRuntime()}>
              <Calendar size={15} />
              <span>{busySave ? "Saving..." : editingId ? "Update Hearing" : "Save Hearing Date"}</span>
            </button>
          </div>
        </form>
          </section>
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
        <div className="filter-pills-row" style={{ margin: 0 }}>
          <button
            type="button"
            className={`filter-pill ${scopeFilter === "active" ? "active" : ""}`}
            onClick={() => setScopeFilter("active")}
          >
            <span>Active Matter</span>
            <span className="filter-pill-count">
              {activeCase ? events.filter((e) => e.case_id === activeCase.id).length : 0}
            </span>
          </button>
          <button
            type="button"
            className={`filter-pill ${scopeFilter === "all" ? "active" : ""}`}
            onClick={() => setScopeFilter("all")}
          >
            <span>All Matters</span>
            <span className="filter-pill-count">{events.length}</span>
          </button>
        </div>
      </div>

      <section className="card">
        <div className="card-header" style={{ flexWrap: "wrap", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary" style={{ fontSize: "12px", padding: "5px 10px" }} onClick={() => navigateCal(-1)} aria-label="Previous period">
              ‹
            </button>
            <button type="button" className="btn btn-secondary" style={{ fontSize: "12px", padding: "5px 10px" }} onClick={goToday}>
              Today
            </button>
            <button type="button" className="btn btn-secondary" style={{ fontSize: "12px", padding: "5px 10px" }} onClick={() => navigateCal(1)} aria-label="Next period">
              ›
            </button>
            <h3 className="card-title" style={{ margin: 0 }}>{periodLabel}</h3>
          </div>
          <div className="filter-pills-row" style={{ margin: 0 }}>
            {(["day", "week", "month"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`filter-pill ${calMode === m ? "active" : ""}`}
                onClick={() => setCalMode(m)}
              >
                <span>{m.charAt(0).toUpperCase() + m.slice(1)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {calMode === "month" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "3px" }}>
              {WEEKDAY_LABELS.map((w) => (
                <div key={w} className="mono-meta" style={{ textAlign: "center", fontWeight: 700, padding: "4px 0" }}>
                  {w}
                </div>
              ))}
              {monthCells.map((d) => {
                const iso = toISODate(d);
                const cellEvents = eventsByDate.get(iso) ?? [];
                const inMonth = d.getMonth() === cursorDate.getMonth();
                const isToday = iso === toISODate(new Date());
                const isSelected = iso === detailDate;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => {
                      setCursorDate(d);
                      setSelectedDate(iso);
                    }}
                    style={{
                      minHeight: "54px",
                      padding: "3px 5px",
                      textAlign: "left",
                      fontSize: "11px",
                      cursor: "pointer",
                      borderRadius: "6px",
                      border: isSelected ? "2px solid var(--gold-dark)" : "1px solid var(--border)",
                      background: isToday ? "#fdf6e3" : inMonth ? "var(--bg-parchment)" : "#f4f1ea",
                      opacity: inMonth ? 1 : 0.55,
                      color: "var(--ink)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "2px",
                      fontFamily: "inherit",
                    }}
                  >
                    <span style={{ fontWeight: isToday ? 800 : 600, color: isToday ? "var(--crimson)" : "var(--navy)" }}>
                      {d.getDate()}
                    </span>
                    {cellEvents.slice(0, 2).map((ev) => (
                      <span
                        key={ev.id}
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          background: ev.event_type === "hearing" ? "#e8eef7" : "#f5ecd8",
                          color: "var(--navy)",
                          borderRadius: "4px",
                          padding: "1px 4px",
                          fontSize: "10px",
                        }}
                      >
                        {ev.title}
                      </span>
                    ))}
                    {cellEvents.length > 2 && (
                      <span className="mono-meta" style={{ fontSize: "9.5px" }}>+{cellEvents.length - 2} more</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {calMode === "week" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "6px" }}>
              {weekDays.map((d) => {
                const iso = toISODate(d);
                const cellEvents = eventsByDate.get(iso) ?? [];
                const isToday = iso === toISODate(new Date());
                const isSelected = iso === detailDate;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => {
                      setCursorDate(d);
                      setSelectedDate(iso);
                    }}
                    style={{
                      minHeight: "140px",
                      padding: "6px",
                      textAlign: "left",
                      cursor: "pointer",
                      borderRadius: "6px",
                      border: isSelected ? "2px solid var(--gold-dark)" : "1px solid var(--border)",
                      background: isToday ? "#fdf6e3" : "var(--bg-parchment)",
                      color: "var(--ink)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontFamily: "inherit",
                    }}
                  >
                    <span className="mono-meta" style={{ fontWeight: 700, color: isToday ? "var(--crimson)" : "var(--navy)", whiteSpace: "nowrap", overflow: "visible", fontSize: "10.5px" }}>
                      {WEEKDAY_LABELS[(d.getDay() + 6) % 7]}
                    </span>
                    <span style={{ fontWeight: 800, fontSize: "13px", color: isToday ? "var(--crimson)" : "var(--navy)" }}>
                      {d.getDate()}
                    </span>
                    {cellEvents.map((ev) => (
                      <span
                        key={ev.id}
                        style={{
                          fontSize: "10.5px",
                          background: ev.event_type === "hearing" ? "#e8eef7" : "#f5ecd8",
                          color: "var(--navy)",
                          borderRadius: "4px",
                          padding: "3px 5px",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          display: "-webkit-box",
                          WebkitLineClamp: 3,
                          WebkitBoxOrient: "vertical",
                        }}
                      >
                        {ev.start_time ? `${ev.start_time} ` : ""}{ev.title}
                      </span>
                    ))}
                    {cellEvents.length === 0 && (
                      <span className="mono-meta" style={{ fontSize: "10px", opacity: 0.6 }}>—</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
              <h4 style={{ margin: 0, fontSize: "14px", color: "var(--navy)" }}>
                {new Date(`${detailDate}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
              </h4>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: "12px", padding: "5px 10px" }}
                onClick={() => {
                  setEventDate(detailDate);
                  setScheduleOpen(true);
                }}
              >
                <Plus size={13} /> Schedule on this date
              </button>
            </div>
            {dayDetailEvents.length === 0 ? (
              <div className="mono-meta" style={{ padding: "8px 2px" }}>
                No hearings or arguments scheduled on this date.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {dayDetailEvents.map((ev) => (
                  <div
                    key={ev.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      background: "var(--bg-parchment)",
                      border: "1px solid var(--border)",
                      fontSize: "12.5px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                        <span className="badge badge-navy">
                          {EVENT_TYPES.find((t) => t.id === ev.event_type)?.label ?? ev.event_type}
                        </span>
                        <strong style={{ color: "var(--navy)" }}>{ev.title}</strong>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ fontSize: "12px", padding: "4px 10px" }}
                        onClick={() => startEdit(ev)}
                      >
                        View / Edit
                      </button>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", color: "var(--ink-muted)" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        <Clock size={13} color="var(--navy)" />
                        <span>{ev.start_time} – {ev.end_time}</span>
                      </span>
                      <span>Matter: <strong>{ev.case_name}</strong></span>
                      {ev.court_hall && (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                          <MapPin size={13} color="var(--navy)" />
                          <span>{ev.court_hall}</span>
                        </span>
                      )}
                    </div>
                    {ev.notes && (
                      <div style={{ fontSize: "12px", color: "var(--ink)", background: "#fff", padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--border)" }}>
                        {ev.notes}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {visibleEvents.length === 0 ? (
          <div className="empty-state-box">
            No hearings or deadlines scheduled yet. Add a hearing date above to sync across Laptop, Mobile, and Google Calendar.
          </div>
        ) : (
          visibleEvents.map((ev) => {
            const badge = daysBadge(ev.event_date);
            return (
              <article key={ev.id} className="card event-compact">
                <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginBottom: "4px" }}>
                        <span className={`badge ${badge.cls}`}>{badge.label}</span>
                        <span className="badge badge-navy">
                          {EVENT_TYPES.find((t) => t.id === ev.event_type)?.label ?? ev.event_type}
                        </span>
                        {ev.google_event_id ? (
                          <span className="badge badge-emerald">
                            <CheckCircle2 size={11} />
                            <span>Google Calendar Linked</span>
                          </span>
                        ) : (
                          <span className="badge badge-amber">Pending Calendar Sync</span>
                        )}
                      </div>
                      <h4 style={{ margin: 0, fontSize: "15.5px", color: "var(--navy)" }}>{ev.title}</h4>
                      <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", marginTop: "2px" }}>
                        Matter: <strong>{ev.case_name}</strong>
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button type="button" className="btn btn-secondary" style={{ fontSize: "12px", padding: "5px 10px" }} onClick={() => startEdit(ev)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost icon-square-btn"
                        style={{ color: "var(--crimson)", border: "1px solid var(--border)" }}
                        onClick={() => handleDelete(ev.id)}
                        aria-label={`Delete ${ev.title}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: "14px", fontSize: "12.5px", color: "var(--ink-muted)" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                      <Calendar size={13} color="var(--navy)" />
                      <strong>{ev.event_date}</strong>
                    </span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                      <Clock size={13} color="var(--navy)" />
                      <span>{ev.start_time} – {ev.end_time}</span>
                    </span>
                    {ev.court_hall && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        <MapPin size={13} color="var(--navy)" />
                        <span>{ev.court_hall}</span>
                      </span>
                    )}
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                      <Bell size={13} color="var(--gold-dark)" />
                      <span>
                        {formatReminderLabel(ev.reminder_minutes_primary)}
                        {ev.reminder_minutes_secondary > 0 ? ` · ${formatReminderLabel(ev.reminder_minutes_secondary)}` : ""}
                      </span>
                    </span>
                  </div>

                  {ev.notes && (
                    <div style={{ fontSize: "12.5px", color: "var(--ink)", background: "var(--bg-parchment)", padding: "8px 10px", borderRadius: "6px", border: "1px solid var(--border)" }}>
                      {ev.notes}
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
