import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  ClipboardList,
  Cloud,
  Eye,
  FileEdit,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  BriefGenerationResult,
  CASE_FOLDERS,
  CaseBriefRecord,
  CaseDraftRecord,
  CaseEventRecord,
  CaseGeneratedFolderTree,
  CaseRecord,
  DocumentRecord,
  GeneratedOutputItem,
  LedgerEntry,
  Phase,
  getCaseGeneratedTree,
  isTauriRuntime,
} from "../lib/tauri";
import { RichLegalText } from "./RichLegalText";
import { CaseFileTree } from "./CaseFileTree";

interface CaseLibraryViewProps {
  viewMode: "files" | "ledger" | "brief";
  activeCase: CaseRecord | null;
  cases: CaseRecord[];
  documents: DocumentRecord[];
  drafts: CaseDraftRecord[];
  events: CaseEventRecord[];
  ledgerEntries: LedgerEntry[];
  brief: CaseBriefRecord | null;
  briefResult: BriefGenerationResult | null;
  busyIngest: boolean;
  busyBrief: boolean;
  onIngestFiles: () => Promise<void>;
  onViewChunks: (doc: DocumentRecord) => Promise<void>;
  onDeleteDoc: (docId: number) => Promise<void>;
  onMoveDocFolder: (docId: number, folderCategory: string) => Promise<void>;
  onMoveDocToCase: (docId: number, targetCaseId: number) => Promise<void>;
  onDismissDocWarning: (docId: number) => Promise<void>;
  onOpenDraft: (draft: CaseDraftRecord) => void;
  onDeleteDraft: (draftId: number) => Promise<void>;
  onGenerateBrief: () => Promise<void>;
  onOpenNewCase: () => void;
  onNavigatePhase: (phase: Phase) => void;
}

const FIELD_LABELS: Record<string, string> = {
  first_party: "First Party",
  opposite_party: "Opposite Party",
  doc_type: "Document Type",
  section: "Section",
  year: "Year",
  key_date: "Key Date",
};

function formatFolderLabel(folderId: string): string {
  return CASE_FOLDERS.find((f) => f.id === folderId)?.label ?? "Other";
}

function formatLedgerValue(field: string, value: string): string {
  if (field !== "doc_type") {
    return value;
  }
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Renders Case Files (structured litigation folders & alerts), Extraction Ledger, or Case Brief Summary screens.
 */
export function CaseLibraryView({
  viewMode,
  activeCase,
  cases,
  documents,
  drafts,
  events,
  ledgerEntries,
  brief,
  briefResult,
  busyIngest,
  busyBrief,
  onIngestFiles,
  onViewChunks,
  onDeleteDoc,
  onMoveDocFolder,
  onMoveDocToCase,
  onDismissDocWarning,
  onOpenDraft,
  onDeleteDraft,
  onGenerateBrief,
  onOpenNewCase,
  onNavigatePhase,
}: CaseLibraryViewProps) {
  const [folderFilter, setFolderFilter] = useState("all");
  const [fileQuery, setFileQuery] = useState("");
  useEffect(() => { setFolderFilter("all"); setFileQuery(""); }, [activeCase?.id]);
  const [ledgerFilter, setLedgerFilter] = useState("");
  const [driveTree, setDriveTree] = useState<CaseGeneratedFolderTree | null>(null);
  const [previewDriveItem, setPreviewDriveItem] = useState<GeneratedOutputItem | null>(null);

  useEffect(() => {
    if (!activeCase?.id) {
      setDriveTree(null);
      return;
    }
    getCaseGeneratedTree(activeCase.id)
      .then(setDriveTree)
      .catch(() => setDriveTree(null));
  }, [activeCase?.id, drafts.length, events.length, brief?.updated_at, ledgerEntries.length]);

  const totalChunks = useMemo(
    () => documents.reduce((acc, d) => acc + d.chunk_count, 0),
    [documents],
  );

  const folderOf = (d: DocumentRecord) =>
    CASE_FOLDERS.some((f) => f.id === d.folder_category) ? d.folder_category : "other";

  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = { all: documents.length };
    for (const f of CASE_FOLDERS) {
      counts[f.id] = 0;
    }
    for (const d of documents) {
      const key = folderOf(d);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [documents]);

  const filledFolders = useMemo(
    () => CASE_FOLDERS.filter((f) => (folderCounts[f.id] ?? 0) > 0),
    [folderCounts],
  );

  const emptyFolders = useMemo(
    () => CASE_FOLDERS.filter((f) => (folderCounts[f.id] ?? 0) === 0),
    [folderCounts],
  );

  const filteredDocs = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    return documents.filter((d) => (folderFilter === "all" || folderOf(d) === folderFilter) && (!q || `${d.title} ${d.doc_type} ${d.folder_category}`.toLowerCase().includes(q)));
  }, [documents, folderFilter, fileQuery]);

  const alertDocs = useMemo(
    () =>
      documents.filter(
        (d) => Boolean(d.relation_warning) || d.extraction_quality === "low",
      ),
    [documents],
  );

  const otherCases = useMemo(
    () => cases.filter((c) => c.id !== activeCase?.id),
    [cases, activeCase],
  );

  const filteredLedger = useMemo(() => {
    const q = ledgerFilter.trim().toLowerCase();
    if (!q) {
      return ledgerEntries;
    }
    return ledgerEntries.filter(
      (e) =>
        e.field.toLowerCase().includes(q) ||
        e.value.toLowerCase().includes(q) ||
        e.doc_title.toLowerCase().includes(q),
    );
  }, [ledgerEntries, ledgerFilter]);

  const briefText = briefResult?.brief ?? brief?.brief ?? "";
  const flaggedSentences = briefResult?.flagged_unsupported ?? [];

  const subNavBar = (
    <div className="filter-pills-row" role="tablist" aria-label="Case workspace options" style={{ marginBottom: 0 }}>
      <button
        type="button"
        role="tab"
        aria-selected={viewMode === "files"}
        className={`filter-pill ${viewMode === "files" ? "active" : ""}`}
        onClick={() => onNavigatePhase("library")}
      >
        <Folder size={13} />
        <span>Files &amp; Ingestion</span>
        <span className="filter-pill-count">{documents.length}</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={viewMode === "ledger"}
        className={`filter-pill ${viewMode === "ledger" ? "active" : ""}`}
        onClick={() => onNavigatePhase("ledger")}
      >
        <ClipboardList size={13} />
        <span>Extraction Ledger</span>
        <span className="filter-pill-count">{ledgerEntries.length}</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={viewMode === "brief"}
        className={`filter-pill ${viewMode === "brief" ? "active" : ""}`}
        onClick={() => onNavigatePhase("brief")}
      >
        <FileText size={13} />
        <span>Case Brief Summary</span>
        <span className="filter-pill-count">{briefText ? "Ready" : "New"}</span>
      </button>
    </div>
  );

  if (viewMode === "ledger") {
    return (
      <div className="screen-stack">
        {subNavBar}
        <section className="card gold-top-accent">
          <div className="card-header">
            <div>
              <h3 className="card-title">Structured Extraction Ledger</h3>
              <div className="muted-caption">
                Verified parties, statutory sections, contextual dates, and folder classifications
              </div>
            </div>
            <span className="badge badge-navy">{filteredLedger.length} facts</span>
          </div>
          <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ position: "relative" }}>
              <Search
                size={16}
                style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "var(--ink-subtle)" }}
              />
              <input
                className="input-field"
                style={{ paddingLeft: "36px" }}
                placeholder="Filter parties, sections, dates, or source docs..."
                value={ledgerFilter}
                onChange={(e) => setLedgerFilter(e.target.value)}
              />
            </div>

            {filteredLedger.length === 0 ? (
              <div className="empty-state-box">
                <p style={{ margin: "0 0 12px" }}>
                  No ledger entries extracted yet for <strong>{activeCase?.name ?? "this matter"}</strong>.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onNavigatePhase("library")}
                >
                  <FilePlus2 size={15} />
                  <span>Go to Case Files to Ingest</span>
                </button>
              </div>
            ) : (
              <>
                <div className="ledger-mobile-list">
                  {filteredLedger.map((entry) => (
                    <div key={entry.id} className="ledger-fact-card">
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                        <span className="badge badge-navy">
                          {FIELD_LABELS[entry.field] ?? entry.field.replace(/_/g, " ")}
                        </span>
                        <span className="mono-meta">{entry.doc_title}</span>
                      </div>
                      <div className="ledger-fact-value">
                        {formatLedgerValue(entry.field, entry.value)}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="ledger-desktop-table" style={{ overflowX: "auto" }}>
                  <table className="ledger-table">
                    <thead>
                      <tr>
                        <th>Field</th>
                        <th>Extracted Value</th>
                        <th>Source Document</th>
                        <th>Confidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLedger.map((entry) => (
                        <tr key={entry.id}>
                          <td>
                            <span className="badge badge-navy">
                              {FIELD_LABELS[entry.field] ?? entry.field.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td style={{ fontWeight: 600, color: "var(--navy)" }}>
                            {formatLedgerValue(entry.field, entry.value)}
                          </td>
                          <td style={{ color: "var(--ink-muted)" }}>{entry.doc_title}</td>
                          <td>
                            <span
                              className={
                                entry.confidence >= 0.95
                                  ? "badge badge-emerald"
                                  : entry.confidence >= 0.9
                                    ? "badge badge-navy"
                                    : "badge badge-amber"
                              }
                            >
                              {Math.round(entry.confidence * 100)}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </section>

        <div className="quick-jump-bar">
          <button type="button" className="quick-jump-btn" onClick={() => onNavigatePhase("library")}>
            <ArrowLeft size={15} />
            <span>Case Files ({documents.length})</span>
          </button>
          <button type="button" className="quick-jump-btn primary" onClick={() => onNavigatePhase("brief")}>
            <span>Case Brief</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </div>
    );
  }

  if (viewMode === "brief") {
    return (
      <div className="screen-stack">
        {subNavBar}
        <section className="card gold-top-accent">
          <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
              <div>
                <h2 className="matter-title-serif">
                  {activeCase?.name ?? "No Matter Selected"}
                </h2>
                <div className="muted-caption" style={{ marginTop: "3px" }}>
                  {brief?.updated_at
                    ? `Last synthesized: ${brief.updated_at}`
                    : "Executive overview at top, parties, statutory sections, chronology, and detailed summary"}
                </div>
              </div>
              {briefResult?.engine_label && (
                <span className="badge badge-gold">{briefResult.engine_label}</span>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary btn-block-mobile"
              disabled={!activeCase || busyBrief || !isTauriRuntime()}
              onClick={onGenerateBrief}
            >
              <RefreshCw size={16} />
              <span>{busyBrief ? "Synthesizing Brief..." : briefText ? "Refresh Case Brief" : "Synthesize Case Brief"}</span>
            </button>

            <div className="brief-input-strip">
              <div className="brief-input-item">
                <span className="brief-input-num">{documents.length}</span>
                <span className="brief-input-label">Documents indexed</span>
              </div>
              <div className="brief-input-item">
                <span className="brief-input-num">{documents.reduce((a, d) => a + d.chunk_count, 0)}</span>
                <span className="brief-input-label">Sections to synthesise</span>
              </div>
              <div className="brief-input-item">
                <span className="brief-input-num">{ledgerEntries.length}</span>
                <span className="brief-input-label">Verified ledger facts</span>
              </div>
              <div className="brief-input-item">
                <span className="brief-input-num">
                  {new Set(documents.map((d) => d.folder_category)).size}
                </span>
                <span className="brief-input-label">Litigation folders</span>
              </div>
            </div>

            <div className="brief-engine-note">
              {busyBrief
                ? "Reading every indexed section, ledger fact, and chronology entry to build the brief."
                : ledgerEntries.length === 0
                  ? "No ledger facts extracted yet (parties, sections, dates). The brief will rely on raw document text only — ingest more files for a stronger brief."
                  : `${ledgerEntries.filter((e) => e.field === "key_date").length} chronology dates and ${ledgerEntries.filter((e) => e.field === "section").length} statutory citations will be carried into the brief.`}
            </div>
          </div>
        </section>

        {alertDocs.length > 0 && (
          <div className="warning-callout">
            <AlertTriangle size={18} color="#d97706" style={{ flexShrink: 0, marginTop: "2px" }} />
            <div style={{ fontSize: "13px" }}>
              <strong style={{ color: "var(--amber)" }}>
                Case Record Advisory ({alertDocs.length} file(s) flagged)
              </strong>
              <ul style={{ margin: "6px 0 0", paddingLeft: "18px", color: "var(--ink)" }}>
                {alertDocs.map((d) => (
                  <li key={d.id}>
                    <strong>{d.title}:</strong> {d.relation_warning || d.quality_note}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {flaggedSentences.length > 0 && (
          <div className="warning-callout">
            <AlertTriangle size={18} color="#d97706" style={{ flexShrink: 0, marginTop: "2px" }} />
            <div style={{ fontSize: "13px" }}>
              <strong style={{ color: "var(--amber)" }}>
                Verification Advisory: {flaggedSentences.length} statement(s) had limited keyword overlap
              </strong>
              <ul style={{ margin: "6px 0 0", paddingLeft: "18px", color: "var(--ink)" }}>
                {flaggedSentences.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {briefText ? (
          <div className="paper-sheet brief-paper-sheet">
            <RichLegalText text={briefText} />
          </div>
        ) : (
          <div className="card">
            <div className="card-body">
              <div className="empty-state-box">
                <p style={{ margin: "0 0 14px" }}>
                  {documents.length === 0
                    ? "Ingest FIRs, orders, complaints, or notices in Case Files first, then synthesize a structured brief here."
                    : `${documents.length} document(s) indexed and ready. Tap "Synthesize Case Brief" above to generate the structured summary.`}
                </p>
                {documents.length === 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onNavigatePhase("library")}
                  >
                    <ArrowLeft size={15} />
                    <span>Open Case Files</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="quick-jump-bar">
          <button type="button" className="quick-jump-btn" onClick={() => onNavigatePhase("library")}>
            <ArrowLeft size={15} />
            <span>Case Files</span>
          </button>
          <button type="button" className="quick-jump-btn primary" onClick={() => onNavigatePhase("ledger")}>
            <ClipboardList size={15} />
            <span>Ledger ({ledgerEntries.length})</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen-stack case-workspace">
      {subNavBar}
      <div className="vault-strip">
        <div className="vault-strip-left">
          <div className="vault-icon-box">
            <ShieldCheck size={17} color="var(--emerald)" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="vault-strip-title">Structured Case Vault</div>
            <div className="vault-strip-sub">SHA-256 Verified · Folder Organized · 100% Local</div>
          </div>
        </div>
        <span className="badge badge-emerald">
          {documents.length} Docs · {totalChunks} Sec
        </span>
      </div>

      <section className="card gold-top-accent">
        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "6px" }}>
                <span className="badge badge-gold">Active Docket</span>
                <span className="badge badge-navy">{documents.length} Files</span>
                <span className="badge badge-emerald">{drafts.length} Drafts</span>
                <span className="badge badge-amber">{events.length} Hearings</span>
              </div>
              <h2 className="matter-title-serif">
                {activeCase?.name ?? "No Matter Selected"}
              </h2>
              <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.45 }}>
                {activeCase?.notes || "Files are auto-classified into structured litigation folders and saved in the local case vault."}
              </p>
            </div>
            <button type="button" className="btn btn-secondary" onClick={onOpenNewCase}>
              <FolderPlus size={15} />
              <span>New Case</span>
            </button>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={onIngestFiles}
            disabled={!activeCase || busyIngest || !isTauriRuntime()}
            title={!isTauriRuntime() ? "Launch inside Tauri to pick local files" : "Ingest and organize case files"}
          >
            <FilePlus2 size={17} />
            <span>{busyIngest ? "Extracting & Filing..." : "Ingest & Auto-File Case Documents"}</span>
          </button>
        </div>
      </section>

      <div className="matter-metrics" aria-label="Current matter statistics">
        <button type="button" onClick={() => onNavigatePhase("library")}><span>Indexed documents</span><strong>{documents.length}</strong></button>
        <button type="button" onClick={() => onNavigatePhase("ledger")}><span>Extracted facts</span><strong>{ledgerEntries.length}</strong></button>
        <button type="button" onClick={() => onNavigatePhase("draft")}><span>Saved drafts</span><strong>{drafts.length}</strong></button>
        <button type="button" onClick={() => onNavigatePhase("calendar")}><span>Scheduled events</span><strong>{events.length}</strong></button>
      </div>
      {alertDocs.length > 0 && (
        <div className="warning-callout">
          <AlertTriangle size={18} color="#d97706" style={{ flexShrink: 0, marginTop: "2px" }} />
          <div style={{ fontSize: "13px" }}>
            <strong style={{ color: "var(--amber)" }}>
              {alertDocs.length} Document Alert(s) Detected
            </strong>
            <div style={{ color: "var(--ink-muted)", marginTop: "2px" }}>
              Some files appear unrelated to this matter or had low scan readability. Review the flagged cards below.
            </div>
          </div>
        </div>
      )}

      <div className="case-file-search"><label htmlFor="case-file-search">Find a document</label><input id="case-file-search" className="input-field" type="search" placeholder="Search file names, types or folders" value={fileQuery} onChange={(e) => setFileQuery(e.target.value)} /></div>
      <div className="filter-pills-row" role="tablist" aria-label="Case folder filters">
        <button
          type="button"
          role="tab"
          aria-selected={folderFilter === "all"}
          className={`filter-pill ${folderFilter === "all" ? "active" : ""}`}
          onClick={() => setFolderFilter("all")}
        >
          <span>All Folders</span>
          <span className="filter-pill-count">{folderCounts.all ?? 0}</span>
        </button>
        {filledFolders.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={folderFilter === f.id}
            className={`filter-pill ${folderFilter === f.id ? "active" : ""}`}
            onClick={() => setFolderFilter(f.id)}
          >
            <span>{f.label}</span>
            <span className="filter-pill-count">{folderCounts[f.id] ?? 0}</span>
          </button>
        ))}
        {(folderCounts.other ?? 0) > 0 && (
          <button
            type="button"
            role="tab"
            aria-selected={folderFilter === "other"}
            className={`filter-pill ${folderFilter === "other" ? "active" : ""}`}
            onClick={() => setFolderFilter("other")}
          >
            <span>Other</span>
            <span className="filter-pill-count">{folderCounts.other ?? 0}</span>
          </button>
        )}
        {emptyFolders.length > 0 && (
          <select
            className="select-field folder-jump"
            aria-label="Jump to an empty folder"
            value={emptyFolders.some((f) => f.id === folderFilter) ? folderFilter : ""}
            onChange={(e) => setFolderFilter(e.target.value)}
          >
            <option value="">Empty folders…</option>
            {emptyFolders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label} (0)
              </option>
            ))}
          </select>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 2px" }}>
        <h3 className="card-title">Saved Drafts &amp; Pleadings ({drafts.length})</h3>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ fontSize: "12px", padding: "5px 10px" }}
          onClick={() => onNavigatePhase("draft")}
        >
          <FileEdit size={14} />
          <span>Open Drafting Studio</span>
        </button>
      </div>

      {drafts.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: "10px" }}>
          {drafts.map((dr) => (
            <article key={dr.id} className="card">
              <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", flexWrap: "wrap" }}>
                  <span className={`badge ${dr.conflict_of ? "badge-amber" : dr.status === "finalized" ? "badge-emerald" : "badge-navy"}`}>
                    {dr.conflict_of ? "Sync Conflict Copy" : dr.status.toUpperCase()}
                  </span>
                  <span className="mono-meta">v{dr.version} · {dr.updated_at}</span>
                </div>
                <h4 className="doc-record-title" style={{ margin: 0 }}>{dr.title}</h4>
                <div style={{ fontSize: "12px", color: "var(--ink-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {dr.content.slice(0, 110).replace(/\n+/g, " ")}
                </div>
                <div style={{ display: "flex", gap: "8px", marginTop: "2px" }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ flex: 1, fontSize: "12px", padding: "6px 10px" }}
                    onClick={() => onOpenDraft(dr)}
                  >
                    <FileEdit size={13} />
                    <span>Continue Editing</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost icon-square-btn"
                    style={{ color: "var(--crimson)", border: "1px solid var(--border)" }}
                    onClick={() => onDeleteDraft(dr.id)}
                    aria-label={`Delete draft ${dr.title}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {driveTree && (
        <section className="card">
          <div className="card-header" style={{ flexWrap: "wrap", gap: "8px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Cloud size={17} color="var(--navy)" />
              <div>
                <h3 className="card-title" style={{ fontSize: "15.5px" }}>
                  Synced Generated Outputs (Per-Case Drive Structure)
                </h3>
                <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                  Google Drive path: <code>{driveTree.root_drive_path}</code> · Raw source PDFs/DOCX stay local only
                </div>
              </div>
            </div>
            <span className="badge badge-emerald">
              {driveTree.items.length} file(s) · {Math.max(0.1, driveTree.total_bytes / 1024).toFixed(1)} KB total
            </span>
          </div>
          <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {driveTree.items.length === 0 ? (
              <div style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>
                Generate a Case Brief Summary, save a Draft, pin Search Results, or save an Argument to populate this per-case Drive folder tree.
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: "8px" }}>
                {driveTree.items.map((item) => (
                  <div
                    key={item.drive_path}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "8px",
                      padding: "10px 12px",
                      background: "var(--bg-parchment)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                      <span className="badge badge-navy" style={{ fontSize: "10.5px" }}>
                        <FolderOpen size={11} />
                        <span>{item.folder}</span>
                      </span>
                      <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>
                        {Math.max(0.1, item.size_bytes / 1024).toFixed(1)} KB
                      </span>
                    </div>
                    <strong style={{ fontSize: "12.5px", color: "var(--navy)", wordBreak: "break-word" }}>
                      {item.file_name}
                    </strong>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: "11.5px", padding: "4px 8px", alignSelf: "flex-start" }}
                      onClick={() => setPreviewDriveItem(item)}
                    >
                      <Eye size={12} />
                      <span>Preview Output</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 2px" }}>
        <h3 className="card-title">
          {folderFilter === "all" ? "Chamber Docket Folders" : formatFolderLabel(folderFilter)}
        </h3>
        <span className="badge badge-navy">{filteredDocs.length} shown</span>
      </div>

      <section className="card">
        <div className="card-header">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <FolderOpen size={17} color="var(--navy)" />
            <div>
              <h3 className="card-title" style={{ fontSize: "15.5px" }}>
                Matter File Structure
              </h3>
              <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                {folderFilter === "all"
                  ? "Every indexed file grouped by litigation folder"
                  : `Filtered to ${formatFolderLabel(folderFilter)}`}
              </div>
            </div>
          </div>
          <span className="badge badge-emerald">
            {filteredDocs.length} file(s)
          </span>
        </div>
        <div className="card-body">
          <CaseFileTree
            caseName={activeCase?.name ?? "Matter"}
            documents={filteredDocs}
            onViewChunks={onViewChunks}
            onDeleteDoc={onDeleteDoc}
          />
        </div>
      </section>

      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {filteredDocs.length === 0 ? (
          <div className="empty-state-box">
            {documents.length > 0
              ? fileQuery.trim() ? "No documents match your search." : `No files filed under "${formatFolderLabel(folderFilter)}" yet.`
              : isTauriRuntime()
                ? "No case files ingested yet for this matter. Tap “Ingest & Auto-File Case Documents” above to index .docx, .pdf, .txt, or .md records."
                : "Running in Vite browser preview. Launch Tauri to pick and index real local case files."}
          </div>
        ) : (
          filteredDocs.map((doc) => (
            <article key={doc.id} className="card doc-record-card">
              <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: "10px", minWidth: 0 }}>
                    <div className="doc-icon-tile">
                      <FileText size={19} color="var(--navy)" />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginBottom: "2px" }}>
                        <span className="badge badge-navy">
                          <Folder size={11} />
                          <span>{formatFolderLabel(doc.folder_category)}</span>
                        </span>
                        <span className="doc-kicker">
                          {doc.doc_type.replace(/_/g, " ")}
                        </span>
                        {doc.extraction_quality === "partial" && (
                          <span className="badge badge-amber">OCR Filtered</span>
                        )}
                        {doc.extraction_quality === "low" && (
                          <span className="badge badge-crimson">Low Readability</span>
                        )}
                      </div>
                      <h4 className="doc-record-title">{doc.title}</h4>
                    </div>
                  </div>
                  <span className="badge badge-emerald" style={{ flexShrink: 0 }}>
                    {doc.chunk_count} sec
                  </span>
                </div>

                {doc.relation_warning && (
                  <div className="warning-callout" style={{ padding: "10px 12px" }}>
                    <AlertTriangle size={16} color="#d97706" style={{ flexShrink: 0, marginTop: "2px" }} />
                    <div style={{ flex: 1, fontSize: "12.5px", display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div style={{ color: "var(--amber)", fontWeight: 600 }}>{doc.relation_warning}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: "4px 9px", fontSize: "11.5px" }}
                          onClick={() => onDismissDocWarning(doc.id)}
                        >
                          <Check size={12} />
                          <span>Keep in Case</span>
                        </button>
                        {otherCases.length > 0 && (
                          <select
                            aria-label={`Move ${doc.title} to another case`}
                            className="select-field"
                            style={{ width: "auto", padding: "4px 8px", fontSize: "11.5px" }}
                            defaultValue=""
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (val > 0) {
                                onMoveDocToCase(doc.id, val);
                              }
                            }}
                          >
                            <option value="" disabled>
                              Move to Case...
                            </option>
                            {otherCases.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {doc.quality_note && (
                  <div style={{ fontSize: "12px", color: "var(--amber)", background: "var(--amber-tint)", padding: "7px 10px", borderRadius: "6px" }}>
                    {doc.quality_note}
                  </div>
                )}

                {(doc.party_names.length > 0 || doc.sections.length > 0 || doc.year) && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {doc.party_names.map((p) => (
                      <span key={p} className="badge badge-navy">
                        {p}
                      </span>
                    ))}
                    {doc.sections.map((s) => (
                      <span key={s} className="badge badge-gold">
                        Sec. {s}
                      </span>
                    ))}
                    {doc.year && <span className="badge badge-navy">{doc.year}</span>}
                  </div>
                )}

                <div className="doc-path-strip">
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {doc.vault_path || doc.source_path}
                  </span>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "8px", paddingTop: "2px", flexWrap: "wrap" }}>
                  <select
                    aria-label={`Folder for ${doc.title}`}
                    className="select-field"
                    style={{ width: "auto", minWidth: "170px", padding: "6px 10px", fontSize: "12.5px" }}
                    value={doc.folder_category || "other"}
                    onChange={(e) => onMoveDocFolder(doc.id, e.target.value)}
                  >
                    {CASE_FOLDERS.map((f) => (
                      <option key={f.id} value={f.id}>
                        Folder: {f.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ flex: 1, minWidth: "140px" }}
                    onClick={() => onViewChunks(doc)}
                  >
                    View Excerpts ({doc.chunk_count})
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost icon-square-btn"
                    style={{ color: "var(--crimson)", border: "1px solid var(--border)" }}
                    onClick={() => onDeleteDoc(doc.id)}
                    aria-label={`Delete ${doc.title}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            </article>
          ))
        )}
      </div>

      <div className="quick-jump-bar">
        <button type="button" className="quick-jump-btn" onClick={() => onNavigatePhase("calendar")}>
          <Calendar size={15} />
          <span>Hearings ({events.length})</span>
        </button>
        <button type="button" className="quick-jump-btn" onClick={() => onNavigatePhase("ledger")}>
          <ClipboardList size={15} />
          <span>Ledger ({ledgerEntries.length})</span>
        </button>
        <button type="button" className="quick-jump-btn primary" onClick={() => onNavigatePhase("brief")}>
          <span>View Case Brief</span>
          <ArrowRight size={15} />
        </button>
      </div>

      {previewDriveItem && (
        <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="Generated Output Preview">
          <div className="modal-panel" style={{ maxWidth: "740px" }}>
            <div className="card-header">
              <div>
                <h3 className="card-title">{previewDriveItem.file_name}</h3>
                <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                  <code>{previewDriveItem.drive_path}</code> · {Math.max(0.1, previewDriveItem.size_bytes / 1024).toFixed(1)} KB
                </div>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setPreviewDriveItem(null)} aria-label="Close preview">
                <X size={18} />
              </button>
            </div>
            <div className="card-body" style={{ overflowY: "auto", maxHeight: "70vh" }}>
              <pre className="paper-sheet legal-doc-preview" style={{ whiteSpace: "pre-wrap", margin: 0 }}>
                {previewDriveItem.content}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
