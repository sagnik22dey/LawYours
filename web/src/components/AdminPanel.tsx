import { useEffect, useState } from "react";
import {
  Activity,
  Building2,
  Check,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  AdminOverview,
  ApiError,
  PlanRecord,
  addFirmMember,
  adminLogin,
  createAdminFirm,
  deleteFirmMember,
  fetchAdminOverview,
  patchAdminFirm,
  patchFirmMember,
  resolveUpgradeRequest,
  saveAdminSettings,
  testAdminOpenRouter,
  updateAdminPlan,
} from "../api";

interface AdminPanelProps {
  onNotify: (msg: string) => void;
}

const ADMIN_TOKEN_KEY = "lawyours.adminToken";

/**
 * LawYours Admin Console for configuring tier OpenRouter models, Law Firm user groups, Google account seats, and upgrades.
 */
export function AdminPanel({ onNotify }: AdminPanelProps) {
  const [token, setToken] = useState<string>(() => window.sessionStorage.getItem(ADMIN_TOKEN_KEY) || "");
  const [passcode, setPasscode] = useState("");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [tab, setTab] = useState<"plans" | "firms" | "requests" | "trials" | "openrouter">("firms");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);

  const [openrouterKeyInput, setOpenrouterKeyInput] = useState("");
  const [zdrEnforced, setZdrEnforced] = useState(true);
  const [testModel, setTestModel] = useState("openai/gpt-4o-mini");
  const [testReply, setTestReply] = useState<string | null>(null);

  const [newFirmName, setNewFirmName] = useState("");
  const [newOwnerName, setNewOwnerName] = useState("");
  const [newOwnerEmail, setNewOwnerEmail] = useState("");
  const [newPlanId, setNewPlanId] = useState("gold");
  const [newBilling, setNewBilling] = useState<"monthly" | "annual">("monthly");
  const [newSeatMode, setNewSeatMode] = useState<"single" | "multi">("multi");
  const [newMaxSeats, setNewMaxSeats] = useState(5);

  const [memberDrafts, setMemberDrafts] = useState<
    Record<number, { name: string; email: string; role: string }>
  >({});

  const [draftPlans, setDraftPlans] = useState<Record<string, PlanRecord>>({});

  async function loadOverview(activeToken: string, announce = false) {
    setRefreshing(true);
    try {
      const data = await fetchAdminOverview(activeToken);
      setOverview(data);
      setZdrEnforced(data.settings.zdr_enforced);
      const map: Record<string, PlanRecord> = {};
      for (const p of data.plans) {
        map[p.id] = p;
      }
      setDraftPlans(map);
      setLoadedAt(new Date().toLocaleTimeString("en-IN", { hour12: false }));
      if (announce) {
        onNotify(
          data.discrepancies.length > 0
            ? `Refreshed — ${data.discrepancies.length} issue(s) need attention.`
            : "Admin data refreshed.",
        );
      }
      return true;
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 401) {
        window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        setToken("");
        setOverview(null);
        setLoadedAt(null);
        onNotify("Admin session expired. Please sign in again.");
      } else if (status === 0) {
        onNotify(`Server unreachable — ${String(err)}`);
      } else {
        onNotify(`Admin load failed: ${String(err)}`);
      }
      return false;
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (token) {
      void loadOverview(token);
    }
  }, [token]);

  async function handleRefresh() {
    if (!token) {
      return;
    }
    await loadOverview(token, true);
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await adminLogin(passcode);
      window.sessionStorage.setItem(ADMIN_TOKEN_KEY, res.token);
      setToken(res.token);
      setPasscode("");
      onNotify("Signed in to LawYours Admin Console.");
    } catch (err) {
      onNotify(`Login failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    setToken("");
    setOverview(null);
  }

  async function handleSavePlan(planId: string) {
    const plan = draftPlans[planId];
    if (!plan) {
      return;
    }
    setBusy(true);
    try {
      await updateAdminPlan(token, plan);
      await loadOverview(token);
      onNotify(`Updated ${plan.name} plan & OpenRouter model.`);
    } catch (err) {
      onNotify(`Plan update failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateFirm(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await createAdminFirm(token, {
        name: newFirmName,
        owner_name: newOwnerName || newFirmName,
        owner_email: newOwnerEmail,
        plan_id: newPlanId,
        billing_cycle: newBilling,
        seat_mode: newSeatMode,
        max_seats: newSeatMode === "multi" ? newMaxSeats : 1,
      });
      setNewFirmName("");
      setNewOwnerName("");
      setNewOwnerEmail("");
      await loadOverview(token);
      onNotify(`Created Law Firm group "${newFirmName}".`);
    } catch (err) {
      onNotify(`Create firm failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateFirm(firmId: number, payload: Record<string, unknown>, msg: string) {
    setBusy(true);
    try {
      await patchAdminFirm(token, firmId, payload);
      await loadOverview(token);
      onNotify(msg);
    } catch (err) {
      onNotify(`Update failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(firmId: number) {
    const draft = memberDrafts[firmId] || { name: "", email: "", role: "Associate" };
    if (!draft.name.trim() || !draft.email.trim()) {
      onNotify("Enter member name and Google email.");
      return;
    }
    setBusy(true);
    try {
      await addFirmMember(token, firmId, {
        member_name: draft.name.trim(),
        email: draft.email.trim(),
        role: draft.role || "Associate",
      });
      setMemberDrafts((prev) => ({
        ...prev,
        [firmId]: { name: "", email: "", role: "Associate" },
      }));
      await loadOverview(token);
      onNotify(`Added ${draft.email.trim()} to firm group.`);
    } catch (err) {
      onNotify(`Add member failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleMember(memberId: number, currentStatus: string) {
    setBusy(true);
    try {
      await patchFirmMember(token, memberId, {
        status: currentStatus === "active" ? "suspended" : "active",
      });
      await loadOverview(token);
      onNotify(currentStatus === "active" ? "Member suspended." : "Member activated.");
    } catch (err) {
      onNotify(`Member update failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(memberId: number) {
    setBusy(true);
    try {
      await deleteFirmMember(token, memberId);
      await loadOverview(token);
      onNotify("Member removed from firm.");
    } catch (err) {
      onNotify(`Remove member failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveReq(id: number, action: "approve" | "reject") {
    setBusy(true);
    try {
      await resolveUpgradeRequest(token, id, action);
      await loadOverview(token);
      onNotify(action === "approve" ? "Request approved & firm updated." : "Request rejected.");
    } catch (err) {
      onNotify(`Resolve failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(clearKey = false) {
    setBusy(true);
    try {
      await saveAdminSettings(token, {
        openrouter_api_key: openrouterKeyInput.trim() || undefined,
        clear_openrouter_key: clearKey,
        zdr_enforced: zdrEnforced,
      });
      setOpenrouterKeyInput("");
      await loadOverview(token);
      onNotify(clearKey ? "Master OpenRouter key cleared." : "Master OpenRouter settings saved on server.");
    } catch (err) {
      onNotify(`Settings error: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleTestOpenRouter() {
    setBusy(true);
    setTestReply(null);
    try {
      const res = await testAdminOpenRouter(token, {
        openrouter_api_key: openrouterKeyInput.trim() || undefined,
        model: testModel,
        zdr_enforced: zdrEnforced,
      });
      setTestReply(`${res.model}: ${res.reply}`);
      onNotify("OpenRouter ZDR route verified.");
    } catch (err) {
      setTestReply(`Error: ${String(err)}`);
      onNotify(`Test failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <div className="container" style={{ maxWidth: "460px", paddingTop: "64px" }}>
        <div className="card card-gold">
          <div className="card-header">
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Lock size={18} color="var(--navy)" />
              <h2 className="card-title">LawYours Admin Console</h2>
            </div>
          </div>
          <form onSubmit={handleLogin} className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <p style={{ margin: 0, fontSize: "13.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
              Sign in to manage Gold / Platinum / Diamond OpenRouter models, Law Firm user groups, Google account seats, and upgrade requests.
            </p>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "5px" }}>
                Admin Passcode
              </label>
              <input
                type="password"
                className="input"
                placeholder="Enter admin passcode..."
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Verifying..." : "Unlock Admin Console"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const pendingCount = overview?.upgrade_requests.filter((r) => r.status === "pending").length ?? 0;
  const totalMembers = (overview?.firms ?? []).reduce((sum, f) => sum + f.members.length, 0);

  return (
    <div className="container admin-workspace" style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <div className="card card-gold">
        <div className="card-header">
          <div>
            <h2 className="card-title">LawYours Admin Control Plane</h2>
            <div style={{ fontSize: "12.5px", color: "var(--ink-subtle)" }}>
              Google-authenticated Law Firm groups, tier models, and centralized OpenRouter ZDR routing
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            {loadedAt && (
              <span style={{ fontSize: "11.5px", color: "var(--ink-subtle)" }}>
                Updated {loadedAt}
              </span>
            )}
            <span className={`badge ${overview?.settings.has_openrouter_key ? "badge-emerald" : "badge-crimson"}`}>
              {overview?.settings.has_openrouter_key
                ? `OpenRouter Key Active (${overview.settings.masked_openrouter_key})`
                : "Master OpenRouter Key Missing"}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
            >
              <RefreshCw size={14} className={refreshing ? "spin" : undefined} />
              <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
            </button>
            <button type="button" className="btn btn-ghost" onClick={handleLogout}>
              <LogOut size={14} />
              <span>Lock</span>
            </button>
          </div>
        </div>
        <div className="card-body" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
          <div style={{ padding: "12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
            <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)" }}>LAW FIRM GROUPS</div>
            <div style={{ fontSize: "24px", fontWeight: 800, color: "var(--navy)" }}>
              {overview?.firms.length ?? 0}
            </div>
          </div>
          <div style={{ padding: "12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
            <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)" }}>TOTAL ADVOCATE SEATS</div>
            <div style={{ fontSize: "24px", fontWeight: 800, color: "var(--navy)" }}>
              {totalMembers}
            </div>
          </div>
          <div style={{ padding: "12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
            <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)" }}>PENDING REQUESTS</div>
            <div style={{ fontSize: "24px", fontWeight: 800, color: pendingCount > 0 ? "var(--gold-dark)" : "var(--navy)" }}>
              {pendingCount}
            </div>
          </div>
          <div style={{ padding: "12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
            <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)" }}>ACTIVE TRIALS</div>
            <div style={{ fontSize: "24px", fontWeight: 800, color: "var(--navy)" }}>
              {overview?.stats.trial_count ?? 0}
            </div>
          </div>
          <div style={{ padding: "12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
            <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)" }}>ZDR PRIVACY POLICY</div>
            <div style={{ fontSize: "16px", fontWeight: 700, color: overview?.settings.zdr_enforced ? "var(--emerald)" : "var(--crimson)", marginTop: "6px" }}>
              {overview?.settings.zdr_enforced ? "Enforced (zdr: true)" : "Disabled"}
            </div>
          </div>
        </div>

        {overview && overview.discrepancies.length > 0 && (
          <div className="card-body" style={{ paddingTop: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
            <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)" }}>
              CONFIGURATION ISSUES ({overview.discrepancies.length})
            </div>
            {overview.discrepancies.map((d) => (
              <div
                key={d.code}
                style={{
                  padding: "9px 12px",
                  borderRadius: "7px",
                  fontSize: "12.5px",
                  lineHeight: 1.45,
                  border: `1px solid ${d.level === "error" ? "rgba(190,30,45,0.35)" : "rgba(201,162,77,0.5)"}`,
                  background: d.level === "error" ? "rgba(190,30,45,0.07)" : "rgba(201,162,77,0.09)",
                  color: d.level === "error" ? "var(--crimson)" : "#92400e",
                }}
              >
                {d.message}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="toggle-group admin-navigation" style={{ alignSelf: "flex-start", flexWrap: "wrap" }}>
        <button type="button" className={`toggle-btn ${tab === "firms" ? "active" : ""}`} onClick={() => setTab("firms")}>
          <Users size={13} style={{ verticalAlign: "middle", marginRight: "6px" }} />
          Law Firms &amp; Members
        </button>
        <button type="button" className={`toggle-btn ${tab === "plans" ? "active" : ""}`} onClick={() => setTab("plans")}>
          <Layers size={13} style={{ verticalAlign: "middle", marginRight: "6px" }} />
          Plans &amp; AI Models
        </button>
        <button type="button" className={`toggle-btn ${tab === "requests" ? "active" : ""}`} onClick={() => setTab("requests")}>
          <ShieldCheck size={13} style={{ verticalAlign: "middle", marginRight: "6px" }} />
          Upgrade Requests ({pendingCount})
        </button>
        <button type="button" className={`toggle-btn ${tab === "trials" ? "active" : ""}`} onClick={() => setTab("trials")}>
          <Activity size={13} style={{ verticalAlign: "middle", marginRight: "6px" }} />
          Trial Accounts ({overview?.stats.trial_count ?? 0})
        </button>
        <button type="button" className={`toggle-btn ${tab === "openrouter" ? "active" : ""}`} onClick={() => setTab("openrouter")}>
          <KeyRound size={13} style={{ verticalAlign: "middle", marginRight: "6px" }} />
          OpenRouter Key &amp; Usage
        </button>
      </div>

      {tab === "firms" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div className="card">
            <div className="card-header">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Plus size={18} color="var(--gold-dark)" />
                <h3 className="card-title">Create Law Firm Group or Solo Advocate Account</h3>
              </div>
            </div>
            <form onSubmit={handleCreateFirm} className="card-body" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "10px", alignItems: "end" }}>
              <div>
                <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "4px" }}>Firm / Chambers Name</label>
                <input className="input" value={newFirmName} onChange={(e) => setNewFirmName(e.target.value)} placeholder="e.g., Dey & Associates" required />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "4px" }}>Lead Advocate Name</label>
                <input className="input" value={newOwnerName} onChange={(e) => setNewOwnerName(e.target.value)} placeholder="Adv. Sagnik Dey" />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "4px" }}>Lead Google Email</label>
                <input type="email" className="input" value={newOwnerEmail} onChange={(e) => setNewOwnerEmail(e.target.value)} placeholder="lead@chambers.in" required />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "4px" }}>Plan</label>
                <select className="select" value={newPlanId} onChange={(e) => setNewPlanId(e.target.value)}>
                  <option value="gold">Gold</option>
                  <option value="platinum">Platinum</option>
                  <option value="diamond">Diamond</option>
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "4px" }}>Billing</label>
                <select className="select" value={newBilling} onChange={(e) => setNewBilling(e.target.value as "monthly" | "annual")}>
                  <option value="monthly">Monthly</option>
                  <option value="annual">Annual</option>
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "4px" }}>Group Mode</label>
                <select className="select" value={newSeatMode} onChange={(e) => setNewSeatMode(e.target.value as "single" | "multi")}>
                  <option value="multi">Multi-User Firm</option>
                  <option value="single">Single User</option>
                </select>
              </div>
              {newSeatMode === "multi" && (
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "4px" }}>Max Seats</label>
                  <input type="number" min={2} max={100} className="input" value={newMaxSeats} onChange={(e) => setNewMaxSeats(Number(e.target.value))} />
                </div>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Create Firm Group
              </button>
            </form>
          </div>

          {(overview?.firms ?? []).map((firm) => {
            const memberDraft = memberDrafts[firm.id] || { name: "", email: "", role: "Associate" };
            return (
              <div key={firm.id} className="card card-gold">
                <div className="card-header">
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <Building2 size={18} color="var(--navy)" />
                      <h3 className="card-title">{firm.name}</h3>
                      <span className={`badge ${firm.status === "active" ? "badge-emerald" : "badge-crimson"}`}>
                        {firm.status.toUpperCase()}
                      </span>
                      <span className="badge badge-navy">
                        {firm.members.length} / {firm.max_seats} Seats
                      </span>
                    </div>
                    <div style={{ fontSize: "12px", color: "var(--ink-muted)", marginTop: "3px" }}>
                      Model: <code>{firm.openrouter_model}</code> · Usage: <strong>{firm.queries_used}/{firm.monthly_ai_queries}</strong> queries · <strong>{firm.briefs_used}/{firm.monthly_briefs_limit}</strong> briefs · <strong>{firm.drafts_used}/{firm.monthly_drafts_limit}</strong> drafts
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                    <select
                      className="select"
                      style={{ width: "auto", padding: "5px 10px" }}
                      value={firm.plan_id}
                      onChange={(e) => void handleUpdateFirm(firm.id, { plan_id: e.target.value }, `Moved ${firm.name} to ${e.target.value}`)}
                    >
                      <option value="gold">Gold</option>
                      <option value="platinum">Platinum</option>
                      <option value="diamond">Diamond</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: "5px 10px", fontSize: "12px" }}
                      onClick={() => void handleUpdateFirm(firm.id, { reset_usage: true }, `Reset quota for ${firm.name}`)}
                    >
                      Reset Quota
                    </button>
                    <button
                      type="button"
                      className={firm.status === "active" ? "btn btn-danger" : "btn btn-primary"}
                      style={{ padding: "5px 10px", fontSize: "12px" }}
                      onClick={() =>
                        void handleUpdateFirm(
                          firm.id,
                          { status: firm.status === "active" ? "suspended" : "active" },
                          firm.status === "active" ? "Firm suspended." : "Firm activated.",
                        )
                      }
                    >
                      {firm.status === "active" ? "Suspend Firm" : "Activate Firm"}
                    </button>
                  </div>
                </div>

                <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div style={{ overflowX: "auto" }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Advocate / Staff</th>
                          <th>Google Email</th>
                          <th>Role</th>
                          <th>Member Usage</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {firm.members.map((m) => (
                          <tr key={m.id}>
                            <td><strong>{m.member_name}</strong></td>
                            <td><code>{m.email}</code></td>
                            <td>{m.role}</td>
                            <td style={{ fontSize: "12px" }}>
                              {m.queries_used} queries · {m.briefs_used} briefs · {m.drafts_used} drafts
                            </td>
                            <td>
                              <span className={`badge ${m.status === "active" ? "badge-emerald" : "badge-crimson"}`}>
                                {m.status}
                              </span>
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: "6px" }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ padding: "4px 8px", fontSize: "11.5px" }}
                                  onClick={() => void handleToggleMember(m.id, m.status)}
                                >
                                  {m.status === "active" ? "Suspend" : "Activate"}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost"
                                  style={{ padding: "4px 6px", color: "var(--crimson)" }}
                                  onClick={() => void handleRemoveMember(m.id)}
                                  aria-label={`Remove ${m.email}`}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {firm.members.length < firm.max_seats && (
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", padding: "10px 12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
                      <UserPlus size={15} color="var(--navy)" />
                      <input
                        className="input"
                        style={{ flex: 1, minWidth: "150px" }}
                        placeholder="Advocate Name"
                        value={memberDraft.name}
                        onChange={(e) =>
                          setMemberDrafts((prev) => ({
                            ...prev,
                            [firm.id]: { ...memberDraft, name: e.target.value },
                          }))
                        }
                      />
                      <input
                        type="email"
                        className="input"
                        style={{ flex: 1.2, minWidth: "180px" }}
                        placeholder="Google Email (e.g. associate@gmail.com)"
                        value={memberDraft.email}
                        onChange={(e) =>
                          setMemberDrafts((prev) => ({
                            ...prev,
                            [firm.id]: { ...memberDraft, email: e.target.value },
                          }))
                        }
                      />
                      <select
                        className="select"
                        style={{ width: "auto" }}
                        value={memberDraft.role}
                        onChange={(e) =>
                          setMemberDrafts((prev) => ({
                            ...prev,
                            [firm.id]: { ...memberDraft, role: e.target.value },
                          }))
                        }
                      >
                        <option value="Managing Partner">Managing Partner</option>
                        <option value="Senior Advocate">Senior Advocate</option>
                        <option value="Associate">Associate</option>
                        <option value="Chambers Clerk">Chambers Clerk</option>
                      </select>
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleAddMember(firm.id)}>
                        Add to Firm
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === "plans" && (
        <div className="pricing-grid">
          {Object.values(draftPlans).map((plan) => (
            <div key={plan.id} className="card card-gold">
              <div className="card-header">
                <h3 className="card-title">{plan.name} Tier</h3>
                <span className={`badge badge-${plan.badge_color || "navy"}`}>{plan.id.toUpperCase()}</span>
              </div>
              <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", fontWeight: 700, marginBottom: "4px" }}>
                    OpenRouter Model ID (Hidden from Users)
                  </label>
                  <input
                    className="input"
                    value={plan.openrouter_model || ""}
                    onChange={(e) =>
                      setDraftPlans((prev) => ({
                        ...prev,
                        [plan.id]: { ...prev[plan.id], openrouter_model: e.target.value },
                      }))
                    }
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "3px" }}>Monthly (₹)</label>
                    <input
                      type="number"
                      className="input"
                      value={plan.monthly_price_inr}
                      onChange={(e) =>
                        setDraftPlans((prev) => ({
                          ...prev,
                          [plan.id]: { ...prev[plan.id], monthly_price_inr: Number(e.target.value) },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "3px" }}>Annual (₹)</label>
                    <input
                      type="number"
                      className="input"
                      value={plan.annual_price_inr}
                      onChange={(e) =>
                        setDraftPlans((prev) => ({
                          ...prev,
                          [plan.id]: { ...prev[plan.id], annual_price_inr: Number(e.target.value) },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "3px" }}>Multi-User Addon (₹)</label>
                    <input
                      type="number"
                      className="input"
                      value={plan.multi_user_addon_inr}
                      onChange={(e) =>
                        setDraftPlans((prev) => ({
                          ...prev,
                          [plan.id]: { ...prev[plan.id], multi_user_addon_inr: Number(e.target.value) },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "3px" }}>Max Multi Seats</label>
                    <input
                      type="number"
                      className="input"
                      value={plan.max_seats_multi}
                      onChange={(e) =>
                        setDraftPlans((prev) => ({
                          ...prev,
                          [plan.id]: { ...prev[plan.id], max_seats_multi: Number(e.target.value) },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "3px" }}>AI Queries / mo</label>
                    <input
                      type="number"
                      className="input"
                      value={plan.monthly_ai_queries}
                      onChange={(e) =>
                        setDraftPlans((prev) => ({
                          ...prev,
                          [plan.id]: { ...prev[plan.id], monthly_ai_queries: Number(e.target.value) },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "3px" }}>Briefs / mo</label>
                    <input
                      type="number"
                      className="input"
                      value={plan.monthly_briefs_limit}
                      onChange={(e) =>
                        setDraftPlans((prev) => ({
                          ...prev,
                          [plan.id]: { ...prev[plan.id], monthly_briefs_limit: Number(e.target.value) },
                        }))
                      }
                    />
                  </div>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, marginBottom: "3px" }}>Drafts / mo</label>
                  <input
                    type="number"
                    className="input"
                    value={plan.monthly_drafts_limit}
                    onChange={(e) =>
                      setDraftPlans((prev) => ({
                        ...prev,
                        [plan.id]: { ...prev[plan.id], monthly_drafts_limit: Number(e.target.value) },
                      }))
                    }
                  />
                </div>
                <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12.5px" }}>
                  <input
                    type="checkbox"
                    checked={plan.allow_offline_local}
                    onChange={(e) =>
                      setDraftPlans((prev) => ({
                        ...prev,
                        [plan.id]: { ...prev[plan.id], allow_offline_local: e.target.checked },
                      }))
                    }
                  />
                  <span>Allow Offline Local Weights Fallback</span>
                </label>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSavePlan(plan.id)}>
                  Save {plan.name} Configuration
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "requests" && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Plan Activation &amp; Upgrade Requests</h3>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Advocate / Firm</th>
                  <th>Current → Requested</th>
                  <th>Cycle &amp; Seats</th>
                  <th>Notes</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {(overview?.upgrade_requests ?? []).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.account_name || r.email}</strong>
                      <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>{r.email}</div>
                    </td>
                    <td>
                      <span className="badge badge-navy">{r.current_plan_id.toUpperCase()}</span> →{" "}
                      <span className="badge badge-gold">{r.requested_plan_id.toUpperCase()}</span>
                    </td>
                    <td>
                      {r.billing_cycle} · {r.seat_mode === "multi" ? `${r.requested_seats} seats` : "Single"}
                    </td>
                    <td style={{ maxWidth: "240px", fontSize: "12px", color: "var(--ink-muted)" }}>{r.notes || "—"}</td>
                    <td>
                      <span className={`badge ${r.status === "approved" ? "badge-emerald" : r.status === "rejected" ? "badge-crimson" : "badge-gold"}`}>
                        {r.status}
                      </span>
                    </td>
                    <td>
                      {r.status === "pending" && (
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button type="button" className="btn btn-primary" style={{ padding: "4px 10px", fontSize: "12px" }} onClick={() => void handleResolveReq(r.id, "approve")}>
                            <Check size={13} />
                            <span>Approve</span>
                          </button>
                          <button type="button" className="btn btn-danger" style={{ padding: "4px 10px", fontSize: "12px" }} onClick={() => void handleResolveReq(r.id, "reject")}>
                            <X size={13} />
                            <span>Reject</span>
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "trials" && (
        <div className="card">
          <div className="card-header">
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Activity size={18} color="var(--gold-dark)" />
              <div>
                <h3 className="card-title" style={{ margin: 0 }}>7-Day Trial Accounts</h3>
                <div style={{ fontSize: "11.5px", color: "var(--ink-subtle)" }}>
                  Guest (device-bound) and unassigned Google accounts. Trial model:{" "}
                  <code>{overview?.settings.trial_model ?? "—"}</code>
                </div>
              </div>
            </div>
            <span className="badge badge-navy">
              {overview?.trials.length ?? 0} total · {overview?.stats.trial_count ?? 0} active ·{" "}
              {overview?.stats.expired_trial_count ?? 0} expired
            </span>
          </div>

          <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {!overview || overview.trials.length === 0 ? (
              <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", padding: "14px 0", textAlign: "center" }}>
                No trial accounts yet. Guests and unassigned Google sign-ins appear here after their first AI request.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Identity</th>
                      <th>Type</th>
                      <th>Queries</th>
                      <th>Briefs</th>
                      <th>Drafts</th>
                      <th>Created</th>
                      <th>Expires</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.trials.map((t) => {
                      const lim = overview.settings.trial_limits;
                      const nearQuota = t.queries_used >= lim.queries;
                      return (
                        <tr key={t.id}>
                          <td style={{ fontWeight: 600, color: "var(--navy)" }}>
                            {t.email || t.display_name || "Guest Advocate"}
                          </td>
                          <td>
                            <span className="badge badge-navy">{t.identity_type === "guest" ? "Guest" : "Google"}</span>
                          </td>
                          <td style={{ color: nearQuota ? "var(--crimson)" : "var(--ink)" }}>
                            {t.queries_used}/{lim.queries}
                          </td>
                          <td>{t.briefs_used}/{lim.briefs}</td>
                          <td>{t.drafts_used}/{lim.drafts}</td>
                          <td style={{ color: "var(--ink-muted)" }}>{t.drafts_created}</td>
                          <td style={{ color: "var(--ink-muted)", whiteSpace: "nowrap" }}>
                            {t.started_at?.slice(0, 10)}
                          </td>
                          <td style={{ color: "var(--ink-muted)", whiteSpace: "nowrap" }}>
                            {t.expires_at?.slice(0, 10)}
                          </td>
                          <td>
                            <span className={t.expired ? "badge badge-crimson" : "badge badge-emerald"}>
                              {t.expired ? "Expired" : "Active"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "openrouter" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div className="card card-gold">
            <div className="card-header">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <KeyRound size={18} color="var(--navy)" />
                <h3 className="card-title">Master Server OpenRouter API Key (Never Shared With Users)</h3>
              </div>
            </div>
            <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "12px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                    Master OpenRouter API Key {overview?.settings.has_openrouter_key ? `(Saved: ${overview.settings.masked_openrouter_key})` : ""}
                  </label>
                  <input
                    type="password"
                    className="input"
                    placeholder="sk-or-v1-..."
                    value={openrouterKeyInput}
                    onChange={(e) => setOpenrouterKeyInput(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                    Test Target Model
                  </label>
                  <input className="input" value={testModel} onChange={(e) => setTestModel(e.target.value)} />
                </div>
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
                <input type="checkbox" checked={zdrEnforced} onChange={(e) => setZdrEnforced(e.target.checked)} />
                <span>
                  Enforce Zero Data Retention (<code>zdr: true</code>, <code>data_collection: &quot;deny&quot;</code>) on every proxied user request
                </span>
              </label>
              {testReply && (
                <div style={{ padding: "10px 12px", borderRadius: "6px", background: "var(--bg-parchment)", border: "1px solid var(--border)", fontSize: "12.5px" }}>
                  <strong>Verification:</strong> {testReply}
                </div>
              )}
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSaveSettings(false)}>
                  Save Master Key &amp; Policy
                </button>
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void handleTestOpenRouter()}>
                  Test OpenRouter Route
                </button>
                {overview?.settings.has_openrouter_key && (
                  <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void handleSaveSettings(true)}>
                    Clear Key
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Activity size={18} color="var(--navy)" />
                <h3 className="card-title">Recent Managed AI Usage Logs</h3>
              </div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Firm Group</th>
                    <th>Advocate</th>
                    <th>Action</th>
                    <th>Admin Model Used</th>
                    <th>Est. Tokens</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.usage_logs ?? []).map((u) => (
                    <tr key={u.id}>
                      <td><strong>{u.firm_name}</strong></td>
                      <td>{u.email}</td>
                      <td><span className="badge badge-navy">{u.action_type}</span></td>
                      <td><code>{u.model_used}</code></td>
                      <td>{u.tokens_est}</td>
                      <td style={{ fontSize: "12px", color: "var(--ink-subtle)" }}>{u.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
