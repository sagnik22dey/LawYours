mod bare_acts;
mod calendar_sync;
mod crag_pipeline;
mod drive_sync;
mod export;
mod ingest;
mod ledger;
mod llm;
mod model_manager;
mod oauth_google;
mod search;
mod sync_engine;
mod templates;
mod tier;

use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use sysinfo::{Disks, System};
use tauri::{Emitter, Manager, State, WindowEvent};

pub use tier::detect_tier;

pub struct AppDb(pub Mutex<rusqlite::Connection>);

#[derive(Debug, Serialize, Clone)]
pub struct TierStatus {
    pub active_model_id: String,
    pub config: tier::TierConfig,
    pub ram_gb: f64,
    pub is_android: bool,
    pub free_disk_bytes: u64,
    pub disk_ok: bool,
    pub model_exists: bool,
    pub embedder_exists: bool,
    pub loaded: bool,
    pub model_dir: String,
    pub db_path: String,
    pub catalog: Vec<tier::ModelCatalogEntry>,
    pub downloaded_models: Vec<String>,
    pub models_dir_bytes: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct DownloadProgressPayload {
    pub downloaded: u64,
    pub total: u64,
    pub stage: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct TemplateSummary {
    pub id: String,
    pub title: String,
    pub category: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct AutoFillResult {
    pub values: HashMap<String, String>,
    pub matched_fields: Vec<String>,
}

fn free_space_for(path: &std::path::Path) -> u64 {
    let disks = Disks::new_with_refreshed_list();
    let mut best_len = 0usize;
    let mut free = 0u64;
    for disk in disks.list() {
        let mount = disk.mount_point();
        if path.starts_with(mount) {
            let len = mount.as_os_str().len();
            if len >= best_len {
                best_len = len;
                free = disk.available_space();
            }
        }
    }
    if free == 0 {
        free = disks.list().first().map(|d| d.available_space()).unwrap_or(0);
    }
    free
}

fn system_ram_gb() -> f64 {
    let mut sys = System::new();
    sys.refresh_memory();
    (sys.total_memory() as f64) / (1024.0 * 1024.0 * 1024.0)
}

#[tauri::command]
fn get_tier(app: AppHandleAlias, state: State<'_, model_manager::ModelState>) -> Result<TierStatus, String> {
    let active = state.0.lock().map_err(|_| "lock poisoned")?;
    let ram_gb = system_ram_gb();
    let mdir = model_manager::model_dir(&app).map_err(|e| e.to_string())?;
    let free = free_space_for(&mdir);
    let needed = active.catalog.download_bytes + active.catalog.embedder_bytes;
    let db_path = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("lawyours.sqlite");
    let catalog = tier::model_catalog(cfg!(target_os = "android"));
    let downloaded_models = catalog
        .iter()
        .filter(|e| mdir.join(&e.model_name).exists())
        .map(|e| e.id.clone())
        .collect();
    Ok(TierStatus {
        active_model_id: active.catalog.id.clone(),
        config: active.catalog.to_tier_config(),
        ram_gb,
        is_android: cfg!(target_os = "android"),
        free_disk_bytes: free,
        disk_ok: tier::free_disk_ok(free, needed),
        model_exists: active.model_path.exists(),
        embedder_exists: active.embedder_path.exists(),
        loaded: active.loaded,
        model_dir: mdir.to_string_lossy().into(),
        db_path: db_path.to_string_lossy().into(),
        models_dir_bytes: dir_size(&mdir),
        catalog,
        downloaded_models,
    })
}

fn dir_size(path: &std::path::Path) -> u64 {
    let mut total = 0u64;
    if let Ok(entries) = std::fs::read_dir(path) {
        for e in entries.flatten() {
            if let Ok(meta) = e.metadata() {
                if meta.is_file() {
                    total += meta.len();
                } else {
                    total += dir_size(&e.path());
                }
            }
        }
    }
    total
}

fn active_model_id_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("active_model.txt"))
}

fn load_active_model_id(app: &tauri::AppHandle) -> Option<String> {
    let path = active_model_id_path(app).ok()?;
    std::fs::read_to_string(path).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn save_active_model_id(app: &tauri::AppHandle, model_id: &str) -> Result<(), String> {
    std::fs::write(active_model_id_path(app)?, model_id).map_err(|e| e.to_string())
}

fn format_bytes_helper(bytes: u64) -> String {
    if bytes >= 1_000_000_000 {
        format!("{:.2} GB", bytes as f64 / 1_000_000_000.0)
    } else {
        format!("{:.0} MB", bytes as f64 / 1_000_000.0)
    }
}

type AppHandleAlias = tauri::AppHandle;

#[tauri::command]
async fn download_model(
    app: tauri::AppHandle,
    state: State<'_, model_manager::ModelState>,
) -> Result<(), String> {
    let entry = {
        let active = state.0.lock().map_err(|_| "lock poisoned")?;
        active.catalog.clone()
    };
    let mdir = model_manager::model_dir(&app).map_err(|e| e.to_string())?;
    let free = free_space_for(&mdir);
    let needed = entry.download_bytes + entry.embedder_bytes;
    if !tier::free_disk_ok(free, needed) {
        return Err(model_manager::ModelError::NoSpace(needed).to_string());
    }
    let app_handle = app.clone();
    model_manager::ensure_downloaded(&app, &entry, move |downloaded, total| {
        let _ = app_handle.emit(
            "model-download-progress",
            DownloadProgressPayload {
                downloaded,
                total,
                stage: "model".into(),
            },
        );
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn select_model(
    app: tauri::AppHandle,
    state: State<'_, model_manager::ModelState>,
    model_id: String,
) -> Result<(), String> {
    {
        let active = state.0.lock().map_err(|_| "lock poisoned")?;
        if active.loaded {
            return Err(model_manager::ModelError::InUse.to_string());
        }
        if active.catalog.id == model_id {
            return Ok(());
        }
    }
    let is_android = cfg!(target_os = "android");
    let entry = tier::catalog_by_id(is_android, &model_id)
        .ok_or_else(|| format!("unknown model id: {model_id}"))?;
    let ram_gb = system_ram_gb();
    let mdir = model_manager::model_dir(&app).map_err(|e| e.to_string())?;
    let free = free_space_for(&mdir);
    let disk_ok = tier::free_disk_ok(free, entry.download_bytes + entry.embedder_bytes);
    if ram_gb < entry.min_ram_gb || !disk_ok {
        return Err(format!(
            "{} needs ~{:.0} GB RAM and {} free storage. This device: {:.1} GB RAM, {} free.",
            entry.label,
            entry.min_ram_gb,
            format_bytes_helper(entry.download_bytes + entry.embedder_bytes),
            ram_gb,
            format_bytes_helper(free),
        ));
    }
    let edir = model_manager::embedder_dir(&app).map_err(|e| e.to_string())?;
    let mut active = state.0.lock().map_err(|_| "lock poisoned")?;
    active.catalog = entry.clone();
    active.model_path = mdir.join(&entry.model_name);
    active.embedder_path = edir.join(&entry.embedder_name);
    active.loaded = false;
    drop(active);
    save_active_model_id(&app, &model_id)?;
    Ok(())
}

#[tauri::command]
async fn delete_model_cmd(
    app: tauri::AppHandle,
    state: State<'_, model_manager::ModelState>,
    model_id: String,
) -> Result<(), String> {
    let is_android = cfg!(target_os = "android");
    let entry = tier::catalog_by_id(is_android, &model_id)
        .ok_or_else(|| format!("unknown model id: {model_id}"))?;
    {
        let active = state.0.lock().map_err(|_| "lock poisoned")?;
        if entry.id == active.catalog.id && active.loaded {
            return Err(model_manager::ModelError::InUse.to_string());
        }
    }
    model_manager::delete_model(&app, &entry.model_name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_model(state: State<'_, model_manager::ModelState>) -> Result<bool, String> {
    let path = {
        let active = state.0.lock().map_err(|_| "lock poisoned")?;
        if active.model_path.exists() {
            active.model_path.clone()
        } else {
            return Err(model_manager::ModelError::Missing(active.model_path.clone()).to_string());
        }
    };
    tokio::task::spawn_blocking(move || -> Result<bool, String> {
        if !path.exists() {
            return Err(model_manager::ModelError::Missing(path).to_string());
        }
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())??;
    model_manager::set_loaded(&state, true);
    Ok(true)
}

#[tauri::command]
fn unload_model(state: State<'_, model_manager::ModelState>) -> bool {
    model_manager::set_loaded(&state, false);
    false
}

#[tauri::command]
fn list_cases(db: State<'_, AppDb>) -> Result<Vec<ledger::CaseRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::list_cases(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_case(db: State<'_, AppDb>, name: String, notes: String) -> Result<ledger::CaseRecord, String> {
    if name.trim().is_empty() {
        return Err("case name cannot be empty".into());
    }
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::create_case(&conn, &name, &notes).map_err(|e| e.to_string())
}

#[tauri::command]
fn rename_case(db: State<'_, AppDb>, case_id: i64, name: String) -> Result<(), String> {
    if name.trim().is_empty() {
        return Err("case name cannot be empty".into());
    }
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::rename_case(&conn, case_id, &name).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_case(db: State<'_, AppDb>, case_id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::delete_case(&conn, case_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn purge_case_permanently(db: State<'_, AppDb>, case_id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    let vault_paths = ledger::purge_case_permanently(&conn, case_id).map_err(|e| e.to_string())?;
    for p in vault_paths {
        remove_vault_file(&p);
    }
    Ok(())
}

#[tauri::command]
fn list_deleted_cases(db: State<'_, AppDb>) -> Result<Vec<ledger::CaseRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::list_deleted_cases(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn restore_case(db: State<'_, AppDb>, case_id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::restore_case(&conn, case_id).map_err(|e| e.to_string())
}

fn sanitize_vault_segment(raw: &str, fallback: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c: char| c == '_' || c == '.');
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.chars().take(64).collect()
    }
}

fn case_vault_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("case_vault"))
}

fn build_vault_file_path(
    app: &tauri::AppHandle,
    case_id: Option<i64>,
    case_name: &str,
    folder_category: &str,
    filename: &str,
) -> Result<PathBuf, String> {
    let root = case_vault_root(app)?;
    let case_slug = match case_id {
        Some(cid) => format!("{cid}_{}", sanitize_vault_segment(case_name, "matter")),
        None => "unassigned".to_string(),
    };
    let folder_slug = sanitize_vault_segment(folder_category, "other");
    let safe_name = sanitize_vault_segment(filename, "document");
    Ok(root.join(case_slug).join(folder_slug).join(safe_name))
}

fn write_vault_copy(dest: &std::path::Path, bytes: &[u8]) -> Result<String, String> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(dest, bytes).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

fn remove_vault_file(vault_path: &str) {
    let trimmed = vault_path.trim();
    if !trimmed.is_empty() {
        let _ = std::fs::remove_file(trimmed);
    }
}

#[derive(Debug, Serialize, Clone)]
pub struct IngestFilesResult {
    pub doc_ids: Vec<i64>,
    pub warnings: Vec<String>,
}

#[tauri::command]
fn purge_deleted_cases(app: tauri::AppHandle, db: State<'_, AppDb>) -> Result<i64, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    if let Ok(expired) = ledger::list_deleted_cases(&conn) {
        for c in expired {
            if let Ok(docs) = ledger::list_documents(&conn, Some(c.id)) {
                for d in docs {
                    remove_vault_file(&d.vault_path);
                }
            }
        }
    }
    let count = ledger::purge_expired_cases(&conn, 30).map_err(|e| e.to_string())?;
    let _ = app;
    Ok(count)
}

#[tauri::command]
fn list_documents(db: State<'_, AppDb>, case_id: Option<i64>) -> Result<Vec<ledger::DocumentRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::list_documents(&conn, case_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn ingest_files(
    app: tauri::AppHandle,
    case_id: Option<i64>,
    paths: Vec<String>,
) -> Result<IngestFilesResult, String> {
    use tauri_plugin_fs::FsExt;
    tokio::task::spawn_blocking(move || -> Result<IngestFilesResult, String> {
        let mut ids = Vec::new();
        let mut warnings = Vec::new();
        for p in paths {
            let (title, bytes) = if p.starts_with("content://") || p.starts_with("file://") {
                let url = tauri::Url::parse(&p).map_err(|e| format!("{p}: invalid URI: {e}"))?;
                let raw_name = url
                    .path_segments()
                    .and_then(|mut s| s.next_back())
                    .and_then(|seg| urlencoding::decode(seg).ok().map(|c| c.into_owned()))
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "document".to_string());
                let clean_title = raw_name
                    .rsplit(['/', ':'])
                    .next()
                    .unwrap_or(&raw_name)
                    .to_string();
                let data = app
                    .fs()
                    .read(tauri_plugin_fs::FilePath::Url(url))
                    .map_err(|e| format!("{p}: {e}"))?;
                (clean_title, data)
            } else {
                let path_ref = std::path::Path::new(&p);
                let title = path_ref
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("untitled")
                    .to_string();
                let data = std::fs::read(path_ref).map_err(|e| format!("{p}: {e}"))?;
                (title, data)
            };

            let db = app.state::<AppDb>();
            let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
            let case_name = case_id
                .and_then(|cid| ledger::get_case(&conn, cid).ok().flatten())
                .map(|c| c.name)
                .unwrap_or_else(|| "matter".to_string());

            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                ingest::ingest_bytes_with_vault(&conn, case_id, &p, "", &title, &bytes)
            }));
            let outcome = match result {
                Ok(Ok(out)) => out,
                Ok(Err(e)) => return Err(format!("{title}: {e}")),
                Err(_) => return Err(format!("{title}: unexpected parser panic while indexing")),
            };

            let vault_dest = build_vault_file_path(
                &app,
                case_id,
                &case_name,
                &outcome.folder_category,
                &title,
            )?;
            let vault_path_str = write_vault_copy(&vault_dest, &bytes)?;
            ledger::update_document_folder(&conn, outcome.doc_id, &outcome.folder_category, &vault_path_str)
                .map_err(|e| e.to_string())?;

            if !outcome.quality_note.is_empty() {
                warnings.push(format!("{title}: {}", outcome.quality_note));
            }
            if !outcome.relation_warning.is_empty() {
                warnings.push(format!("{title}: {}", outcome.relation_warning));
            }
            ids.push(outcome.doc_id);
        }
        Ok(IngestFilesResult {
            doc_ids: ids,
            warnings,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn move_vault_file_if_present(old_path: &str, dest: &std::path::Path) -> Result<String, String> {
    if old_path.trim().is_empty() || !std::path::Path::new(old_path).exists() {
        return Ok(old_path.to_string());
    }
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if std::path::Path::new(old_path) == dest {
        return Ok(old_path.to_string());
    }
    if std::fs::rename(old_path, dest).is_err() {
        std::fs::copy(old_path, dest).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(old_path);
    }
    Ok(dest.to_string_lossy().into_owned())
}

#[tauri::command]
fn move_document_folder(
    app: tauri::AppHandle,
    db: State<'_, AppDb>,
    doc_id: i64,
    folder_category: String,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    let doc = ledger::get_document(&conn, doc_id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "document not found".to_string())?;
    let case_name = doc
        .case_id
        .and_then(|cid| ledger::get_case(&conn, cid).ok().flatten())
        .map(|c| c.name)
        .unwrap_or_else(|| "matter".to_string());
    let dest = build_vault_file_path(&app, doc.case_id, &case_name, &folder_category, &doc.title)?;
    let new_vault = move_vault_file_if_present(&doc.vault_path, &dest)?;
    ledger::update_document_folder(&conn, doc_id, &folder_category, &new_vault)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn move_document_to_case(
    app: tauri::AppHandle,
    db: State<'_, AppDb>,
    doc_id: i64,
    target_case_id: i64,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    let doc = ledger::get_document(&conn, doc_id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "document not found".to_string())?;
    let target_case = ledger::get_case(&conn, target_case_id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "target case not found".to_string())?;
    let dest = build_vault_file_path(
        &app,
        Some(target_case_id),
        &target_case.name,
        &doc.folder_category,
        &doc.title,
    )?;
    let new_vault = move_vault_file_if_present(&doc.vault_path, &dest)?;
    let chunks = ledger::list_chunks(&conn, doc_id).unwrap_or_default();
    let sample_text: String = chunks.iter().take(2).map(|c| c.text.as_str()).collect::<Vec<_>>().join("\n");
    let new_warning = ingest::assess_case_relation(
        &conn,
        Some(target_case_id),
        &doc.source_path,
        &doc.title,
        &sample_text,
        &doc.party_names,
    );
    ledger::update_document_case(&conn, doc_id, target_case_id, &new_vault, &new_warning)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn dismiss_document_warning(db: State<'_, AppDb>, doc_id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::dismiss_document_relation_warning(&conn, doc_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_document_chunks(db: State<'_, AppDb>, doc_id: i64) -> Result<Vec<ledger::ChunkRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::list_chunks(&conn, doc_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_document(db: State<'_, AppDb>, doc_id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    if let Ok(Some(doc)) = ledger::get_document(&conn, doc_id) {
        remove_vault_file(&doc.vault_path);
    }
    ledger::delete_document(&conn, doc_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_case_ledger(db: State<'_, AppDb>, case_id: i64) -> Result<Vec<ledger::LedgerEntry>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::case_ledger(&conn, case_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_case_brief(db: State<'_, AppDb>, case_id: i64) -> Result<Option<ledger::CaseBriefRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::get_case_brief(&conn, case_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn generate_case_brief(
    db: State<'_, AppDb>,
    case_id: i64,
) -> Result<crag_pipeline::BriefGenerationResult, String> {
    let snapshot = {
        let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
        crag_pipeline::prepare_brief_snapshot(&conn, case_id).map_err(|e| e.to_string())?
    };
    let chunk_count = snapshot.chunks.len();
    let (brief_text, flagged, engine_label) = crag_pipeline::build_case_brief_async(snapshot).await?;
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    crag_pipeline::finalize_case_brief(&conn, case_id, &brief_text, flagged, chunk_count, engine_label)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_templates() -> Vec<TemplateSummary> {
    templates::REGISTRY
        .iter()
        .map(|(id, title)| {
            let category = templates::load_template(id)
                .map(|t| t.category)
                .unwrap_or_else(|_| "general".into());
            TemplateSummary {
                id: (*id).to_string(),
                title: (*title).to_string(),
                category,
            }
        })
        .collect()
}

#[tauri::command]
fn get_template(id: String) -> Result<templates::Template, String> {
    templates::load_template(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn auto_fill_template(
    db: State<'_, AppDb>,
    case_id: i64,
    template_id: String,
) -> Result<AutoFillResult, String> {
    let tpl = templates::load_template(&template_id).map_err(|e| e.to_string())?;
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    let entries = ledger::case_ledger(&conn, case_id).map_err(|e| e.to_string())?;

    let mut first_party: Option<String> = None;
    let mut opposite_party: Option<String> = None;
    let mut year: Option<String> = None;
    let mut sections: Vec<String> = Vec::new();
    let mut dates: Vec<String> = Vec::new();

    for e in entries {
        match e.field.as_str() {
            "first_party" if first_party.is_none() => first_party = Some(e.value),
            "opposite_party" if opposite_party.is_none() => opposite_party = Some(e.value),
            "year" if year.is_none() => year = Some(e.value),
            "section" if !sections.contains(&e.value) => sections.push(e.value),
            "key_date" if !dates.contains(&e.value) => {
                let raw_date = e.value.split(" — ").next().unwrap_or(&e.value).trim().to_string();
                if !dates.contains(&raw_date) {
                    dates.push(raw_date);
                }
            }
            _ => {}
        }
    }

    let mut values = HashMap::new();
    let mut matched = Vec::new();
    for f in &tpl.fields {
        let val = match f.key.as_str() {
            "applicant_name" | "petitioner_name" | "complainant_name" | "plaintiff_name"
            | "grantor_name" | "deponent_name" | "consent_giver_name" | "represented_party"
            | "appellant_name" | "decree_holder_name" | "first_party_name" | "client_name"
            | "party_a_name" | "claimant_name" | "caveator_name" | "aggrieved_person_name" => {
                first_party.clone()
            }
            "respondent_name" | "defendant_name" | "noticee_name" | "opposite_party_name"
            | "recipient_name" | "judgment_debtor_name" | "party_b_name"
            | "expected_applicant_name" => opposite_party.clone(),
            "sections" => {
                if sections.is_empty() {
                    None
                } else {
                    Some(sections.join(", "))
                }
            }
            "year" => year.clone(),
            "fir_date" | "notice_date" | "cause_of_action_date" | "reference_date" => {
                dates.first().cloned()
            }
            "filing_date" | "execution_date" => Some(chrono::Local::now().format("%d.%m.%Y").to_string()),
            _ => None,
        };
        if let Some(v) = val {
            values.insert(f.key.clone(), v);
            matched.push(f.key.clone());
        }
    }
    Ok(AutoFillResult {
        values,
        matched_fields: matched,
    })
}

#[tauri::command]
fn fill_template_cmd(
    template_id: String,
    values: HashMap<String, String>,
) -> Result<String, String> {
    let tpl = templates::load_template(&template_id).map_err(|e| e.to_string())?;
    templates::fill_template(&tpl, &values).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_document(
    content: String,
    format: String,
    target_path: String,
) -> Result<export::ExportResult, String> {
    let path = PathBuf::from(&target_path);
    match format.as_str() {
        "txt" => export::export_txt(&content, &path).map_err(|e| e.to_string()),
        "docx" => export::export_docx(&content, &path).map_err(|e| e.to_string()),
        "pdf" => export::export_pdf(&content, &path).map_err(|e| e.to_string()),
        other => Err(format!("unsupported export format: {other}")),
    }
}

#[tauri::command]
async fn query_crag(
    db: State<'_, AppDb>,
    model_state: State<'_, model_manager::ModelState>,
    query: String,
    case_id: Option<i64>,
    include_web_precedents: Option<bool>,
    searxng_url: Option<String>,
    tavily_key: Option<String>,
) -> Result<crag_pipeline::CragResult, String> {
    let snapshot = {
        let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
        crag_pipeline::prepare_crag_snapshot(&conn, &model_state, &query, case_id)
            .map_err(|e| e.to_string())?
    };
    crag_pipeline::execute_crag_async(
        snapshot,
        &query,
        include_web_precedents.unwrap_or(true),
        searxng_url.as_deref(),
        tavily_key.as_deref(),
    )
    .await
}

#[tauri::command]
fn search_bare_acts_cmd(
    query: String,
    act_filter: Option<String>,
) -> Vec<bare_acts::BareActEntry> {
    bare_acts::search_bare_acts(&query, act_filter.as_deref())
}

#[derive(Debug, serde::Serialize, Clone)]
struct FindPrecedentsResult {
    backend: String,
    query_used: String,
    hits: Vec<search::RankedPrecedentHit>,
}

#[tauri::command]
async fn web_search_cmd(
    query: String,
    scope: Option<String>,
    searxng_url: Option<String>,
    tavily_key: Option<String>,
) -> Result<search::SearchOutcome, String> {
    search::web_search(&query, scope.as_deref(), searxng_url.as_deref(), tavily_key.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn find_case_precedents(
    db: State<'_, AppDb>,
    case_id: Option<i64>,
    court_scope: Option<String>,
    court_hint: Option<String>,
    year_hint: Option<String>,
    custom_query: Option<String>,
    searxng_url: Option<String>,
    tavily_key: Option<String>,
) -> Result<FindPrecedentsResult, String> {
    let mut ctx = {
        let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
        crag_pipeline::collect_case_matching_terms(&conn, case_id, custom_query.as_deref())
    };
    let mut query_parts = vec![ctx.query.clone()];
    if let Some(ch) = court_hint.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        search::assert_pii_free(ch).map_err(|e| e.to_string())?;
        query_parts.push(ch.to_string());
        ctx.case_terms.push(ch.to_string());
    }
    if let Some(yh) = year_hint.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        search::assert_pii_free(yh).map_err(|e| e.to_string())?;
        query_parts.push(yh.to_string());
    }
    let final_query = query_parts.join(" ");
    let outcome = search::web_search(
        &final_query,
        court_scope.as_deref(),
        searxng_url.as_deref(),
        tavily_key.as_deref(),
    )
    .await
    .map_err(|e| e.to_string())?;
    let hits = search::rank_search_hits(
        outcome.hits,
        &ctx.case_terms,
        &ctx.statutory_terms,
        3,
    )
    .await;
    Ok(FindPrecedentsResult {
        backend: outcome.backend,
        query_used: final_query,
        hits,
    })
}

#[tauri::command]
async fn inspect_precedent_url_cmd(
    db: State<'_, AppDb>,
    url: String,
    title: String,
    snippet: String,
    case_id: Option<i64>,
) -> Result<search::PrecedentAnalysis, String> {
    let ctx = {
        let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
        crag_pipeline::collect_case_matching_terms(&conn, case_id, None)
    };
    Ok(search::inspect_precedent_url(
        &url,
        &title,
        &snippet,
        &ctx.case_terms,
        &ctx.statutory_terms,
    )
    .await)
}

#[tauri::command]
fn list_case_precedents_cmd(
    db: State<'_, AppDb>,
    case_id: i64,
) -> Result<Vec<ledger::CasePrecedentRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::list_case_precedents(&conn, case_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn pin_case_precedent(
    db: State<'_, AppDb>,
    input: ledger::SavePrecedentInput,
) -> Result<ledger::CasePrecedentRecord, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::save_case_precedent(&conn, &input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_case_precedent_cmd(
    db: State<'_, AppDb>,
    precedent_id: i64,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::delete_case_precedent(&conn, precedent_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_case_arguments_cmd(
    db: State<'_, AppDb>,
    case_id: i64,
) -> Result<Vec<ledger::CaseArgumentRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::list_case_arguments(&conn, case_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_case_argument(
    db: State<'_, AppDb>,
    input: ledger::SaveArgumentInput,
) -> Result<ledger::CaseArgumentRecord, String> {
    if input.title.trim().is_empty() || input.content.trim().is_empty() {
        return Err("argument title and content are required".into());
    }
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::save_case_argument(&conn, &input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_case_argument_cmd(
    db: State<'_, AppDb>,
    argument_id: i64,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::delete_case_argument(&conn, argument_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_chat_messages_cmd(
    db: State<'_, AppDb>,
    case_id: i64,
    surface: String,
) -> Result<Vec<ledger::CaseChatMessageRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::list_chat_messages(&conn, case_id, &surface).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_chat_message_cmd(
    db: State<'_, AppDb>,
    input: ledger::SaveChatMessageInput,
) -> Result<ledger::CaseChatMessageRecord, String> {
    if input.content.trim().is_empty() && input.error.as_deref().unwrap_or("").trim().is_empty() {
        return Err("chat message content cannot be empty".into());
    }
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::save_chat_message(&conn, &input).map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_chat_messages_cmd(
    db: State<'_, AppDb>,
    case_id: i64,
    surface: String,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::clear_chat_messages(&conn, case_id, &surface).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_draft_versions_cmd(
    db: State<'_, AppDb>,
    draft_id: i64,
) -> Result<Vec<ledger::DraftVersionRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::list_draft_versions(&conn, draft_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn restore_draft_version_cmd(
    db: State<'_, AppDb>,
    version_id: i64,
) -> Result<Option<ledger::CaseDraftRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
    ledger::restore_draft_version(&conn, version_id).map_err(|e| e.to_string())
}

/// Launches the user's system default browser for a PII-checked research URL.
#[cfg(not(target_os = "android"))]
fn open_in_system_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|e| format!("failed to launch system browser: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("failed to launch system browser: {e}"))?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("failed to launch system browser: {e}"))?;
        return Ok(());
    }
}

/// Opens a visible WebView window or system browser on desktop, or returns the guarded URL on Android.
#[tauri::command]
async fn open_legal_search_window(
    app: tauri::AppHandle,
    query: String,
    engine: String,
    mode: Option<String>,
) -> Result<Option<String>, String> {
    let target_url = search::build_research_url(&query, &engine).map_err(|e| e.to_string())?;
    #[cfg(target_os = "android")]
    {
        let _ = (app, mode);
        return Ok(Some(target_url));
    }
    #[cfg(not(target_os = "android"))]
    {
        if mode.as_deref() == Some("browser") {
            open_in_system_browser(&target_url)?;
            return Ok(None);
        }
        let parsed = tauri::Url::parse(&target_url).map_err(|e| format!("invalid research URL: {e}"))?;
        if let Some(existing) = app.get_webview_window("legal-web-research") {
            existing.navigate(parsed).map_err(|e| e.to_string())?;
            existing.set_focus().map_err(|e| e.to_string())?;
            return Ok(None);
        }
        let title = match engine.as_str() {
            "indiankanoon" => "LawYours — Indian Kanoon Research",
            "indiacode" => "LawYours — India Code (Bare Acts)",
            "supremecourt" => "LawYours — Supreme Court of India",
            "highcourts" => "LawYours — High Courts Precedents",
            "districtcourts" => "LawYours — District & Subordinate Courts",
            "ecourts" => "LawYours — eCourts Judgments Portal",
            _ => "LawYours — DuckDuckGo Legal Research",
        };
        tauri::WebviewWindowBuilder::new(
            &app,
            "legal-web-research",
            tauri::WebviewUrl::External(parsed),
        )
        .title(title)
        .inner_size(1100.0, 780.0)
        .build()
        .map_err(|e| e.to_string())?;
        Ok(None)
    }
}

#[tauri::command]
async fn upload_generated_to_drive(
    db: State<'_, AppDb>,
    access_token: Option<String>,
    local_path: String,
    name: String,
    visible_folder: Option<bool>,
    case_name: Option<String>,
) -> Result<drive_sync::DriveUpload, String> {
    let token = if let Some(tok) = access_token.filter(|s| !s.trim().is_empty()) {
        tok
    } else {
        let (bundle, cfg) = {
            let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
            oauth_google::require_token_bundle(&conn).map_err(|e| e.to_string())?
        };
        let (valid_token, updated) = oauth_google::ensure_valid_access_token(bundle, cfg)
            .await
            .map_err(|e| e.to_string())?;
        if let Some(new_bundle) = updated {
            let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
            let _ = oauth_google::persist_tokens(&conn, &new_bundle);
        }
        valid_token
    };
    drive_sync::upload_generated(
        &token,
        std::path::Path::new(&local_path),
        &name,
        visible_folder.unwrap_or(false),
        case_name.as_deref(),
    )
    .await
    .map_err(|e| e.to_string())
}

#[derive(Debug, serde::Serialize)]
pub struct ConsentStatus {
    pub drive_backup_consented: bool,
    pub consented_at: Option<String>,
    pub withdrawn_at: Option<String>,
}

/// Records explicit user consent for the optional Drive backup feature per DPDP Act 2023 §7.
#[tauri::command]
fn record_drive_consent(db: State<'_, AppDb>) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    conn.execute(
        "INSERT INTO data_consent(id, purpose, consented_at, withdrawn_at, consent_version) \
         VALUES (1, 'drive_backup', datetime('now'), NULL, '1.0') \
         ON CONFLICT(id) DO UPDATE SET consented_at=datetime('now'), withdrawn_at=NULL",
        [],
    )
    .map_err(|e| e.to_string())?;
    let _ = ledger::record_consent_purpose(&conn, "drive_backup");
    Ok(())
}

/// Withdraws Drive backup consent per DPDP Act 2023 §6.
#[tauri::command]
fn withdraw_drive_consent(db: State<'_, AppDb>) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    conn.execute(
        "UPDATE data_consent SET withdrawn_at=datetime('now') WHERE id=1",
        [],
    )
    .map_err(|e| e.to_string())?;
    let _ = ledger::withdraw_consent_purpose(&conn, "drive_backup");
    Ok(())
}

/// Returns current consent state for the Privacy & Data settings panel.
#[tauri::command]
fn get_consent_status(db: State<'_, AppDb>) -> Result<ConsentStatus, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    let result = conn.query_row(
        "SELECT consented_at, withdrawn_at FROM data_consent WHERE id=1",
        [],
        |row| Ok((row.get::<_, Option<String>>(0)?, row.get::<_, Option<String>>(1)?)),
    );
    match result {
        Ok((consented_at, withdrawn_at)) => Ok(ConsentStatus {
            drive_backup_consented: withdrawn_at.is_none(),
            consented_at,
            withdrawn_at,
        }),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(ConsentStatus {
            drive_backup_consented: false,
            consented_at: None,
            withdrawn_at: None,
        }),
        Err(e) => Err(e.to_string()),
    }
}

#[derive(Debug, serde::Serialize)]
pub struct AppConsentStatus {
    pub accepted: bool,
    pub accepted_at: Option<String>,
}

/// Returns whether the user has accepted the initial DPDP/GDPR application consent gate.
#[tauri::command]
fn get_app_consent(db: State<'_, AppDb>) -> Result<AppConsentStatus, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    let accepted_at = ledger::get_app_consent_timestamp(&conn).map_err(|e| e.to_string())?;
    Ok(AppConsentStatus {
        accepted: accepted_at.is_some(),
        accepted_at,
    })
}

/// Records explicit first-launch DPDP/GDPR consent before permitting access to the application.
#[tauri::command]
fn accept_app_consent(db: State<'_, AppDb>) -> Result<AppConsentStatus, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    let accepted_at = ledger::record_app_consent(&conn).map_err(|e| e.to_string())?;
    Ok(AppConsentStatus {
        accepted: true,
        accepted_at: Some(accepted_at),
    })
}

/// Returns active inference mode and OpenRouter ZDR settings from local SQLite.
#[tauri::command]
fn get_ai_config(db: State<'_, AppDb>) -> Result<llm::AiEngineConfig, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    Ok(llm::load_ai_config(&conn))
}

/// Persists inference mode, OpenRouter ZDR model choice, and optional API key locally.
#[tauri::command]
fn save_ai_config(
    db: State<'_, AppDb>,
    input: llm::SaveAiConfigInput,
) -> Result<llm::AiEngineConfig, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    llm::save_ai_config(&conn, input)
}

/// Starts (or resumes) a 7-day guest trial bound to this device.
#[tauri::command]
async fn start_guest_trial_cmd(db: State<'_, AppDb>) -> Result<serde_json::Value, String> {
    let device_id = {
        let conn = db.0.lock().map_err(|_| "db lock error".to_string())?;
        let id = ledger::get_or_create_device_id(&conn).map_err(|e| e.to_string())?;
        let _ = ledger::set_setting(&conn, "google_oauth_tokens", "");
        let _ = ledger::set_setting(&conn, "google_pending_pkce", "");
        id
    };
    llm::start_guest_trial(&device_id).await
}

#[tauri::command]
async fn get_guest_trial_cmd() -> Result<serde_json::Value, String> {
    llm::fetch_guest_trial().await
}

#[tauri::command]
fn get_guest_trial_token_cmd() -> Option<String> {
    llm::guest_trial_token()
}

#[tauri::command]
fn clear_guest_trial_cmd() {
    llm::clear_guest_trial_token();
}

#[tauri::command]
async fn report_trial_draft_created_cmd(db: State<'_, AppDb>) -> Result<serde_json::Value, String> {
    let token = resolve_valid_google_token(&db).await.ok();
    llm::report_trial_draft_created(token.as_deref()).await
}

#[tauri::command]
async fn report_trial_brief_built_cmd(db: State<'_, AppDb>) -> Result<serde_json::Value, String> {
    let token = resolve_valid_google_token(&db).await.ok();
    llm::report_trial_brief_built(token.as_deref()).await
}

/// Fetches active firm group, tier, and usage limits for the signed-in Google account.
#[tauri::command]
async fn get_subscription_status(db: State<'_, AppDb>) -> Result<serde_json::Value, String> {
    let token = resolve_valid_google_token(&db).await?;
    llm::fetch_subscription_status(&token).await
}

/// Submits a plan upgrade or activation request for the signed-in Google user.
#[tauri::command]
async fn request_plan_upgrade(
    db: State<'_, AppDb>,
    requested_plan_id: String,
    billing_cycle: Option<String>,
    seat_mode: Option<String>,
    requested_seats: Option<i64>,
    notes: Option<String>,
) -> Result<serde_json::Value, String> {
    let token = resolve_valid_google_token(&db).await?;
    llm::request_plan_upgrade(
        &token,
        &requested_plan_id,
        billing_cycle.as_deref(),
        seat_mode.as_deref(),
        requested_seats,
        notes.as_deref(),
    )
    .await
}

#[derive(Debug, serde::Serialize)]
pub struct DraftAssistResult {
    pub updated_draft: String,
    pub assistant_reply: String,
    pub engine_label: String,
}

#[derive(Debug, serde::Serialize)]
pub struct TranslateSpeechResult {
    pub english_text: String,
    pub original_text: String,
    pub source_language: String,
    pub translated: bool,
    pub engine_label: String,
}

#[derive(Debug, serde::Serialize, serde::Deserialize, Clone)]
pub struct GrammarIssue {
    pub line_number: usize,
    pub severity: String,
    pub category: String,
    pub original_text: String,
    pub suggestion: String,
    pub explanation: String,
}

#[derive(Debug, serde::Serialize)]
pub struct GrammarCheckResult {
    pub issues: Vec<GrammarIssue>,
    pub corrected_draft: Option<String>,
    pub engine_label: String,
    pub summary: String,
}

fn format_numbered_draft(draft: &str) -> String {
    draft
        .lines()
        .enumerate()
        .map(|(i, line)| format!("[L{}] {}", i + 1, line))
        .collect::<Vec<_>>()
        .join("\n")
}

fn try_apply_offline_line_edit(current_draft: &str, instruction: &str) -> Option<(String, String)> {
    let mut lines: Vec<String> = current_draft.lines().map(|l| l.to_string()).collect();
    if lines.is_empty() {
        return None;
    }
    let re_replace = regex::Regex::new(
        r"(?is)^(?:(?:in\s+)?section\s+[a-z0-9]+\s*,?\s*)?(?:replace|change|edit|update|fix|set)\s+line\s*(?:no\.?|number)?\s*(\d+)\s*(?:to|with|as|:|-)\s*(.+)$",
    )
    .ok()?;
    if let Some(caps) = re_replace.captures(instruction.trim()) {
        let line_no: usize = caps.get(1)?.as_str().parse().ok()?;
        let new_text = caps.get(2)?.as_str().trim();
        if line_no >= 1 && line_no <= lines.len() && !new_text.is_empty() {
            lines[line_no - 1] = new_text.to_string();
            return Some((
                lines.join("\n"),
                format!("Replaced Line {line_no} offline as requested."),
            ));
        }
    }

    let re_direct = regex::Regex::new(
        r"(?is)^(?:(?:in\s+)?section\s+[a-z0-9]+\s*,?\s*)?line\s*(?:no\.?|number)?\s*(\d+)\s*[:\-]\s*(.+)$",
    )
    .ok()?;
    if let Some(caps) = re_direct.captures(instruction.trim()) {
        let line_no: usize = caps.get(1)?.as_str().parse().ok()?;
        let new_text = caps.get(2)?.as_str().trim();
        if line_no >= 1 && line_no <= lines.len() && !new_text.is_empty() {
            lines[line_no - 1] = new_text.to_string();
            return Some((
                lines.join("\n"),
                format!("Updated Line {line_no} offline as requested."),
            ));
        }
    }

    let re_insert = regex::Regex::new(
        r"(?is)^(?:add|insert)\s+(?:a\s+line\s+)?after\s+line\s*(?:no\.?|number)?\s*(\d+)\s*(?:with|as|:|-)?\s*(.+)$",
    )
    .ok()?;
    if let Some(caps) = re_insert.captures(instruction.trim()) {
        let line_no: usize = caps.get(1)?.as_str().parse().ok()?;
        let new_text = caps.get(2)?.as_str().trim();
        if line_no >= 1 && line_no <= lines.len() && !new_text.is_empty() {
            lines.insert(line_no, new_text.to_string());
            return Some((
                lines.join("\n"),
                format!("Inserted new text after Line {line_no}."),
            ));
        }
    }

    let re_delete = regex::Regex::new(
        r"(?is)^(?:delete|remove)\s+line\s*(?:no\.?|number)?\s*(\d+)\s*$",
    )
    .ok()?;
    if let Some(caps) = re_delete.captures(instruction.trim()) {
        let line_no: usize = caps.get(1)?.as_str().parse().ok()?;
        if line_no >= 1 && line_no <= lines.len() {
            lines.remove(line_no - 1);
            return Some((
                lines.join("\n"),
                format!("Removed Line {line_no} from the draft."),
            ));
        }
    }

    None
}

fn run_local_grammar_lint(content: &str) -> Vec<GrammarIssue> {
    let mut issues = Vec::new();
    let typo_rules: &[(&str, &str, &str)] = &[
        (r"\bteh\b", "the", "Common spelling typo 'teh'"),
        (r"\brecieve\b", "receive", "Spelling: 'i' before 'e' except after 'c'"),
        (r"\brecieved\b", "received", "Spelling: 'receive' -> 'received'"),
        (r"\bseperate\b", "separate", "Spelling: 'separate'"),
        (r"\boccured\b", "occurred", "Spelling: double 'r' in 'occurred'"),
        (r"\boccurence\b", "occurrence", "Spelling: double 'c' and double 'r' in 'occurrence'"),
        (r"\bgoverment\b", "government", "Spelling: missing 'n' in 'government'"),
        (r"\barguement\b", "argument", "Spelling: 'argument' drops the 'e'"),
        (r"\bjudgement\b", "judgment", "Indian legal convention prefers 'judgment'"),
        (r"\bpetitionar\b", "petitioner", "Spelling: 'petitioner'"),
        (r"\brespondant\b", "respondent", "Spelling: 'respondent'"),
        (r"\bcomplianant\b", "complainant", "Spelling: 'complainant'"),
        (r"\bdefendent\b", "defendant", "Spelling: 'defendant'"),
        (r"\bplantiff\b", "plaintiff", "Spelling: 'plaintiff'"),
        (r"\baffidavite\b", "affidavit", "Spelling: 'affidavit'"),
        (r"\bjurisdiciton\b", "jurisdiction", "Spelling: 'jurisdiction'"),
        (r"\bimmediatly\b", "immediately", "Spelling: 'immediately'"),
        (r"\btherefor\b", "therefore", "Check spelling: 'therefore' (consequence) vs 'therefor' (for that)"),
        (r"\bhereby\s+respectfully\s+submits\b", "most respectfully submits", "Formal Indian pleading phrasing"),
        (r"\bHonourable\b", "Hon'ble", "Standard Indian court abbreviation is Hon'ble"),
    ];

    let compiled_typos: Vec<(regex::Regex, &str, &str)> = typo_rules
        .iter()
        .filter_map(|(pat, rep, desc)| {
            regex::Regex::new(&format!("(?i){pat}"))
                .ok()
                .map(|r| (r, *rep, *desc))
        })
        .collect();

    let re_double_space = regex::Regex::new(r"[ \t]{2,}").ok();
    let re_repeated_word = regex::Regex::new(r"(?i)\b(the|a|an|in|of|to|for|and|that|is|was|by|on)\s+$").ok();
    let re_placeholder = regex::Regex::new(r"\{\{[a-zA-Z0-9_]+\}\}").ok();

    for (idx, raw_line) in content.lines().enumerate() {
        let line_number = idx + 1;
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }

        for (re, rep, desc) in &compiled_typos {
            if let Some(m) = re.find(raw_line) {
                issues.push(GrammarIssue {
                    line_number,
                    severity: "warning".into(),
                    category: "Spelling".into(),
                    original_text: m.as_str().to_string(),
                    suggestion: rep.to_string(),
                    explanation: (*desc).to_string(),
                });
            }
        }

        if let Some(ref re) = re_double_space {
            if re.is_match(trimmed) {
                issues.push(GrammarIssue {
                    line_number,
                    severity: "info".into(),
                    category: "Formatting".into(),
                    original_text: trimmed.to_string(),
                    suggestion: re.replace_all(trimmed, " ").to_string(),
                    explanation: "Multiple consecutive spaces found on this line.".into(),
                });
            }
        }

        let words: Vec<&str> = trimmed.split_whitespace().collect();
        for w_pair in words.windows(2) {
            if w_pair[0].eq_ignore_ascii_case(w_pair[1]) && w_pair[0].chars().all(|c| c.is_alphabetic()) {
                issues.push(GrammarIssue {
                    line_number,
                    severity: "warning".into(),
                    category: "Grammar".into(),
                    original_text: format!("{} {}", w_pair[0], w_pair[1]),
                    suggestion: w_pair[0].to_string(),
                    explanation: format!("Repeated word '{}'.", w_pair[0]),
                });
            }
        }

        if let Some(ref re) = re_placeholder {
            if re.is_match(trimmed) {
                issues.push(GrammarIssue {
                    line_number,
                    severity: "info".into(),
                    category: "Placeholder".into(),
                    original_text: trimmed.to_string(),
                    suggestion: "Fill all {{placeholders}} before final filing".into(),
                    explanation: "Unfilled template placeholder remains on this line.".into(),
                });
            }
        }

        let _ = &re_repeated_word;
    }

    issues
}

/// Applies natural-language or line-targeted drafting edits using LawYours Managed Cloud ZDR or offline rules.
#[tauri::command]
async fn assist_draft(
    db: State<'_, AppDb>,
    current_draft: String,
    instruction: String,
    template_title: String,
    case_id: Option<i64>,
) -> Result<DraftAssistResult, String> {
    let trimmed_inst = instruction.trim();
    if trimmed_inst.is_empty() {
        return Err("Please enter an instruction for the draft assistant.".into());
    }
    let (use_cloud, ledger_notes) = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        let cfg = llm::load_ai_config(&conn);
        let notes = if let Some(cid) = case_id {
            ledger::case_ledger(&conn, cid)
                .unwrap_or_default()
                .into_iter()
                .take(10)
                .map(|e| format!("{}: {}", e.field.replace('_', " "), e.value))
                .collect::<Vec<_>>()
                .join("; ")
        } else {
            String::new()
        };
        (cfg.mode == "cloud", notes)
    };

    if use_cloud {
        let google_token = resolve_valid_google_token(&db).await.unwrap_or_default();
        let guest_active = llm::guest_trial_token().is_some();
        if !google_token.trim().is_empty() || guest_active {
            let numbered = format_numbered_draft(&current_draft);
            let system_prompt = "You are an expert Indian legal drafting assistant. The draft is \
                presented with [L1], [L2], ... line tags so you can locate exact lines or sections \
                (e.g. 'Section B line 2', 'Line 5'). Update the draft strictly according to the \
                advocate's instruction. Keep all court headers, statutory citations, formatting, and \
                remaining {{placeholders}} intact. NEVER include [L1] or line number prefixes in \
                your output. Return ONLY JSON with two keys: \"updated_draft\" (the complete \
                clean updated document text without [L#] tags) and \"summary\" (one short sentence \
                describing the edit made).";
            let user_prompt = format!(
                "TEMPLATE: {template_title}\nCASE LEDGER CONTEXT: {ledger_notes}\n\nADVOCATE INSTRUCTION: {trimmed_inst}\n\nNUMBERED CURRENT DRAFT:\n{numbered}"
            );
            let (raw, engine_label) =
                llm::call_managed_ai(&google_token, "draft_assist", system_prompt, &user_prompt).await?;
            let cleaned = raw
                .trim()
                .trim_start_matches("```json")
                .trim_start_matches("```")
                .trim_end_matches("```")
                .trim();
            if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(cleaned) {
                if let Some(updated) = parsed["updated_draft"].as_str() {
                    let summary = parsed["summary"]
                        .as_str()
                        .unwrap_or("Updated draft as requested.")
                        .to_string();
                    return Ok(DraftAssistResult {
                        updated_draft: updated.to_string(),
                        assistant_reply: summary,
                        engine_label,
                    });
                }
            }
            return Ok(DraftAssistResult {
                updated_draft: cleaned.to_string(),
                assistant_reply: "Applied requested revision to the draft.".into(),
                engine_label,
            });
        }
    }

    if let Some((updated, reply)) = try_apply_offline_line_edit(&current_draft, trimmed_inst) {
        return Ok(DraftAssistResult {
            updated_draft: updated,
            assistant_reply: reply,
            engine_label: "Offline Line Editor".into(),
        });
    }

    let lower = trimmed_inst.to_lowercase();
    let updated = if lower.starts_with("add ") || lower.starts_with("insert ") || lower.starts_with("append ") {
        let addition = trimmed_inst
            .split_once(' ')
            .map(|(_, rest)| rest.trim())
            .unwrap_or(trimmed_inst);
        if let Some(idx) = current_draft.find("PRAYER:") {
            let (before, after) = current_draft.split_at(idx);
            format!("{}\n• {}\n\n{}", before.trim_end(), addition, after)
        } else {
            format!("{}\n\n{}", current_draft.trim_end(), addition)
        }
    } else {
        format!("{}\n\n[Advocate Note Added]: {}", current_draft.trim_end(), trimmed_inst)
    };

    Ok(DraftAssistResult {
        updated_draft: updated,
        assistant_reply: "Applied offline insertion to the draft. Activate LawYours Cloud AI in Subscription & AI for full AI rewriting.".into(),
        engine_label: "Offline Draft Helper".into(),
    })
}

/// Translates regional Indian language speech transcripts into formal English legal text via Managed ZDR AI.
#[tauri::command]
async fn translate_speech_to_english(
    db: State<'_, AppDb>,
    text: String,
    source_language: String,
) -> Result<TranslateSpeechResult, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Captured speech text is empty.".into());
    }
    if source_language.eq_ignore_ascii_case("en-IN")
        || source_language.eq_ignore_ascii_case("en-US")
        || source_language.eq_ignore_ascii_case("en")
    {
        return Ok(TranslateSpeechResult {
            english_text: trimmed.to_string(),
            original_text: trimmed.to_string(),
            source_language,
            translated: false,
            engine_label: "English Direct".into(),
        });
    }

    let use_cloud = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        llm::load_ai_config(&conn).mode == "cloud"
    };
    if use_cloud {
        let google_token = resolve_valid_google_token(&db).await.unwrap_or_default();
        let guest_active = llm::guest_trial_token().is_some();
        if !google_token.trim().is_empty() || guest_active {
            let (english_text, engine_label) =
                llm::translate_to_english(&google_token, trimmed, &source_language).await?;
            return Ok(TranslateSpeechResult {
                english_text,
                original_text: trimmed.to_string(),
                source_language,
                translated: true,
                engine_label,
            });
        }
    }

    Ok(TranslateSpeechResult {
        english_text: trimmed.to_string(),
        original_text: trimmed.to_string(),
        source_language,
        translated: false,
        engine_label: "Offline Raw Transcript (Sign in & enable Managed Cloud for translation)".into(),
    })
}

/// Runs deterministic spelling/formatting checks and optional Managed ZDR AI grammar & legal style review.
#[tauri::command]
async fn check_draft_grammar(
    db: State<'_, AppDb>,
    content: String,
    template_title: String,
    use_ai: Option<bool>,
) -> Result<GrammarCheckResult, String> {
    if content.trim().is_empty() {
        return Err("Draft content is empty.".into());
    }
    let mut issues = run_local_grammar_lint(&content);
    let mut corrected_draft: Option<String> = None;
    let mut engine_label = "Instant Local Legal Linter".to_string();

    let want_ai = use_ai.unwrap_or(true);
    let use_cloud = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        llm::load_ai_config(&conn).mode == "cloud"
    };

    if want_ai && use_cloud {
        let google_token = resolve_valid_google_token(&db).await.unwrap_or_default();
        let guest_active = llm::guest_trial_token().is_some();
        if !google_token.trim().is_empty() || guest_active {
            let numbered = format_numbered_draft(&content);
            let system_prompt = "You are a senior Indian legal editor and proofreader reviewing a \
                court draft or contract. Check spelling, grammar, subject-verb agreement, punctuation, \
                and formal Indian legal phrasing. Keep all {{placeholders}}, party names, dates, \
                sections, and legal structure intact. Return ONLY JSON with keys: \
                \"issues\" (array of {line_number: number, severity: 'error'|'warning'|'info', \
                category: 'Spelling'|'Grammar'|'Legal Style', original_text: string, \
                suggestion: string, explanation: string} capped at 15 items), \
                \"corrected_draft\" (the full proofread text without [L#] prefixes), and \
                \"summary\" (one concise sentence).";
            let user_prompt = format!("DOCUMENT TYPE: {template_title}\n\nNUMBERED TEXT:\n{numbered}");
            if let Ok((raw, ai_label)) =
                llm::call_managed_ai(&google_token, "grammar_check", system_prompt, &user_prompt).await
            {
                let cleaned = raw
                    .trim()
                    .trim_start_matches("```json")
                    .trim_start_matches("```")
                    .trim_end_matches("```")
                    .trim();
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(cleaned) {
                    if let Some(ai_issues) = parsed["issues"].as_array() {
                        for item in ai_issues {
                            if let Ok(parsed_issue) = serde_json::from_value::<GrammarIssue>(item.clone()) {
                                let dup = issues.iter().any(|existing| {
                                    existing.line_number == parsed_issue.line_number
                                        && existing.original_text == parsed_issue.original_text
                                });
                                if !dup {
                                    issues.push(parsed_issue);
                                }
                            }
                        }
                    }
                    if let Some(corr) = parsed["corrected_draft"].as_str() {
                        if !corr.trim().is_empty() {
                            corrected_draft = Some(corr.to_string());
                        }
                    }
                    engine_label = format!("Local Linter + {ai_label}");
                }
            }
        }
    }

    issues.sort_by_key(|i| i.line_number);
    let summary = if issues.is_empty() {
        "No spelling or grammar issues detected.".to_string()
    } else {
        format!("Found {} spelling, grammar, or drafting suggestion(s).", issues.len())
    };

    Ok(GrammarCheckResult {
        issues,
        corrected_draft,
        engine_label,
        summary,
    })
}

#[derive(Debug, serde::Serialize)]
pub struct SyncSettingsStatus {
    pub has_passphrase: bool,
    pub last_synced_at: Option<String>,
    pub device_id: String,
    pub calendar_pii_minimized: bool,
    pub audit_retention_days: i64,
    pub audit_logs: Vec<ledger::SyncAuditEntry>,
}

async fn resolve_valid_google_token(db: &State<'_, AppDb>) -> Result<String, String> {
    let (bundle, cfg) = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        oauth_google::require_token_bundle(&conn).map_err(|e| e.to_string())?
    };
    let (token, updated) = oauth_google::ensure_valid_access_token(bundle, cfg)
        .await
        .map_err(|e| e.to_string())?;
    if let Some(new_bundle) = updated {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        let _ = oauth_google::persist_tokens(&conn, &new_bundle);
    }
    Ok(token)
}

#[tauri::command]
fn list_case_drafts(db: State<'_, AppDb>, case_id: i64) -> Result<Vec<ledger::CaseDraftRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::list_case_drafts(&conn, case_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_case_draft(
    db: State<'_, AppDb>,
    input: ledger::SaveDraftInput,
) -> Result<ledger::CaseDraftRecord, String> {
    if input.title.trim().is_empty() {
        return Err("draft title cannot be empty".into());
    }
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::save_case_draft(&conn, &input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_case_draft(db: State<'_, AppDb>, draft_id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::delete_case_draft(&conn, draft_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_draft_export_to_vault(
    app: tauri::AppHandle,
    db: State<'_, AppDb>,
    case_id: i64,
    draft_id: Option<i64>,
    title: String,
    content: String,
    format: String,
) -> Result<String, String> {
    let case_name = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        ledger::get_case(&conn, case_id)
            .map_err(|e| e.to_string())?
            .map(|c| c.name)
            .unwrap_or_else(|| "matter".to_string())
    };
    let ext = match format.as_str() {
        "docx" | "pdf" | "txt" => format.as_str(),
        _ => "docx",
    };
    let safe_base = sanitize_vault_segment(&title, "draft");
    let fname = if safe_base.to_ascii_lowercase().ends_with(&format!(".{ext}")) {
        safe_base
    } else {
        format!("{safe_base}.{ext}")
    };
    let dest = build_vault_file_path(&app, Some(case_id), &case_name, "applications_ia_bail", &fname)?;
    match ext {
        "txt" => export::export_txt(&content, &dest).map_err(|e| e.to_string())?,
        "pdf" => export::export_pdf(&content, &dest).map_err(|e| e.to_string())?,
        _ => export::export_docx(&content, &dest).map_err(|e| e.to_string())?,
    };
    let dest_str = dest.to_string_lossy().into_owned();
    let bytes = std::fs::read(&dest).map_err(|e| e.to_string())?;
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    let source_key = format!("vault-draft://case-{case_id}/{fname}");
    let _ = ingest::ingest_bytes_with_vault(
        &conn,
        Some(case_id),
        &source_key,
        &dest_str,
        &fname,
        &bytes,
    );
    if let Some(did) = draft_id {
        let _ = conn.execute(
            "UPDATE case_drafts SET exported_vault_path = ?2, status = 'finalized', updated_at = datetime('now'), version = version + 1 WHERE id = ?1",
            rusqlite::params![did, dest_str],
        );
    }
    Ok(dest_str)
}

#[tauri::command]
fn list_case_events(
    db: State<'_, AppDb>,
    case_id: Option<i64>,
) -> Result<Vec<ledger::CaseEventRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::list_case_events(&conn, case_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_case_event(
    db: State<'_, AppDb>,
    input: ledger::SaveCaseEventInput,
) -> Result<ledger::CaseEventRecord, String> {
    if input.title.trim().is_empty() || input.event_date.trim().is_empty() {
        return Err("event title and date are required".into());
    }
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::save_case_event(&conn, &input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_case_event(db: State<'_, AppDb>, event_id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::delete_case_event(&conn, event_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn suggest_case_hearing_dates(
    db: State<'_, AppDb>,
    case_id: i64,
) -> Result<Vec<calendar_sync::SuggestedHearingDate>, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    calendar_sync::suggest_dates_from_ledger(&conn, case_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_google_oauth_config(db: State<'_, AppDb>) -> Result<oauth_google::GoogleOAuthConfig, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    Ok(oauth_google::load_oauth_config(&conn))
}

#[tauri::command]
fn save_google_oauth_config(
    db: State<'_, AppDb>,
    config: oauth_google::GoogleOAuthConfig,
) -> Result<oauth_google::GoogleOAuthConfig, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    oauth_google::save_oauth_config(&conn, &config).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_google_auth_status(db: State<'_, AppDb>) -> Result<oauth_google::GoogleAuthStatus, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    Ok(oauth_google::get_auth_status(&conn))
}

#[tauri::command]
async fn sign_in_google_desktop(db: State<'_, AppDb>) -> Result<oauth_google::GoogleAuthStatus, String> {
    #[cfg(target_os = "android")]
    {
        let _ = db;
        return Err("Use mobile OAuth flow on Android.".into());
    }
    #[cfg(not(target_os = "android"))]
    {
        let cfg = {
            let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
            oauth_google::load_oauth_config(&conn)
        };
        let bundle = oauth_google::sign_in_desktop(cfg.desktop_client_id, cfg.desktop_client_secret)
            .await
            .map_err(|e| e.to_string())?;
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        oauth_google::persist_tokens(&conn, &bundle).map_err(|e| e.to_string())?;
        let _ = ledger::append_sync_audit(&conn, "oauth", &format!("Connected Google account {}", bundle.email));
        Ok(oauth_google::get_auth_status(&conn))
    }
}

#[tauri::command]
fn begin_mobile_google_auth(db: State<'_, AppDb>) -> Result<oauth_google::MobileAuthStart, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    oauth_google::begin_mobile_auth(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
async fn complete_mobile_google_auth(
    db: State<'_, AppDb>,
    callback_url: String,
) -> Result<oauth_google::GoogleAuthStatus, String> {
    let pending_json = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        ledger::get_setting(&conn, "google_pending_pkce")
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "no pending mobile OAuth session".to_string())?
    };
    let bundle = oauth_google::complete_mobile_auth(&pending_json, &callback_url)
        .await
        .map_err(|e| e.to_string())?;
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    oauth_google::persist_tokens(&conn, &bundle).map_err(|e| e.to_string())?;
    let _ = ledger::set_setting(&conn, "google_pending_pkce", "");
    let _ = ledger::append_sync_audit(&conn, "oauth", &format!("Connected mobile Google account {}", bundle.email));
    Ok(oauth_google::get_auth_status(&conn))
}

#[tauri::command]
async fn disconnect_google_account(db: State<'_, AppDb>) -> Result<(), String> {
    let tok = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        oauth_google::require_token_bundle(&conn)
            .ok()
            .map(|(b, _)| if b.refresh_token.is_empty() { b.access_token } else { b.refresh_token })
    };
    oauth_google::revoke_and_clear(tok)
        .await
        .map_err(|e| e.to_string())?;
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    let _ = ledger::set_setting(&conn, "google_oauth_tokens", "");
    let _ = ledger::set_setting(&conn, "google_pending_pkce", "");
    let _ = ledger::append_sync_audit(&conn, "oauth", "Disconnected Google account");
    Ok(())
}

#[tauri::command]
async fn sync_google_calendar(
    db: State<'_, AppDb>,
    case_id: Option<i64>,
    pii_minimized: Option<bool>,
) -> Result<calendar_sync::CalendarSyncReport, String> {
    let (events, effective_pii) = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        let consent = ledger::get_consent_purpose(&conn, "google_calendar").map_err(|e| e.to_string())?;
        if !consent.consented {
            return Err(calendar_sync::CalendarError::ConsentRequired.to_string());
        }
        let stored_pii = ledger::get_setting(&conn, "calendar_pii_minimized")
            .ok()
            .flatten()
            .map(|v| v != "false")
            .unwrap_or(true);
        let eff = pii_minimized.unwrap_or(stored_pii);
        let _ = ledger::set_setting(&conn, "calendar_pii_minimized", if eff { "true" } else { "false" });
        let events = calendar_sync::collect_events_for_calendar_sync(&conn, case_id).map_err(|e| e.to_string())?;
        (events, eff)
    };
    let token = resolve_valid_google_token(&db).await?;
    let (report, updates) = calendar_sync::sync_events_remote(&token, events, effective_pii)
        .await
        .map_err(|e| e.to_string())?;
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    for u in updates {
        let _ = ledger::update_event_calendar_link(
            &conn,
            u.event_id,
            &u.google_event_id,
            &u.google_calendar_id,
            &u.google_etag,
        );
    }
    let _ = ledger::append_sync_audit(
        &conn,
        "calendar",
        &format!(
            "Calendar sync: {} created, {} updated, {} deleted",
            report.created, report.updated, report.deleted
        ),
    );
    Ok(report)
}

#[tauri::command]
async fn pull_google_calendar(
    db: State<'_, AppDb>,
    case_id: Option<i64>,
    days_back: Option<i64>,
    days_forward: Option<i64>,
) -> Result<calendar_sync::CalendarSyncReport, String> {
    let consent = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        ledger::get_consent_purpose(&conn, "google_calendar").map_err(|e| e.to_string())?
    };
    if !consent.consented {
        return Err(calendar_sync::CalendarError::ConsentRequired.to_string());
    }
    let target_case = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        match case_id {
            Some(cid) => Some(ledger::get_case(&conn, cid).map_err(|e| e.to_string())?
                .ok_or_else(|| "case not found".to_string())?),
            None => ledger::list_cases(&conn).map_err(|e| e.to_string())?.into_iter().next(),
        }
    };
    let Some(target_case) = target_case else {
        return Err("Create a case before pulling from Google Calendar.".into());
    };

    let back = days_back.unwrap_or(30).clamp(0, 3650);
    let forward = days_forward.unwrap_or(365).clamp(1, 3650);
    let now = chrono::Local::now();
    let time_min = (now - chrono::Duration::days(back))
        .format("%Y-%m-%dT00:00:00Z")
        .to_string();
    let time_max = (now + chrono::Duration::days(forward))
        .format("%Y-%m-%dT23:59:59Z")
        .to_string();

    let token = resolve_valid_google_token(&db).await?;
    let pulled = calendar_sync::pull_events_remote(&token, &time_min, &time_max)
        .await
        .map_err(|e| e.to_string())?;
    let total = pulled.len();

    let mut report = calendar_sync::CalendarSyncReport::default();
    let inserted = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        ledger::upsert_pulled_events(&conn, target_case.id, &pulled).map_err(|e| e.to_string())?
    };
    report.pulled = total;
    report.created = inserted;
    report.updated = total.saturating_sub(inserted);

    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    let _ = ledger::append_sync_audit(
        &conn,
        "calendar",
        &format!(
            "Calendar pull: {} fetched, {} new, {} refreshed",
            report.pulled, report.created, report.updated
        ),
    );
    Ok(report)
}

#[tauri::command]
fn get_sync_settings(db: State<'_, AppDb>) -> Result<SyncSettingsStatus, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    let has_passphrase = ledger::get_setting(&conn, "sync_passphrase")
        .ok()
        .flatten()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let last_synced_at = ledger::get_setting(&conn, "last_synced_at").ok().flatten().filter(|s| !s.is_empty());
    let device_id = ledger::get_or_create_device_id(&conn).map_err(|e| e.to_string())?;
    let calendar_pii_minimized = ledger::get_setting(&conn, "calendar_pii_minimized")
        .ok()
        .flatten()
        .map(|v| v != "false")
        .unwrap_or(true);
    let audit_retention_days = ledger::get_setting(&conn, "audit_retention_days")
        .ok()
        .flatten()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(15)
        .clamp(7, 365);
    let _ = ledger::prune_sync_audit(&conn, audit_retention_days);
    let audit_logs = ledger::list_sync_audit(&conn, 15).unwrap_or_default();
    Ok(SyncSettingsStatus {
        has_passphrase,
        last_synced_at,
        device_id,
        calendar_pii_minimized,
        audit_retention_days,
        audit_logs,
    })
}

#[tauri::command]
fn set_audit_retention(db: State<'_, AppDb>, days: i64) -> Result<(), String> {
    let days = days.clamp(7, 365);
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::set_setting(&conn, "audit_retention_days", &days.to_string()).map_err(|e| e.to_string())?;
    ledger::prune_sync_audit(&conn, days).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_audit_logs_older_than(db: State<'_, AppDb>, days: i64) -> Result<usize, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::prune_sync_audit(&conn, days).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_sync_passphrase(db: State<'_, AppDb>, passphrase: String) -> Result<(), String> {
    if passphrase.trim().len() < 8 {
        return Err("Sync passphrase must be at least 8 characters for strong AES-256 encryption.".into());
    }
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::set_setting(&conn, "sync_passphrase", passphrase.trim()).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_case_generated_tree(
    db: State<'_, AppDb>,
    case_id: i64,
) -> Result<sync_engine::CaseGeneratedFolderTree, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    sync_engine::build_case_generated_tree(&conn, case_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_now(
    app: tauri::AppHandle,
    db: State<'_, AppDb>,
    passphrase_override: Option<String>,
) -> Result<sync_engine::SyncReport, String> {
    let (snapshot, passphrase) = {
        let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
        let consent = ledger::get_consent_purpose(&conn, "drive_sync").map_err(|e| e.to_string())?;
        if !consent.consented {
            return Err(sync_engine::SyncError::ConsentRequired.to_string());
        }
        let pass = passphrase_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| ledger::get_setting(&conn, "sync_passphrase").ok().flatten().filter(|s| !s.trim().is_empty()))
            .ok_or_else(|| sync_engine::SyncError::MissingPassphrase.to_string())?;
        let snap = sync_engine::capture_local_snapshot(&conn).map_err(|e| e.to_string())?;
        (snap, pass)
    };
    let token = resolve_valid_google_token(&db).await?;
    let outcome = sync_engine::run_remote_sync(&token, &passphrase, snapshot)
        .await
        .map_err(|e| e.to_string())?;
    let _ = app;
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    sync_engine::apply_merged_bundles(&conn, &outcome.merged_bundles)
        .map_err(|e| e.to_string())?;
    let _ = ledger::set_setting(&conn, "sync_passphrase", &passphrase);
    let _ = ledger::set_setting(&conn, "last_synced_at", &outcome.report.last_synced_at);
    let kb_size = (outcome.report.total_sync_bytes as f64 / 1024.0).max(0.1);
    let _ = ledger::append_sync_audit(
        &conn,
        "drive_sync",
        &format!(
            "Synced generated outputs ({kb_size:.1} KB): {} pushed, {} pulled, {} Drive files updated, {} conflict copies",
            outcome.report.pushed_cases,
            outcome.report.pulled_cases,
            outcome.report.published_drive_files,
            outcome.report.conflict_copies
        ),
    );
    Ok(outcome.report)
}

#[tauri::command]
async fn wipe_remote_sync_data(db: State<'_, AppDb>) -> Result<usize, String> {
    let token = resolve_valid_google_token(&db).await?;
    let deleted = sync_engine::wipe_remote_appdata(&token)
        .await
        .map_err(|e| e.to_string())?;
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    let _ = ledger::set_setting(&conn, "last_synced_at", "");
    let _ = ledger::set_setting(&conn, "sync_last_draft_versions", "");
    let _ = ledger::append_sync_audit(
        &conn,
        "erasure",
        &format!("Wiped {deleted} encrypted sync file(s) from Google Drive appDataFolder"),
    );
    Ok(deleted)
}

#[tauri::command]
fn list_consent_purposes(db: State<'_, AppDb>) -> Result<Vec<ledger::ConsentPurposeRecord>, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::list_consent_purposes(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn record_consent_purpose(
    db: State<'_, AppDb>,
    purpose: String,
) -> Result<ledger::ConsentPurposeRecord, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::record_consent_purpose(&conn, &purpose).map_err(|e| e.to_string())
}

#[tauri::command]
fn withdraw_consent_purpose(
    db: State<'_, AppDb>,
    purpose: String,
) -> Result<ledger::ConsentPurposeRecord, String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    ledger::withdraw_consent_purpose(&conn, &purpose).map_err(|e| e.to_string())
}

/// Permanently deletes all locally stored case data, documents, chunks, embeddings,
/// ledger entries, briefs, drafts, events, settings, and consent records per DPDP Act 2023 §13.
#[tauri::command]
fn erase_all_data(app: tauri::AppHandle, db: State<'_, AppDb>) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "db lock poisoned")?;
    conn.execute_batch(
        "DELETE FROM case_arguments;
         DELETE FROM case_precedents;
         DELETE FROM case_events;
         DELETE FROM case_drafts;
         DELETE FROM case_briefs;
         DELETE FROM embeddings;
         DELETE FROM ledger;
         DELETE FROM chunks;
         DELETE FROM documents;
         DELETE FROM cases;
         DELETE FROM consent_purposes;
         DELETE FROM sync_audit_log;
         DELETE FROM data_consent;
         DELETE FROM app_consent;
         DELETE FROM app_settings;
         VACUUM;",
    )
    .map_err(|e| e.to_string())?;
    if let Ok(vroot) = case_vault_root(&app) {
        let _ = std::fs::remove_dir_all(vroot);
    }
    Ok(())
}

/// Initializes Tauri v2 runtime, local SQLite ledger, model state, and IPC command handlers.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let ram_gb = system_ram_gb();
            let is_android = cfg!(target_os = "android");
            let model_id = {
                let stored = load_active_model_id(app.handle());
                match stored {
                    Some(id) => id,
                    None => tier::detect_tier(ram_gb, is_android),
                }
            };
            let entry = tier::catalog_by_id(is_android, &model_id)
                .or_else(|| tier::catalog_by_id(is_android, &tier::detect_tier(ram_gb, is_android)))
                .ok_or("no model in catalog")?;
            let mdir = model_manager::model_dir(app.handle())?;
            let edir = model_manager::embedder_dir(app.handle())?;
            let model_state = model_manager::ModelState(std::sync::Mutex::new(model_manager::ActiveModel {
                model_path: mdir.join(&entry.model_name),
                embedder_path: edir.join(&entry.embedder_name),
                catalog: entry,
                loaded: false,
            }));

            let db_path = app.path().app_local_data_dir()?.join("lawyours.sqlite");
            if let Ok(data_dir) = app.path().app_local_data_dir() {
                llm::init_guest_token_store(data_dir);
            }
            let conn = ledger::open(&db_path)?;
            ledger::purge_expired_cases(&conn, 30)?;
            if ledger::list_cases(&conn)?.is_empty() && ledger::list_deleted_cases(&conn)?.is_empty() {
                ledger::create_case(
                    &conn,
                    "Default Chambers Matter",
                    "Ingest FIRs, orders, or client memos in place.",
                )?;
            }

            app.manage(model_state);
            app.manage(AppDb(Mutex::new(conn)));
            Ok(())
        })
        .on_window_event(|window, event| {
            if cfg!(target_os = "android") {
                if let WindowEvent::Focused(false) = event {
                    if let Some(state) = window.try_state::<model_manager::ModelState>() {
                        model_manager::set_loaded(&state, false);
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_tier,
            download_model,
            select_model,
            delete_model_cmd,
            load_model,
            unload_model,
            list_cases,
            create_case,
            rename_case,
delete_case,
        purge_case_permanently,
        list_deleted_cases,
            restore_case,
            purge_deleted_cases,
            list_documents,
            ingest_files,
            move_document_folder,
            move_document_to_case,
            dismiss_document_warning,
            get_document_chunks,
            delete_document,
            get_case_ledger,
            get_case_brief,
            generate_case_brief,
            list_case_drafts,
            save_case_draft,
            delete_case_draft,
            save_draft_export_to_vault,
            list_case_events,
            save_case_event,
            delete_case_event,
            suggest_case_hearing_dates,
            list_templates,
            get_template,
            auto_fill_template,
            fill_template_cmd,
            export_document,
            query_crag,
            search_bare_acts_cmd,
            web_search_cmd,
            find_case_precedents,
            inspect_precedent_url_cmd,
            list_case_precedents_cmd,
            pin_case_precedent,
            delete_case_precedent_cmd,
            list_case_arguments_cmd,
            save_case_argument,
            delete_case_argument_cmd,
            list_chat_messages_cmd,
            save_chat_message_cmd,
            clear_chat_messages_cmd,
            list_draft_versions_cmd,
            restore_draft_version_cmd,
            open_legal_search_window,
            upload_generated_to_drive,
            get_google_oauth_config,
            save_google_oauth_config,
            get_google_auth_status,
            sign_in_google_desktop,
            begin_mobile_google_auth,
            complete_mobile_google_auth,
            disconnect_google_account,
            sync_google_calendar,
            pull_google_calendar,
            get_sync_settings,
            set_sync_passphrase,
            set_audit_retention,
            delete_audit_logs_older_than,
            sync_now,
            get_case_generated_tree,
            wipe_remote_sync_data,
            list_consent_purposes,
            record_consent_purpose,
            withdraw_consent_purpose,
            record_drive_consent,
            withdraw_drive_consent,
            get_consent_status,
            get_app_consent,
            accept_app_consent,
            get_ai_config,
            save_ai_config,
            get_subscription_status,
        start_guest_trial_cmd,
        get_guest_trial_cmd,
        get_guest_trial_token_cmd,
        clear_guest_trial_cmd,
        report_trial_draft_created_cmd,
        report_trial_brief_built_cmd,
            request_plan_upgrade,
            assist_draft,
            translate_speech_to_english,
            check_draft_grammar,
            erase_all_data,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LawYours");
}
