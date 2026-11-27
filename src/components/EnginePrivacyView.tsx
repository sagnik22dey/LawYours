import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Cloud,
  Cpu,
  Crown,
  Download,
  HardDrive,
  LogIn,
  Power,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import privacyShieldUrl from "../assets/privacy-shield.png";
import {
  AiEngineConfig,
  DownloadProgressPayload,
  GoogleAuthStatus,
  ModelCatalogEntry,
  SaveAiConfigInput,
  SubscriptionOverviewResponse,
  TierStatus,
  beginMobileGoogleAuth,
  completeMobileGoogleAuth,
  formatBytes,
  getSubscriptionStatus,
  isTauriRuntime,
  requestPlanUpgrade,
  signInGoogleDesktop,
} from "../lib/tauri";

interface EnginePrivacyViewProps {
  tierStatus: TierStatus | null;
  aiConfig: AiEngineConfig | null;
  googleAuth: GoogleAuthStatus | null;
  progress: DownloadProgressPayload | null;
  busyDownload: boolean;
  busyLoad: boolean;
  onDownload: () => Promise<void>;
  onLoad: () => Promise<void>;
  onUnload: () => Promise<void>;
  onSelectModel: (modelId: string) => Promise<void>;
  onDeleteModel: (modelId: string) => Promise<void>;
  onSaveAiConfig: (input: SaveAiConfigInput) => Promise<void>;
  onRefreshSyncState: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const PRIVACY_INVARIANTS = [
  "Managed Zero Data Retention: Online AI requests pass strictly through LawYours ZDR routing without storing prompts or case context.",
  "Zero User API Keys Needed: AI routing, updates, and billing quotas are managed seamlessly for your chambers account.",
  "Local Vault Privacy: Source PDFs, DOCX files, and drafts stay encrypted on your device and in your personal Google Drive.",
  "PII-Free Web Search Guardrail: Precedent searches strip client names and private identifiers automatically.",
  "Offline Chambers Fallback: Switch to on-device weights anytime when working inside courtrooms with no internet.",
];

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: 600 }}>
        <span>{label}</span>
        <span>
          {used} / {limit}
        </span>
      </div>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * Displays Google Sign-In status, law firm group subscription tier (Gold/Platinum/Diamond), quota usage, upgrade requests, and offline fallback controls.
 */
export function EnginePrivacyView({
  tierStatus,
  aiConfig,
  googleAuth,
  progress,
  busyDownload,
  busyLoad,
  onDownload,
  onLoad,
  onUnload,
  onSelectModel,
  onDeleteModel,
  onSaveAiConfig,
  onRefreshSyncState,
  onNotify,
}: EnginePrivacyViewProps) {
  const [mode, setMode] = useState<"local" | "cloud">(aiConfig?.mode ?? "cloud");
  const [subOverview, setSubOverview] = useState<SubscriptionOverviewResponse | null>(null);
  const [loadingSub, setLoadingSub] = useState(false);
  const [savingMode, setSavingMode] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [mobileAuthUrl, setMobileAuthUrl] = useState<string | null>(null);
  const [mobileCallbackInput, setMobileCallbackInput] = useState("");
  const [upgradingPlan, setUpgradingPlan] = useState<string | null>(null);
  const [billingChoice, setBillingChoice] = useState<"monthly" | "annual">("monthly");
  const [seatChoice, setSeatChoice] = useState<"single" | "multi">("single");
  const [seatCount, setSeatCount] = useState(5);

  useEffect(() => {
    if (!aiConfig) {
      return;
    }
    setMode(aiConfig.mode);
  }, [aiConfig]);

  async function refreshSubscription() {
    setLoadingSub(true);
    try {
      const data = await getSubscriptionStatus();
      setSubOverview(data);
      if (data.subscription.billing_cycle) {
        setBillingChoice(data.subscription.billing_cycle);
      }
      if (data.subscription.seat_mode) {
        setSeatChoice(data.subscription.seat_mode);
      }
      if (data.subscription.max_seats && data.subscription.max_seats > 1) {
        setSeatCount(data.subscription.max_seats);
      }
    } catch {
      setSubOverview(null);
    } finally {
      setLoadingSub(false);
    }
  }

  useEffect(() => {
    if (googleAuth?.connected || !isTauriRuntime()) {
      void refreshSubscription();
    } else {
      setSubOverview(null);
    }
  }, [googleAuth?.connected, googleAuth?.email]);

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100))
      : 0;

  async function handleSaveMode() {
    setSavingMode(true);
    try {
      await onSaveAiConfig({ mode });
      if (googleAuth?.connected || !isTauriRuntime()) {
        await refreshSubscription();
      }
    } finally {
      setSavingMode(false);
    }
  }

  async function handleGoogleSignIn() {
    setSigningIn(true);
    try {
      if (googleAuth?.is_android) {
        const start = await beginMobileGoogleAuth();
        setMobileAuthUrl(start.auth_url);
        window.open(start.auth_url, "_blank", "noopener,noreferrer");
        onNotify("Complete Google Sign-In in the browser; you will be redirected back to LawYours.");
      } else {
        const status = await signInGoogleDesktop();
        await onRefreshSyncState();
        onNotify(`Signed in to Google as ${status.email || "connected advocate"}.`);
      }
    } catch (err) {
      onNotify(`Google Sign-In failed: ${String(err)}`);
    } finally {
      setSigningIn(false);
    }
  }

  async function handleCompleteMobileFallback() {
    if (!mobileCallbackInput.trim()) {
      return;
    }
    setSigningIn(true);
    try {
      const status = await completeMobileGoogleAuth(mobileCallbackInput.trim());
      setMobileAuthUrl(null);
      setMobileCallbackInput("");
      await onRefreshSyncState();
      onNotify(`Signed in to Google as ${status.email || "connected advocate"}.`);
    } catch (err) {
      onNotify(`Failed to complete mobile Google Sign-In: ${String(err)}`);
    } finally {
      setSigningIn(false);
    }
  }

  async function handleRequestUpgrade(planId: string) {
    setUpgradingPlan(planId);
    try {
      const seats = seatChoice === "multi" ? Math.max(2, seatCount) : 1;
      const res = await requestPlanUpgrade(
        planId,
        billingChoice,
        seatChoice,
        seats,
        `Requested from LawYours app (${subOverview?.subscription.plan_name ?? "new account"} -> ${planId})`,
      );
      onNotify(res.message);
      await refreshSubscription();
    } catch (err) {
      onNotify(`Plan request failed: ${String(err)}`);
    } finally {
      setUpgradingPlan(null);
    }
  }

  const sub = subOverview?.subscription ?? null;
  const plans = subOverview?.available_plans ?? [];
  const isSignedIn = Boolean(googleAuth?.connected) || !isTauriRuntime();

  return (
    <div className="screen-stack">
      <section className="card gold-top-accent">
        <div className="card-header">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Crown size={18} color="var(--gold-dark)" />
            <h3 className="card-title">LawYours Subscription &amp; Chambers Access</h3>
          </div>
          <span className={mode === "cloud" ? "badge badge-gold" : "badge badge-emerald"}>
            {mode === "cloud"
              ? sub?.registered && sub.plan_name
                ? `${sub.plan_name} · ${sub.firm_name || "Chambers"}`
                : "Managed Cloud · ZDR"
              : "Offline · Local Weights"}
          </span>
        </div>

        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(260px, 100%), 1fr))", gap: "12px" }}>
            <button
              type="button"
              onClick={() => setMode("cloud")}
              style={{
                textAlign: "left",
                padding: "14px 16px",
                borderRadius: "8px",
                border: mode === "cloud" ? "2px solid var(--navy)" : "1px solid var(--border)",
                background: mode === "cloud" ? "var(--bg-parchment)" : "#ffffff",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                gap: "6px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, color: "var(--navy)" }}>
                  <Cloud size={16} color="var(--gold-dark)" />
                  LawYours Managed AI (ZDR)
                </span>
                {mode === "cloud" && <span className="badge badge-gold">Selected</span>}
              </div>
              <span style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.45 }}>
                Frontier legal intelligence included with your chambers subscription. Strict Zero Data Retention — no keys to configure.
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMode("local")}
              style={{
                textAlign: "left",
                padding: "14px 16px",
                borderRadius: "8px",
                border: mode === "local" ? "2px solid var(--navy)" : "1px solid var(--border)",
                background: mode === "local" ? "var(--bg-parchment)" : "#ffffff",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                gap: "6px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, color: "var(--navy)" }}>
                  <Cpu size={16} color="var(--navy)" />
                  Offline Fallback Model
                </span>
                {mode === "local" && <span className="badge badge-emerald">Selected</span>}
              </div>
              <span style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.45 }}>
                On-device fallback weights for zero-connectivity courtrooms and travel. No external network calls.
              </span>
            </button>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
            <div style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>
              {isSignedIn
                ? `Signed in as ${googleAuth?.email || sub?.email || "Chambers Account"}`
                : "Sign in with Google to activate your chambers plan and encrypted Drive sync."}
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {isSignedIn && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={loadingSub}
                  onClick={() => void refreshSubscription()}
                >
                  <RefreshCw size={13} />
                  <span>{loadingSub ? "Refreshing..." : "Refresh Plan"}</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={savingMode}
                onClick={() => void handleSaveMode()}
              >
                <span>{savingMode ? "Saving..." : "Save Execution Mode"}</span>
              </button>
            </div>
          </div>

          {!isSignedIn ? (
            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: "8px",
                padding: "16px",
                background: "var(--bg-parchment)",
                display: "flex",
                flexDirection: "column",
                gap: "12px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                  <strong style={{ fontSize: "14px", color: "var(--navy)" }}>Sign in with Google to Connect Your Chambers Plan</strong>
                  <span style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>
                    LawYours uses your Google Sign-In email to match your law firm group, enforce monthly AI quotas, and enable encrypted sync.
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={signingIn}
                  onClick={() => void handleGoogleSignIn()}
                >
                  <LogIn size={14} />
                  <span>{signingIn ? "Connecting..." : "Sign in with Google"}</span>
                </button>
              </div>

              {mobileAuthUrl && (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px", paddingTop: "8px", borderTop: "1px solid var(--border)" }}>
                  <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                    If Android did not return automatically, paste the redirected URL here:
                  </span>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <input
                      type="text"
                      className="input"
                      style={{ flex: 1, minWidth: "220px" }}
                      value={mobileCallbackInput}
                      onChange={(e) => setMobileCallbackInput(e.target.value)}
                      placeholder="com.lawyours.chambers:/oauth2redirect?code=..."
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={signingIn}
                      onClick={() => void handleCompleteMobileFallback()}
                    >
                      Complete Sign-In
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : sub && !sub.registered ? (
            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: "8px",
                padding: "16px",
                background: "var(--bg-parchment)",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <strong style={{ fontSize: "14px", color: "var(--navy)" }}>No Active Law Firm Subscription Linked to {sub.email}</strong>
                <span className="badge badge-amber">Awaiting Assignment</span>
              </div>
              <p style={{ margin: 0, fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
                Ask your Managing Partner or LawYours Administrator to add <strong>{sub.email}</strong> to your Law Firm Group, or choose a plan tier below to request activation.
              </p>
              {sub.pending_upgrade && (
                <div style={{ fontSize: "12px", color: "var(--navy)", fontWeight: 600 }}>
                  Activation request submitted: <strong>{sub.pending_upgrade.requested_plan_id.toUpperCase()}</strong> ({sub.pending_upgrade.billing_cycle} · {sub.pending_upgrade.seat_mode} · {sub.pending_upgrade.requested_seats} seats).
                </div>
              )}
            </div>
          ) : sub && sub.registered ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(280px, 100%), 1fr))", gap: "14px" }}>
              <div
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: "8px",
                  padding: "14px 16px",
                  background: "#ffffff",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)", letterSpacing: "0.06em" }}>
                    ACTIVE FIRM SUBSCRIPTION
                  </span>
                  <span className={sub.status === "active" ? "badge badge-emerald" : "badge badge-amber"}>
                    {(sub.status ?? "active").toUpperCase()}
                  </span>
                </div>
                <div style={{ fontSize: "20px", fontWeight: 800, color: "var(--navy)" }}>{sub.plan_name} Tier</div>
                <div style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px", color: "var(--ink-muted)" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <Building2 size={13} color="var(--navy)" />
                    Firm: <strong style={{ color: "var(--navy)" }}>{sub.firm_name}</strong> ({sub.role || "Advocate"})
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <Users size={13} color="var(--navy)" />
                    Seats:{" "}
                    {sub.seat_mode === "multi"
                      ? `${sub.active_seats ?? 1} / ${sub.max_seats ?? 1} Chambers Members`
                      : "Single Advocate"}
                  </span>
                  <span>
                    Billing: <strong style={{ color: "var(--ink)" }}>{sub.billing_cycle}</strong> · Valid Until{" "}
                    <strong style={{ color: "var(--ink)" }}>{sub.period_end}</strong>
                  </span>
                </div>
              </div>

              <div
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: "8px",
                  padding: "14px 16px",
                  background: "#ffffff",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)", letterSpacing: "0.06em" }}>
                    MONTHLY FIRM QUOTA USAGE
                  </span>
                  {sub.seat_mode === "multi" && (
                    <span className="badge badge-navy">Your Seat: {sub.member_queries_used ?? 0} queries</span>
                  )}
                </div>
                <UsageBar label="Managed AI Queries" used={sub.queries_used ?? 0} limit={sub.queries_limit ?? 0} />
                <UsageBar label="Case Brief Syntheses" used={sub.briefs_used ?? 0} limit={sub.briefs_limit ?? 0} />
                <UsageBar label="AI Draft Revisions" used={sub.drafts_used ?? 0} limit={sub.drafts_limit ?? 0} />
              </div>
            </div>
          ) : null}

          {plans.length > 0 && isSignedIn && (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px", paddingTop: "6px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <div>
                  <strong style={{ fontSize: "14px", color: "var(--navy)" }}>
                    {sub?.registered ? "Upgrade or Switch Plan Tier" : "Choose a LawYours Plan"}
                  </strong>
                  <div style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                    Request Gold, Platinum, or Diamond — activated directly by your LawYours Admin.
                  </div>
                </div>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  <select
                    className="input"
                    value={billingChoice}
                    onChange={(e) => setBillingChoice(e.target.value as "monthly" | "annual")}
                    style={{ width: "auto" }}
                  >
                    <option value="monthly">Monthly Billing</option>
                    <option value="annual">Annual Billing</option>
                  </select>
                  <select
                    className="input"
                    value={seatChoice}
                    onChange={(e) => setSeatChoice(e.target.value as "single" | "multi")}
                    style={{ width: "auto" }}
                  >
                    <option value="single">Single User</option>
                    <option value="multi">Multi-User Firm</option>
                  </select>
                  {seatChoice === "multi" && (
                    <input
                      type="number"
                      className="input"
                      min={2}
                      max={200}
                      value={seatCount}
                      onChange={(e) => setSeatCount(Math.max(2, Number(e.target.value) || 2))}
                      style={{ width: "84px" }}
                      title="Firm seats"
                    />
                  )}
                </div>
              </div>

              {sub?.registered && sub.pending_upgrade && (
                <div
                  style={{
                    padding: "10px 14px",
                    borderRadius: "6px",
                    background: "var(--bg-parchment)",
                    border: "1px solid var(--gold)",
                    fontSize: "12.5px",
                    color: "var(--navy)",
                  }}
                >
                  Pending plan request: <strong>{sub.pending_upgrade.requested_plan_id.toUpperCase()}</strong> ({sub.pending_upgrade.billing_cycle} · {sub.pending_upgrade.seat_mode} · {sub.pending_upgrade.requested_seats} seats) awaiting admin approval.
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
                {plans.map((p) => {
                  const isCurrent = Boolean(sub?.registered && sub.plan_id === p.id);
                  const basePrice = billingChoice === "annual" ? p.annual_price_inr : p.monthly_price_inr;
                  const addon = seatChoice === "multi"
                    ? (billingChoice === "annual" ? p.multi_user_addon_inr * 10 : p.multi_user_addon_inr)
                    : 0;
                  const price = basePrice + addon;
                  return (
                    <div
                      key={p.id}
                      style={{
                        border: isCurrent ? "2px solid var(--gold-dark)" : "1px solid var(--border)",
                        borderRadius: "8px",
                        padding: "14px",
                        background: isCurrent ? "var(--bg-parchment)" : "#ffffff",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        gap: "12px",
                      }}
                    >
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <strong style={{ fontSize: "15.5px", color: "var(--navy)" }}>{p.name}</strong>
                          {isCurrent && <span className="badge badge-gold">Current Plan</span>}
                        </div>
                        <div style={{ fontSize: "20px", fontWeight: 800, color: "var(--navy)" }}>
                          ₹{price.toLocaleString("en-IN")}
                          <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--ink-subtle)" }}>
                            /{billingChoice === "annual" ? "yr" : "mo"}
                          </span>
                        </div>
                        <div style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                          {p.monthly_ai_queries} AI queries · {p.monthly_briefs_limit} briefs · {p.monthly_drafts_limit} drafts/mo
                        </div>
                      </div>
                      <button
                        type="button"
                        className={isCurrent ? "btn btn-secondary" : "btn btn-primary"}
                        disabled={
                          upgradingPlan !== null ||
                          (isCurrent &&
                            sub?.billing_cycle === billingChoice &&
                            sub?.seat_mode === seatChoice &&
                            (seatChoice === "single" || sub?.max_seats === seatCount))
                        }
                        onClick={() => void handleRequestUpgrade(p.id)}
                      >
                        <Sparkles size={13} />
                        <span>
                          {upgradingPlan === p.id
                            ? "Requesting..."
                            : isCurrent
                              ? "Update Billing / Seats"
                              : sub?.registered
                                ? `Switch to ${p.name}`
                                : `Request ${p.name}`}
                        </span>
                        <ArrowUpRight size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="split-2col">
        <section className="card">
          <div className="card-header">
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Cpu size={18} color="var(--navy)" />
              <h3 className="card-title">Offline Fallback Weights</h3>
            </div>
            {tierStatus && <span className="badge badge-gold">{tierStatus.config.tier} Tier</span>}
          </div>

          <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            {!tierStatus ? (
              <p style={{ fontSize: "13.5px", color: "var(--ink-muted)" }}>Detecting hardware configuration...</p>
            ) : (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "10px" }}>
                  <div style={{ padding: "10px 12px", background: "var(--bg-parchment)", border: "1px solid var(--border)", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "var(--ink-subtle)", fontWeight: 600 }}>SYSTEM RAM</div>
                    <div style={{ fontSize: "17px", fontWeight: 700, color: "var(--navy)" }}>{tierStatus.ram_gb.toFixed(1)} GB</div>
                  </div>
                  <div style={{ padding: "10px 12px", background: "var(--bg-parchment)", border: "1px solid var(--border)", borderRadius: "6px" }}>
                    <div style={{ fontSize: "11px", color: "var(--ink-subtle)", fontWeight: 600 }}>FREE STORAGE</div>
                    <div style={{ fontSize: "17px", fontWeight: 700, color: tierStatus.disk_ok ? "var(--emerald)" : "var(--crimson)" }}>
                      {formatBytes(tierStatus.free_disk_bytes)}
                    </div>
                  </div>
                </div>

                <div style={{ border: "1px solid var(--border)", borderRadius: "6px", padding: "12px", display: "flex", flexDirection: "column", gap: "6px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: "13.5px", color: "var(--navy)" }}>{tierStatus.config.model_name}</strong>
                    <span className={tierStatus.model_exists ? "badge badge-emerald" : "badge badge-amber"}>
                      {tierStatus.model_exists ? "SHA-256 Verified" : formatBytes(tierStatus.config.download_bytes)}
                    </span>
                  </div>
                  <div style={{ fontSize: "11.5px", color: "var(--ink-subtle)", wordBreak: "break-all" }}>
                    <HardDrive size={12} style={{ verticalAlign: "middle", marginRight: "4px" }} />
                    {tierStatus.model_dir} ({formatBytes(tierStatus.models_dir_bytes)} used)
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {tierStatus.catalog.map((m: ModelCatalogEntry) => {
                    const downloaded = tierStatus.downloaded_models.includes(m.id);
                    const active = m.id === tierStatus.active_model_id;
                    return (
                      <div
                        key={m.id}
                        style={{
                          border: active ? "2px solid var(--navy)" : "1px solid var(--border)",
                          borderRadius: "6px",
                          padding: "8px 10px",
                          background: active ? "var(--bg-parchment)" : "transparent",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "8px",
                        }}
                      >
                        <div style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--navy)" }}>
                          {m.label} {active && <span className="badge badge-navy">Active</span>}
                        </div>
                        <div style={{ display: "flex", gap: "6px" }}>
                          {!active && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ fontSize: "11.5px", padding: "4px 8px" }}
                              disabled={!isTauriRuntime() || tierStatus.loaded}
                              onClick={() => onSelectModel(m.id)}
                            >
                              Select
                            </button>
                          )}
                          {downloaded && (
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ color: "var(--crimson)", padding: "4px" }}
                              disabled={!isTauriRuntime() || (active && tierStatus.loaded)}
                              onClick={() => onDeleteModel(m.id)}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(busyDownload || progress) && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: 600 }}>
                      <span>Downloading offline weights...</span>
                      <span>{pct}%</span>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )}

                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!isTauriRuntime() || busyDownload || !tierStatus.disk_ok || (tierStatus.model_exists && tierStatus.embedder_exists)}
                    onClick={onDownload}
                  >
                    <Download size={14} />
                    <span>{tierStatus.model_exists ? "Weights Ready" : busyDownload ? "Downloading..." : "Download Offline Weights"}</span>
                  </button>
                  {!tierStatus.loaded ? (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!isTauriRuntime() || !tierStatus.model_exists || busyLoad}
                      onClick={onLoad}
                    >
                      <Power size={14} />
                      <span>{busyLoad ? "Loading..." : "Load Offline Model"}</span>
                    </button>
                  ) : (
                    <button type="button" className="btn btn-danger" onClick={onUnload}>
                      <Power size={14} />
                      <span>Unload Model</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <ShieldCheck size={18} color="var(--emerald)" />
              <h3 className="card-title">Privacy &amp; Compliance Architecture</h3>
            </div>
            <span className="badge badge-emerald">DPDP &amp; GDPR Safe</span>
          </div>

          <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "14px", padding: "12px", background: "var(--bg-parchment)", borderRadius: "8px", border: "1px solid var(--border)" }}>
              <img src={privacyShieldUrl} alt="LawYours Privacy Seal" style={{ width: "56px", height: "56px", objectFit: "contain" }} />
              <div style={{ fontSize: "13px", lineHeight: 1.5, color: "var(--ink)" }}>
                <strong>Attorney-Client Privilege by Design:</strong> Managed cloud AI enforces strict Zero Data Retention, while offline mode keeps all inference 100% on-device.
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {PRIVACY_INVARIANTS.map((item) => (
                <div key={item} style={{ display: "flex", alignItems: "flex-start", gap: "9px", fontSize: "13px", lineHeight: 1.5 }}>
                  <CheckCircle2 size={16} color="var(--emerald)" style={{ flexShrink: 0, marginTop: "2px" }} />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
