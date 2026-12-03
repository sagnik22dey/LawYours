import { useState } from "react";
import { Crown, Loader2, LogIn, Sparkles, UserRound } from "lucide-react";
import logoUrl from "../assets/lawyours-logo.png";

interface LoginGateModalProps {
  open: boolean;
  busy: boolean;
  error: string | null;
  onContinueWithGoogle: () => Promise<void>;
  onContinueAsGuest: () => Promise<void>;
}

const TRIAL_TERMS = [
  "50 managed AI queries",
  "10 case brief syntheses",
  "5 AI draft revisions",
  "5 draft creations",
];

const INCLUDED_FEATURES = [
  "Structured case vault with litigation folders",
  "Extraction ledger, case briefs, and drafting studio",
  "PII-free precedent search and Bare Acts index",
  "Google Calendar hearing alerts",
];

/**
 * First-run gate offering Google sign-in or a 7-day guest trial, replacing scattered sync setup prompts.
 */
export function LoginGateModal({
  open,
  busy,
  error,
  onContinueWithGoogle,
  onContinueAsGuest,
}: LoginGateModalProps) {
  const [mode, setMode] = useState<"choose" | "guest">("choose");

  if (!open) {
    return null;
  }

  return (
    <div
      className="modal-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to LawYours"
      style={{ zIndex: 260, background: "rgba(11, 19, 38, 0.82)" }}
    >
      <div className="modal-panel" style={{ maxWidth: "620px" }}>
        <div
          className="card-header"
          style={{
            background: "linear-gradient(135deg, var(--navy) 0%, var(--navy-deep) 100%)",
            color: "#ffffff",
            borderBottom: "2px solid var(--gold)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <img src={logoUrl} alt="LawYours emblem" style={{ width: "40px", height: "40px", borderRadius: "8px" }} />
            <div>
              <h2 style={{ margin: 0, fontFamily: "var(--font-serif)", fontSize: "21px", color: "#ffffff", display: "flex", alignItems: "center", gap: "8px" }}>
                <span>LawYours</span>
                <span className="premium-badge" style={{ fontSize: "9px", padding: "2px 7px" }}>
                  <Crown size={10} />
                  <span>PREMIUM</span>
                </span>
              </h2>
              <div style={{ fontSize: "12px", color: "rgba(243, 240, 234, 0.78)", marginTop: "2px" }}>
                Chambers Assistant
              </div>
            </div>
          </div>
        </div>

        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "16px", overflowY: "auto" }}>
          {mode === "choose" ? (
            <>
              <p style={{ margin: 0, fontSize: "13.5px", color: "var(--ink)", lineHeight: 1.6 }}>
                Sign in once with Google and LawYours connects your chambers plan, Google Calendar hearing
                alerts, and encrypted Drive sync together — no separate setup steps.
              </p>

              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {INCLUDED_FEATURES.map((f) => (
                  <div key={f} style={{ display: "flex", alignItems: "center", gap: "9px", fontSize: "13px", color: "var(--ink-muted)" }}>
                    <Sparkles size={14} color="var(--gold-dark)" />
                    <span>{f}</span>
                  </div>
                ))}
              </div>

              {error && (
                <div style={{ padding: "10px 12px", borderRadius: "6px", background: "rgba(190, 30, 45, 0.08)", border: "1px solid rgba(190, 30, 45, 0.35)", fontSize: "12.5px", color: "var(--crimson)" }}>
                  {error}
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void onContinueWithGoogle()}
                  style={{ padding: "12px 18px", fontSize: "14px" }}
                >
                  {busy ? <Loader2 size={16} className="spin" /> : <LogIn size={16} />}
                  <span>{busy ? "Connecting Google..." : "Continue with Google"}</span>
                </button>

                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => setMode("guest")}
                  style={{ padding: "11px 18px", fontSize: "13.5px" }}
                >
                  <UserRound size={16} />
                  <span>Play as Guest — 7-Day Trial</span>
                </button>
              </div>

              <div style={{ fontSize: "11.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
                Continuing with Google also grants LawYours access to your Google Calendar and Drive so hearing
                alerts and case sync work immediately. You can revoke access in Privacy &amp; Data at any time.
              </div>
            </>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: "9px", fontSize: "15px", fontWeight: 700, color: "var(--navy)" }}>
                <Crown size={17} color="var(--gold-dark)" />
                <span>7-Day Guest Trial</span>
              </div>

              <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.55 }}>
                Explore every LawYours workspace for seven days without a Google account. Your trial is bound to
                this device — signing in later with a Google account does not restart it.
              </p>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
                {TRIAL_TERMS.map((t) => (
                  <div
                    key={t}
                    style={{
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: "var(--bg-parchment)",
                      border: "1px solid var(--border)",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      color: "var(--navy)",
                    }}
                  >
                    {t}
                  </div>
                ))}
              </div>

              {error && (
                <div style={{ padding: "10px 12px", borderRadius: "6px", background: "rgba(190, 30, 45, 0.08)", border: "1px solid rgba(190, 30, 45, 0.35)", fontSize: "12.5px", color: "var(--crimson)" }}>
                  {error}
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void onContinueAsGuest()}
                  style={{ padding: "12px 18px", fontSize: "14px" }}
                >
                  {busy ? <Loader2 size={16} className="spin" /> : <UserRound size={16} />}
                  <span>{busy ? "Starting Trial..." : "Start My 7-Day Trial"}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => setMode("choose")}
                  style={{ fontSize: "13px" }}
                >
                  Back
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}