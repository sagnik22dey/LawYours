import { BookOpen, Calendar, Cpu, Crown, FileEdit, FolderPlus, Pencil, Scale, ShieldCheck, Trash2, Undo2, X } from "lucide-react";
import { useState } from "react";
import logoUrl from "../assets/lawyours-logo.png";
import { CaseRecord, GoogleAuthStatus, Phase } from "../lib/tauri";

interface SidebarProps {
  phase: Phase;
  onSelectPhase: (phase: Phase) => void;
  cases: CaseRecord[];
  activeCaseId: number | null;
  onSelectCase: (caseId: number) => void;
  onOpenNewCase: () => void;
  googleAuth: GoogleAuthStatus | null;
  guestTrialActive?: boolean;
  planTier?: string | null;
  onRenameCase: (caseId: number, name: string) => Promise<void>;
  onDeleteCase: (caseId: number) => Promise<void>;
  deletedCases: CaseRecord[];
  onRestoreCase: (caseId: number) => Promise<void>;
  onPurgeCasePermanently: (caseId: number) => Promise<void>;
  onPurgeBin: () => Promise<void>;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const NAV_ITEMS: { id: Phase; label: string; icon: typeof BookOpen }[] = [
  { id: "library", label: "Case Files & Ingestion", icon: BookOpen },
  { id: "calendar", label: "Hearings & Calendar", icon: Calendar },
  { id: "draft", label: "Drafting Studio", icon: FileEdit },
  { id: "research", label: "Argument Prep", icon: Scale },
  { id: "engine", label: "Plan & AI Access", icon: Cpu },
  { id: "privacy", label: "Privacy & Sync", icon: ShieldCheck },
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
  googleAuth,
  guestTrialActive = false,
  onRenameCase,
  onDeleteCase,
  deletedCases,
  onRestoreCase,
  onPurgeCasePermanently,
  onPurgeBin,
  planTier = null,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [showBin, setShowBin] = useState(false);
  const [confirmPurgeId, setConfirmPurgeId] = useState<number | null>(null);
  const activeCase = cases.find((c) => c.id === activeCaseId) ?? null;

  const premiumLabel = planTier ? planTier.toUpperCase() : null;
  const subPlanName = planTier ? `${planTier} Cloud · ZDR` : "Managed Cloud · ZDR";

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
                  <h1 className="brand-title">
                    <span>LawYours</span>
                    {premiumLabel && (
                      <span className="premium-badge" title={`${premiumLabel} chambers plan active`}>
                        <Crown size={10} />
                        <span>{premiumLabel}</span>
                      </span>
                    )}
                  </h1>
                  <div className="brand-subtitle">Legal Workspace</div>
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
              <span>{googleAuth?.connected ? "LawYours Cloud · ZDR Active" : "LawYours Cloud · Sign In"}</span>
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
                  style={{ background: "transparent", border: "none", color: "var(--gold-dark)", cursor: activeCase ? "pointer" : "default", display: "inline-flex", alignItems: "center", padding: "2px", opacity: activeCase ? 1 : 0.4 }}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => activeCase && onDeleteCase(activeCase.id)}
                  disabled={!activeCase}
                  title="Move active matter to Recycle Bin"
                  style={{ background: "transparent", border: "none", color: "var(--gold-dark)", cursor: activeCase ? "pointer" : "default", display: "inline-flex", alignItems: "center", padding: "2px", opacity: activeCase ? 1 : 0.4 }}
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
                    color: "var(--gold-dark)",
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
                      <div key={c.id} style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "11px", color: "rgba(243,240,234,0.85)" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span>
                          <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                            <button
                              type="button"
                              onClick={() => onRestoreCase(c.id)}
                              title="Restore matter"
                              style={{ background: "transparent", border: "none", color: "var(--gold-dark)", cursor: "pointer", display: "inline-flex", padding: 0 }}
                            >
                              <Undo2 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmPurgeId(confirmPurgeId === c.id ? null : c.id)}
                              title="Delete permanently"
                              style={{ background: "transparent", border: "none", color: "#e07a6a", cursor: "pointer", display: "inline-flex", padding: 0 }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                        {confirmPurgeId === c.id && (
                          <div className="bin-confirm-row">
                            <span>Delete forever?</span>
                            <button
                              type="button"
                              className="bin-confirm-yes"
                              onClick={() => {
                                setConfirmPurgeId(null);
                                void onPurgeCasePermanently(c.id);
                              }}
                            >
                              Yes, delete
                            </button>
                            <button
                              type="button"
                              className="bin-confirm-no"
                              onClick={() => setConfirmPurgeId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        )}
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
                {subPlanName ?? "LawYours Cloud"}
              </span>
              <span
                className={googleAuth?.connected || guestTrialActive ? "engine-status-ready" : "engine-status-idle"}
              >
                {googleAuth?.connected ? "Signed In" : guestTrialActive ? "Guest Trial" : "Sign In Needed"}
              </span>
            </div>
            <div style={{ fontSize: "11.5px", color: "rgba(243,240,234,0.82)", wordBreak: "break-all" }}>
              {googleAuth?.connected
                ? googleAuth.email || "Google Chambers Account"
                : guestTrialActive
                  ? "7-day trial · apply for a plan"
                  : "Sign in via Plan & AI Access"}
            </div>
          </div>

          <div className="vault-note">
            <ShieldCheck size={14} color="#c9a24d" />
            <span>ZDR Routing · On-device</span>
          </div>
        </div>
      </aside>
    </>
  );
}
