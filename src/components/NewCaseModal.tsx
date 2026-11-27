import { useState } from "react";
import { X } from "lucide-react";

interface NewCaseModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, notes: string) => Promise<void>;
}

/**
 * Modal dialog for creating a new local legal matter container.
 */
export function NewCaseModal({ open, onClose, onCreate }: NewCaseModalProps) {
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Please enter a case title (e.g., State vs. Ramesh Kumar).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onCreate(name.trim(), notes.trim());
      setName("");
      setNotes("");
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="Create New Case">
      <div className="modal-panel">
        <div className="card-header">
          <h2 className="card-title">New Case Matter</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div>
            <label htmlFor="case-name-input" style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "6px" }}>
              Matter / Cause Title
            </label>
            <input
              id="case-name-input"
              className="input-field"
              placeholder="e.g., State vs. Ramesh Kumar — Bail u/s 438"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>
          <div>
            <label htmlFor="case-notes-input" style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "6px" }}>
              Court / Docket Notes (Optional)
            </label>
            <textarea
              id="case-notes-input"
              className="textarea-field"
              rows={3}
              placeholder="Forum, FIR number, next hearing date, or brief chamber note..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          {error && <div className="badge badge-crimson">{error}</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "4px" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Creating..." : "Create Matter"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
