import { AlertTriangle, X } from "lucide-react";
import { CASE_FOLDERS, ChunkRecord, DocumentRecord } from "../lib/tauri";

interface ChunksModalProps {
  doc: DocumentRecord | null;
  chunks: ChunkRecord[];
  loading: boolean;
  onClose: () => void;
}

function folderLabel(folderId: string): string {
  return CASE_FOLDERS.find((f) => f.id === folderId)?.label ?? "Other";
}

/**
 * Displays indexed verbatim text excerpts for an ingested document along with extraction quality alerts.
 */
export function ChunksModal({ doc, chunks, loading, onClose }: ChunksModalProps) {
  if (!doc) {
    return null;
  }

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="Document Excerpts">
      <div className="modal-panel" style={{ maxWidth: "780px" }}>
        <div className="card-header">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "4px" }}>
              <span className="badge badge-navy">{folderLabel(doc.folder_category)}</span>
              {doc.extraction_quality !== "good" && (
                <span className={`badge ${doc.extraction_quality === "low" ? "badge-crimson" : "badge-amber"}`}>
                  {doc.extraction_quality === "low" ? "Low Readability Scan" : "OCR Noise Filtered"}
                </span>
              )}
            </div>
            <h2 className="card-title">{doc.title}</h2>
            <div style={{ fontSize: "12px", color: "var(--ink-subtle)", marginTop: "2px", wordBreak: "break-all" }}>
              Vault: {doc.vault_path || doc.source_path}
            </div>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="card-body" style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: "12px" }}>
          {doc.quality_note && (
            <div className="warning-callout">
              <AlertTriangle size={16} color="#d97706" style={{ flexShrink: 0, marginTop: "2px" }} />
              <div style={{ fontSize: "12.5px", color: "var(--ink)" }}>{doc.quality_note}</div>
            </div>
          )}
          {loading ? (
            <p style={{ color: "var(--ink-muted)", fontSize: "14px" }}>Loading indexed excerpts...</p>
          ) : chunks.length === 0 ? (
            <p style={{ color: "var(--ink-muted)", fontSize: "14px" }}>No text excerpts extracted for this document.</p>
          ) : (
            chunks.map((c) => (
              <div
                key={c.id}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: "6px",
                  padding: "12px 14px",
                  background: "var(--bg-parchment)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px", alignItems: "center" }}>
                  <span className="badge badge-navy">Section #{c.chunk_seq + 1}</span>
                  {c.anchor_date && (
                    <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>
                      Date: {c.anchor_date}
                    </span>
                  )}
                </div>
                <div style={{ fontFamily: "var(--font-serif)", fontSize: "15px", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                  {c.text}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
