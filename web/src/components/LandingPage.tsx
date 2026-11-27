import { useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  FileEdit,
  Laptop,
  Scale,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { PlanRecord, fetchPublicPlans, submitPlanRequest } from "../api";

interface LandingPageProps {
  onNotify: (msg: string) => void;
}

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "DPDP Act 2023 & Zero Retention",
    desc: "Client files stay inside your local vault. Cloud AI routes strictly through Zero Data Retention endpoints — never stored or trained on.",
  },
  {
    icon: Smartphone,
    title: "Laptop ↔ Mobile Generated Sync",
    desc: "Dictate quick edits on mobile in court and review full pleadings on desktop. Generated drafts, briefs, and arguments sync cleanly per case in your Google Drive.",
  },
  {
    icon: Calendar,
    title: "Court Hearings & Reminders",
    desc: "Schedule hearings, plaintiff arguments, and filing deadlines synced to Google Calendar with automatic 1–2 day popup and email alerts.",
  },
  {
    icon: FileEdit,
    title: "Built-in Indian Legal Templates",
    desc: "Masked bail petitions, NI 138 complaints, writs, deeds, contracts, and affidavits auto-filled from your case ledger with integrated spelling & grammar checking.",
  },
];

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

/**
 * Public LawYours brand landing page showcasing features, DPDP compliance, and INR Gold/Platinum/Diamond subscription pricing.
 */
export function LandingPage({ onNotify }: LandingPageProps) {
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("monthly");
  const [seatMode, setSeatMode] = useState<"single" | "multi">("single");
  const [requestPlan, setRequestPlan] = useState<PlanRecord | null>(null);
  const [accountName, setAccountName] = useState("");
  const [email, setEmail] = useState("");
  const [seats, setSeats] = useState(3);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchPublicPlans()
      .then((res) => setPlans(res.plans))
      .catch(() => {});
  }, []);

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!requestPlan) {
      return;
    }
    setBusy(true);
    try {
      const res = await submitPlanRequest({
        account_name: accountName.trim(),
        email: email.trim(),
        requested_plan_id: requestPlan.id,
        billing_cycle: billingCycle,
        seat_mode: seatMode,
        requested_seats: seatMode === "multi" ? seats : 1,
        notes: notes.trim(),
      });
      onNotify(res.message);
      setRequestPlan(null);
      setAccountName("");
      setEmail("");
      setNotes("");
    } catch (err) {
      onNotify(`Request failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <section className="hero-banner">
        <div className="hero-inner">
          <div>
            <div className="hero-kicker">
              <ShieldCheck size={14} />
              <span>DPDP Act 2023 Compliant · Windows &amp; Android</span>
            </div>
            <h1 className="hero-title">
              Private AI Chambers Assistant for Advocates &amp; Law Firms
            </h1>
            <p className="hero-copy">
              Index FIRs, orders, and plaints in place. Draft pleadings from built-in masked Indian legal templates with voice dictation and grammar checking, sync hearings to Google Calendar, and keep generated outputs synchronized across Laptop and Mobile — powered by Zero Data Retention AI.
            </p>
            <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
              <a href="#pricing" className="btn btn-gold" style={{ textDecoration: "none" }}>
                <Sparkles size={15} />
                <span>View Gold / Platinum / Diamond Plans</span>
              </a>
              <a href="#features" className="btn btn-secondary" style={{ textDecoration: "none" }}>
                <ShieldCheck size={15} />
                <span>Explore Features</span>
              </a>
            </div>
          </div>

          <div className="card" style={{ background: "rgba(255,255,255,0.06)", borderColor: "rgba(201,162,77,0.35)", color: "#ffffff" }}>
            <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span className="badge badge-gold">Turnkey Firm Deployment</span>
                <span style={{ fontSize: "12px", color: "rgba(243,240,234,0.75)" }}>Zero API Key Hassle</span>
              </div>
              <div style={{ fontFamily: "var(--font-serif)", fontSize: "22px", fontWeight: 600 }}>
                Zero Configuration for Advocates
              </div>
              <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.55, color: "rgba(243,240,234,0.82)" }}>
                Lawyers never configure models or API keys. Activate your firm&apos;s LawYours license key once and get instant managed ZDR AI, offline fallback, Google Calendar alerts, and encrypted Drive sync.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "12.5px" }}>
                <div style={{ padding: "10px", borderRadius: "8px", background: "rgba(255,255,255,0.06)" }}>
                  <Laptop size={15} color="#c9a24d" />
                  <div style={{ fontWeight: 700, marginTop: "4px" }}>Windows Desktop</div>
                  <div style={{ color: "rgba(243,240,234,0.72)" }}>Heavy brief &amp; drafting load</div>
                </div>
                <div style={{ padding: "10px", borderRadius: "8px", background: "rgba(255,255,255,0.06)" }}>
                  <Smartphone size={15} color="#c9a24d" />
                  <div style={{ fontWeight: 700, marginTop: "4px" }}>Android Chambers</div>
                  <div style={{ color: "rgba(243,240,234,0.72)" }}>Courtroom prep &amp; quick edits</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="container">
        <div style={{ textAlign: "center", marginBottom: "28px" }}>
          <h2 style={{ fontFamily: "var(--font-serif)", fontSize: "30px", color: "var(--navy)", margin: "0 0 8px" }}>
            Built Around Attorney-Client Confidentiality
          </h2>
          <p style={{ margin: 0, color: "var(--ink-muted)", fontSize: "15px" }}>
            Every workflow keeps client records under your firm&apos;s control.
          </p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(260px, 100%), 1fr))", gap: "18px" }}>
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="card card-gold">
                <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div style={{ width: "38px", height: "38px", borderRadius: "8px", background: "rgba(20,33,61,0.08)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                    <Icon size={20} color="var(--navy)" />
                  </div>
                  <h3 style={{ margin: 0, fontSize: "16px", color: "var(--navy)" }}>{f.title}</h3>
                  <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.55, color: "var(--ink-muted)" }}>{f.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section id="pricing" className="container" style={{ paddingTop: "12px", paddingBottom: "56px" }}>
        <div style={{ textAlign: "center", marginBottom: "24px" }}>
          <h2 style={{ fontFamily: "var(--font-serif)", fontSize: "32px", color: "var(--navy)", margin: "0 0 8px" }}>
            Chambers Subscription Plans (INR)
          </h2>
          <p style={{ margin: "0 0 18px", color: "var(--ink-muted)", fontSize: "14.5px" }}>
            Managed Zero Data Retention AI with admin-provisioned activation. Upgrade anytime from inside LawYours.
          </p>

          <div style={{ display: "flex", justifyContent: "center", gap: "14px", flexWrap: "wrap" }}>
            <div className="toggle-group" role="group" aria-label="Billing cycle">
              <button
                type="button"
                className={`toggle-btn ${billingCycle === "monthly" ? "active" : ""}`}
                onClick={() => setBillingCycle("monthly")}
              >
                Monthly
              </button>
              <button
                type="button"
                className={`toggle-btn ${billingCycle === "annual" ? "active" : ""}`}
                onClick={() => setBillingCycle("annual")}
              >
                Annual (2 Months Free)
              </button>
            </div>

            <div className="toggle-group" role="group" aria-label="Account type">
              <button
                type="button"
                className={`toggle-btn ${seatMode === "single" ? "active" : ""}`}
                onClick={() => setSeatMode("single")}
              >
                Single Advocate (1 Seat)
              </button>
              <button
                type="button"
                className={`toggle-btn ${seatMode === "multi" ? "active" : ""}`}
                onClick={() => setSeatMode("multi")}
              >
                Multi-User Law Firm
              </button>
            </div>
          </div>
        </div>

        <div className="pricing-grid">
          {plans.map((plan) => {
            const basePrice = billingCycle === "annual" ? plan.annual_price_inr : plan.monthly_price_inr;
            const addon = seatMode === "multi"
              ? (billingCycle === "annual" ? plan.multi_user_addon_inr * 10 : plan.multi_user_addon_inr)
              : 0;
            const total = basePrice + addon;
            const isPlatinum = plan.id === "platinum";
            return (
              <article
                key={plan.id}
                className={`card ${isPlatinum ? "card-gold" : ""}`}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  border: isPlatinum ? "2px solid var(--gold)" : undefined,
                }}
              >
                <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <h3 style={{ margin: 0, fontFamily: "var(--font-serif)", fontSize: "24px", color: "var(--navy)" }}>
                      {plan.name}
                    </h3>
                    <span className={`badge badge-${plan.badge_color || "navy"}`}>
                      {isPlatinum ? "Most Popular" : seatMode === "multi" ? `Up to ${plan.max_seats_multi} seats` : "Solo Counsel"}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-muted)", minHeight: "38px" }}>
                    {plan.tagline}
                  </p>
                  <div>
                    <div style={{ fontSize: "34px", fontWeight: 800, color: "var(--navy)" }}>
                      {formatInr(total)}
                      <span style={{ fontSize: "13.5px", fontWeight: 500, color: "var(--ink-subtle)" }}>
                        /{billingCycle === "annual" ? "year" : "month"}
                      </span>
                    </div>
                    {seatMode === "multi" && (
                      <div style={{ fontSize: "12px", color: "var(--ink-muted)", marginTop: "2px" }}>
                        Includes base firm workspace + multi-user license (up to {plan.max_seats_multi} advocates)
                      </div>
                    )}
                  </div>

                  <div style={{ padding: "10px 12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)", fontSize: "12.5px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                    <span>AI Queries: <strong>{plan.monthly_ai_queries}/mo</strong></span>
                    <span>Briefs: <strong>{plan.monthly_briefs_limit}/mo</strong></span>
                    <span>Drafts: <strong>{plan.monthly_drafts_limit}/mo</strong></span>
                    <span>Seats: <strong>{seatMode === "multi" ? `Up to ${plan.max_seats_multi}` : "1"}</strong></span>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {plan.features.map((feat) => (
                      <div key={feat} style={{ display: "flex", alignItems: "flex-start", gap: "8px", fontSize: "13px" }}>
                        <CheckCircle2 size={15} color="var(--emerald)" style={{ flexShrink: 0, marginTop: "2px" }} />
                        <span>{feat}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ padding: "0 20px 20px" }}>
                  <button
                    type="button"
                    className={isPlatinum ? "btn btn-gold" : "btn btn-primary"}
                    style={{ width: "100%" }}
                    onClick={() => setRequestPlan(plan)}
                  >
                    <Scale size={15} />
                    <span>Request {plan.name} Activation</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {requestPlan && (
        <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="Request Subscription Activation">
          <div className="modal-panel">
            <div className="card-header">
              <h3 className="card-title">Request {requestPlan.name} Plan Activation</h3>
              <button type="button" className="btn btn-ghost" onClick={() => setRequestPlan(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSubmitRequest} className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>
                Selected: <strong>{requestPlan.name}</strong> · <strong>{billingCycle}</strong> · <strong>{seatMode === "multi" ? "Multi-User Firm" : "Single Advocate"}</strong>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                  Advocate or Law Firm Name
                </label>
                <input
                  className="input"
                  placeholder="e.g., Chambers of Adv. Sagnik Dey"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                  Work / Google Email
                </label>
                <input
                  type="email"
                  className="input"
                  placeholder="advocate@chambers.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              {seatMode === "multi" && (
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                    Number of Advocate Seats (max {requestPlan.max_seats_multi})
                  </label>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Users size={15} color="var(--navy)" />
                    <input
                      type="number"
                      min={2}
                      max={requestPlan.max_seats_multi}
                      className="input"
                      value={seats}
                      onChange={(e) => setSeats(Number(e.target.value))}
                    />
                  </div>
                </div>
              )}
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                  Notes (optional)
                </label>
                <textarea
                  className="textarea"
                  rows={2}
                  placeholder="Bar council / firm details or onboarding timeline..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "4px" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setRequestPlan(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? "Submitting..." : "Submit Activation Request"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
