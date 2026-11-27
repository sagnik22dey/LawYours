import { BookOpen, Calendar, Cpu, FileEdit, FolderPlus, Pencil, Scale, ShieldCheck, Trash2, Undo2, X } from "lucide-react";
import { useState } from "react";
import logoUrl from "../assets/lawyours-logo.png";
import { AiEngineConfig, CaseRecord, GoogleAuthStatus, Phase, TierStatus } from "../lib/tauri";

interface SidebarProps {
  phase: Phase;
  onSelectPhase: (phase: Phase) => void;
  cases: CaseRecord[];
  activeCaseId: number | null;
  onSelectCase: (caseId: number) => void;
  onOpenNewCase: () => void;
  tierStatus: TierStatus | null;
  aiConfig: AiEngineConfig | null;
  googleAuth: GoogleAuthStatus | null;
  onRenameCase: (caseId: number, name: string) => Promise<void>;
  onDeleteCase: (caseId: number) => Promise<void>;
  deletedCases: CaseRecord[];
  onRestoreCase: (caseId: number) => Promise<void>;
  onPurgeBin: () => Promise<void>;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const NAV_ITEMS: { id: Phase; label: string; icon: typeof BookOpen }[] = [
  { id: "library", label: "Case Files & Ingestion", icon: BookOpen },
  { id: "calendar", label: "Hearings & Calendar", icon: Calendar },
  { id: "draft", label: "Drafting Studio", icon: FileEdit },
  { id: "research", label: "Argument Prep & RAG", icon: Scale },
  { id: "engine", label: "Plan & AI Access", icon: Cpu },
  { id: "privacy", label: "Privacy & Sync (DPDP)", icon: ShieldCheck },
];

/**
 * Renders the judicial navy navigation rail on desktop and slide-over hamburger drawer on mobile.
 */
export function Sidebar({
  phase,
  onSelectPhase,
  cases,
  activeCaseId,
  onSelectCase,
  onOpenNewCase,
  tierStatus,
  aiConfig,
  googleAuth,
  onRenameCase,
  onDeleteCase,
  deletedCases,
  onRestoreCase,
  onPurgeBin,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [showBin, setShowBin] = useState(false);
  const activeCase = cases.find((c) => c.id === activeCaseId) ?? null;

  const isManagedCloud = aiConfig?.mode === "cloud";

  async function submitRename(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCase || !renameValue.trim()) {
      setRenaming(false);
      return;
    }
    await onRenameCase(activeCase.id, renameValue.trim());
    setRenaming(false);
  }

  function handleNavClick(nextPhase: Phase) {
    onSelectPhase(nextPhase);
    onCloseMobile?.();
  }

  return (
    <>
      {mobileOpen && (
        <div
          className="sidebar-scrim"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside className={`sidebar ${mobileOpen ? "open" : ""}`} aria-label="Chambers Navigation">
        <div className="sidebar-top">
          <div className="brand-header">
            <div className="brand-row" style={{ justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "11px" }}>
                <img src={logoUrl} alt="LawYours emblem" className="brand-logo" />
                <div>
                  <h1 className="brand-title">LawYours</h1>
                  <div className="brand-subtitle">Chambers Assistant</div>
                </div>
              </div>
              {onCloseMobile && (
                <button
                  type="button"
                  className="drawer-close-btn"
                  onClick={onCloseMobile}
                  aria-label="Close navigation menu"
                >
                  <X size={20} />
                </button>
              )}
            </div>
            <div className="ondevice-pill">
              <span className="pulse-dot" />
              <span>
                {isManagedCloud ? "LawYours Cloud · ZDR Active" : "100% On-Device · Local LLM"}
              </span>
            </div>
          </div>

          <div className="case-switcher-box">
            <div className="case-switcher-label">
              <span>Active Matter</span>
              <div style={{ display: "flex", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => {
                    if (activeCase) {
                      setRenameValue(activeCase.name);
                      setRenaming(true);
                    }
                  }}
                  disabled={!activeCase}
                  title="Rename active matter"
                  style={{ background: "transparent", border: "none", color: "#e9c259", cursor: activeCase ? "pointer" : "default", display: "inline-flex", alignItems: "center", padding: "2px", opacity: activeCase ? 1 : 0.4 }}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => activeCase && onDeleteCase(activeCase.id)}
                  disabled={!activeCase}
                  title="Move active matter to Recycle Bin"
                  style={{ background: "transparent", border: "none", color: "#e9c259", cursor: activeCase ? "pointer" : "default", display: "inline-flex", alignItems: "center", padding: "2px", opacity: activeCase ? 1 : 0.4 }}
                >
                  <Trash2 size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseMobile?.();
                    onOpenNewCase();
                  }}
                  title="Create new case"
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#e9c259",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    fontSize: "11.5px",
                    fontWeight: 600,
                    padding: "2px",
                  }}
                >
                  <FolderPlus size={14} />
                  <span>New</span>
                </button>
              </div>
            </div>
            {renaming ? (
              <form onSubmit={submitRename} style={{ display: "flex", gap: "6px", marginTop: "6px" }}>
                <input
                  className="case-select"
                  style={{ flex: 1, minWidth: 0, color: "#1c2333", background: "#f4f1e8" }}
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  autoFocus
                  aria-label="Rename matter"
                />
                <button type="submit" className="btn btn-primary" style={{ padding: "4px 10px", fontSize: "12px" }}>
                  Save
                </button>
              </form>
            ) : (
              <select
                aria-label="Active case matter"
                className="case-select"
                value={activeCaseId ?? ""}
                onChange={(e) => onSelectCase(Number(e.target.value))}
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.doc_count} docs)
                  </option>
                ))}
              </select>
            )}
            {deletedCases.length > 0 && (
              <div style={{ marginTop: "8px" }}>
                <button
                  type="button"
                  onClick={() => setShowBin((v) => !v)}
                  style={{ background: "transparent", border: "none", color: "rgba(243,240,234,0.75)", cursor: "pointer", fontSize: "11px", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "4px", padding: 0 }}
                >
                  <Trash2 size={12} />
                  <span>Recycle Bin ({deletedCases.length})</span>
                </button>
                {showBin && (
                  <div style={{ marginTop: "6px", display: "flex", flexDirection: "column", gap: "4px" }}>
                    {deletedCases.map((c) => (
                      <div key={c.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", fontSize: "11px", color: "rgba(243,240,234,0.85)" }}>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span>
                        <button
                          type="button"
                          onClick={() => onRestoreCase(c.id)}
                          title="Restore matter"
                          style={{ background: "transparent", border: "none", color: "#e9c259", cursor: "pointer", display: "inline-flex", padding: 0, flexShrink: 0 }}
                        >
                          <Undo2 size={13} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={onPurgeBin}
                      style={{ background: "transparent", border: "none", color: "#e07a6a", cursor: "pointer", fontSize: "10.5px", textAlign: "left", padding: 0 }}
                    >
                      Purge expired (30+ days)
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <nav className="nav-list" aria-label="Primary Workspace">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.id === "library"
                  ? phase === "library" || phase === "ledger" || phase === "brief"
                  : phase === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${active ? "active" : ""}`}
                  onClick={() => handleNavClick(item.id)}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="sidebar-footer">
          <div className="engine-mini-card">
            <div className="engine-mini-row">
              <span className="engine-tier-tag">
                {isManagedCloud
                  ? "Managed Cloud ZDR"
                  : tierStatus
                    ? `${tierStatus.config.tier} Tier`
                    : "Detecting..."}
              </span>
              <span
                className={
                  isManagedCloud
                    ? googleAuth?.connected
                      ? "engine-status-ready"
                      : "engine-status-idle"
                    : tierStatus?.loaded
                      ? "engine-status-ready"
                      : "engine-status-idle"
                }
              >
                {isManagedCloud
                  ? googleAuth?.connected
                    ? "Signed In"
                    : "Sign In Needed"
                  : tierStatus?.loaded
                    ? "Model Loaded"
                    : tierStatus?.model_exists
                      ? "Ready to Load"
                      : "Weights Pending"}
              </span>
            </div>
            <div style={{ fontSize: "11.5px", color: "rgba(243,240,234,0.82)", wordBreak: "break-all" }}>
              {isManagedCloud
                ? googleAuth?.connected
                  ? googleAuth.email || "Google Chambers Account"
                  : "Sign in via Plan & AI Access"
                : tierStatus?.config.model_name ?? "Checking local hardware..."}
            </div>
            {!isManagedCloud && tierStatus && (
              <div style={{ fontSize: "10.5px", color: "rgba(243,240,234,0.58)" }}>
                RAM {tierStatus.ram_gb.toFixed(1)} GB · Ctx {tierStatus.config.context_size}
              </div>
            )}
          </div>

          <div className="vault-note">
            <ShieldCheck size={14} color="#c9a24d" />
            <span>{isManagedCloud ? "ZDR Routing · DPDP Safe" : "Local Vault · Zero Telemetry"}</span>
          </div>
        </div>
      </aside>
    </>
  );
}
