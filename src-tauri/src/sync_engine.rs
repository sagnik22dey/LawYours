use crate::ledger;
use aes_gcm::{
    aead::{rand_core::RngCore, Aead, KeyInit, OsRng},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use pbkdf2::pbkdf2_hmac;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

const DRIVE_FILES_API: &str = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_API: &str = "https://www.googleapis.com/upload/drive/v3/files";
const MANIFEST_NAME: &str = "lawyours_sync_manifest.json";
const KEY_SENTINEL: &str = "LAWYOURS_E2EE_VERIFIED_V1";
const PBKDF2_ROUNDS: u32 = 100_000;

#[derive(Debug, thiserror::Error)]
pub enum SyncError {
    #[error("drive sync consent not granted in Privacy & Data")]
    ConsentRequired,
    #[error("sync passphrase is required for end-to-end encryption")]
    MissingPassphrase,
    #[error("incorrect sync passphrase: could not decrypt remote vault")]
    WrongPassphrase,
    #[error("concurrent sync conflict after retries; please retry")]
    ConflictRetryExhausted,
    #[error("token expired or unauthorized")]
    Unauthorized,
    #[error("http error: {0}")]
    Http(String),
    #[error("crypto error: {0}")]
    Crypto(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("ledger error: {0}")]
    Ledger(#[from] ledger::LedgerError),
    #[error("db error: {0}")]
    Sql(#[from] rusqlite::Error),
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct EncryptedEnvelope {
    pub v: u32,
    pub salt_b64: String,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ManifestCaseEntry {
    pub sync_id: String,
    pub revision: i64,
    pub updated_at: String,
    pub bundle_hash: String,
    pub drive_file_id: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncManifest {
    pub version: u32,
    pub manifest_revision: u64,
    pub updated_at: String,
    pub key_salt_b64: String,
    pub key_check: EncryptedEnvelope,
    pub cases: HashMap<String, ManifestCaseEntry>,
    #[serde(default)]
    pub visible_hashes: HashMap<String, String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncedLedgerFact {
    pub field: String,
    pub value: String,
    pub doc_title: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncedDraft {
    pub sync_id: String,
    pub template_id: String,
    pub title: String,
    pub content: String,
    pub field_values_json: String,
    pub status: String,
    pub version: i64,
    pub conflict_of: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub updated_by_device: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncedArgument {
    pub sync_id: String,
    pub title: String,
    pub prompt: String,
    pub content: String,
    pub engine_label: String,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncedPrecedent {
    pub sync_id: String,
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

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncedEvent {
    pub sync_id: String,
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

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncedBrief {
    pub brief: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncedCaseMeta {
    pub sync_id: String,
    pub name: String,
    pub notes: String,
    pub created_at: String,
    pub updated_at: String,
    pub revision: i64,
    pub updated_by_device: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncedCaseBundle {
    pub case_meta: SyncedCaseMeta,
    pub brief: Option<SyncedBrief>,
    pub drafts: Vec<SyncedDraft>,
    #[serde(default)]
    pub arguments: Vec<SyncedArgument>,
    #[serde(default)]
    pub precedents: Vec<SyncedPrecedent>,
    pub events: Vec<SyncedEvent>,
    #[serde(default)]
    pub ledger_summary: Vec<SyncedLedgerFact>,
}

#[derive(Debug, Clone)]
pub struct LocalSyncSnapshot {
    pub device_id: String,
    pub cases: Vec<SyncedCaseBundle>,
    pub last_synced_draft_versions: HashMap<String, i64>,
}

#[derive(Debug, Serialize, Clone)]
pub struct SyncReport {
    pub pushed_cases: usize,
    pub pulled_cases: usize,
    pub published_drive_files: usize,
    pub total_sync_bytes: usize,
    pub conflict_copies: usize,
    pub last_synced_at: String,
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct GeneratedOutputItem {
    pub folder: String,
    pub file_name: String,
    pub drive_path: String,
    pub size_bytes: usize,
    pub updated_at: String,
    pub content: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct CaseGeneratedFolderTree {
    pub case_id: i64,
    pub case_name: String,
    pub root_drive_path: String,
    pub total_bytes: usize,
    pub items: Vec<GeneratedOutputItem>,
}

fn derive_key(passphrase: &str, salt: &[u8]) -> [u8; 32] {
    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(passphrase.as_bytes(), salt, PBKDF2_ROUNDS, &mut key);
    key
}

fn sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

fn sanitize_drive_segment(raw: &str, fallback: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, ' ' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches(|c: char| c == '_' || c == '.' || c == ' ');
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.chars().take(54).collect()
    }
}

/// Encrypts plaintext bytes with AES-256-GCM using a PBKDF2-derived key and random 96-bit nonce.
pub fn encrypt_with_salt(
    passphrase: &str,
    salt: &[u8],
    plaintext: &[u8],
) -> Result<EncryptedEnvelope, SyncError> {
    if passphrase.trim().is_empty() {
        return Err(SyncError::MissingPassphrase);
    }
    let key = derive_key(passphrase, salt);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| SyncError::Crypto(e.to_string()))?;
    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext)
        .map_err(|e| SyncError::Crypto(e.to_string()))?;
    Ok(EncryptedEnvelope {
        v: 1,
        salt_b64: B64.encode(salt),
        nonce_b64: B64.encode(nonce_bytes),
        ciphertext_b64: B64.encode(ciphertext),
    })
}

/// Decrypts an AES-256-GCM envelope using the user's sync passphrase.
pub fn decrypt_envelope(passphrase: &str, env: &EncryptedEnvelope) -> Result<Vec<u8>, SyncError> {
    if passphrase.trim().is_empty() {
        return Err(SyncError::MissingPassphrase);
    }
    let salt = B64
        .decode(&env.salt_b64)
        .map_err(|e| SyncError::Crypto(e.to_string()))?;
    let nonce_bytes = B64
        .decode(&env.nonce_b64)
        .map_err(|e| SyncError::Crypto(e.to_string()))?;
    let ciphertext = B64
        .decode(&env.ciphertext_b64)
        .map_err(|e| SyncError::Crypto(e.to_string()))?;
    let key = derive_key(passphrase, &salt);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| SyncError::Crypto(e.to_string()))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    cipher
        .decrypt(nonce, ciphertext.as_slice())
        .map_err(|_| SyncError::WrongPassphrase)
}

/// Captures only lightweight generated case outputs (drafts, summaries, arguments, search results, hearings, and ledger facts) without raw uploaded files.
pub fn capture_local_snapshot(conn: &Connection) -> Result<LocalSyncSnapshot, SyncError> {
    let device_id = ledger::get_or_create_device_id(conn)?;
    let last_versions_raw = ledger::get_setting(conn, "sync_last_draft_versions")
        .ok()
        .flatten()
        .unwrap_or_default();
    let last_synced_draft_versions: HashMap<String, i64> =
        serde_json::from_str(&last_versions_raw).unwrap_or_default();

    let mut case_stmt = conn.prepare(
        "SELECT id, sync_id, name, notes, created_at, COALESCE(updated_at, created_at), revision, updated_by_device, deleted_at
         FROM cases",
    )?;
    let cases_rows: Vec<(i64, SyncedCaseMeta)> = case_stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                SyncedCaseMeta {
                    sync_id: r.get::<_, Option<String>>(1)?.unwrap_or_default(),
                    name: r.get(2)?,
                    notes: r.get(3)?,
                    created_at: r.get(4)?,
                    updated_at: r.get(5)?,
                    revision: r.get(6)?,
                    updated_by_device: r.get(7)?,
                    deleted_at: r.get(8)?,
                },
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut bundles = Vec::new();
    for (local_case_id, case_meta) in cases_rows {
        let brief = ledger::get_case_brief(conn, local_case_id)?.map(|b| SyncedBrief {
            brief: b.brief,
            updated_at: b.updated_at,
        });

        let mut draft_stmt = conn.prepare(
            "SELECT sync_id, template_id, title, content, field_values_json, status, version, conflict_of,
                    created_at, updated_at, updated_by_device, deleted_at
             FROM case_drafts WHERE case_id = ?1",
        )?;
        let drafts: Vec<SyncedDraft> = draft_stmt
            .query_map(params![local_case_id], |r| {
                Ok(SyncedDraft {
                    sync_id: r.get(0)?,
                    template_id: r.get(1)?,
                    title: r.get(2)?,
                    content: r.get(3)?,
                    field_values_json: r.get(4)?,
                    status: r.get(5)?,
                    version: r.get(6)?,
                    conflict_of: r.get(7)?,
                    created_at: r.get(8)?,
                    updated_at: r.get(9)?,
                    updated_by_device: r.get(10)?,
                    deleted_at: r.get(11)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut arg_stmt = conn.prepare(
            "SELECT sync_id, title, prompt, content, engine_label, created_at, updated_at, version, deleted_at
             FROM case_arguments WHERE case_id = ?1",
        )?;
        let arguments: Vec<SyncedArgument> = arg_stmt
            .query_map(params![local_case_id], |r| {
                Ok(SyncedArgument {
                    sync_id: r.get(0)?,
                    title: r.get(1)?,
                    prompt: r.get(2)?,
                    content: r.get(3)?,
                    engine_label: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                    version: r.get(7)?,
                    deleted_at: r.get(8)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut prec_stmt = conn.prepare(
            "SELECT sync_id, title, court_level, judgment_year, citation, url, snippet,
                    ratio_excerpt, relevance_score, matched_terms, advocate_note,
                    created_at, updated_at, version, deleted_at
             FROM case_precedents WHERE case_id = ?1",
        )?;
        let precedents: Vec<SyncedPrecedent> = prec_stmt
            .query_map(params![local_case_id], |r| {
                let terms_str: String = r.get(9)?;
                Ok(SyncedPrecedent {
                    sync_id: r.get(0)?,
                    title: r.get(1)?,
                    court_level: r.get(2)?,
                    judgment_year: r.get(3)?,
                    citation: r.get(4)?,
                    url: r.get(5)?,
                    snippet: r.get(6)?,
                    ratio_excerpt: r.get(7)?,
                    relevance_score: r.get(8)?,
                    matched_terms: serde_json::from_str(&terms_str).unwrap_or_default(),
                    advocate_note: r.get(10)?,
                    created_at: r.get(11)?,
                    updated_at: r.get(12)?,
                    version: r.get(13)?,
                    deleted_at: r.get(14)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut event_stmt = conn.prepare(
            "SELECT sync_id, title, event_type, event_date, start_time, end_time, court_hall, notes,
                    reminder_minutes_primary, reminder_minutes_secondary, google_event_id, google_calendar_id,
                    google_etag, sync_to_calendar, version, created_at, updated_at, updated_by_device, deleted_at
             FROM case_events WHERE case_id = ?1",
        )?;
        let events: Vec<SyncedEvent> = event_stmt
            .query_map(params![local_case_id], |r| {
                Ok(SyncedEvent {
                    sync_id: r.get(0)?,
                    title: r.get(1)?,
                    event_type: r.get(2)?,
                    event_date: r.get(3)?,
                    start_time: r.get(4)?,
                    end_time: r.get(5)?,
                    court_hall: r.get(6)?,
                    notes: r.get(7)?,
                    reminder_minutes_primary: r.get(8)?,
                    reminder_minutes_secondary: r.get(9)?,
                    google_event_id: r.get(10)?,
                    google_calendar_id: r.get(11)?,
                    google_etag: r.get(12)?,
                    sync_to_calendar: r.get::<_, i64>(13)? != 0,
                    version: r.get(14)?,
                    created_at: r.get(15)?,
                    updated_at: r.get(16)?,
                    updated_by_device: r.get(17)?,
                    deleted_at: r.get(18)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let ledger_summary: Vec<SyncedLedgerFact> = ledger::case_ledger(conn, local_case_id)?
            .into_iter()
            .take(60)
            .map(|e| SyncedLedgerFact {
                field: e.field,
                value: e.value,
                doc_title: e.doc_title,
            })
            .collect();

        bundles.push(SyncedCaseBundle {
            case_meta,
            brief,
            drafts,
            arguments,
            precedents,
            events,
            ledger_summary,
        });
    }

    Ok(LocalSyncSnapshot {
        device_id,
        cases: bundles,
        last_synced_draft_versions,
    })
}

fn build_summary_markdown(bundle: &SyncedCaseBundle) -> String {
    let mut lines = Vec::new();
    lines.push(format!("# {}", bundle.case_meta.name));
    if !bundle.case_meta.notes.trim().is_empty() {
        lines.push(format!("Notes: {}", bundle.case_meta.notes.trim()));
    }
    lines.push(String::new());
    if let Some(ref b) = bundle.brief {
        lines.push(format!("## Case Summary (Updated {})", b.updated_at));
        lines.push(b.brief.clone());
        lines.push(String::new());
    }
    if !bundle.ledger_summary.is_empty() {
        lines.push("## Extracted Case Facts".into());
        for fact in &bundle.ledger_summary {
            lines.push(format!("- **{}**: {} ({})", fact.field, fact.value, fact.doc_title));
        }
        lines.push(String::new());
    }
    lines.join("\n")
}

fn build_search_results_markdown(bundle: &SyncedCaseBundle) -> String {
    let mut lines = Vec::new();
    lines.push(format!("# Pinned Search Results & Precedents — {}", bundle.case_meta.name));
    lines.push(String::new());
    let active_precs: Vec<&SyncedPrecedent> = bundle
        .precedents
        .iter()
        .filter(|p| p.deleted_at.is_none())
        .collect();
    for (idx, p) in active_precs.iter().enumerate() {
        lines.push(format!(
            "## {}. {} [{} {}]",
            idx + 1,
            p.title,
            p.court_level,
            p.judgment_year
        ));
        if !p.citation.trim().is_empty() {
            lines.push(format!("Citation: {}", p.citation));
        }
        if p.relevance_score > 0 {
            lines.push(format!("Case Match: {}%", p.relevance_score));
        }
        if !p.ratio_excerpt.trim().is_empty() {
            lines.push(format!("Ratio: {}", p.ratio_excerpt.trim()));
        } else if !p.snippet.trim().is_empty() {
            lines.push(format!("Summary: {}", p.snippet.trim()));
        }
        lines.push(format!("Source: {}", p.url));
        lines.push(String::new());
    }
    lines.join("\n")
}

fn build_hearings_markdown(bundle: &SyncedCaseBundle) -> String {
    let mut lines = Vec::new();
    lines.push(format!("# Hearings & Deadlines — {}", bundle.case_meta.name));
    lines.push(String::new());
    for ev in bundle.events.iter().filter(|e| e.deleted_at.is_none()) {
        lines.push(format!(
            "- **{}** [{}] on {} ({} - {}){}",
            ev.title,
            ev.event_type,
            ev.event_date,
            ev.start_time,
            ev.end_time,
            if ev.court_hall.trim().is_empty() {
                String::new()
            } else {
                format!(" · {}", ev.court_hall.trim())
            }
        ));
        if !ev.notes.trim().is_empty() {
            lines.push(format!("  Notes: {}", ev.notes.trim()));
        }
    }
    lines.join("\n")
}

fn bundle_visible_files(bundle: &SyncedCaseBundle) -> Vec<(String, String, String, String)> {
    let case_folder = sanitize_drive_segment(&bundle.case_meta.name, "Case");
    let mut files = Vec::new();

    let summary_md = build_summary_markdown(bundle);
    if !summary_md.trim().is_empty() && (bundle.brief.is_some() || !bundle.ledger_summary.is_empty()) {
        let updated = bundle
            .brief
            .as_ref()
            .map(|b| b.updated_at.clone())
            .unwrap_or_else(|| bundle.case_meta.updated_at.clone());
        files.push((
            "Summary".into(),
            "Case_Summary.md".into(),
            format!("LawYours/Cases/{case_folder}/Summary/Case_Summary.md"),
            summary_md,
        ));
        let _ = updated;
    }

    for dr in bundle.drafts.iter().filter(|d| d.deleted_at.is_none()) {
        let safe_name = sanitize_drive_segment(&dr.title, "Draft");
        files.push((
            "Drafts".into(),
            format!("{safe_name}.txt"),
            format!("LawYours/Cases/{case_folder}/Drafts/{safe_name}.txt"),
            dr.content.clone(),
        ));
    }

    for arg in bundle.arguments.iter().filter(|a| a.deleted_at.is_none()) {
        let safe_name = sanitize_drive_segment(&arg.title, "Argument");
        files.push((
            "Arguments".into(),
            format!("{safe_name}.md"),
            format!("LawYours/Cases/{case_folder}/Arguments/{safe_name}.md"),
            arg.content.clone(),
        ));
    }

    if bundle.precedents.iter().any(|p| p.deleted_at.is_none()) {
        let prec_md = build_search_results_markdown(bundle);
        files.push((
            "Search_Results".into(),
            "Pinned_Precedents.md".into(),
            format!("LawYours/Cases/{case_folder}/Search_Results/Pinned_Precedents.md"),
            prec_md,
        ));
    }

    if bundle.events.iter().any(|e| e.deleted_at.is_none()) {
        let hear_md = build_hearings_markdown(bundle);
        files.push((
            "Hearings".into(),
            "Calendar_Hearings.md".into(),
            format!("LawYours/Cases/{case_folder}/Hearings/Calendar_Hearings.md"),
            hear_md,
        ));
    }

    files
}

/// Builds the lightweight per-case generated folder tree for local preview inside LawYours.
pub fn build_case_generated_tree(
    conn: &Connection,
    case_id: i64,
) -> Result<CaseGeneratedFolderTree, SyncError> {
    let snapshot = capture_local_snapshot(conn)?;
    let target_case = ledger::get_case(conn, case_id)?
        .ok_or_else(|| SyncError::Http("case not found".into()))?;
    let bundle = snapshot
        .cases
        .into_iter()
        .find(|b| b.case_meta.sync_id == target_case.sync_id)
        .unwrap_or_else(|| SyncedCaseBundle {
            case_meta: SyncedCaseMeta {
                sync_id: target_case.sync_id.clone(),
                name: target_case.name.clone(),
                notes: target_case.notes.clone(),
                created_at: target_case.created_at.clone(),
                updated_at: target_case.updated_at.clone(),
                revision: target_case.revision,
                updated_by_device: String::new(),
                deleted_at: target_case.deleted_at.clone(),
            },
            brief: None,
            drafts: vec![],
            arguments: vec![],
            precedents: vec![],
            events: vec![],
            ledger_summary: vec![],
        });

    let case_folder = sanitize_drive_segment(&bundle.case_meta.name, "Case");
    let raw_files = bundle_visible_files(&bundle);
    let mut total_bytes = 0usize;
    let items: Vec<GeneratedOutputItem> = raw_files
        .into_iter()
        .map(|(folder, file_name, drive_path, content)| {
            let size_bytes = content.len();
            total_bytes += size_bytes;
            GeneratedOutputItem {
                folder,
                file_name,
                drive_path,
                size_bytes,
                updated_at: bundle.case_meta.updated_at.clone(),
                content,
            }
        })
        .collect();

    Ok(CaseGeneratedFolderTree {
        case_id,
        case_name: target_case.name,
        root_drive_path: format!("LawYours/Cases/{case_folder}"),
        total_bytes,
        items,
    })
}

async fn find_appdata_file(
    client: &reqwest::Client,
    access_token: &str,
    name: &str,
) -> Result<Option<String>, SyncError> {
    let q = format!("name = '{name}' and trashed = false");
    let resp = client
        .get(DRIVE_FILES_API)
        .bearer_auth(access_token)
        .query(&[
            ("spaces", "appDataFolder"),
            ("q", q.as_str()),
            ("fields", "files(id,name)"),
        ])
        .send()
        .await
        .map_err(|e| SyncError::Http(e.to_string()))?;
    if resp.status().as_u16() == 401 {
        return Err(SyncError::Unauthorized);
    }
    if !resp.status().is_success() {
        return Err(SyncError::Http(format!("Drive list failed: {}", resp.status())));
    }
    let v: serde_json::Value = resp.json().await.map_err(|e| SyncError::Http(e.to_string()))?;
    Ok(v["files"]
        .as_array()
        .and_then(|arr| arr.first())
        .and_then(|f| f["id"].as_str())
        .map(|s| s.to_string()))
}

async fn download_appdata_bytes(
    client: &reqwest::Client,
    access_token: &str,
    file_id: &str,
) -> Result<(Vec<u8>, Option<String>), SyncError> {
    let url = format!("{DRIVE_FILES_API}/{file_id}?alt=media");
    let resp = client
        .get(&url)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| SyncError::Http(e.to_string()))?;
    if resp.status().as_u16() == 401 {
        return Err(SyncError::Unauthorized);
    }
    if !resp.status().is_success() {
        return Err(SyncError::Http(format!("Drive download failed: {}", resp.status())));
    }
    let etag = resp
        .headers()
        .get("etag")
        .and_then(|h| h.to_str().ok())
        .map(|s| s.to_string());
    let bytes = resp.bytes().await.map_err(|e| SyncError::Http(e.to_string()))?;
    Ok((bytes.to_vec(), etag))
}

async fn upload_appdata_json_or_bytes(
    client: &reqwest::Client,
    access_token: &str,
    existing_id: Option<&str>,
    if_match_etag: Option<&str>,
    name: &str,
    data: &[u8],
) -> Result<(String, bool), SyncError> {
    if let Some(fid) = existing_id {
        let url = format!("{DRIVE_UPLOAD_API}/{fid}?uploadType=media&fields=id");
        let mut req = client
            .patch(&url)
            .bearer_auth(access_token)
            .header("Content-Type", "application/octet-stream");
        if let Some(etag) = if_match_etag {
            req = req.header("If-Match", etag);
        }
        let resp = req
            .body(data.to_vec())
            .send()
            .await
            .map_err(|e| SyncError::Http(e.to_string()))?;
        if resp.status().as_u16() == 401 {
            return Err(SyncError::Unauthorized);
        }
        if resp.status().as_u16() == 412 {
            return Ok((fid.to_string(), true));
        }
        if !resp.status().is_success() {
            return Err(SyncError::Http(format!("Drive update failed: {}", resp.status())));
        }
        let v: serde_json::Value = resp.json().await.map_err(|e| SyncError::Http(e.to_string()))?;
        return Ok((v["id"].as_str().unwrap_or(fid).to_string(), false));
    }

    let meta = serde_json::json!({
        "name": name,
        "parents": ["appDataFolder"]
    });
    let boundary = "lawyours_sync_98765";
    let meta_json = serde_json::to_string(&meta).map_err(|e| SyncError::Http(e.to_string()))?;
    let header = format!(
        "--{b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{b}\r\nContent-Type: application/octet-stream\r\n\r\n",
        b = boundary,
        meta = meta_json
    );
    let mut payload = header.into_bytes();
    payload.extend_from_slice(data);
    payload.extend_from_slice(format!("\r\n--{b}--", b = boundary).as_bytes());

    let url = format!("{DRIVE_UPLOAD_API}?uploadType=multipart&fields=id");
    let resp = client
        .post(&url)
        .bearer_auth(access_token)
        .header("Content-Type", format!("multipart/related; boundary={boundary}"))
        .body(payload)
        .send()
        .await
        .map_err(|e| SyncError::Http(e.to_string()))?;
    if resp.status().as_u16() == 401 {
        return Err(SyncError::Unauthorized);
    }
    if !resp.status().is_success() {
        return Err(SyncError::Http(format!("Drive create failed: {}", resp.status())));
    }
    let v: serde_json::Value = resp.json().await.map_err(|e| SyncError::Http(e.to_string()))?;
    Ok((v["id"].as_str().unwrap_or_default().to_string(), false))
}

async fn ensure_visible_drive_folder(
    client: &reqwest::Client,
    access_token: &str,
    folder_name: &str,
    parent_id: Option<&str>,
) -> Result<String, SyncError> {
    let escaped = folder_name.replace('\'', "\\'");
    let q = match parent_id {
        Some(pid) => format!(
            "name = '{escaped}' and mimeType = 'application/vnd.google-apps.folder' and '{pid}' in parents and trashed = false"
        ),
        None => format!(
            "name = '{escaped}' and mimeType = 'application/vnd.google-apps.folder' and 'root' in parents and trashed = false"
        ),
    };
    let resp = client
        .get(DRIVE_FILES_API)
        .bearer_auth(access_token)
        .query(&[("q", q.as_str()), ("fields", "files(id,name)")])
        .send()
        .await
        .map_err(|e| SyncError::Http(e.to_string()))?;
    if resp.status().as_u16() == 401 {
        return Err(SyncError::Unauthorized);
    }
    if resp.status().is_success() {
        let body: serde_json::Value = resp.json().await.map_err(|e| SyncError::Http(e.to_string()))?;
        if let Some(id) = body["files"].as_array().and_then(|a| a.first()).and_then(|f| f["id"].as_str()) {
            return Ok(id.to_string());
        }
    }
    let mut meta = serde_json::json!({
        "name": folder_name,
        "mimeType": "application/vnd.google-apps.folder"
    });
    if let Some(pid) = parent_id {
        meta["parents"] = serde_json::json!([pid]);
    }
    let create_resp = client
        .post(DRIVE_FILES_API)
        .bearer_auth(access_token)
        .json(&meta)
        .send()
        .await
        .map_err(|e| SyncError::Http(e.to_string()))?;
    if !create_resp.status().is_success() {
        return Err(SyncError::Http(format!("Drive folder create failed: {}", create_resp.status())));
    }
    let created: serde_json::Value = create_resp.json().await.map_err(|e| SyncError::Http(e.to_string()))?;
    Ok(created["id"].as_str().unwrap_or_default().to_string())
}

async fn upsert_visible_drive_text_file(
    client: &reqwest::Client,
    access_token: &str,
    parent_id: &str,
    file_name: &str,
    content: &str,
) -> Result<(), SyncError> {
    let escaped = file_name.replace('\'', "\\'");
    let q = format!("name = '{escaped}' and '{parent_id}' in parents and trashed = false");
    let resp = client
        .get(DRIVE_FILES_API)
        .bearer_auth(access_token)
        .query(&[("q", q.as_str()), ("fields", "files(id)")])
        .send()
        .await
        .map_err(|e| SyncError::Http(e.to_string()))?;
    let existing_id = if resp.status().is_success() {
        let v: serde_json::Value = resp.json().await.map_err(|e| SyncError::Http(e.to_string()))?;
        v["files"]
            .as_array()
            .and_then(|a| a.first())
            .and_then(|f| f["id"].as_str())
            .map(|s| s.to_string())
    } else {
        None
    };

    if let Some(fid) = existing_id {
        let url = format!("{DRIVE_UPLOAD_API}/{fid}?uploadType=media&fields=id");
        let patch_resp = client
            .patch(&url)
            .bearer_auth(access_token)
            .header("Content-Type", "text/plain; charset=UTF-8")
            .body(content.as_bytes().to_vec())
            .send()
            .await
            .map_err(|e| SyncError::Http(e.to_string()))?;
        if !patch_resp.status().is_success() {
            return Err(SyncError::Http(format!("Drive text update failed: {}", patch_resp.status())));
        }
        return Ok(());
    }

    let meta = serde_json::json!({
        "name": file_name,
        "parents": [parent_id],
        "mimeType": "text/plain"
    });
    let boundary = "lawyours_vis_4421";
    let meta_json = serde_json::to_string(&meta).map_err(|e| SyncError::Http(e.to_string()))?;
    let header = format!(
        "--{b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{b}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n",
        b = boundary,
        meta = meta_json
    );
    let mut payload = header.into_bytes();
    payload.extend_from_slice(content.as_bytes());
    payload.extend_from_slice(format!("\r\n--{b}--", b = boundary).as_bytes());

    let url = format!("{DRIVE_UPLOAD_API}?uploadType=multipart&fields=id");
    let create_resp = client
        .post(&url)
        .bearer_auth(access_token)
        .header("Content-Type", format!("multipart/related; boundary={boundary}"))
        .body(payload)
        .send()
        .await
        .map_err(|e| SyncError::Http(e.to_string()))?;
    if !create_resp.status().is_success() {
        return Err(SyncError::Http(format!("Drive text create failed: {}", create_resp.status())));
    }
    Ok(())
}

async fn publish_visible_case_folders(
    client: &reqwest::Client,
    access_token: &str,
    bundles: &[SyncedCaseBundle],
    visible_hashes: &mut HashMap<String, String>,
) -> Result<usize, SyncError> {
    let active_bundles: Vec<&SyncedCaseBundle> = bundles
        .iter()
        .filter(|b| b.case_meta.deleted_at.is_none())
        .collect();
    if active_bundles.is_empty() {
        return Ok(0);
    }
    let mut root_id: Option<String> = None;
    let mut cases_root_id: Option<String> = None;
    let mut published = 0usize;

    for bundle in active_bundles {
        let items = bundle_visible_files(bundle);
        if items.is_empty() {
            continue;
        }
        let mut changed_items = Vec::new();
        for (folder, fname, drive_path, content) in items {
            let hash = sha256_hex(content.as_bytes());
            if visible_hashes.get(&drive_path).map(|h| h == &hash).unwrap_or(false) {
                continue;
            }
            changed_items.push((folder, fname, drive_path, content, hash));
        }
        if changed_items.is_empty() {
            continue;
        }
        if root_id.is_none() {
            root_id = Some(ensure_visible_drive_folder(client, access_token, "LawYours", None).await?);
            cases_root_id = Some(
                ensure_visible_drive_folder(
                    client,
                    access_token,
                    "Cases",
                    root_id.as_deref(),
                )
                .await?,
            );
        }
        let case_folder_name = sanitize_drive_segment(&bundle.case_meta.name, "Case");
        let case_dir_id = ensure_visible_drive_folder(
            client,
            access_token,
            &case_folder_name,
            cases_root_id.as_deref(),
        )
        .await?;

        let mut subfolder_cache: HashMap<String, String> = HashMap::new();
        for (folder, fname, drive_path, content, hash) in changed_items {
            let sub_id = if let Some(existing) = subfolder_cache.get(&folder) {
                existing.clone()
            } else {
                let created = ensure_visible_drive_folder(
                    client,
                    access_token,
                    &folder,
                    Some(&case_dir_id),
                )
                .await?;
                subfolder_cache.insert(folder.clone(), created.clone());
                created
            };
            upsert_visible_drive_text_file(client, access_token, &sub_id, &fname, &content).await?;
            visible_hashes.insert(drive_path, hash);
            published += 1;
        }
    }
    Ok(published)
}

#[derive(Debug, Clone)]
pub struct RemoteSyncOutcome {
    pub merged_bundles: Vec<SyncedCaseBundle>,
    pub report: SyncReport,
}

fn merge_bundles(
    local: &SyncedCaseBundle,
    remote: &SyncedCaseBundle,
    last_synced_draft_versions: &HashMap<String, i64>,
    device_id: &str,
) -> (SyncedCaseBundle, usize) {
    let mut conflict_copies = 0usize;

    let case_meta = if remote.case_meta.updated_at > local.case_meta.updated_at
        || (remote.case_meta.updated_at == local.case_meta.updated_at
            && remote.case_meta.revision > local.case_meta.revision)
    {
        remote.case_meta.clone()
    } else {
        local.case_meta.clone()
    };

    let brief = match (&local.brief, &remote.brief) {
        (Some(lb), Some(rb)) => {
            if rb.updated_at > lb.updated_at {
                Some(rb.clone())
            } else {
                Some(lb.clone())
            }
        }
        (Some(lb), None) => Some(lb.clone()),
        (None, Some(rb)) => Some(rb.clone()),
        (None, None) => None,
    };

    let mut drafts_map: HashMap<String, SyncedDraft> = HashMap::new();
    for ld in &local.drafts {
        drafts_map.insert(ld.sync_id.clone(), ld.clone());
    }
    for rd in &remote.drafts {
        if let Some(ld) = drafts_map.get(&rd.sync_id).cloned() {
            let base_ver = last_synced_draft_versions.get(&rd.sync_id).copied().unwrap_or(0);
            let local_dirty = ld.version > base_ver;
            let remote_dirty = rd.version > base_ver;
            if local_dirty
                && remote_dirty
                && ld.content != rd.content
                && ld.deleted_at.is_none()
                && rd.deleted_at.is_none()
            {
                let (winner, loser) = if rd.updated_at > ld.updated_at {
                    (rd.clone(), ld.clone())
                } else {
                    (ld.clone(), rd.clone())
                };
                drafts_map.insert(winner.sync_id.clone(), winner);
                let conflict_sid = Uuid::new_v4().to_string();
                let source_device = if loser.updated_by_device.is_empty() {
                    device_id.to_string()
                } else {
                    loser.updated_by_device.clone()
                };
                let short_dev = source_device.split('-').next().unwrap_or("device");
                let mut copy = loser;
                copy.conflict_of = Some(rd.sync_id.clone());
                copy.sync_id = conflict_sid.clone();
                copy.title = format!("{} (Conflict Copy · {})", copy.title, short_dev);
                copy.version += 1;
                drafts_map.insert(conflict_sid, copy);
                conflict_copies += 1;
            } else if rd.updated_at > ld.updated_at
                || (rd.updated_at == ld.updated_at && rd.version > ld.version)
            {
                drafts_map.insert(rd.sync_id.clone(), rd.clone());
            }
        } else {
            drafts_map.insert(rd.sync_id.clone(), rd.clone());
        }
    }

    let mut args_map: HashMap<String, SyncedArgument> = HashMap::new();
    for la in &local.arguments {
        args_map.insert(la.sync_id.clone(), la.clone());
    }
    for ra in &remote.arguments {
        if let Some(la) = args_map.get(&ra.sync_id) {
            if ra.updated_at > la.updated_at || (ra.updated_at == la.updated_at && ra.version > la.version) {
                args_map.insert(ra.sync_id.clone(), ra.clone());
            }
        } else {
            args_map.insert(ra.sync_id.clone(), ra.clone());
        }
    }

    let mut precs_map: HashMap<String, SyncedPrecedent> = HashMap::new();
    for lp in &local.precedents {
        precs_map.insert(lp.sync_id.clone(), lp.clone());
    }
    for rp in &remote.precedents {
        if let Some(lp) = precs_map.get(&rp.sync_id) {
            if rp.updated_at > lp.updated_at || (rp.updated_at == lp.updated_at && rp.version > lp.version) {
                precs_map.insert(rp.sync_id.clone(), rp.clone());
            }
        } else {
            precs_map.insert(rp.sync_id.clone(), rp.clone());
        }
    }

    let mut events_map: HashMap<String, SyncedEvent> = HashMap::new();
    for le in &local.events {
        events_map.insert(le.sync_id.clone(), le.clone());
    }
    for re in &remote.events {
        if let Some(le) = events_map.get(&re.sync_id).cloned() {
            let mut chosen = if re.updated_at > le.updated_at
                || (re.updated_at == le.updated_at && re.version > le.version)
            {
                re.clone()
            } else {
                le.clone()
            };
            if chosen.google_event_id.is_none() {
                chosen.google_event_id = le.google_event_id.or(re.google_event_id.clone());
                chosen.google_calendar_id = le.google_calendar_id.or(re.google_calendar_id.clone());
                chosen.google_etag = le.google_etag.or(re.google_etag.clone());
            }
            events_map.insert(re.sync_id.clone(), chosen);
        } else {
            events_map.insert(re.sync_id.clone(), re.clone());
        }
    }

    let mut ledger_map: HashMap<(String, String), SyncedLedgerFact> = HashMap::new();
    for lf in &remote.ledger_summary {
        ledger_map.insert((lf.field.clone(), lf.value.clone()), lf.clone());
    }
    for lf in &local.ledger_summary {
        ledger_map.insert((lf.field.clone(), lf.value.clone()), lf.clone());
    }

    (
        SyncedCaseBundle {
            case_meta,
            brief,
            drafts: drafts_map.into_values().collect(),
            arguments: args_map.into_values().collect(),
            precedents: precs_map.into_values().collect(),
            events: events_map.into_values().collect(),
            ledger_summary: ledger_map.into_values().take(60).collect(),
        },
        conflict_copies,
    )
}

/// Runs lightweight KB-sized two-way synchronization for generated outputs and publishes readable per-case folders in Google Drive.
pub async fn run_remote_sync(
    access_token: &str,
    passphrase: &str,
    snapshot: LocalSyncSnapshot,
) -> Result<RemoteSyncOutcome, SyncError> {
    if passphrase.trim().is_empty() {
        return Err(SyncError::MissingPassphrase);
    }
    let client = reqwest::Client::new();

    for _attempt in 0..3 {
        let manifest_file_id = find_appdata_file(&client, access_token, MANIFEST_NAME).await?;
        let (mut manifest, manifest_etag) = if let Some(ref fid) = manifest_file_id {
            let (raw, etag) = download_appdata_bytes(&client, access_token, fid).await?;
            let m: SyncManifest = serde_json::from_slice(&raw)
                .map_err(|e| SyncError::Http(format!("corrupt remote manifest: {e}")))?;
            let check_bytes = decrypt_envelope(passphrase, &m.key_check)?;
            if check_bytes != KEY_SENTINEL.as_bytes() {
                return Err(SyncError::WrongPassphrase);
            }
            (m, etag)
        } else {
            let mut salt = [0u8; 16];
            OsRng.fill_bytes(&mut salt);
            let check = encrypt_with_salt(passphrase, &salt, KEY_SENTINEL.as_bytes())?;
            (
                SyncManifest {
                    version: 2,
                    manifest_revision: 0,
                    updated_at: chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string(),
                    key_salt_b64: B64.encode(salt),
                    key_check: check,
                    cases: HashMap::new(),
                    visible_hashes: HashMap::new(),
                },
                None,
            )
        };

        let salt = B64
            .decode(&manifest.key_salt_b64)
            .map_err(|e| SyncError::Crypto(e.to_string()))?;

        let mut local_by_sid: HashMap<String, &SyncedCaseBundle> = HashMap::new();
        for lc in &snapshot.cases {
            local_by_sid.insert(lc.case_meta.sync_id.clone(), lc);
        }

        let mut all_case_sids: HashSet<String> = local_by_sid.keys().cloned().collect();
        for rsid in manifest.cases.keys() {
            all_case_sids.insert(rsid.clone());
        }

        let mut merged_bundles = Vec::new();
        let mut pushed_cases = 0usize;
        let mut pulled_cases = 0usize;
        let mut total_sync_bytes = 0usize;
        let mut conflict_copies = 0usize;
        let mut warnings = Vec::new();

        for sid in all_case_sids {
            let local_opt = local_by_sid.get(&sid).copied();
            let remote_entry = manifest.cases.get(&sid).cloned();

            let remote_bundle = if let Some(ref entry) = remote_entry {
                let (enc_raw, _) =
                    download_appdata_bytes(&client, access_token, &entry.drive_file_id).await?;
                let env: EncryptedEnvelope = serde_json::from_slice(&enc_raw)
                    .map_err(|e| SyncError::Http(format!("corrupt remote bundle: {e}")))?;
                let plain = decrypt_envelope(passphrase, &env)?;
                let b: SyncedCaseBundle = serde_json::from_slice(&plain)
                    .map_err(|e| SyncError::Http(format!("corrupt case payload: {e}")))?;
                Some(b)
            } else {
                None
            };

            let (final_bundle, conflicts) = match (local_opt, remote_bundle) {
                (Some(loc), Some(rem)) => {
                    let (merged, c) = merge_bundles(
                        loc,
                        &rem,
                        &snapshot.last_synced_draft_versions,
                        &snapshot.device_id,
                    );
                    pulled_cases += 1;
                    (merged, c)
                }
                (Some(loc), None) => (loc.clone(), 0),
                (None, Some(rem)) => {
                    pulled_cases += 1;
                    (rem, 0)
                }
                (None, None) => continue,
            };
            conflict_copies += conflicts;

            let bundle_plain =
                serde_json::to_vec(&final_bundle).map_err(|e| SyncError::Http(e.to_string()))?;
            total_sync_bytes += bundle_plain.len();
            let bundle_hash = sha256_hex(&bundle_plain);
            let needs_push = remote_entry
                .as_ref()
                .map(|r| r.bundle_hash != bundle_hash)
                .unwrap_or(true);

            if needs_push {
                let enc = encrypt_with_salt(passphrase, &salt, &bundle_plain)?;
                let enc_json =
                    serde_json::to_vec(&enc).map_err(|e| SyncError::Http(e.to_string()))?;
                let existing_fid = remote_entry.as_ref().map(|r| r.drive_file_id.as_str());
                let fname = format!("lawyours_case_{sid}.enc");
                let (fid, _) = upload_appdata_json_or_bytes(
                    &client,
                    access_token,
                    existing_fid,
                    None,
                    &fname,
                    &enc_json,
                )
                .await?;
                manifest.cases.insert(
                    sid.clone(),
                    ManifestCaseEntry {
                        sync_id: sid.clone(),
                        revision: final_bundle.case_meta.revision,
                        updated_at: final_bundle.case_meta.updated_at.clone(),
                        bundle_hash,
                        drive_file_id: fid,
                        deleted_at: final_bundle.case_meta.deleted_at.clone(),
                    },
                );
                pushed_cases += 1;
            }

            merged_bundles.push(final_bundle);
        }

        let published_drive_files = match publish_visible_case_folders(
            &client,
            access_token,
            &merged_bundles,
            &mut manifest.visible_hashes,
        )
        .await
        {
            Ok(n) => n,
            Err(e) => {
                warnings.push(format!("Visible Drive folder publish skipped: {e}"));
                0
            }
        };

        manifest.manifest_revision += 1;
        manifest.updated_at = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
        let manifest_bytes =
            serde_json::to_vec(&manifest).map_err(|e| SyncError::Http(e.to_string()))?;
        let (_, conflicted) = upload_appdata_json_or_bytes(
            &client,
            access_token,
            manifest_file_id.as_deref(),
            manifest_etag.as_deref(),
            MANIFEST_NAME,
            &manifest_bytes,
        )
        .await?;

        if !conflicted {
            return Ok(RemoteSyncOutcome {
                merged_bundles,
                report: SyncReport {
                    pushed_cases,
                    pulled_cases,
                    published_drive_files,
                    total_sync_bytes,
                    conflict_copies,
                    last_synced_at: manifest.updated_at,
                    warnings,
                },
            });
        }
    }

    Err(SyncError::ConflictRetryExhausted)
}

/// Applies merged generated case bundles (drafts, summaries, arguments, search results, and hearings) into local SQLite.
pub fn apply_merged_bundles(
    conn: &Connection,
    merged: &[SyncedCaseBundle],
) -> Result<(), SyncError> {
    let mut draft_versions: HashMap<String, i64> = HashMap::new();

    for bundle in merged {
        let cm = &bundle.case_meta;
        conn.execute(
            "INSERT INTO cases(sync_id, name, notes, created_at, updated_at, revision, updated_by_device, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(sync_id) DO UPDATE SET
               name = excluded.name,
               notes = excluded.notes,
               updated_at = excluded.updated_at,
               revision = excluded.revision,
               updated_by_device = excluded.updated_by_device,
               deleted_at = excluded.deleted_at",
            params![
                cm.sync_id,
                cm.name,
                cm.notes,
                cm.created_at,
                cm.updated_at,
                cm.revision,
                cm.updated_by_device,
                cm.deleted_at
            ],
        )?;
        let local_case_id: i64 = conn.query_row(
            "SELECT id FROM cases WHERE sync_id = ?1",
            params![cm.sync_id],
            |r| r.get(0),
        )?;

        if let Some(ref b) = bundle.brief {
            conn.execute(
                "INSERT INTO case_briefs(case_id, brief, updated_at)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT(case_id) DO UPDATE SET
                   brief = excluded.brief,
                   updated_at = excluded.updated_at",
                params![local_case_id, b.brief, b.updated_at],
            )?;
        }

        for dr in &bundle.drafts {
            conn.execute(
                "INSERT INTO case_drafts(
                    sync_id, case_id, template_id, title, content, field_values_json,
                    status, version, conflict_of, created_at, updated_at, updated_by_device, deleted_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
                 ON CONFLICT(sync_id) DO UPDATE SET
                   case_id = excluded.case_id,
                   template_id = excluded.template_id,
                   title = excluded.title,
                   content = excluded.content,
                   field_values_json = excluded.field_values_json,
                   status = excluded.status,
                   version = excluded.version,
                   conflict_of = excluded.conflict_of,
                   updated_at = excluded.updated_at,
                   updated_by_device = excluded.updated_by_device,
                   deleted_at = excluded.deleted_at",
                params![
                    dr.sync_id,
                    local_case_id,
                    dr.template_id,
                    dr.title,
                    dr.content,
                    dr.field_values_json,
                    dr.status,
                    dr.version,
                    dr.conflict_of,
                    dr.created_at,
                    dr.updated_at,
                    dr.updated_by_device,
                    dr.deleted_at
                ],
            )?;
            draft_versions.insert(dr.sync_id.clone(), dr.version);
        }

        for arg in &bundle.arguments {
            conn.execute(
                "INSERT INTO case_arguments(
                    sync_id, case_id, title, prompt, content, engine_label,
                    created_at, updated_at, version, deleted_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT(sync_id) DO UPDATE SET
                   case_id = excluded.case_id,
                   title = excluded.title,
                   prompt = excluded.prompt,
                   content = excluded.content,
                   engine_label = excluded.engine_label,
                   updated_at = excluded.updated_at,
                   version = excluded.version,
                   deleted_at = excluded.deleted_at",
                params![
                    arg.sync_id,
                    local_case_id,
                    arg.title,
                    arg.prompt,
                    arg.content,
                    arg.engine_label,
                    arg.created_at,
                    arg.updated_at,
                    arg.version,
                    arg.deleted_at
                ],
            )?;
        }

        for prec in &bundle.precedents {
            let terms_json = serde_json::to_string(&prec.matched_terms).unwrap_or_else(|_| "[]".into());
            conn.execute(
                "INSERT INTO case_precedents(
                    sync_id, case_id, title, court_level, judgment_year, citation, url,
                    snippet, ratio_excerpt, relevance_score, matched_terms, advocate_note,
                    created_at, updated_at, version, deleted_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
                 ON CONFLICT(sync_id) DO UPDATE SET
                   case_id = excluded.case_id,
                   title = excluded.title,
                   court_level = excluded.court_level,
                   judgment_year = excluded.judgment_year,
                   citation = excluded.citation,
                   url = excluded.url,
                   snippet = excluded.snippet,
                   ratio_excerpt = excluded.ratio_excerpt,
                   relevance_score = excluded.relevance_score,
                   matched_terms = excluded.matched_terms,
                   advocate_note = excluded.advocate_note,
                   updated_at = excluded.updated_at,
                   version = excluded.version,
                   deleted_at = excluded.deleted_at",
                params![
                    prec.sync_id,
                    local_case_id,
                    prec.title,
                    prec.court_level,
                    prec.judgment_year,
                    prec.citation,
                    prec.url,
                    prec.snippet,
                    prec.ratio_excerpt,
                    prec.relevance_score,
                    terms_json,
                    prec.advocate_note,
                    prec.created_at,
                    prec.updated_at,
                    prec.version,
                    prec.deleted_at
                ],
            )?;
        }

        for ev in &bundle.events {
            conn.execute(
                "INSERT INTO case_events(
                    sync_id, case_id, title, event_type, event_date, start_time, end_time,
                    court_hall, notes, reminder_minutes_primary, reminder_minutes_secondary,
                    google_event_id, google_calendar_id, google_etag, sync_to_calendar,
                    version, created_at, updated_at, updated_by_device, deleted_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)
                 ON CONFLICT(sync_id) DO UPDATE SET
                   case_id = excluded.case_id,
                   title = excluded.title,
                   event_type = excluded.event_type,
                   event_date = excluded.event_date,
                   start_time = excluded.start_time,
                   end_time = excluded.end_time,
                   court_hall = excluded.court_hall,
                   notes = excluded.notes,
                   reminder_minutes_primary = excluded.reminder_minutes_primary,
                   reminder_minutes_secondary = excluded.reminder_minutes_secondary,
                   google_event_id = COALESCE(excluded.google_event_id, case_events.google_event_id),
                   google_calendar_id = COALESCE(excluded.google_calendar_id, case_events.google_calendar_id),
                   google_etag = COALESCE(excluded.google_etag, case_events.google_etag),
                   sync_to_calendar = excluded.sync_to_calendar,
                   version = excluded.version,
                   updated_at = excluded.updated_at,
                   updated_by_device = excluded.updated_by_device,
                   deleted_at = excluded.deleted_at",
                params![
                    ev.sync_id,
                    local_case_id,
                    ev.title,
                    ev.event_type,
                    ev.event_date,
                    ev.start_time,
                    ev.end_time,
                    ev.court_hall,
                    ev.notes,
                    ev.reminder_minutes_primary,
                    ev.reminder_minutes_secondary,
                    ev.google_event_id,
                    ev.google_calendar_id,
                    ev.google_etag,
                    if ev.sync_to_calendar { 1 } else { 0 },
                    ev.version,
                    ev.created_at,
                    ev.updated_at,
                    ev.updated_by_device,
                    ev.deleted_at
                ],
            )?;
        }
    }

    if let Ok(versions_json) = serde_json::to_string(&draft_versions) {
        let _ = ledger::set_setting(conn, "sync_last_draft_versions", &versions_json);
    }
    Ok(())
}

/// Deletes all LawYours encrypted sync files stored in the user's Google Drive appDataFolder.
pub async fn wipe_remote_appdata(access_token: &str) -> Result<usize, SyncError> {
    let client = reqwest::Client::new();
    let resp = client
        .get(DRIVE_FILES_API)
        .bearer_auth(access_token)
        .query(&[("spaces", "appDataFolder"), ("fields", "files(id,name)")])
        .send()
        .await
        .map_err(|e| SyncError::Http(e.to_string()))?;
    if resp.status().as_u16() == 401 {
        return Err(SyncError::Unauthorized);
    }
    let v: serde_json::Value = resp.json().await.map_err(|e| SyncError::Http(e.to_string()))?;
    let mut deleted = 0usize;
    if let Some(files) = v["files"].as_array() {
        for f in files {
            if let Some(fid) = f["id"].as_str() {
                let del = client
                    .delete(format!("{DRIVE_FILES_API}/{fid}"))
                    .bearer_auth(access_token)
                    .send()
                    .await;
                if del.map(|r| r.status().is_success()).unwrap_or(false) {
                    deleted += 1;
                }
            }
        }
    }
    Ok(deleted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ledger::{
        create_case, list_case_arguments, list_case_drafts, list_case_events, open,
        save_case_argument, save_case_draft, save_case_event, SaveArgumentInput,
        SaveCaseEventInput, SaveDraftInput,
    };

    #[test]
    fn e2ee_roundtrip_and_wrong_passphrase_rejected() {
        let salt = [7u8; 16];
        let payload = b"Sensitive petition draft for matter";
        let env = encrypt_with_salt("strong-chambers-key", &salt, payload).unwrap();
        let plain = decrypt_envelope("strong-chambers-key", &env).unwrap();
        assert_eq!(plain, payload);
        assert!(matches!(
            decrypt_envelope("wrong-key", &env),
            Err(SyncError::WrongPassphrase)
        ));
    }

    #[test]
    fn offline_concurrent_draft_edits_preserve_conflict_copy() {
        let local_draft = SyncedDraft {
            sync_id: "draft-1".into(),
            template_id: "bail_438".into(),
            title: "Bail Petition".into(),
            content: "Desktop edit paragraph".into(),
            field_values_json: "{}".into(),
            status: "draft".into(),
            version: 2,
            conflict_of: None,
            created_at: "2026-11-26 10:00:00".into(),
            updated_at: "2026-11-26 11:00:00".into(),
            updated_by_device: "desktop-1".into(),
            deleted_at: None,
        };
        let remote_draft = SyncedDraft {
            sync_id: "draft-1".into(),
            template_id: "bail_438".into(),
            title: "Bail Petition".into(),
            content: "Mobile quick revision paragraph".into(),
            field_values_json: "{}".into(),
            status: "draft".into(),
            version: 2,
            conflict_of: None,
            created_at: "2026-11-26 10:00:00".into(),
            updated_at: "2026-11-26 11:05:00".into(),
            updated_by_device: "android-2".into(),
            deleted_at: None,
        };
        let meta = SyncedCaseMeta {
            sync_id: "case-1".into(),
            name: "State vs Verma".into(),
            notes: "".into(),
            created_at: "2026-11-26 09:00:00".into(),
            updated_at: "2026-11-26 11:05:00".into(),
            revision: 1,
            updated_by_device: "desktop-1".into(),
            deleted_at: None,
        };
        let local = SyncedCaseBundle {
            case_meta: meta.clone(),
            brief: None,
            drafts: vec![local_draft],
            arguments: vec![],
            precedents: vec![],
            events: vec![],
            ledger_summary: vec![],
        };
        let remote = SyncedCaseBundle {
            case_meta: meta,
            brief: None,
            drafts: vec![remote_draft],
            arguments: vec![],
            precedents: vec![],
            events: vec![],
            ledger_summary: vec![],
        };
        let mut last_versions = HashMap::new();
        last_versions.insert("draft-1".to_string(), 1);
        let (merged, conflicts) = merge_bundles(&local, &remote, &last_versions, "desktop-1");
        assert_eq!(conflicts, 1);
        assert_eq!(merged.drafts.len(), 2);
        assert!(merged.drafts.iter().any(|d| d.content == "Mobile quick revision paragraph"));
        assert!(merged.drafts.iter().any(|d| d.content == "Desktop edit paragraph" && d.conflict_of.as_deref() == Some("draft-1")));
    }

    #[test]
    fn snapshot_and_apply_roundtrips_generated_outputs_only() {
        let dir1 = std::env::temp_dir().join(format!("lawyours_sync_src_{}", std::process::id()));
        let dir2 = std::env::temp_dir().join(format!("lawyours_sync_dst_{}", std::process::id()));
        let conn1 = open(&dir1.join("a.sqlite")).unwrap();
        let conn2 = open(&dir2.join("b.sqlite")).unwrap();

        let c = create_case(&conn1, "Sharma vs State", "Bail matter").unwrap();
        let dr = save_case_draft(
            &conn1,
            &SaveDraftInput {
                id: None,
                sync_id: None,
                case_id: c.id,
                template_id: "bail_438".into(),
                title: "Sec 438 Bail Application".into(),
                content: "IN THE HIGH COURT...".into(),
                field_values_json: "{}".into(),
                status: Some("draft".into()),
                exported_vault_path: None,
            },
        )
        .unwrap();
        let arg = save_case_argument(
            &conn1,
            &SaveArgumentInput {
                id: None,
                sync_id: None,
                case_id: c.id,
                title: "Anticipatory Bail Submissions".into(),
                prompt: "Prepare bail argument".into(),
                content: "1. Applicant has no criminal antecedents.".into(),
                engine_label: Some("ZDR".into()),
            },
        )
        .unwrap();
        let ev = save_case_event(
            &conn1,
            &SaveCaseEventInput {
                id: None,
                sync_id: None,
                case_id: c.id,
                title: "Bail Arguments".into(),
                event_type: "argument".into(),
                event_date: "2026-12-01".into(),
                start_time: "10:30".into(),
                end_time: "11:30".into(),
                court_hall: "Courtroom 5".into(),
                notes: "Carry annexure B".into(),
                reminder_minutes_primary: 2880,
                reminder_minutes_secondary: 1440,
                sync_to_calendar: true,
            },
        )
        .unwrap();

        let snap = capture_local_snapshot(&conn1).unwrap();
        apply_merged_bundles(&conn2, &snap.cases).unwrap();

        let synced_cases = crate::ledger::list_cases(&conn2).unwrap();
        assert_eq!(synced_cases.len(), 1);
        assert_eq!(synced_cases[0].sync_id, c.sync_id);
        let synced_drafts = list_case_drafts(&conn2, synced_cases[0].id).unwrap();
        assert_eq!(synced_drafts.len(), 1);
        assert_eq!(synced_drafts[0].sync_id, dr.sync_id);
        let synced_args = list_case_arguments(&conn2, synced_cases[0].id).unwrap();
        assert_eq!(synced_args.len(), 1);
        assert_eq!(synced_args[0].sync_id, arg.sync_id);
        let synced_events = list_case_events(&conn2, Some(synced_cases[0].id)).unwrap();
        assert_eq!(synced_events.len(), 1);
        assert_eq!(synced_events[0].sync_id, ev.sync_id);

        let tree = build_case_generated_tree(&conn2, synced_cases[0].id).unwrap();
        assert!(tree.total_bytes < 4096);
        assert!(tree.items.iter().any(|i| i.folder == "Drafts"));
        assert!(tree.items.iter().any(|i| i.folder == "Arguments"));

        let _ = std::fs::remove_dir_all(&dir1);
        let _ = std::fs::remove_dir_all(&dir2);
    }
}
