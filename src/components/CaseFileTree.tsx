import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen, Trash2 } from "lucide-react";
import { CASE_FOLDERS, DocumentRecord } from "../lib/tauri";

interface CaseFileTreeProps {
  caseName: string;
  documents: DocumentRecord[];
  onViewChunks: (doc: DocumentRecord) => void;
  onDeleteDoc: (docId: number) => Promise<void>;
}

interface FolderGroup {
  id: string;
  label: string;
  docs: DocumentRecord[];
}

/**
 * Renders the case vault as a collapsible folder tree grouped by litigation folder.
 */
export function CaseFileTree({ caseName, documents, onViewChunks, onDeleteDoc }: CaseFileTreeProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expandedDoc, setExpandedDoc] = useState<number | null>(null);

  const groups = useMemo<FolderGroup[]>(() => {
    const buckets = new Map<string, DocumentRecord[]>();
    for (const doc of documents) {
      const key = CASE_FOLDERS.some((f) => f.id === doc.folder_category)
        ? doc.folder_category
        : "other";
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.push(doc);
      } else {
        buckets.set(key, [doc]);
      }
    }
    const ordered: FolderGroup[] = [];
    for (const f of CASE_FOLDERS) {
      const docs = buckets.get(f.id);
      if (docs && docs.length > 0) {
        ordered.push({ id: f.id, label: f.label, docs });
      }
    }
    return ordered;
  }, [documents]);

  const totalChunks = useMemo(
    () => documents.reduce((acc, d) => acc + d.chunk_count, 0),
    [documents],
  );

  function toggleFolder(id: string) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div className="file-tree">
      <div className="file-tree-root">
        <FolderOpen size={15} color="var(--gold-dark)" />
        <span className="file-tree-root-name">{caseName}</span>
        <span className="file-tree-meta">
          {documents.length} files · {totalChunks} sections · {groups.length} folders
        </span>
      </div>

      {groups.length === 0 ? (
        <div className="file-tree-empty">No files filed in this matter yet.</div>
      ) : (
        <ul className="file-tree-list">
          {groups.map((group) => {
            const isCollapsed = Boolean(collapsed[group.id]);
            return (
              <li key={group.id}>
                <button
                  type="button"
                  className="file-tree-folder"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleFolder(group.id)}
                >
                  {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                  <Folder size={14} color="var(--navy)" />
                  <span className="file-tree-folder-name">{group.label}</span>
                  <span className="file-tree-count">{group.docs.length}</span>
                </button>

                {!isCollapsed && (
                  <ul className="file-tree-children">
                    {group.docs.map((doc) => {
                      const isOpen = expandedDoc === doc.id;
                      return (
                        <li key={doc.id}>
                          <div className="file-tree-file-row">
                            <button
                              type="button"
                              className="file-tree-file"
                              aria-expanded={isOpen}
                              onClick={() => setExpandedDoc(isOpen ? null : doc.id)}
                            >
                              <FileText size={13} color="var(--ink-muted)" />
                              <span className="file-tree-file-name">{doc.title}</span>
                              <span className="file-tree-file-type">
                                {doc.doc_type.replace(/_/g, " ")}
                              </span>
                              {doc.extraction_quality === "low" && (
                                <span className="badge badge-crimson file-tree-flag">Low</span>
                              )}
                              {doc.extraction_quality === "partial" && (
                                <span className="badge badge-amber file-tree-flag">OCR</span>
                              )}
                              <span className="file-tree-count">{doc.chunk_count}</span>
                            </button>
                            <button
                              type="button"
                              className="file-tree-delete"
                              aria-label={`Delete ${doc.title}`}
                              onClick={() => void onDeleteDoc(doc.id)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>

                          {isOpen && (
                            <div className="file-tree-detail">
                              <div className="file-tree-detail-row">
                                <span className="file-tree-detail-key">Vault path</span>
                                <code className="file-tree-detail-val">
                                  {doc.vault_path || doc.source_path}
                                </code>
                              </div>
                              {doc.party_names.length > 0 && (
                                <div className="file-tree-detail-row">
                                  <span className="file-tree-detail-key">Parties</span>
                                  <span className="file-tree-detail-val">
                                    {doc.party_names.join(", ")}
                                  </span>
                                </div>
                              )}
                              {doc.sections.length > 0 && (
                                <div className="file-tree-detail-row">
                                  <span className="file-tree-detail-key">Sections</span>
                                  <span className="file-tree-detail-val">
                                    {doc.sections.map((s) => `Sec. ${s}`).join(", ")}
                                  </span>
                                </div>
                              )}
                              {doc.relation_warning && (
                                <div className="file-tree-detail-warn">{doc.relation_warning}</div>
                              )}
                              {doc.quality_note && (
                                <div className="file-tree-detail-warn">{doc.quality_note}</div>
                              )}
                              <button
                                type="button"
                                className="btn btn-secondary file-tree-detail-btn"
                                onClick={() => onViewChunks(doc)}
                              >
                                {`View ${doc.chunk_count} Excerpts`}
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}