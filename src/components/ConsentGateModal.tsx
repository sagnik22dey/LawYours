import { useState } from "react";
import { CheckCircle2, Lock, ShieldCheck } from "lucide-react";
import logoUrl from "../assets/lawyours-logo.png";

interface ConsentGateModalProps {
  open: boolean;
  onAccept: () => Promise<void>;
}

/**
 * First-launch DPDP Act 2023 and GDPR consent gate blocking application access until explicit user consent.
 */
export function ConsentGateModal({ open, onAccept }: ConsentGateModalProps) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!open) {
    return null;
  }

  async function handleProceed() {
    if (!checked || busy) {
      return;
    }
    setBusy(true);
    try {
      await onAccept();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="DPDP and Privacy Consent"
      style={{ zIndex: 250, background: "rgba(11, 19, 38, 0.78)" }}
    >
      <div className="modal-panel" style={{ maxWidth: "600px" }}>
        <div
          className="card-header"
          style={{
            background: "linear-gradient(135deg, var(--navy) 0%, var(--navy-deep) 100%)",
            color: "#ffffff",
            borderBottom: "2px solid var(--gold)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <img src={logoUrl} alt="LawYours emblem" style={{ width: "38px", height: "38px", borderRadius: "8px" }} />
            <div>
              <h2 style={{ margin: 0, fontFamily: "var(--font-serif)", fontSize: "20px", color: "#ffffff" }}>
                Welcome to LawYours — Data &amp; Privacy Consent
              </h2>
              <div style={{ fontSize: "12px", color: "rgba(243, 240, 234, 0.78)", marginTop: "2px" }}>
                DPDP Act 2023 &amp; GDPR Compliance Verification
              </div>
            </div>
          </div>
          <span className="badge badge-gold">Required</span>
        </div>

        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "16px", overflowY: "auto" }}>
          <p style={{ margin: 0, fontSize: "13.5px", color: "var(--ink)", lineHeight: 1.6 }}>
            Before accessing LawYours, please review and confirm how your legal matter data is handled under India&apos;s{" "}
            <strong>Digital Personal Data Protection Act, 2023 (DPDP Act)</strong> and{" "}
            <strong>GDPR</strong> principles:
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ display: "flex", gap: "10px", alignItems: "flex-start", padding: "10px 12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
              <Lock size={17} color="var(--emerald)" style={{ flexShrink: 0, marginTop: "2px" }} />
              <div style={{ fontSize: "13px", lineHeight: 1.5 }}>
                <strong>Local-First Vault:</strong> Case files are read in place without duplication. Extracted text, briefs, and ledgers are stored strictly on your device.
              </div>
            </div>

            <div style={{ display: "flex", gap: "10px", alignItems: "flex-start", padding: "10px 12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
              <ShieldCheck size={17} color="var(--navy)" style={{ flexShrink: 0, marginTop: "2px" }} />
              <div style={{ fontSize: "13px", lineHeight: 1.5 }}>
                <strong>Zero Data Retention (ZDR) &amp; PII Guardrails:</strong> When using LawYours Managed Cloud AI, requests enforce <code>zdr: true</code> and <code>data_collection: deny</code>. Web precedent searches strip all client PII automatically.
              </div>
            </div>

            <div style={{ display: "flex", gap: "10px", alignItems: "flex-start", padding: "10px 12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)" }}>
              <CheckCircle2 size={17} color="var(--gold-dark)" style={{ flexShrink: 0, marginTop: "2px" }} />
              <div style={{ fontSize: "13px", lineHeight: 1.5 }}>
                <strong>Right to Erasure:</strong> You may permanently delete all locally stored matter data and consent records at any time from <em>Privacy &amp; Data</em>.
              </div>
            </div>
          </div>

          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: "10px",
              padding: "12px 14px",
              borderRadius: "8px",
              border: "1px solid var(--border-strong)",
              background: checked ? "rgba(21, 128, 61, 0.07)" : "#ffffff",
              cursor: "pointer",
              fontSize: "13px",
              lineHeight: 1.45,
              fontWeight: 500,
            }}
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              style={{ marginTop: "3px" }}
            />
            <span>
              I understand and explicitly consent to local processing of my case documents and optional Zero-Data-Retention AI routing under the DPDP Act 2023 &amp; GDPR.
            </span>
          </label>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!checked || busy}
              onClick={handleProceed}
              style={{ padding: "10px 20px", fontSize: "13.5px" }}
            >
              {busy ? "Recording Consent..." : "Accept & Enter LawYours"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
