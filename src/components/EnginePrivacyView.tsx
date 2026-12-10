import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Cloud,
  Crown,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  GoogleAuthStatus,
  SubscriptionOverviewResponse,
  beginMobileGoogleAuth,
  completeMobileGoogleAuth,
  getGuestTrial,
  getSubscriptionStatus,
  isTauriRuntime,
  openAuthUrlInBrowser,
  requestPlanUpgrade,
  signInGoogleDesktop,
} from "../lib/tauri";

interface EnginePrivacyViewProps {
  googleAuth: GoogleAuthStatus | null;
  onRefreshSyncState: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const PRIVACY_PILLARS = [
  {
    key: "ai",
    title: "AI Requests",
    caption: "What leaves this device",
    items: [
      "Managed Zero Data Retention — prompts and case context are discarded once the reply returns.",
      "Precedent searches are stripped of client names and private identifiers before the query is sent.",
      "No personal API key is needed; routing, quotas and billing sit on your chambers subscription.",
    ],
  },
  {
    key: "local",
    title: "Local Storage",
    caption: "Where your files live",
    items: [
      "Matters, ledger facts, drafts, hearings and briefs are stored in an on-device SQLite ledger.",
      "Ingested source files are mirrored into your case Vault folder so search and export work offline.",
      "Nothing is uploaded to LawYours' own servers — cloud backup only happens to your Google Drive, on your say-so.",
    ],
  },
  {
    key: "cloud",
    title: "Cloud Backup",
    caption: "Off-device, only if you allow it",
    items: [
      "Sync blobs are end-to-end encrypted with a passphrase only you hold; the server never sees plaintext.",
      "Visible Drive uploads carry only your own generated exports, never raw client documents.",
      "Every purpose is opt-in and can be withdrawn here at any time.",
    ],
  },
  {
    key: "rights",
    title: "Your Rights",
    caption: "Control you keep",
    items: [
      "Right to erasure: wipe every local record, and the encrypted cloud copy, from Privacy & Sync.",
      "A sync and OAuth audit log records what left the device and when, retained on your schedule.",
    ],
  },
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
  googleAuth,
  onRefreshSyncState,
  onNotify,
}: EnginePrivacyViewProps) {
  const [subOverview, setSubOverview] = useState<SubscriptionOverviewResponse | null>(null);
  const [loadingSub, setLoadingSub] = useState(false);
  const [plansModalOpen, setPlansModalOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [mobileAuthUrl, setMobileAuthUrl] = useState<string | null>(null);
  const [mobileCallbackInput, setMobileCallbackInput] = useState("");
  const [upgradingPlan, setUpgradingPlan] = useState<string | null>(null);
  const [billingChoice, setBillingChoice] = useState<"monthly" | "annual">("monthly");
  const [seatChoice, setSeatChoice] = useState<"single" | "multi">("single");
  const [seatCount, setSeatCount] = useState(5);

  async function refreshSubscription() {
    setLoadingSub(true);
    try {
      if (!googleAuth?.connected && isTauriRuntime()) {
        const guest = await getGuestTrial();
        if (guest?.subscription) {
          setSubOverview({ subscription: guest.subscription, available_plans: [] });
          return;
        }
      }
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
    void refreshSubscription();
  }, [googleAuth?.connected, googleAuth?.email]);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    try {
      if (googleAuth?.is_android) {
        const start = await beginMobileGoogleAuth();
        setMobileAuthUrl(start.auth_url);
        openAuthUrlInBrowser(start.auth_url);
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
  const isSignedIn = Boolean(googleAuth?.connected) || !isTauriRuntime() || Boolean(sub?.trial);

  return (
    <div className="screen-stack settings-workspace">
      <div className="workspace-intro"><span className="workspace-kicker">Account</span><h2>Plan &amp; AI access</h2><p>Manage your subscription, usage and AI tools.</p></div>
      <section className="card gold-top-accent">
        <div className="card-header">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Crown size={18} color="var(--gold-dark)" />
            <h3 className="card-title">LawYours Subscription &amp; Chambers Access</h3>
          </div>
          <span className="badge badge-gold">
            {sub?.registered && sub.plan_name
              ? `${sub.plan_name} · ${sub.firm_name || "Chambers"}`
              : "Managed Cloud · ZDR"}
          </span>
        </div>

        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div
            style={{
              padding: "14px 16px",
              borderRadius: "8px",
              border: "1px solid var(--border)",
              background: "var(--bg-parchment)",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <span style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, color: "var(--navy)" }}>
                <Cloud size={16} color="var(--gold-dark)" />
                LawYours Managed AI
              </span>
              <span className="badge badge-emerald">Zero Data Retention</span>
            </div>
            <span style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.45 }}>
              Frontier legal intelligence included with your chambers subscription. No API keys to configure, no case data retained after a reply.
            </span>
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
                  background: "var(--bg-vellum)",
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
                  background: "var(--bg-vellum)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)", letterSpacing: "0.06em" }}>
                    {sub.trial ? "7-DAY TRIAL ALLOWANCE" : "MONTHLY FIRM QUOTA USAGE"}
                  </span>
                  {sub.seat_mode === "multi" && (
                    <span className="badge badge-navy">Your Seat: {sub.member_queries_used ?? 0} queries</span>
                  )}
                  {sub.trial && (
                    <span className="badge badge-gold">Trial ends {sub.period_end?.slice(0, 10)}</span>
                  )}
                </div>
                <UsageBar label="Managed AI Queries" used={sub.queries_used ?? 0} limit={sub.queries_limit ?? 0} />
                <UsageBar label="Case Brief Syntheses" used={sub.briefs_used ?? 0} limit={sub.briefs_limit ?? 0} />
                <UsageBar label="AI Draft Revisions" used={sub.drafts_used ?? 0} limit={sub.drafts_limit ?? 0} />
                {sub.trial && (
                  <UsageBar label="Draft Creations" used={sub.drafts_created ?? 0} limit={sub.drafts_created_limit ?? 5} />
                )}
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

              <button
                type="button"
                className="btn btn-primary"
                style={{ alignSelf: "flex-start" }}
                onClick={() => setPlansModalOpen(true)}
              >
                <Sparkles size={14} />
                <span>{sub?.registered ? "View Plans & Apply to Upgrade" : "View Plans & Apply for Activation"}</span>
                <ArrowUpRight size={14} />
              </button>
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div style={{ display: "flex", alignItems: "center", gap: "var(--sp-3)" }}>
            <ShieldCheck size={18} color="var(--emerald)" />
            <h3 className="card-title">How LawYours Handles Your Data</h3>
          </div>
          <span className="badge badge-emerald">On-device first</span>
        </div>

        <div className="card-body">
          <p className="pillar-lede">
            Attorney-client privilege is enforced by architecture, not by promise. Every AI call is Zero Data Retention,
            every search is de-identified before it leaves the device, and every cloud byte is encrypted under a
            passphrase only you hold.
          </p>

          <div className="pillar-grid">
            {PRIVACY_PILLARS.map((pillar) => (
              <article key={pillar.key} className="pillar">
                <header className="pillar-head">
                  <h4 className="pillar-title">{pillar.title}</h4>
                  <span className="pillar-caption">{pillar.caption}</span>
                </header>
                <ul className="pillar-list">
                  {pillar.items.map((item) => (
                    <li key={item}>
                      <CheckCircle2 size={15} color="var(--emerald)" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      {plansModalOpen && (
        <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="LawYours Plans">
          <div className="modal-panel" style={{ maxWidth: "940px", width: "100%" }}>
            <div className="card-header" style={{ flexWrap: "wrap", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "9px" }}>
                <Crown size={19} color="var(--gold-dark)" />
                <div>
                  <h3 className="card-title" style={{ margin: 0 }}>
                    {sub?.registered ? "Upgrade Your Chambers Plan" : "Choose a LawYours Plan"}
                  </h3>
                  <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                    Submit an application — LawYours activates your tier after confirmation.
                  </div>
                </div>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setPlansModalOpen(false)} aria-label="Close plans">
                <X size={18} />
              </button>
            </div>

            <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px", overflowY: "auto", maxHeight: "78vh" }}>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <select
                  className="input"
                  aria-label="Billing cycle"
                  value={billingChoice}
                  onChange={(e) => setBillingChoice(e.target.value as "monthly" | "annual")}
                  style={{ width: "auto" }}
                >
                  <option value="monthly">Monthly Billing</option>
                  <option value="annual">Annual Billing</option>
                </select>
                <select
                  className="input"
                  aria-label="Seat mode"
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
                    aria-label="Firm seats"
                    min={2}
                    max={200}
                    value={seatCount}
                    onChange={(e) => setSeatCount(Math.max(2, Number(e.target.value) || 2))}
                    style={{ width: "84px" }}
                  />
                )}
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
                  Pending application: <strong>{sub.pending_upgrade.requested_plan_id.toUpperCase()}</strong> ({sub.pending_upgrade.billing_cycle} · {sub.pending_upgrade.seat_mode} · {sub.pending_upgrade.requested_seats} seats) awaiting approval.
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
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                          <strong style={{ fontSize: "15.5px", color: "var(--navy)" }}>{p.name}</strong>
                          {isCurrent && <span className="badge badge-gold">Current</span>}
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
                            ? "Applying..."
                            : isCurrent
                              ? "Update Billing / Seats"
                              : sub?.registered
                                ? `Apply to Switch to ${p.name}`
                                : `Apply for ${p.name}`}
                        </span>
                        <ArrowUpRight size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div style={{ fontSize: "11.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
                Diamond is also available as a tailored chambers agreement for senior counsel and larger firms — apply and LawYours will scope it with you.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
