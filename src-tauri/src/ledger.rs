use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use uuid::Uuid;

#[derive(Debug, thiserror::Error)]
pub enum LedgerError {
    #[error("db error: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("path error: {0}")]
    Path(String),
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CaseRecord {
    pub id: i64,
    pub sync_id: String,
    pub name: String,
    pub notes: String,
    pub created_at: String,
    pub updated_at: String,
    pub revision: i64,
    pub doc_count: i64,
    pub draft_count: i64,
    pub event_count: i64,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DocumentRecord {
    pub id: i64,
    pub sync_id: String,
    pub case_id: Option<i64>,
    pub source_path: String,
    pub vault_path: String,
    pub folder_category: String,
    pub doc_type: String,
    pub title: String,
    pub party_names: Vec<String>,
    pub sections: Vec<String>,
    pub year: Option<i64>,
    pub file_hash: String,
    pub ingested_at: String,
    pub updated_at: String,
    pub revision: i64,
    pub chunk_count: i64,
    pub extraction_quality: String,
    pub quality_note: String,
    pub relation_warning: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct NewDocumentMeta<'a> {
    pub case_id: Option<i64>,
    pub source_path: &'a str,
    pub vault_path: &'a str,
    pub folder_category: &'a str,
    pub doc_type: &'a str,
    pub title: &'a str,
    pub party_names: &'a [String],
    pub sections: &'a [String],
    pub year: Option<i64>,
    pub file_hash: &'a str,
    pub extraction_quality: &'a str,
    pub quality_note: &'a str,
    pub relation_warning: &'a str,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ChunkRecord {
    pub id: i64,
    pub doc_id: i64,
    pub chunk_seq: i64,
    pub page_hint: Option<i64>,
    pub text: String,
    pub summary: String,
    pub anchor_date: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LedgerEntry {
    pub id: i64,
    pub doc_id: i64,
    pub doc_title: String,
    pub field: String,
    pub value: String,
    pub chunk_id: Option<i64>,
    pub confidence: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CaseBriefRecord {
    pub case_id: i64,
    pub brief: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CaseDraftRecord {
    pub id: i64,
    pub sync_id: String,
    pub case_id: i64,
    pub template_id: String,
    pub title: String,
    pub content: String,
    pub field_values_json: String,
    pub status: String,
    pub version: i64,
    pub conflict_of: Option<String>,
    pub exported_vault_path: String,
    pub created_at: String,
    pub updated_at: String,
    pub updated_by_device: String,
    pub deleted_at: Option<String>,
    pub base_pt: i64,
}

#[derive(Debug, Deserialize, Clone)]
pub struct SaveDraftInput {
    pub id: Option<i64>,
    pub sync_id: Option<String>,
    pub case_id: i64,
    pub template_id: String,
    pub title: String,
    pub content: String,
    pub field_values_json: String,
    pub status: Option<String>,
    pub exported_vault_path: Option<String>,
    #[serde(default)]
    pub base_pt: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CaseEventRecord {
    pub id: i64,
    pub sync_id: String,
    pub case_id: i64,
    pub case_name: String,
    pub title: String,
    pub event_type: String,
    pub event_date: String,
    pub start_time: String,
    pub end_time: String,
    pub court_hall: String,
    pub notes: String,
    pub reminder_minutes_primary: i64,
    pub reminder_minutes_secondary: i64,
    pub google_event_id: Option<String>,
    pub google_calendar_id: Option<String>,
    pub google_etag: Option<String>,
    pub sync_to_calendar: bool,
    pub version: i64,
    pub created_at: String,
    pub updated_at: String,
    pub updated_by_device: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct SaveCaseEventInput {
    pub id: Option<i64>,
    pub sync_id: Option<String>,
    pub case_id: i64,
    pub title: String,
    pub event_type: String,
    pub event_date: String,
    pub start_time: String,
    pub end_time: String,
    pub court_hall: String,
    pub notes: String,
    pub reminder_minutes_primary: i64,
    pub reminder_minutes_secondary: i64,
    pub sync_to_calendar: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CasePrecedentRecord {
    pub id: i64,
    pub sync_id: String,
    pub case_id: i64,
    pub title: String,
    pub court_level: String,
    pub judgment_year: String,
    pub citation: String,
    pub url: String,
    pub snippet: String,
    pub ratio_excerpt: String,
    pub relevance_score: i64,
    pub matched_terms: Vec<String>,
    pub advocate_note: String,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct SavePrecedentInput {
    pub id: Option<i64>,
    pub case_id: i64,
    pub title: String,
    pub court_level: String,
    pub judgment_year: String,
    pub citation: String,
    pub url: String,
    pub snippet: String,
    pub ratio_excerpt: String,
    pub relevance_score: i64,
    pub matched_terms: Vec<String>,
    pub advocate_note: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CaseArgumentRecord {
    pub id: i64,
    pub sync_id: String,
    pub case_id: i64,
    pub title: String,
    pub prompt: String,
    pub content: String,
    pub engine_label: String,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct SaveArgumentInput {
    pub id: Option<i64>,
    pub sync_id: Option<String>,
    pub case_id: i64,
    pub title: String,
    pub prompt: String,
    pub content: String,
    pub engine_label: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ConsentPurposeRecord {
    pub purpose: String,
    pub consented: bool,
    pub consented_at: Option<String>,
    pub withdrawn_at: Option<String>,
    pub consent_version: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncAuditEntry {
    pub id: i64,
    pub sync_type: String,
    pub summary: String,
    pub device_id: String,
    pub created_at: String,
}

pub const SCHEMA: &str = r#"
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
PRAGMA secure_delete=ON;

CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_id TEXT,
    case_id INTEGER,
    source_path TEXT NOT NULL UNIQUE,
    vault_path TEXT NOT NULL DEFAULT '',
    folder_category TEXT NOT NULL DEFAULT 'other',
    doc_type TEXT NOT NULL DEFAULT 'unknown',
    title TEXT NOT NULL DEFAULT '',
    party_names TEXT NOT NULL DEFAULT '[]',
    sections TEXT NOT NULL DEFAULT '[]',
    year INTEGER,
    file_hash TEXT NOT NULL DEFAULT '',
    ingested_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    revision INTEGER NOT NULL DEFAULT 1,
    extraction_quality TEXT NOT NULL DEFAULT 'good',
    quality_note TEXT NOT NULL DEFAULT '',
    relation_warning TEXT NOT NULL DEFAULT '',
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_id TEXT,
    name TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    revision INTEGER NOT NULL DEFAULT 1,
    updated_by_device TEXT NOT NULL DEFAULT '',
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS case_drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_id TEXT NOT NULL UNIQUE,
    case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    field_values_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'draft',
    version INTEGER NOT NULL DEFAULT 1,
    conflict_of TEXT,
    exported_vault_path TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_by_device TEXT NOT NULL DEFAULT '',
    deleted_at TEXT,
    base_pt INTEGER NOT NULL DEFAULT 12
);

CREATE TABLE IF NOT EXISTS case_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_id TEXT NOT NULL UNIQUE,
    case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    event_type TEXT NOT NULL DEFAULT 'hearing',
    event_date TEXT NOT NULL,
    start_time TEXT NOT NULL DEFAULT '10:30',
    end_time TEXT NOT NULL DEFAULT '11:30',
    court_hall TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    reminder_minutes_primary INTEGER NOT NULL DEFAULT 2880,
    reminder_minutes_secondary INTEGER NOT NULL DEFAULT 1440,
    google_event_id TEXT,
    google_calendar_id TEXT,
    google_etag TEXT,
    sync_to_calendar INTEGER NOT NULL DEFAULT 1,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_by_device TEXT NOT NULL DEFAULT '',
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS case_precedents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_id TEXT NOT NULL UNIQUE,
    case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    court_level TEXT NOT NULL DEFAULT 'Unknown Court',
    judgment_year TEXT NOT NULL DEFAULT '',
    citation TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    snippet TEXT NOT NULL DEFAULT '',
    ratio_excerpt TEXT NOT NULL DEFAULT '',
    relevance_score INTEGER NOT NULL DEFAULT 0,
    matched_terms TEXT NOT NULL DEFAULT '[]',
    advocate_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    version INTEGER NOT NULL DEFAULT 1,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS case_arguments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_id TEXT NOT NULL UNIQUE,
    case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    engine_label TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    version INTEGER NOT NULL DEFAULT 1,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS consent_purposes (
    purpose TEXT PRIMARY KEY,
    consented_at TEXT,
    withdrawn_at TEXT,
    consent_version TEXT NOT NULL DEFAULT '1.0'
);

CREATE TABLE IF NOT EXISTS sync_audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    device_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    chunk_seq INTEGER NOT NULL,
    page_hint INTEGER,
    text TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    anchor_date TEXT,
    UNIQUE(doc_id, chunk_seq)
);

CREATE TABLE IF NOT EXISTS ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    field TEXT NOT NULL,
    value TEXT NOT NULL,
    chunk_id INTEGER REFERENCES chunks(id),
    confidence REAL NOT NULL DEFAULT 1.0,
    UNIQUE(doc_id, field, value)
);

CREATE TABLE IF NOT EXISTS embeddings (
    chunk_id INTEGER PRIMARY KEY REFERENCES chunks(id) ON DELETE CASCADE,
    vector BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS case_briefs (
    case_id INTEGER PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
    brief TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    revision INTEGER NOT NULL DEFAULT 1,
    updated_by_device TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS case_chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_id TEXT NOT NULL UNIQUE,
    case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    surface TEXT NOT NULL DEFAULT 'argument',
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    engine_label TEXT NOT NULL DEFAULT '',
    error TEXT,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_by_device TEXT NOT NULL DEFAULT '',
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS case_draft_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER NOT NULL REFERENCES case_drafts(id) ON DELETE CASCADE,
    case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    field_values_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'draft',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_by_device TEXT NOT NULL DEFAULT '',
    UNIQUE(draft_id, version)
);

CREATE TABLE IF NOT EXISTS data_consent (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    purpose TEXT NOT NULL DEFAULT 'drive_backup',
    consented_at TEXT NOT NULL DEFAULT (datetime('now')),
    withdrawn_at TEXT,
    consent_version TEXT NOT NULL DEFAULT '1.0'
);

CREATE TABLE IF NOT EXISTS app_consent (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    accepted_at TEXT NOT NULL DEFAULT (datetime('now')),
    consent_version TEXT NOT NULL DEFAULT '1.0'
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chunks_doc ON chunks(doc_id);
CREATE INDEX IF NOT EXISTS idx_ledger_doc ON ledger(doc_id, field);
CREATE INDEX IF NOT EXISTS idx_docs_case ON documents(case_id);
CREATE INDEX IF NOT EXISTS idx_drafts_case ON case_drafts(case_id);
CREATE INDEX IF NOT EXISTS idx_events_case ON case_events(case_id, event_date);
CREATE INDEX IF NOT EXISTS idx_precedents_case ON case_precedents(case_id, relevance_score);
CREATE INDEX IF NOT EXISTS idx_arguments_case ON case_arguments(case_id, updated_at);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, content='chunks', content_rowid='id');
CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
    INSERT INTO chunks_fts(rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
    INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
CREATE TRIGGER IF NOT EXISTS chunks_au AFTER UPDATE OF text ON chunks BEGIN
    INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES ('delete', old.id, old.text);
    INSERT INTO chunks_fts(rowid, text) VALUES (new.id, new.text);
END;
"#;

/// Returns or creates a stable device identifier stored in local SQLite settings.
pub fn get_or_create_device_id(conn: &Connection) -> Result<String, LedgerError> {
    if let Some(existing) = get_setting(conn, "device_id")? {
        if !existing.trim().is_empty() {
            return Ok(existing);
        }
    }
    let id = format!(
        "{}-{}",
        if cfg!(target_os = "android") { "android" } else { "desktop" },
        Uuid::new_v4()
    );
    set_setting(conn, "device_id", &id)?;
    Ok(id)
}

fn backfill_sync_ids(conn: &Connection) -> Result<(), LedgerError> {
    let mut case_stmt = conn.prepare("SELECT id FROM cases WHERE sync_id IS NULL OR sync_id = ''")?;
    let case_ids: Vec<i64> = case_stmt
        .query_map([], |r| r.get(0))?
        .collect::<Result<Vec<_>, _>>()?;
    for cid in case_ids {
        conn.execute(
            "UPDATE cases SET sync_id = ?2, updated_at = COALESCE(updated_at, created_at) WHERE id = ?1",
            params![cid, Uuid::new_v4().to_string()],
        )?;
    }

    let mut doc_stmt = conn.prepare("SELECT id FROM documents WHERE sync_id IS NULL OR sync_id = ''")?;
    let doc_ids: Vec<i64> = doc_stmt
        .query_map([], |r| r.get(0))?
        .collect::<Result<Vec<_>, _>>()?;
    for did in doc_ids {
        conn.execute(
            "UPDATE documents SET sync_id = ?2, updated_at = COALESCE(updated_at, ingested_at) WHERE id = ?1",
            params![did, Uuid::new_v4().to_string()],
        )?;
    }
    Ok(())
}

/// Opens the SQLite ledger database and ensures all schema tables exist.
pub fn open(db_path: &Path) -> Result<Connection, LedgerError> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| LedgerError::Path(format!("{}: {}", parent.display(), e)))?;
    }
    let conn = Connection::open(db_path)?;
    conn.execute_batch(SCHEMA)?;
    let _ = conn.execute_batch("ALTER TABLE cases ADD COLUMN deleted_at TEXT;");
    let _ = conn.execute_batch("ALTER TABLE cases ADD COLUMN sync_id TEXT;");
    let _ = conn.execute_batch("ALTER TABLE cases ADD COLUMN updated_at TEXT;");
    let _ = conn.execute_batch("ALTER TABLE cases ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;");
    let _ = conn.execute_batch("ALTER TABLE cases ADD COLUMN updated_by_device TEXT NOT NULL DEFAULT '';");
    let _ = conn.execute_batch("ALTER TABLE documents ADD COLUMN vault_path TEXT NOT NULL DEFAULT '';");
    let _ = conn.execute_batch("ALTER TABLE documents ADD COLUMN folder_category TEXT NOT NULL DEFAULT 'other';");
    let _ = conn.execute_batch("ALTER TABLE documents ADD COLUMN extraction_quality TEXT NOT NULL DEFAULT 'good';");
    let _ = conn.execute_batch("ALTER TABLE documents ADD COLUMN quality_note TEXT NOT NULL DEFAULT '';");
    let _ = conn.execute_batch("ALTER TABLE documents ADD COLUMN relation_warning TEXT NOT NULL DEFAULT '';");
    let _ = conn.execute_batch("ALTER TABLE documents ADD COLUMN sync_id TEXT;");
    let _ = conn.execute_batch("ALTER TABLE documents ADD COLUMN updated_at TEXT;");
    let _ = conn.execute_batch("ALTER TABLE documents ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;");
    let _ = conn.execute_batch("ALTER TABLE documents ADD COLUMN deleted_at TEXT;");
    let _ = conn.execute_batch("ALTER TABLE case_drafts ADD COLUMN exported_vault_path TEXT NOT NULL DEFAULT '';");
    let _ = conn.execute_batch("ALTER TABLE case_briefs ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;");
    let _ = conn.execute_batch("ALTER TABLE case_briefs ADD COLUMN updated_by_device TEXT NOT NULL DEFAULT '';");
    let _ = conn.execute_batch("ALTER TABLE case_drafts ADD COLUMN base_pt INTEGER NOT NULL DEFAULT 12;");
    let _ = conn.execute_batch("CREATE UNIQUE INDEX IF NOT EXISTS idx_cases_sync_id ON cases(sync_id);");
    let _ = conn.execute_batch("CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_sync_id ON documents(sync_id);");
    backfill_sync_ids(&conn)?;
    let _ = get_or_create_device_id(&conn)?;
    Ok(conn)
}

/// Inserts or updates a document record and returns its document ID.
pub fn insert_document(conn: &Connection, meta: &NewDocumentMeta<'_>) -> Result<i64, LedgerError> {
    let parties_json = serde_json::to_string(meta.party_names).unwrap_or_else(|_| "[]".into());
    let sections_json = serde_json::to_string(meta.sections).unwrap_or_else(|_| "[]".into());
    let sync_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO documents(
            sync_id, case_id, source_path, vault_path, folder_category, doc_type, title,
            party_names, sections, year, file_hash, extraction_quality, quality_note, relation_warning,
            updated_at, revision, deleted_at
         )
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, datetime('now'), 1, NULL)
         ON CONFLICT(source_path) DO UPDATE SET
           sync_id = COALESCE(documents.sync_id, excluded.sync_id),
           case_id = COALESCE(excluded.case_id, documents.case_id),
           vault_path = excluded.vault_path,
           folder_category = excluded.folder_category,
           doc_type = excluded.doc_type,
           title = excluded.title,
           party_names = excluded.party_names,
           sections = excluded.sections,
           year = excluded.year,
           file_hash = excluded.file_hash,
           extraction_quality = excluded.extraction_quality,
           quality_note = excluded.quality_note,
           relation_warning = excluded.relation_warning,
           ingested_at = datetime('now'),
           updated_at = datetime('now'),
           revision = documents.revision + 1,
           deleted_at = NULL",
        params![
            sync_id,
            meta.case_id,
            meta.source_path,
            meta.vault_path,
            meta.folder_category,
            meta.doc_type,
            meta.title,
            parties_json,
            sections_json,
            meta.year,
            meta.file_hash,
            meta.extraction_quality,
            meta.quality_note,
            meta.relation_warning,
        ],
    )?;
    let doc_id: i64 = conn.query_row(
        "SELECT id FROM documents WHERE source_path = ?1",
        params![meta.source_path],
        |r| r.get(0),
    )?;
    conn.execute("DELETE FROM ledger WHERE doc_id = ?1", params![doc_id])?;
    conn.execute("DELETE FROM chunks WHERE doc_id = ?1", params![doc_id])?;
    Ok(doc_id)
}

/// Inserts a verbatim chunk for an ingested document.
pub fn insert_chunk(
    conn: &Connection,
    doc_id: i64,
    chunk_seq: i64,
    text: &str,
    page_hint: Option<i64>,
) -> Result<i64, LedgerError> {
    conn.execute(
        "INSERT INTO chunks(doc_id, chunk_seq, page_hint, text) VALUES (?1, ?2, ?3, ?4)",
        params![doc_id, chunk_seq, page_hint, text],
    )?;
    Ok(conn.last_insert_rowid())
}

/// Inserts a structured extraction entry linked to a document and optional chunk anchor.
pub fn insert_ledger_entry(
    conn: &Connection,
    doc_id: i64,
    field: &str,
    value: &str,
    chunk_id: Option<i64>,
    confidence: f64,
) -> Result<(), LedgerError> {
    conn.execute(
        "INSERT OR IGNORE INTO ledger(doc_id, field, value, chunk_id, confidence) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![doc_id, field, value, chunk_id, confidence],
    )?;
    Ok(())
}

/// Stores an embedding vector as little-endian f32 bytes for a chunk.
#[allow(dead_code)]
pub fn store_embedding(conn: &Connection, chunk_id: i64, vector: &[f32]) -> Result<(), LedgerError> {
    let bytes: Vec<u8> = vector.iter().flat_map(|f| f.to_le_bytes()).collect();
    conn.execute(
        "INSERT OR REPLACE INTO embeddings(chunk_id, vector) VALUES (?1, ?2)",
        params![chunk_id, bytes],
    )?;
    Ok(())
}

/// Updates the generated per-chunk summary text.
#[allow(dead_code)]
pub fn set_chunk_summary(conn: &Connection, chunk_id: i64, summary: &str) -> Result<(), LedgerError> {
    conn.execute("UPDATE chunks SET summary = ?2 WHERE id = ?1", params![chunk_id, summary])?;
    Ok(())
}

fn map_case_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CaseRecord> {
    Ok(CaseRecord {
        id: r.get(0)?,
        sync_id: r.get::<_, Option<String>>(1)?.unwrap_or_default(),
        name: r.get(2)?,
        notes: r.get(3)?,
        created_at: r.get(4)?,
        updated_at: r.get::<_, Option<String>>(5)?.unwrap_or_default(),
        revision: r.get(6)?,
        doc_count: r.get(7)?,
        draft_count: r.get(8)?,
        event_count: r.get(9)?,
        deleted_at: r.get(10)?,
    })
}

/// Creates a new case container in the local database.
pub fn create_case(conn: &Connection, name: &str, notes: &str) -> Result<CaseRecord, LedgerError> {
    let sync_id = Uuid::new_v4().to_string();
    let device_id = get_or_create_device_id(conn)?;
    conn.execute(
        "INSERT INTO cases(sync_id, name, notes, updated_at, revision, updated_by_device)
         VALUES (?1, ?2, ?3, datetime('now'), 1, ?4)",
        params![sync_id, name.trim(), notes.trim(), device_id],
    )?;
    let id = conn.last_insert_rowid();
    get_case(conn, id)?.ok_or_else(|| LedgerError::Path("created case not found".into()))
}

/// Lists all cases along with their ingested document, draft, and event counts.
pub fn list_cases(conn: &Connection) -> Result<Vec<CaseRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.sync_id, c.name, c.notes, c.created_at, COALESCE(c.updated_at, c.created_at), c.revision,
                (SELECT COUNT(*) FROM documents d WHERE d.case_id = c.id AND d.deleted_at IS NULL),
                (SELECT COUNT(*) FROM case_drafts dr WHERE dr.case_id = c.id AND dr.deleted_at IS NULL),
                (SELECT COUNT(*) FROM case_events ev WHERE ev.case_id = c.id AND ev.deleted_at IS NULL),
                c.deleted_at
         FROM cases c
         WHERE c.deleted_at IS NULL
         ORDER BY c.id DESC",
    )?;
    let rows = stmt
        .query_map([], map_case_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Lists soft-deleted cases still inside the recycle bin window.
pub fn list_deleted_cases(conn: &Connection) -> Result<Vec<CaseRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.sync_id, c.name, c.notes, c.created_at, COALESCE(c.updated_at, c.created_at), c.revision,
                (SELECT COUNT(*) FROM documents d WHERE d.case_id = c.id AND d.deleted_at IS NULL),
                (SELECT COUNT(*) FROM case_drafts dr WHERE dr.case_id = c.id AND dr.deleted_at IS NULL),
                (SELECT COUNT(*) FROM case_events ev WHERE ev.case_id = c.id AND ev.deleted_at IS NULL),
                c.deleted_at
         FROM cases c
         WHERE c.deleted_at IS NOT NULL
         ORDER BY c.deleted_at DESC",
    )?;
    let rows = stmt
        .query_map([], map_case_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Soft-deletes a case (recycle bin); documents are hidden via the case join.
/// Events are soft-deleted too so their Google Calendar entries are removed on next sync.
pub fn delete_case(conn: &Connection, case_id: i64) -> Result<(), LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    conn.execute(
        "UPDATE cases SET deleted_at = datetime('now'), updated_at = datetime('now'), revision = revision + 1, updated_by_device = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![case_id, device_id],
    )?;
    conn.execute(
        "UPDATE case_events
         SET deleted_at = datetime('now'), updated_at = datetime('now'), version = version + 1, updated_by_device = ?2
         WHERE case_id = ?1 AND deleted_at IS NULL",
        params![case_id, device_id],
    )?;
    conn.execute(
        "UPDATE case_drafts
         SET deleted_at = datetime('now'), updated_at = datetime('now'), version = version + 1, updated_by_device = ?2
         WHERE case_id = ?1 AND deleted_at IS NULL",
        params![case_id, device_id],
    )?;
    conn.execute(
        "UPDATE case_arguments
         SET deleted_at = datetime('now'), updated_at = datetime('now'), version = version + 1
         WHERE case_id = ?1 AND deleted_at IS NULL",
        params![case_id],
    )?;
    conn.execute(
        "UPDATE case_precedents
         SET deleted_at = datetime('now'), updated_at = datetime('now'), version = version + 1
         WHERE case_id = ?1 AND deleted_at IS NULL",
        params![case_id],
    )?;
    conn.execute(
        "UPDATE case_chat_messages
         SET deleted_at = datetime('now'), updated_at = datetime('now'), updated_by_device = ?2
         WHERE case_id = ?1 AND deleted_at IS NULL",
        params![case_id, device_id],
    )?;
    Ok(())
}

/// Restores a soft-deleted case from the recycle bin, including its events and drafts.
pub fn restore_case(conn: &Connection, case_id: i64) -> Result<(), LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    conn.execute(
        "UPDATE cases SET deleted_at = NULL, updated_at = datetime('now'), revision = revision + 1, updated_by_device = ?2 WHERE id = ?1",
        params![case_id, device_id],
    )?;
    conn.execute(
        "UPDATE case_events
         SET deleted_at = NULL, updated_at = datetime('now'), version = version + 1, updated_by_device = ?2
         WHERE case_id = ?1",
        params![case_id, device_id],
    )?;
    conn.execute(
        "UPDATE case_drafts
         SET deleted_at = NULL, updated_at = datetime('now'), version = version + 1, updated_by_device = ?2
         WHERE case_id = ?1",
        params![case_id, device_id],
    )?;
    conn.execute(
        "UPDATE case_arguments
         SET deleted_at = NULL, updated_at = datetime('now'), version = version + 1
         WHERE case_id = ?1",
        params![case_id],
    )?;
    conn.execute(
        "UPDATE case_precedents
         SET deleted_at = NULL, updated_at = datetime('now'), version = version + 1
         WHERE case_id = ?1",
        params![case_id],
    )?;
    conn.execute(
        "UPDATE case_chat_messages
         SET deleted_at = NULL, updated_at = datetime('now'), updated_by_device = ?2
         WHERE case_id = ?1",
        params![case_id, device_id],
    )?;
    Ok(())
}

/// Permanently removes cases soft-deleted more than the given number of days ago.
pub fn purge_expired_cases(conn: &Connection, retention_days: i64) -> Result<i64, LedgerError> {
    let cutoff = chrono::Utc::now().naive_utc() - chrono::Duration::days(retention_days);
    let cutoff_str = cutoff.format("%Y-%m-%d %H:%M:%S").to_string();
    let deleted = conn.execute(
        "DELETE FROM cases WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
        params![cutoff_str],
    )?;
    Ok(deleted as i64)
}

/// Permanently deletes one case and all dependent document data, bypassing the recycle-bin window.
pub fn purge_case_permanently(conn: &Connection, case_id: i64) -> Result<Vec<String>, LedgerError> {
    let vault_paths: Vec<String> = {
        let mut stmt = conn.prepare("SELECT vault_path FROM documents WHERE case_id = ?1")?;
        let rows = stmt
            .query_map(params![case_id], |r| r.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;
        rows.into_iter().filter(|p| !p.trim().is_empty()).collect()
    };

    conn.execute(
        "DELETE FROM embeddings WHERE chunk_id IN (SELECT id FROM chunks WHERE doc_id IN (SELECT id FROM documents WHERE case_id = ?1))",
        params![case_id],
    )?;
    conn.execute(
        "DELETE FROM ledger WHERE doc_id IN (SELECT id FROM documents WHERE case_id = ?1)",
        params![case_id],
    )?;
    conn.execute(
        "DELETE FROM chunks WHERE doc_id IN (SELECT id FROM documents WHERE case_id = ?1)",
        params![case_id],
    )?;
    conn.execute("DELETE FROM documents WHERE case_id = ?1", params![case_id])?;
    conn.execute("DELETE FROM cases WHERE id = ?1", params![case_id])?;
    Ok(vault_paths)
}

/// Renames an existing case matter.
pub fn rename_case(conn: &Connection, case_id: i64, name: &str) -> Result<(), LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    conn.execute(
        "UPDATE cases SET name = ?2, updated_at = datetime('now'), revision = revision + 1, updated_by_device = ?3 WHERE id = ?1",
        params![case_id, name.trim(), device_id],
    )?;
    Ok(())
}

/// Retrieves a single case by ID.
pub fn get_case(conn: &Connection, case_id: i64) -> Result<Option<CaseRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.sync_id, c.name, c.notes, c.created_at, COALESCE(c.updated_at, c.created_at), c.revision,
                (SELECT COUNT(*) FROM documents d WHERE d.case_id = c.id AND d.deleted_at IS NULL),
                (SELECT COUNT(*) FROM case_drafts dr WHERE dr.case_id = c.id AND dr.deleted_at IS NULL),
                (SELECT COUNT(*) FROM case_events ev WHERE ev.case_id = c.id AND ev.deleted_at IS NULL),
                c.deleted_at
         FROM cases c
         WHERE c.id = ?1",
    )?;
    let mut rows = stmt.query_map(params![case_id], map_case_row)?;
    match rows.next() {
        Some(res) => Ok(Some(res?)),
        None => Ok(None),
    }
}

fn map_document_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<DocumentRecord> {
    let parties_str: String = r.get(8)?;
    let sections_str: String = r.get(9)?;
    Ok(DocumentRecord {
        id: r.get(0)?,
        sync_id: r.get::<_, Option<String>>(1)?.unwrap_or_default(),
        case_id: r.get(2)?,
        source_path: r.get(3)?,
        vault_path: r.get(4)?,
        folder_category: r.get(5)?,
        doc_type: r.get(6)?,
        title: r.get(7)?,
        party_names: serde_json::from_str(&parties_str).unwrap_or_default(),
        sections: serde_json::from_str(&sections_str).unwrap_or_default(),
        year: r.get(10)?,
        file_hash: r.get(11)?,
        ingested_at: r.get(12)?,
        updated_at: r.get::<_, Option<String>>(13)?.unwrap_or_default(),
        revision: r.get(14)?,
        chunk_count: r.get(15)?,
        extraction_quality: r.get(16)?,
        quality_note: r.get(17)?,
        relation_warning: r.get(18)?,
        deleted_at: r.get(19)?,
    })
}

/// Lists active documents, optionally filtered by case ID.
pub fn list_documents(conn: &Connection, case_id: Option<i64>) -> Result<Vec<DocumentRecord>, LedgerError> {
    let sql = if case_id.is_some() {
        "SELECT d.id, d.sync_id, d.case_id, d.source_path, d.vault_path, d.folder_category, d.doc_type,
                d.title, d.party_names, d.sections, d.year, d.file_hash, d.ingested_at,
                COALESCE(d.updated_at, d.ingested_at), d.revision,
                COUNT(c.id), d.extraction_quality, d.quality_note, d.relation_warning, d.deleted_at
         FROM documents d
         LEFT JOIN chunks c ON c.doc_id = d.id
         WHERE d.case_id = ?1 AND d.deleted_at IS NULL
         GROUP BY d.id
         ORDER BY d.id DESC"
    } else {
        "SELECT d.id, d.sync_id, d.case_id, d.source_path, d.vault_path, d.folder_category, d.doc_type,
                d.title, d.party_names, d.sections, d.year, d.file_hash, d.ingested_at,
                COALESCE(d.updated_at, d.ingested_at), d.revision,
                COUNT(c.id), d.extraction_quality, d.quality_note, d.relation_warning, d.deleted_at
         FROM documents d
         LEFT JOIN chunks c ON c.doc_id = d.id
         WHERE d.deleted_at IS NULL
         GROUP BY d.id
         ORDER BY d.id DESC"
    };
    let mut stmt = conn.prepare(sql)?;
    let rows = if let Some(cid) = case_id {
        stmt.query_map(params![cid], map_document_row)?
            .collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map([], map_document_row)?
            .collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

/// Fetches a single document record by ID.
pub fn get_document(conn: &Connection, doc_id: i64) -> Result<Option<DocumentRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT d.id, d.sync_id, d.case_id, d.source_path, d.vault_path, d.folder_category, d.doc_type,
                d.title, d.party_names, d.sections, d.year, d.file_hash, d.ingested_at,
                COALESCE(d.updated_at, d.ingested_at), d.revision,
                COUNT(c.id), d.extraction_quality, d.quality_note, d.relation_warning, d.deleted_at
         FROM documents d
         LEFT JOIN chunks c ON c.doc_id = d.id
         WHERE d.id = ?1
         GROUP BY d.id",
    )?;
    let mut rows = stmt.query_map(params![doc_id], map_document_row)?;
    match rows.next() {
        Some(res) => Ok(Some(res?)),
        None => Ok(None),
    }
}

/// Updates a document's folder category and stored vault path.
pub fn update_document_folder(
    conn: &Connection,
    doc_id: i64,
    folder_category: &str,
    vault_path: &str,
) -> Result<(), LedgerError> {
    conn.execute(
        "UPDATE documents SET folder_category = ?2, vault_path = ?3, updated_at = datetime('now'), revision = revision + 1 WHERE id = ?1",
        params![doc_id, folder_category, vault_path],
    )?;
    Ok(())
}

/// Moves a document record to a different case with updated vault path and relation warning.
pub fn update_document_case(
    conn: &Connection,
    doc_id: i64,
    target_case_id: i64,
    vault_path: &str,
    relation_warning: &str,
) -> Result<(), LedgerError> {
    conn.execute(
        "UPDATE documents SET case_id = ?2, vault_path = ?3, relation_warning = ?4, updated_at = datetime('now'), revision = revision + 1 WHERE id = ?1",
        params![doc_id, target_case_id, vault_path, relation_warning],
    )?;
    Ok(())
}

/// Clears the unrelated-case advisory warning on a document when the advocate confirms it belongs.
pub fn dismiss_document_relation_warning(conn: &Connection, doc_id: i64) -> Result<(), LedgerError> {
    conn.execute(
        "UPDATE documents SET relation_warning = '' WHERE id = ?1",
        params![doc_id],
    )?;
    Ok(())
}

/// Lists all verbatim chunks for a document in sequence order.
pub fn list_chunks(conn: &Connection, doc_id: i64) -> Result<Vec<ChunkRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT id, doc_id, chunk_seq, page_hint, text, summary, anchor_date
         FROM chunks WHERE doc_id = ?1 ORDER BY chunk_seq ASC",
    )?;
    let rows = stmt
        .query_map(params![doc_id], |r| {
            Ok(ChunkRecord {
                id: r.get(0)?,
                doc_id: r.get(1)?,
                chunk_seq: r.get(2)?,
                page_hint: r.get(3)?,
                text: r.get(4)?,
                summary: r.get(5)?,
                anchor_date: r.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Lists structured ledger extraction entries for a case.
pub fn case_ledger(conn: &Connection, case_id: i64) -> Result<Vec<LedgerEntry>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT l.id, l.doc_id, d.title, l.field, l.value, l.chunk_id, l.confidence
         FROM ledger l
         JOIN documents d ON d.id = l.doc_id
         WHERE d.case_id = ?1
         ORDER BY l.field, l.value",
    )?;
    let rows = stmt
        .query_map(params![case_id], |r| {
            Ok(LedgerEntry {
                id: r.get(0)?,
                doc_id: r.get(1)?,
                doc_title: r.get(2)?,
                field: r.get(3)?,
                value: r.get(4)?,
                chunk_id: r.get(5)?,
                confidence: r.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Saves or updates the ledger-merged brief for a case.
pub fn save_case_brief(conn: &Connection, case_id: i64, brief: &str) -> Result<CaseBriefRecord, LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    conn.execute(
        "INSERT INTO case_briefs(case_id, brief, updated_at, revision, updated_by_device)
         VALUES (?1, ?2, datetime('now'), 1, ?3)
         ON CONFLICT(case_id) DO UPDATE SET
           brief = excluded.brief,
           updated_at = datetime('now'),
           revision = COALESCE(case_briefs.revision, 0) + 1,
           updated_by_device = excluded.updated_by_device",
        params![case_id, brief, device_id],
    )?;
    conn.query_row(
        "SELECT case_id, brief, updated_at FROM case_briefs WHERE case_id = ?1",
        params![case_id],
        |r| {
            Ok(CaseBriefRecord {
                case_id: r.get(0)?,
                brief: r.get(1)?,
                updated_at: r.get(2)?,
            })
        },
    )
    .map_err(LedgerError::from)
}

/// Retrieves the stored brief for a case if one has been generated.
pub fn get_case_brief(conn: &Connection, case_id: i64) -> Result<Option<CaseBriefRecord>, LedgerError> {
    let mut stmt = conn.prepare("SELECT case_id, brief, updated_at FROM case_briefs WHERE case_id = ?1")?;
    let mut rows = stmt.query_map(params![case_id], |r| {
        Ok(CaseBriefRecord {
            case_id: r.get(0)?,
            brief: r.get(1)?,
            updated_at: r.get(2)?,
        })
    })?;
    match rows.next() {
        Some(res) => Ok(Some(res?)),
        None => Ok(None),
    }
}

/// Soft-deletes a document while keeping a tombstone for cross-device sync.
pub fn delete_document(conn: &Connection, doc_id: i64) -> Result<(), LedgerError> {
    conn.execute(
        "UPDATE documents SET deleted_at = datetime('now'), updated_at = datetime('now'), revision = revision + 1 WHERE id = ?1",
        params![doc_id],
    )?;
    conn.execute("DELETE FROM ledger WHERE doc_id = ?1", params![doc_id])?;
    conn.execute("DELETE FROM chunks WHERE doc_id = ?1", params![doc_id])?;
    Ok(())
}

/// Reads a single key-value setting from local SQLite.
pub fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>, LedgerError> {
    let mut stmt = conn.prepare("SELECT value FROM app_settings WHERE key = ?1")?;
    let mut rows = stmt.query_map(params![key], |r| r.get::<_, String>(0))?;
    match rows.next() {
        Some(res) => Ok(Some(res?)),
        None => Ok(None),
    }
}

/// Writes or updates a key-value setting in local SQLite.
pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<(), LedgerError> {
    conn.execute(
        "INSERT INTO app_settings(key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

/// Checks whether the user has accepted the initial DPDP/GDPR application consent gate.
pub fn get_app_consent_timestamp(conn: &Connection) -> Result<Option<String>, LedgerError> {
    let mut stmt = conn.prepare("SELECT accepted_at FROM app_consent WHERE id = 1")?;
    let mut rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
    match rows.next() {
        Some(res) => Ok(Some(res?)),
        None => Ok(None),
    }
}

/// Records timestamped user acceptance of the application DPDP/GDPR consent gate.
pub fn record_app_consent(conn: &Connection) -> Result<String, LedgerError> {
    conn.execute(
        "INSERT INTO app_consent(id, accepted_at, consent_version)
         VALUES (1, datetime('now'), '1.0')
         ON CONFLICT(id) DO UPDATE SET accepted_at = datetime('now')",
        [],
    )?;
    let ts: String = conn.query_row(
        "SELECT accepted_at FROM app_consent WHERE id = 1",
        [],
        |r| r.get(0),
    )?;
    Ok(ts)
}

fn map_draft_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CaseDraftRecord> {
    Ok(CaseDraftRecord {
        id: r.get(0)?,
        sync_id: r.get(1)?,
        case_id: r.get(2)?,
        template_id: r.get(3)?,
        title: r.get(4)?,
        content: r.get(5)?,
        field_values_json: r.get(6)?,
        status: r.get(7)?,
        version: r.get(8)?,
        conflict_of: r.get(9)?,
        exported_vault_path: r.get(10)?,
        created_at: r.get(11)?,
        updated_at: r.get(12)?,
        updated_by_device: r.get(13)?,
        deleted_at: r.get(14)?,
        base_pt: r.get(15)?,
    })
}

/// Saves a new draft or updates an existing case draft inside the active matter.
pub fn save_case_draft(conn: &Connection, input: &SaveDraftInput) -> Result<CaseDraftRecord, LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    let status = input.status.as_deref().unwrap_or("draft");
    let exported_path = input.exported_vault_path.as_deref().unwrap_or("");
    let existing_id = if let Some(id) = input.id {
        Some(id)
    } else if let Some(sid) = &input.sync_id {
        conn.query_row(
            "SELECT id FROM case_drafts WHERE sync_id = ?1",
            params![sid],
            |r| r.get::<_, i64>(0),
        )
        .ok()
    } else {
        None
    };

    if let Some(id) = existing_id {
        snapshot_draft_version(conn, id)?;
        conn.execute(
            "UPDATE case_drafts
             SET template_id = ?2, title = ?3, content = ?4, field_values_json = ?5,
                 status = ?6, version = version + 1,
                 exported_vault_path = CASE WHEN ?7 != '' THEN ?7 ELSE exported_vault_path END,
                 updated_at = datetime('now'), updated_by_device = ?8, deleted_at = NULL,
                 base_pt = COALESCE(?9, base_pt)
             WHERE id = ?1",
            params![
                id,
                input.template_id,
                input.title.trim(),
                input.content,
                input.field_values_json,
                status,
                exported_path,
                device_id,
                input.base_pt
            ],
        )?;
        return get_case_draft(conn, id)?.ok_or_else(|| LedgerError::Path("draft not found".into()));
    }

    let sync_id = input
        .sync_id
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    conn.execute(
        "INSERT INTO case_drafts(
            sync_id, case_id, template_id, title, content, field_values_json,
            status, version, exported_vault_path, updated_at, updated_by_device, base_pt
         )
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, datetime('now'), ?9, COALESCE(?10, 12))",
        params![
            sync_id,
            input.case_id,
            input.template_id,
            input.title.trim(),
            input.content,
            input.field_values_json,
            status,
            exported_path,
            device_id,
            input.base_pt
        ],
    )?;
    let id = conn.last_insert_rowid();
    get_case_draft(conn, id)?.ok_or_else(|| LedgerError::Path("draft not found".into()))
}

/// Lists all active drafts stored inside a case matter.
pub fn list_case_drafts(conn: &Connection, case_id: i64) -> Result<Vec<CaseDraftRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT id, sync_id, case_id, template_id, title, content, field_values_json,
                status, version, conflict_of, exported_vault_path, created_at, updated_at,
                updated_by_device, deleted_at, base_pt
         FROM case_drafts
         WHERE case_id = ?1 AND deleted_at IS NULL
         ORDER BY updated_at DESC, id DESC",
    )?;
    let rows = stmt
        .query_map(params![case_id], map_draft_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Fetches a single case draft by local ID.
pub fn get_case_draft(conn: &Connection, draft_id: i64) -> Result<Option<CaseDraftRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT id, sync_id, case_id, template_id, title, content, field_values_json,
                status, version, conflict_of, exported_vault_path, created_at, updated_at,
                updated_by_device, deleted_at, base_pt
         FROM case_drafts
         WHERE id = ?1 AND deleted_at IS NULL",
    )?;
    let mut rows = stmt.query_map(params![draft_id], map_draft_row)?;
    match rows.next() {
        Some(res) => Ok(Some(res?)),
        None => Ok(None),
    }
}

/// Soft-deletes a case draft so the deletion propagates during sync.
pub fn delete_case_draft(conn: &Connection, draft_id: i64) -> Result<(), LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    conn.execute(
        "UPDATE case_drafts SET deleted_at = datetime('now'), updated_at = datetime('now'), version = version + 1, updated_by_device = ?2 WHERE id = ?1",
        params![draft_id, device_id],
    )?;
    Ok(())
}

fn map_event_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CaseEventRecord> {
    Ok(CaseEventRecord {
        id: r.get(0)?,
        sync_id: r.get(1)?,
        case_id: r.get(2)?,
        case_name: r.get(3)?,
        title: r.get(4)?,
        event_type: r.get(5)?,
        event_date: r.get(6)?,
        start_time: r.get(7)?,
        end_time: r.get(8)?,
        court_hall: r.get(9)?,
        notes: r.get(10)?,
        reminder_minutes_primary: r.get(11)?,
        reminder_minutes_secondary: r.get(12)?,
        google_event_id: r.get(13)?,
        google_calendar_id: r.get(14)?,
        google_etag: r.get(15)?,
        sync_to_calendar: r.get::<_, i64>(16)? != 0,
        version: r.get(17)?,
        created_at: r.get(18)?,
        updated_at: r.get(19)?,
        updated_by_device: r.get(20)?,
        deleted_at: r.get(21)?,
    })
}

/// Creates or updates a hearing, argument, or deadline event for a case.
pub fn save_case_event(conn: &Connection, input: &SaveCaseEventInput) -> Result<CaseEventRecord, LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    let existing_id = if let Some(id) = input.id {
        Some(id)
    } else if let Some(sid) = &input.sync_id {
        conn.query_row(
            "SELECT id FROM case_events WHERE sync_id = ?1",
            params![sid],
            |r| r.get::<_, i64>(0),
        )
        .ok()
    } else {
        None
    };

    if let Some(id) = existing_id {
        conn.execute(
            "UPDATE case_events
             SET title = ?2, event_type = ?3, event_date = ?4, start_time = ?5, end_time = ?6,
                 court_hall = ?7, notes = ?8, reminder_minutes_primary = ?9,
                 reminder_minutes_secondary = ?10, sync_to_calendar = ?11,
                 version = version + 1, updated_at = datetime('now'), updated_by_device = ?12,
                 deleted_at = NULL
             WHERE id = ?1",
            params![
                id,
                input.title.trim(),
                input.event_type.trim(),
                input.event_date.trim(),
                input.start_time.trim(),
                input.end_time.trim(),
                input.court_hall.trim(),
                input.notes.trim(),
                input.reminder_minutes_primary,
                input.reminder_minutes_secondary,
                if input.sync_to_calendar { 1 } else { 0 },
                device_id
            ],
        )?;
        return get_case_event(conn, id)?.ok_or_else(|| LedgerError::Path("event not found".into()));
    }

    let sync_id = input
        .sync_id
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    conn.execute(
        "INSERT INTO case_events(
            sync_id, case_id, title, event_type, event_date, start_time, end_time,
            court_hall, notes, reminder_minutes_primary, reminder_minutes_secondary,
            sync_to_calendar, version, updated_at, updated_by_device
         )
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 1, datetime('now'), ?13)",
        params![
            sync_id,
            input.case_id,
            input.title.trim(),
            input.event_type.trim(),
            input.event_date.trim(),
            input.start_time.trim(),
            input.end_time.trim(),
            input.court_hall.trim(),
            input.notes.trim(),
            input.reminder_minutes_primary,
            input.reminder_minutes_secondary,
            if input.sync_to_calendar { 1 } else { 0 },
            device_id
        ],
    )?;
    let id = conn.last_insert_rowid();
    get_case_event(conn, id)?.ok_or_else(|| LedgerError::Path("event not found".into()))
}

/// A hearing or argument event pulled from the user's Google Calendar.
#[derive(Debug, Clone)]
pub struct PulledEvent {
    pub google_event_id: String,
    pub etag: String,
    pub summary: String,
    pub location: String,
    pub description: String,
    pub event_date: String,
    pub start_time: String,
    pub end_time: String,
    pub sync_id: Option<String>,
}

/// Inserts or refreshes pulled Google Calendar events into a case docket, returning the count of newly added rows.
pub fn upsert_pulled_events(
    conn: &Connection,
    case_id: i64,
    pulled: &[PulledEvent],
) -> Result<usize, LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    let mut inserted = 0usize;

    for ev in pulled {
        let existing: Option<(i64, Option<String>)> = conn
            .query_row(
                "SELECT id, google_etag FROM case_events WHERE google_event_id = ?1",
                params![ev.google_event_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .ok()
            .or_else(|| {
                ev.sync_id.as_ref().and_then(|sid| {
                    conn.query_row(
                        "SELECT id, google_etag FROM case_events WHERE sync_id = ?1",
                        params![sid],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .ok()
                })
            });

        if let Some((id, current_etag)) = existing {
            if current_etag.as_deref() == Some(ev.etag.as_str()) {
                continue;
            }
            conn.execute(
                "UPDATE case_events
                 SET title = ?2, event_date = ?3, start_time = ?4, end_time = ?5,
                     court_hall = ?6, notes = ?7, google_event_id = ?8,
                     google_calendar_id = 'primary', google_etag = ?9,
                     version = version + 1, updated_at = datetime('now'),
                     updated_by_device = ?10, deleted_at = NULL
                 WHERE id = ?1",
                params![
                    id,
                    ev.summary,
                    ev.event_date,
                    ev.start_time,
                    ev.end_time,
                    ev.location,
                    ev.description,
                    ev.google_event_id,
                    ev.etag,
                    device_id
                ],
            )?;
            continue;
        }

        let sync_id = ev
            .sync_id
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        conn.execute(
            "INSERT INTO case_events(
                sync_id, case_id, title, event_type, event_date, start_time, end_time,
                court_hall, notes, reminder_minutes_primary, reminder_minutes_secondary,
                google_event_id, google_calendar_id, google_etag,
                sync_to_calendar, version, updated_at, updated_by_device
             )
             VALUES (?1, ?2, ?3, 'hearing', ?4, ?5, ?6, ?7, ?8, 2880, 1440,
                     ?9, 'primary', ?10, 1, 1, datetime('now'), ?11)",
            params![
                sync_id,
                case_id,
                ev.summary,
                ev.event_date,
                ev.start_time,
                ev.end_time,
                ev.location,
                ev.description,
                ev.google_event_id,
                ev.etag,
                device_id
            ],
        )?;
        inserted += 1;
    }

    Ok(inserted)
}

/// Lists active scheduled hearings and deadlines, optionally filtered by case ID.
pub fn list_case_events(conn: &Connection, case_id: Option<i64>) -> Result<Vec<CaseEventRecord>, LedgerError> {
    let sql = if case_id.is_some() {
        "SELECT e.id, e.sync_id, e.case_id, COALESCE(c.name, ''), e.title, e.event_type,
                e.event_date, e.start_time, e.end_time, e.court_hall, e.notes,
                e.reminder_minutes_primary, e.reminder_minutes_secondary,
                e.google_event_id, e.google_calendar_id, e.google_etag,
                e.sync_to_calendar, e.version, e.created_at, e.updated_at,
                e.updated_by_device, e.deleted_at
         FROM case_events e
         JOIN cases c ON c.id = e.case_id
         WHERE e.case_id = ?1 AND e.deleted_at IS NULL AND c.deleted_at IS NULL
         ORDER BY e.event_date ASC, e.start_time ASC"
    } else {
        "SELECT e.id, e.sync_id, e.case_id, COALESCE(c.name, ''), e.title, e.event_type,
                e.event_date, e.start_time, e.end_time, e.court_hall, e.notes,
                e.reminder_minutes_primary, e.reminder_minutes_secondary,
                e.google_event_id, e.google_calendar_id, e.google_etag,
                e.sync_to_calendar, e.version, e.created_at, e.updated_at,
                e.updated_by_device, e.deleted_at
         FROM case_events e
         JOIN cases c ON c.id = e.case_id
         WHERE e.deleted_at IS NULL AND c.deleted_at IS NULL
         ORDER BY e.event_date ASC, e.start_time ASC"
    };
    let mut stmt = conn.prepare(sql)?;
    let rows = if let Some(cid) = case_id {
        stmt.query_map(params![cid], map_event_row)?
            .collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map([], map_event_row)?
            .collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

/// Fetches a single case event record by ID.
pub fn get_case_event(conn: &Connection, event_id: i64) -> Result<Option<CaseEventRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT e.id, e.sync_id, e.case_id, COALESCE(c.name, ''), e.title, e.event_type,
                e.event_date, e.start_time, e.end_time, e.court_hall, e.notes,
                e.reminder_minutes_primary, e.reminder_minutes_secondary,
                e.google_event_id, e.google_calendar_id, e.google_etag,
                e.sync_to_calendar, e.version, e.created_at, e.updated_at,
                e.updated_by_device, e.deleted_at
         FROM case_events e
         JOIN cases c ON c.id = e.case_id
         WHERE e.id = ?1",
    )?;
    let mut rows = stmt.query_map(params![event_id], map_event_row)?;
    match rows.next() {
        Some(res) => Ok(Some(res?)),
        None => Ok(None),
    }
}

/// Stores the linked Google Calendar event ID, calendar ID, and ETag after sync.
pub fn update_event_calendar_link(
    conn: &Connection,
    event_id: i64,
    google_event_id: &str,
    google_calendar_id: &str,
    google_etag: &str,
) -> Result<(), LedgerError> {
    conn.execute(
        "UPDATE case_events
         SET google_event_id = ?2, google_calendar_id = ?3, google_etag = ?4, updated_at = datetime('now')
         WHERE id = ?1",
        params![event_id, google_event_id, google_calendar_id, google_etag],
    )?;
    Ok(())
}

/// Soft-deletes a case event so deletion propagates to Google Calendar and synced devices.
pub fn delete_case_event(conn: &Connection, event_id: i64) -> Result<(), LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    conn.execute(
        "UPDATE case_events SET deleted_at = datetime('now'), updated_at = datetime('now'), version = version + 1, updated_by_device = ?2 WHERE id = ?1",
        params![event_id, device_id],
    )?;
    Ok(())
}

/// Records explicit DPDP consent for a granular purpose such as drive_sync or google_calendar.
pub fn record_consent_purpose(conn: &Connection, purpose: &str) -> Result<ConsentPurposeRecord, LedgerError> {
    conn.execute(
        "INSERT INTO consent_purposes(purpose, consented_at, withdrawn_at, consent_version)
         VALUES (?1, datetime('now'), NULL, '1.0')
         ON CONFLICT(purpose) DO UPDATE SET consented_at = datetime('now'), withdrawn_at = NULL",
        params![purpose],
    )?;
    get_consent_purpose(conn, purpose)
}

/// Withdraws DPDP consent for a granular purpose.
pub fn withdraw_consent_purpose(conn: &Connection, purpose: &str) -> Result<ConsentPurposeRecord, LedgerError> {
    conn.execute(
        "INSERT INTO consent_purposes(purpose, consented_at, withdrawn_at, consent_version)
         VALUES (?1, NULL, datetime('now'), '1.0')
         ON CONFLICT(purpose) DO UPDATE SET withdrawn_at = datetime('now')",
        params![purpose],
    )?;
    get_consent_purpose(conn, purpose)
}

/// Reads the consent record for a single DPDP purpose.
pub fn get_consent_purpose(conn: &Connection, purpose: &str) -> Result<ConsentPurposeRecord, LedgerError> {
    let row = conn.query_row(
        "SELECT purpose, consented_at, withdrawn_at, consent_version FROM consent_purposes WHERE purpose = ?1",
        params![purpose],
        |r| {
            let consented_at: Option<String> = r.get(1)?;
            let withdrawn_at: Option<String> = r.get(2)?;
            Ok(ConsentPurposeRecord {
                purpose: r.get(0)?,
                consented: consented_at.is_some() && withdrawn_at.is_none(),
                consented_at,
                withdrawn_at,
                consent_version: r.get(3)?,
            })
        },
    );
    match row {
        Ok(rec) => Ok(rec),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(ConsentPurposeRecord {
            purpose: purpose.to_string(),
            consented: false,
            consented_at: None,
            withdrawn_at: None,
            consent_version: "1.0".to_string(),
        }),
        Err(e) => Err(LedgerError::from(e)),
    }
}

/// Lists all granular DPDP purpose consents.
pub fn list_consent_purposes(conn: &Connection) -> Result<Vec<ConsentPurposeRecord>, LedgerError> {
    let mut out = Vec::new();
    for p in ["drive_backup", "drive_sync", "google_calendar", "drive_file_export"] {
        out.push(get_consent_purpose(conn, p)?);
    }
    Ok(out)
}

/// Appends an entry to the local sync audit log, skipping an identical entry recorded within
/// the last 10 minutes so routine token re-auths do not flood the log.
pub fn append_sync_audit(conn: &Connection, sync_type: &str, summary: &str) -> Result<(), LedgerError> {
    let recent = conn
        .query_row(
            "SELECT COUNT(*) FROM sync_audit_log
             WHERE sync_type = ?1 AND summary = ?2 AND created_at >= datetime('now', '-10 minutes')",
            params![sync_type, summary],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0);
    if recent > 0 {
        return Ok(());
    }

    let device_id = get_or_create_device_id(conn).unwrap_or_default();
    conn.execute(
        "INSERT INTO sync_audit_log(sync_type, summary, device_id) VALUES (?1, ?2, ?3)",
        params![sync_type, summary, device_id],
    )?;
    Ok(())
}

/// Lists recent sync audit log entries.
pub fn list_sync_audit(conn: &Connection, limit: i64) -> Result<Vec<SyncAuditEntry>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT id, sync_type, summary, device_id, created_at FROM sync_audit_log ORDER BY id DESC LIMIT ?1",
    )?;
    let rows = stmt
        .query_map(params![limit], |r| {
            Ok(SyncAuditEntry {
                id: r.get(0)?,
                sync_type: r.get(1)?,
                summary: r.get(2)?,
                device_id: r.get(3)?,
                created_at: r.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Deletes sync audit log entries older than the given retention window in days.
pub fn prune_sync_audit(conn: &Connection, retention_days: i64) -> Result<usize, LedgerError> {
    let days = retention_days.max(1);
    let removed = conn.execute(
        "DELETE FROM sync_audit_log WHERE created_at < datetime('now', '-' || ?1 || ' days')",
        params![days],
    )?;
    Ok(removed)
}

fn map_precedent_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CasePrecedentRecord> {
    let terms_json: String = r.get(11)?;
    let matched_terms: Vec<String> = serde_json::from_str(&terms_json).unwrap_or_default();
    Ok(CasePrecedentRecord {
        id: r.get(0)?,
        sync_id: r.get(1)?,
        case_id: r.get(2)?,
        title: r.get(3)?,
        court_level: r.get(4)?,
        judgment_year: r.get(5)?,
        citation: r.get(6)?,
        url: r.get(7)?,
        snippet: r.get(8)?,
        ratio_excerpt: r.get(9)?,
        relevance_score: r.get(10)?,
        matched_terms,
        advocate_note: r.get(12)?,
        created_at: r.get(13)?,
        updated_at: r.get(14)?,
        version: r.get(15)?,
        deleted_at: r.get(16)?,
    })
}

/// Lists active pinned judicial precedents associated with a specific case matter.
pub fn list_case_precedents(conn: &Connection, case_id: i64) -> Result<Vec<CasePrecedentRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT id, sync_id, case_id, title, court_level, judgment_year, citation, url,
                snippet, ratio_excerpt, relevance_score, matched_terms, advocate_note,
                created_at, updated_at, version, deleted_at
         FROM case_precedents
         WHERE case_id = ?1 AND deleted_at IS NULL
         ORDER BY relevance_score DESC, id DESC",
    )?;
    let rows = stmt
        .query_map(params![case_id], map_precedent_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Saves or updates a judicial precedent pinned to a case matter.
pub fn save_case_precedent(
    conn: &Connection,
    input: &SavePrecedentInput,
) -> Result<CasePrecedentRecord, LedgerError> {
    let terms_json = serde_json::to_string(&input.matched_terms).unwrap_or_else(|_| "[]".into());
    let note = input.advocate_note.as_deref().unwrap_or("").trim().to_string();

    let target_id: Option<i64> = if let Some(id) = input.id {
        Some(id)
    } else {
        conn.query_row(
            "SELECT id FROM case_precedents WHERE case_id = ?1 AND url = ?2 AND deleted_at IS NULL LIMIT 1",
            params![input.case_id, input.url.trim()],
            |r| r.get(0),
        )
        .ok()
    };

    let row_id = if let Some(existing_id) = target_id {
        conn.execute(
            "UPDATE case_precedents
             SET title = ?2, court_level = ?3, judgment_year = ?4, citation = ?5,
                 url = ?6, snippet = ?7, ratio_excerpt = ?8, relevance_score = ?9,
                 matched_terms = ?10, advocate_note = ?11, updated_at = datetime('now'),
                 version = version + 1
             WHERE id = ?1",
            params![
                existing_id,
                input.title.trim(),
                input.court_level.trim(),
                input.judgment_year.trim(),
                input.citation.trim(),
                input.url.trim(),
                input.snippet.trim(),
                input.ratio_excerpt.trim(),
                input.relevance_score,
                terms_json,
                note
            ],
        )?;
        existing_id
    } else {
        let sync_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO case_precedents(
                sync_id, case_id, title, court_level, judgment_year, citation, url,
                snippet, ratio_excerpt, relevance_score, matched_terms, advocate_note
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                sync_id,
                input.case_id,
                input.title.trim(),
                input.court_level.trim(),
                input.judgment_year.trim(),
                input.citation.trim(),
                input.url.trim(),
                input.snippet.trim(),
                input.ratio_excerpt.trim(),
                input.relevance_score,
                terms_json,
                note
            ],
        )?;
        conn.last_insert_rowid()
    };

    let rec = conn.query_row(
        "SELECT id, sync_id, case_id, title, court_level, judgment_year, citation, url,
                snippet, ratio_excerpt, relevance_score, matched_terms, advocate_note,
                created_at, updated_at, version, deleted_at
         FROM case_precedents WHERE id = ?1",
        params![row_id],
        map_precedent_row,
    )?;
    Ok(rec)
}

/// Soft-deletes a pinned precedent from a case matter.
pub fn delete_case_precedent(conn: &Connection, precedent_id: i64) -> Result<(), LedgerError> {
    conn.execute(
        "UPDATE case_precedents
         SET deleted_at = datetime('now'), updated_at = datetime('now'), version = version + 1
         WHERE id = ?1",
        params![precedent_id],
    )?;
    Ok(())
}

fn map_argument_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CaseArgumentRecord> {
    Ok(CaseArgumentRecord {
        id: r.get(0)?,
        sync_id: r.get(1)?,
        case_id: r.get(2)?,
        title: r.get(3)?,
        prompt: r.get(4)?,
        content: r.get(5)?,
        engine_label: r.get(6)?,
        created_at: r.get(7)?,
        updated_at: r.get(8)?,
        version: r.get(9)?,
        deleted_at: r.get(10)?,
    })
}

/// Lists saved Argument Prep briefs and discussions for a case matter.
pub fn list_case_arguments(conn: &Connection, case_id: i64) -> Result<Vec<CaseArgumentRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT id, sync_id, case_id, title, prompt, content, engine_label,
                created_at, updated_at, version, deleted_at
         FROM case_arguments
         WHERE case_id = ?1 AND deleted_at IS NULL
         ORDER BY updated_at DESC, id DESC",
    )?;
    let rows = stmt
        .query_map(params![case_id], map_argument_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Saves or updates a generated Argument Prep brief inside a case matter.
pub fn save_case_argument(
    conn: &Connection,
    input: &SaveArgumentInput,
) -> Result<CaseArgumentRecord, LedgerError> {
    let engine = input.engine_label.as_deref().unwrap_or("Argument Prep").trim().to_string();
    let row_id = if let Some(existing_id) = input.id {
        conn.execute(
            "UPDATE case_arguments
             SET title = ?2, prompt = ?3, content = ?4, engine_label = ?5,
                 updated_at = datetime('now'), version = version + 1
             WHERE id = ?1",
            params![
                existing_id,
                input.title.trim(),
                input.prompt.trim(),
                input.content.trim(),
                engine
            ],
        )?;
        existing_id
    } else {
        let sync_id = input
            .sync_id
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .map(|s| s.to_string())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        conn.execute(
            "INSERT INTO case_arguments(sync_id, case_id, title, prompt, content, engine_label)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(sync_id) DO UPDATE SET
               title = excluded.title,
               prompt = excluded.prompt,
               content = excluded.content,
               engine_label = excluded.engine_label,
               updated_at = datetime('now'),
               version = case_arguments.version + 1,
               deleted_at = NULL",
            params![
                sync_id,
                input.case_id,
                input.title.trim(),
                input.prompt.trim(),
                input.content.trim(),
                engine
            ],
        )?;
        conn.query_row(
            "SELECT id FROM case_arguments WHERE sync_id = ?1",
            params![sync_id],
            |r| r.get(0),
        )?
    };
    let rec = conn.query_row(
        "SELECT id, sync_id, case_id, title, prompt, content, engine_label,
                created_at, updated_at, version, deleted_at
         FROM case_arguments WHERE id = ?1",
        params![row_id],
        map_argument_row,
    )?;
    Ok(rec)
}

/// Soft-deletes a saved argument brief so deletion syncs across devices.
pub fn delete_case_argument(conn: &Connection, argument_id: i64) -> Result<(), LedgerError> {
    conn.execute(
        "UPDATE case_arguments
         SET deleted_at = datetime('now'), updated_at = datetime('now'), version = version + 1
         WHERE id = ?1",
        params![argument_id],
    )?;
    Ok(())
}

/// Copies the current draft state into the version history before it is overwritten.
pub fn snapshot_draft_version(conn: &Connection, draft_id: i64) -> Result<(), LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    let current = get_case_draft(conn, draft_id)?;
    let Some(dr) = current else {
        return Ok(());
    };
    conn.execute(
        "INSERT INTO case_draft_versions(
            draft_id, case_id, version, title, content, field_values_json, status,
            created_at, updated_by_device
         )
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, datetime('now'), ?8)
         ON CONFLICT(draft_id, version) DO UPDATE SET
           title = excluded.title,
           content = excluded.content,
           field_values_json = excluded.field_values_json,
           status = excluded.status",
        params![
            dr.id,
            dr.case_id,
            dr.version,
            dr.title,
            dr.content,
            dr.field_values_json,
            dr.status,
            device_id
        ],
    )?;
    Ok(())
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DraftVersionRecord {
    pub id: i64,
    pub draft_id: i64,
    pub case_id: i64,
    pub version: i64,
    pub title: String,
    pub content: String,
    pub field_values_json: String,
    pub status: String,
    pub created_at: String,
    pub updated_by_device: String,
}

fn map_draft_version_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<DraftVersionRecord> {
    Ok(DraftVersionRecord {
        id: r.get(0)?,
        draft_id: r.get(1)?,
        case_id: r.get(2)?,
        version: r.get(3)?,
        title: r.get(4)?,
        content: r.get(5)?,
        field_values_json: r.get(6)?,
        status: r.get(7)?,
        created_at: r.get(8)?,
        updated_by_device: r.get(9)?,
    })
}

/// Lists every saved version of a draft, newest first, for rollback.
pub fn list_draft_versions(conn: &Connection, draft_id: i64) -> Result<Vec<DraftVersionRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT id, draft_id, case_id, version, title, content, field_values_json,
                status, created_at, updated_by_device
         FROM case_draft_versions
         WHERE draft_id = ?1
         ORDER BY version DESC, id DESC",
    )?;
    let rows = stmt
        .query_map(params![draft_id], map_draft_version_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Restores a draft to a stored version, snapshotting the current state first.
pub fn restore_draft_version(conn: &Connection, version_id: i64) -> Result<Option<CaseDraftRecord>, LedgerError> {
    let version = conn
        .query_row(
            "SELECT id, draft_id, case_id, version, title, content, field_values_json,
                    status, created_at, updated_by_device
             FROM case_draft_versions WHERE id = ?1",
            params![version_id],
            map_draft_version_row,
        )
        .ok();
    let Some(v) = version else {
        return Ok(None);
    };
    snapshot_draft_version(conn, v.draft_id)?;
    let device_id = get_or_create_device_id(conn)?;
    conn.execute(
        "UPDATE case_drafts
         SET title = ?2, content = ?3, field_values_json = ?4, status = ?5,
             version = version + 1, updated_at = datetime('now'), updated_by_device = ?6,
             deleted_at = NULL
         WHERE id = ?1",
        params![v.draft_id, v.title, v.content, v.field_values_json, v.status, device_id],
    )?;
    get_case_draft(conn, v.draft_id)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CaseChatMessageRecord {
    pub id: i64,
    pub sync_id: String,
    pub case_id: i64,
    pub surface: String,
    pub role: String,
    pub content: String,
    pub prompt: String,
    pub engine_label: String,
    pub error: Option<String>,
    pub payload_json: String,
    pub created_at: String,
    pub updated_at: String,
    pub updated_by_device: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct SaveChatMessageInput {
    pub sync_id: Option<String>,
    pub case_id: i64,
    pub surface: String,
    pub role: String,
    pub content: String,
    pub prompt: Option<String>,
    pub engine_label: Option<String>,
    pub error: Option<String>,
    pub payload_json: Option<String>,
}

fn map_chat_message_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CaseChatMessageRecord> {
    Ok(CaseChatMessageRecord {
        id: r.get(0)?,
        sync_id: r.get(1)?,
        case_id: r.get(2)?,
        surface: r.get(3)?,
        role: r.get(4)?,
        content: r.get(5)?,
        prompt: r.get(6)?,
        engine_label: r.get(7)?,
        error: r.get(8)?,
        payload_json: r.get(9)?,
        created_at: r.get(10)?,
        updated_at: r.get(11)?,
        updated_by_device: r.get(12)?,
        deleted_at: r.get(13)?,
    })
}

/// Persists one chat turn for a case and surface (argument or case-law search).
pub fn save_chat_message(conn: &Connection, input: &SaveChatMessageInput) -> Result<CaseChatMessageRecord, LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    let sync_id = input
        .sync_id
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    conn.execute(
        "INSERT INTO case_chat_messages(
            sync_id, case_id, surface, role, content, prompt, engine_label, error,
            payload_json, updated_at, updated_by_device
         )
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now'), ?10)
         ON CONFLICT(sync_id) DO UPDATE SET
           content = excluded.content,
           prompt = excluded.prompt,
           engine_label = excluded.engine_label,
           error = excluded.error,
           payload_json = excluded.payload_json,
           updated_at = datetime('now'),
           updated_by_device = excluded.updated_by_device,
           deleted_at = NULL",
        params![
            sync_id,
            input.case_id,
            input.surface.trim(),
            input.role.trim(),
            input.content,
            input.prompt.as_deref().unwrap_or(""),
            input.engine_label.as_deref().unwrap_or(""),
            input.error,
            input.payload_json.as_deref().unwrap_or("{}"),
            device_id
        ],
    )?;
    let rec = conn.query_row(
        "SELECT id, sync_id, case_id, surface, role, content, prompt, engine_label,
                error, payload_json, created_at, updated_at, updated_by_device, deleted_at
         FROM case_chat_messages WHERE sync_id = ?1",
        params![sync_id],
        map_chat_message_row,
    )?;
    Ok(rec)
}

/// Lists a case's chat history for one surface in chronological order.
pub fn list_chat_messages(
    conn: &Connection,
    case_id: i64,
    surface: &str,
) -> Result<Vec<CaseChatMessageRecord>, LedgerError> {
    let mut stmt = conn.prepare(
        "SELECT id, sync_id, case_id, surface, role, content, prompt, engine_label,
                error, payload_json, created_at, updated_at, updated_by_device, deleted_at
         FROM case_chat_messages
         WHERE case_id = ?1 AND surface = ?2 AND deleted_at IS NULL
         ORDER BY id ASC",
    )?;
    let rows = stmt
        .query_map(params![case_id, surface], map_chat_message_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Soft-deletes every chat turn for a case and surface.
pub fn clear_chat_messages(conn: &Connection, case_id: i64, surface: &str) -> Result<(), LedgerError> {
    let device_id = get_or_create_device_id(conn)?;
    conn.execute(
        "UPDATE case_chat_messages
         SET deleted_at = datetime('now'), updated_at = datetime('now'), updated_by_device = ?3
         WHERE case_id = ?1 AND surface = ?2 AND deleted_at IS NULL",
        params![case_id, surface, device_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_conn(tag: &str) -> (Connection, std::path::PathBuf) {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "lawyours_{}_{}_{}",
            tag,
            std::process::id(),
            nonce
        ));
        let db_path = dir.join("test.sqlite");
        let conn = open(&db_path).unwrap();
        (conn, dir)
    }

    #[test]
    fn draft_save_keeps_previous_copy_and_restores_it() {
        let (conn, dir) = temp_conn("draftver");
        let case = create_case(&conn, "Versioned Matter", "").unwrap();

        let v1 = save_case_draft(
            &conn,
            &SaveDraftInput {
                id: None,
                sync_id: None,
                case_id: case.id,
                template_id: "bail_438".into(),
                title: "Bail Draft".into(),
                content: "FIRST COPY".into(),
                field_values_json: "{\"a\":\"1\"}".into(),
                status: None,
                exported_vault_path: None,
                base_pt: None,
            },
        )
        .unwrap();
        assert_eq!(v1.version, 1);

        let v2 = save_case_draft(
            &conn,
            &SaveDraftInput {
                id: Some(v1.id),
                sync_id: None,
                case_id: case.id,
                template_id: "bail_438".into(),
                title: "Bail Draft".into(),
                content: "SECOND COPY".into(),
                field_values_json: "{\"a\":\"2\"}".into(),
                status: None,
                exported_vault_path: None,
                base_pt: None,
            },
        )
        .unwrap();
        assert_eq!(v2.version, 2);
        assert_eq!(v2.content, "SECOND COPY");

        let versions = list_draft_versions(&conn, v1.id).unwrap();
        assert_eq!(versions.len(), 1, "one snapshot of the previous copy");
        assert_eq!(versions[0].content, "FIRST COPY");
        assert_eq!(versions[0].version, 1);

        let restored = restore_draft_version(&conn, versions[0].id).unwrap().unwrap();
        assert_eq!(restored.content, "FIRST COPY");
        assert_eq!(restored.version, 3);

        let after = list_draft_versions(&conn, v1.id).unwrap();
        assert_eq!(after.len(), 2, "restore snapshots the copy it replaced");
        assert!(after.iter().any(|v| v.content == "SECOND COPY"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn chat_history_round_trips_per_surface() {
        let (conn, dir) = temp_conn("chathist");
        let case = create_case(&conn, "Chat Matter", "").unwrap();

        save_chat_message(
            &conn,
            &SaveChatMessageInput {
                sync_id: None,
                case_id: case.id,
                surface: "argument".into(),
                role: "user".into(),
                content: "Section 138 query".into(),
                prompt: Some("Section 138 query".into()),
                engine_label: None,
                error: None,
                payload_json: None,
            },
        )
        .unwrap();
        save_chat_message(
            &conn,
            &SaveChatMessageInput {
                sync_id: None,
                case_id: case.id,
                surface: "case_law".into(),
                role: "user".into(),
                content: "bail precedent".into(),
                prompt: Some("bail precedent".into()),
                engine_label: None,
                error: None,
                payload_json: None,
            },
        )
        .unwrap();

        let argument = list_chat_messages(&conn, case.id, "argument").unwrap();
        let case_law = list_chat_messages(&conn, case.id, "case_law").unwrap();
        assert_eq!(argument.len(), 1);
        assert_eq!(case_law.len(), 1);
        assert_eq!(argument[0].content, "Section 138 query");
        assert_eq!(case_law[0].content, "bail precedent");

        clear_chat_messages(&conn, case.id, "argument").unwrap();
        assert!(list_chat_messages(&conn, case.id, "argument").unwrap().is_empty());
        assert_eq!(list_chat_messages(&conn, case.id, "case_law").unwrap().len(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn deleting_case_cascades_to_events_and_drafts() {
        let (conn, dir) = temp_conn("cascade");
        let case = create_case(&conn, "Cascade Matter", "").unwrap();
        let draft = save_case_draft(
            &conn,
            &SaveDraftInput {
                id: None,
                sync_id: None,
                case_id: case.id,
                template_id: "affidavit".into(),
                title: "Affidavit".into(),
                content: "BODY".into(),
                field_values_json: "{}".into(),
                status: None,
                exported_vault_path: None,
                base_pt: None,
            },
        )
        .unwrap();

        delete_case(&conn, case.id).unwrap();
        assert!(list_case_drafts(&conn, case.id).unwrap().is_empty());
        assert!(get_case_draft(&conn, draft.id).unwrap().is_none());

        restore_case(&conn, case.id).unwrap();
        assert_eq!(list_case_drafts(&conn, case.id).unwrap().len(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
