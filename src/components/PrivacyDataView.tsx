import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle,
  Cloud,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  AiEngineConfig,
  AppConsentStatus,
  ConsentPurposeRecord,
  GoogleAuthStatus,
  SyncSettingsStatus,
  beginMobileGoogleAuth,
  completeMobileGoogleAuth,
  deleteAuditLogsOlderThan,
  disconnectGoogleAccount,
  eraseAllData,
  isTauriRuntime,
  openAuthUrlInBrowser,
  recordConsentPurpose,
  recordDriveConsent,
  setAuditRetention,
  setSyncPassphrase,
  signInGoogleDesktop,
  syncGoogleCalendar,
  syncNow,
  wipeRemoteSyncData,
  withdrawConsentPurpose,
  withdrawDriveConsent,
} from "../lib/tauri";

interface PrivacyDataViewProps {
  appConsent: AppConsentStatus;
  aiConfig: AiEngineConfig | null;
  googleAuth: GoogleAuthStatus | null;
  consents: ConsentPurposeRecord[];
  syncSettings: SyncSettingsStatus | null;
  onRefreshSyncState: () => Promise<void>;
  onRefreshAllData: () => Promise<void>;
  onNotify: (msg: string) => void;
  onDataErased: () => void;
}

const PURPOSE_META: { purpose: string; title: string; description: string }[] = [
  {
    purpose: "drive_sync",
    title: "Cross-Device Generated Outputs Sync (Laptop ↔ Mobile)",
    description:
      "Syncs ONLY LawYours-generated outputs (drafts, case summaries, arguments, search results, and hearings — typically a few KB per case, never raw source PDFs/DOCX) into readable LawYours/Cases/<Case Name>/ folders in your Google Drive.",
  },
  {
    purpose: "google_calendar",
    title: "Google Calendar Hearing & Argument Reminders",
    description:
      "Pushes scheduled hearing dates and 1–2 day reminders to your Google Calendar (PII-minimized titles enabled by default).",
  },
  {
    purpose: "drive_backup",
    title: "Draft Export Backup to Google Drive",
    description:
      "Uploads explicitly exported .docx / .pdf / .txt drafts to your per-case LawYours/Cases/<Case Name>/Drafts folder or private appDataFolder.",
  },
];

/**
 * DPDP Act 2023 & GDPR control center managing Google OAuth PKCE, E2EE two-way sync, granular consents, and Right to Erasure.
 */
export function PrivacyDataView({
  appConsent,
  aiConfig,
  googleAuth,
  consents,
  syncSettings,
  onRefreshSyncState,
  onRefreshAllData,
  onNotify,
  onDataErased,
}: PrivacyDataViewProps) {
  const [mobileAuthUrl, setMobileAuthUrl] = useState<string | null>(null);
  const [mobileCallbackInput, setMobileCallbackInput] = useState("");
  const [passphraseInput, setPassphraseInput] = useState("");
  const [eraseConfirm, setEraseConfirm] = useState(false);
  const [eraseText, setEraseText] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);

  function isConsented(purpose: string): boolean {
    return consents.some((c) => c.purpose === purpose && c.consented);
  }

  async function handleToggleConsent(purpose: string, nextGrant: boolean) {
    setBusy(true);
    try {
      if (nextGrant) {
        if (purpose === "drive_backup") {
          await recordDriveConsent();
        } else {
          await recordConsentPurpose(purpose);
        }
        onNotify("Consent recorded.");
      } else {
        if (purpose === "drive_backup") {
          await withdrawDriveConsent();
        } else {
          await withdrawConsentPurpose(purpose);
        }
        onNotify("Consent withdrawn.");
      }
      await onRefreshSyncState();
    } catch (err) {
      onNotify(`Consent update failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleSignIn() {
    setBusy(true);
    try {
      if (googleAuth?.is_android) {
        const start = await beginMobileGoogleAuth();
        setMobileAuthUrl(start.auth_url);
        openAuthUrlInBrowser(start.auth_url);
        onNotify("Complete Google Sign-In in the browser; you will be redirected back to LawYours.");
      } else {
        const status = await signInGoogleDesktop();
        await onRefreshSyncState();
        onNotify(`Signed in to Google as ${status.email || "connected user"}.`);
      }
    } catch (err) {
      onNotify(`Google Sign-In failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteMobileFallback() {
    if (!mobileCallbackInput.trim()) {
      return;
    }
    setBusy(true);
    try {
      const status = await completeMobileGoogleAuth(mobileCallbackInput.trim());
      setMobileAuthUrl(null);
      setMobileCallbackInput("");
      await onRefreshSyncState();
      onNotify(`Connected Google account: ${status.email}`);
    } catch (err) {
      onNotify(`Mobile OAuth completion failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleSetAuditRetention(days: number) {
    setBusy(true);
    try {
      await setAuditRetention(days);
      await onRefreshSyncState();
      onNotify(`Audit logs now kept for ${days} days; older entries removed automatically.`);
    } catch (err) {
      onNotify(`Failed to update audit retention: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAuditOlderThan(days: number) {
    setBusy(true);
    try {
      const removed = await deleteAuditLogsOlderThan(days);
      await onRefreshSyncState();
      onNotify(removed > 0 ? `Deleted ${removed} audit log entr${removed === 1 ? "y" : "ies"} older than ${days} days.` : `No audit logs older than ${days} days.`);
    } catch (err) {
      onNotify(`Failed to delete audit logs: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnectGoogle() {
    setBusy(true);
    try {
      await disconnectGoogleAccount();
      await onRefreshSyncState();
      onNotify("Google account disconnected and OAuth tokens revoked.");
    } catch (err) {
      onNotify(`Disconnect failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePassphrase(e: React.FormEvent) {
    e.preventDefault();
    if (passphraseInput.trim().length < 8) {
      onNotify("Passphrase must be at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      await setSyncPassphrase(passphraseInput.trim());
      setPassphraseInput("");
      await onRefreshSyncState();
      onNotify("AES-256 sync passphrase saved on this device.");
    } catch (err) {
      onNotify(`Failed saving passphrase: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRunFullSync() {
    if (!googleAuth?.connected) {
      onNotify("Sign in with Google first.");
      return;
    }
    if (!isConsented("drive_sync")) {
      onNotify("Enable Cross-Device Encrypted Sync consent below before syncing.");
      return;
    }
    setSyncBusy(true);
    try {
      const report = await syncNow(passphraseInput.trim() || undefined);
      let calMsg = "";
      if (isConsented("google_calendar")) {
        const cal = await syncGoogleCalendar(null, syncSettings?.calendar_pii_minimized ?? true).catch(() => null);
        if (cal) {
          calMsg = ` · Calendar: ${cal.created} new, ${cal.updated} updated`;
        }
      }
      if (passphraseInput.trim()) {
        setPassphraseInput("");
      }
      await Promise.all([onRefreshSyncState(), onRefreshAllData()]);
      const syncKb = Math.max(0.1, report.total_sync_bytes / 1024).toFixed(1);
      onNotify(
        `Sync complete (${syncKb} KB): ${report.pushed_cases} pushed, ${report.pulled_cases} pulled, ${report.published_drive_files} Drive folder file(s) updated${calMsg}.`,
      );
    } catch (err) {
      const msg = String(err);
      if (msg.includes("session expired")) {
        await onRefreshSyncState();
        onNotify(`${msg} — open Google Sign-In above to reconnect.`);
      } else {
        onNotify(`Sync failed: ${msg}`);
      }
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleWipeRemote() {
    setBusy(true);
    try {
      const count = await wipeRemoteSyncData();
      await onRefreshSyncState();
      onNotify(`Deleted ${count} encrypted sync file(s) from Google Drive appDataFolder.`);
    } catch (err) {
      onNotify(`Remote wipe failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleErase() {
    if (eraseText !== "ERASE MY DATA") {
      onNotify('Type "ERASE MY DATA" exactly to confirm.');
      return;
    }
    setBusy(true);
    try {
      await eraseAllData();
      onNotify("All local data permanently erased.");
      setEraseConfirm(false);
      setEraseText("");
      onDataErased();
    } catch (err) {
      onNotify(`Erasure failed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="screen-stack settings-workspace">
      <div className="workspace-intro"><span className="workspace-kicker">Security</span><h2>Privacy &amp; sync</h2><p>Manage connected accounts, permissions and backup preferences.</p></div>
      <div className="card">
        <div className="card-header">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <ShieldCheck size={20} style={{ color: "var(--emerald)" }} />
            <h3 className="card-title">Privacy &amp; Compliance Overview</h3>
          </div>
          <span className="badge badge-emerald">On-device by default</span>
        </div>
        <div className="card-body" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px" }}>
          <div style={{ padding: "14px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
              <CheckCircle size={16} color="var(--emerald)" />
              <strong style={{ fontSize: "13.5px", color: "var(--navy)" }}>Application Consent</strong>
            </div>
            <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
              {appConsent.accepted
                ? `Granted on ${appConsent.accepted_at ?? "launch"}. Consent is verified before app usage.`
                : "Pending user confirmation."}
            </div>
          </div>

          <div style={{ padding: "14px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
              <Lock size={16} color="var(--navy)" />
              <strong style={{ fontSize: "13.5px", color: "var(--navy)" }}>Active AI Privacy Mode</strong>
            </div>
            <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
              {aiConfig?.mode === "cloud"
                ? "LawYours Managed Cloud AI with Zero Data Retention (zdr: true) and training opt-out enforced."
                : "100% On-Device storage and processing. Case records never leave your machine."}
            </div>
          </div>

          <div style={{ padding: "14px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
              <KeyRound size={16} color="var(--gold-dark)" />
              <strong style={{ fontSize: "13.5px", color: "var(--navy)" }}>Zero-Knowledge Sync</strong>
            </div>
            <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
              Direct Device ↔ Your Google Drive only. Encrypted locally with AES-256-GCM before upload.
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(420px, 100%), 1fr))", gap: "16px", alignItems: "stretch" }}>
        <div className="card gold-top-accent">
        <div className="card-header" style={{ flexWrap: "wrap", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Cloud size={19} color="var(--navy)" />
            <h3 className="card-title">Google Account (OAuth 2.0 PKCE) &amp; Two-Way Sync</h3>
          </div>
          <span className={`badge ${googleAuth?.connected ? "badge-emerald" : "badge-amber"}`}>
            {googleAuth?.connected ? googleAuth.email || "Connected" : "Not Connected"}
          </span>
        </div>
        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", padding: "12px 14px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
            <div>
              <strong style={{ fontSize: "13.5px", color: "var(--navy)" }}>
                {googleAuth?.connected
                  ? `Signed in as ${googleAuth.email || googleAuth.name}`
                  : "Sign in with Google for Calendar Reminders & Cross-Device Sync"}
              </strong>
              <div style={{ fontSize: "12px", color: "var(--ink-muted)", marginTop: "2px" }}>
                Device ID: <code>{syncSettings?.device_id ?? "local"}</code>
                {syncSettings?.last_synced_at ? ` · Last synced: ${syncSettings.last_synced_at}` : " · Not synced yet"}
              </div>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {!googleAuth?.connected ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !isTauriRuntime()}
                  onClick={handleGoogleSignIn}
                >
                  <Cloud size={15} />
                  <span>{busy ? "Opening Google..." : "Sign in with Google"}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={syncBusy || !isTauriRuntime()}
                    onClick={handleRunFullSync}
                  >
                    <RefreshCw size={15} />
                    <span>{syncBusy ? "Syncing..." : "Sync Laptop ↔ Mobile Now"}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={handleDisconnectGoogle}
                  >
                    <LogOut size={14} />
                    <span>Disconnect</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {mobileAuthUrl && (
            <div style={{ padding: "12px", borderRadius: "8px", background: "var(--amber-tint)", border: "1px solid var(--gold)", display: "flex", flexDirection: "column", gap: "8px" }}>
              <div style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--navy)" }}>
                Waiting for Google redirect callback (`com.lawyours.app:/oauth2redirect`). If your browser did not redirect automatically, paste the final redirect URL here:
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  className="input-field"
                  placeholder="com.lawyours.app:/oauth2redirect?code=..."
                  value={mobileCallbackInput}
                  onChange={(e) => setMobileCallbackInput(e.target.value)}
                />
                <button type="button" className="btn btn-primary" onClick={handleCompleteMobileFallback}>
                  Complete Sign-In
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSavePassphrase} style={{ padding: "12px 14px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: "8px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <KeyRound size={15} color="var(--gold-dark)" />
                <strong style={{ fontSize: "13px", color: "var(--navy)" }}>
                  End-to-End Sync Passphrase (AES-256-GCM)
                </strong>
              </div>
              <span className={`badge ${syncSettings?.has_passphrase ? "badge-emerald" : "badge-amber"}`}>
                {syncSettings?.has_passphrase ? "Passphrase Configured" : "Not Set"}
              </span>
            </div>
            <div style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
              Use the exact same passphrase on your Laptop and Mobile device. Never transmitted to Google or LawYours servers.
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <input
                type="password"
                className="input-field"
                style={{ flex: 1, minWidth: "220px" }}
                placeholder={syncSettings?.has_passphrase ? "Enter new passphrase to update..." : "Create a strong sync passphrase (min 8 chars)..."}
                value={passphraseInput}
                onChange={(e) => setPassphraseInput(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary" disabled={busy || passphraseInput.trim().length < 8}>
                Save Passphrase
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <CheckCircle size={18} color="var(--navy)" />
            <h3 className="card-title">Granular Data Consents</h3>
          </div>
          <span className="badge badge-amber">Opt-In Controls</span>
        </div>
        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {PURPOSE_META.map((item) => {
            const granted = isConsented(item.purpose);
            const rec = consents.find((c) => c.purpose === item.purpose);
            return (
              <div
                key={item.purpose}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  padding: "12px 14px",
                  borderRadius: "8px",
                  background: granted ? "rgba(21,128,61,0.08)" : "var(--bg-parchment)",
                  border: `1px solid ${granted ? "var(--emerald)" : "var(--border-strong)"}`,
                  flexWrap: "wrap",
                }}
              >
                {granted ? (
                  <CheckCircle size={18} style={{ color: "var(--emerald)", flexShrink: 0 }} />
                ) : (
                  <XCircle size={18} style={{ color: "var(--ink-subtle)", flexShrink: 0 }} />
                )}
                <div style={{ flex: 1, minWidth: "240px" }}>
                  <strong style={{ fontSize: "13px", color: "var(--navy)" }}>{item.title}</strong>
                  <div style={{ fontSize: "12px", color: "var(--ink-muted)", marginTop: "2px", lineHeight: 1.45 }}>
                    {item.description}
                  </div>
                  {rec?.consented_at && (
                    <div style={{ fontSize: "11px", color: "var(--ink-subtle)", marginTop: "3px" }}>
                      Granted: {rec.consented_at}
                      {rec.withdrawn_at && ` · Withdrawn: ${rec.withdrawn_at}`}
                    </div>
                  )}
                </div>
                {isTauriRuntime() && (
                  <button
                    type="button"
                    className={granted ? "btn btn-secondary" : "btn btn-primary"}
                    style={{ fontSize: "12px" }}
                    disabled={busy}
                    onClick={() => handleToggleConsent(item.purpose, !granted)}
                  >
                    {granted ? "Withdraw Consent" : "Grant Consent"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        </div>
      </div>

      {syncSettings && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Sync &amp; OAuth Audit Log</h3>
            <span className="badge badge-navy">
              {Math.min(syncSettings.audit_logs.length, 7)} of {syncSettings.audit_logs.length} recent
            </span>
          </div>
          <div className="card-body">
            <div className="retention-row">
              <span style={{ color: "var(--navy)" }}>Keep logs for:</span>
              {[7, 15, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`filter-pill${syncSettings.audit_retention_days === d ? " active" : ""}`}
                  disabled={busy}
                  onClick={() => handleSetAuditRetention(d)}
                >
                  {d} days
                </button>
              ))}
              <button
                type="button"
                className="btn btn-secondary"
                style={{ marginLeft: "auto" }}
                disabled={busy}
                onClick={() => handleDeleteAuditOlderThan(syncSettings.audit_retention_days)}
              >
                <Trash2 size={13} /> Delete older than {syncSettings.audit_retention_days} days
              </button>
            </div>
            {syncSettings.audit_logs.length === 0 ? (
              <p className="mono-meta">No audit events recorded yet.</p>
            ) : (
              <div className="audit-log-scroll">
                {syncSettings.audit_logs.slice(0, 7).map((log) => (
                  <div key={log.id} className="audit-log-row">
                    <span>
                      <span className="audit-log-kind">{log.sync_type}</span>
                      {log.summary}
                    </span>
                    <span className="mono-meta" style={{ flexShrink: 0 }}>{log.created_at}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="card erasure-card">
        <div className="card-header">
          <div style={{ display: "flex", alignItems: "center", gap: "var(--sp-3)" }}>
            <Trash2 size={18} style={{ color: "var(--crimson)" }} />
            <h3 className="card-title" style={{ color: "var(--crimson)" }}>Right to Erasure</h3>
          </div>
          <span className="badge badge-crimson">Irreversible</span>
        </div>
        <div className="card-body">
          <p style={{ fontSize: "13px", color: "var(--ink-muted)", margin: 0, lineHeight: 1.6 }}>
            You can withdraw everything LawYours holds about your matters at any time. Local data is wiped from this
            device; encrypted cloud data is wiped from your own Google Drive. Neither can be recovered afterwards.
          </p>

          <ul className="impact-list">
            <li><AlertTriangle size={13} color="var(--crimson)" /> Matters, documents &amp; indexed excerpts</li>
            <li><AlertTriangle size={13} color="var(--crimson)" /> Saved drafts and their version history</li>
            <li><AlertTriangle size={13} color="var(--crimson)" /> Hearing schedule &amp; ledger facts</li>
            <li><AlertTriangle size={13} color="var(--crimson)" /> Generated case briefs</li>
            <li><AlertTriangle size={13} color="var(--crimson)" /> Consent records &amp; app settings</li>
            <li><AlertTriangle size={13} color="var(--crimson)" /> Sync audit log</li>
          </ul>

          <div className="erasure-actions">
            {googleAuth?.connected && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={handleWipeRemote}
                title="Delete LawYours' encrypted files from your Google Drive only. Local data is kept."
              >
                <Cloud size={14} />
                <span>Wipe Cloud Sync Data</span>
              </button>
            )}
            {!eraseConfirm && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setEraseConfirm(true)}
              >
                <Trash2 size={14} />
                <span>Erase All Local Data</span>
              </button>
            )}
          </div>

          {eraseConfirm && (
            <div className="erasure-danger-zone">
              <label htmlFor="erase-confirm">
                <AlertTriangle size={15} />
                <span>Type <code>ERASE MY DATA</code> to confirm permanent deletion from this device:</span>
              </label>
              <input
                id="erase-confirm"
                className="input-field"
                value={eraseText}
                onChange={(e) => setEraseText(e.target.value)}
                placeholder="ERASE MY DATA"
                autoComplete="off"
              />
              <div className="erasure-confirm-row">
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleErase}
                  disabled={busy || eraseText !== "ERASE MY DATA"}
                >
                  {busy ? "Erasing..." : "Confirm Permanent Erasure"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setEraseConfirm(false);
                    setEraseText("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
