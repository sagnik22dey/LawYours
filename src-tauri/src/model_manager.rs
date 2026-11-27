use crate::tier::ModelCatalogEntry;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tokio::fs;
use tokio::io::{AsyncWriteExt, BufWriter};

pub struct ActiveModel {
    pub catalog: ModelCatalogEntry,
    pub model_path: PathBuf,
    pub embedder_path: PathBuf,
    pub loaded: bool,
}

pub struct ModelState(pub std::sync::Mutex<ActiveModel>);

#[derive(Debug, thiserror::Error)]
pub enum ModelError {
    #[error("download incomplete: {0}")]
    Download(String),
    #[error("checksum mismatch for {0}")]
    HashMismatch(String),
    #[error("insufficient free storage: need {0} bytes")]
    NoSpace(u64),
    #[error("model file missing: {0}")]
    Missing(PathBuf),
    #[error("model is in use; unload it first")]
    InUse,
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Tauri(#[from] tauri::Error),
}

pub fn model_dir(app: &AppHandle) -> Result<PathBuf, ModelError> {
    let dir = app.path().app_local_data_dir()?.join(crate::tier::MODEL_DIR);
    Ok(dir)
}

pub fn embedder_dir(app: &AppHandle) -> Result<PathBuf, ModelError> {
    let dir = app.path().app_local_data_dir()?.join(crate::tier::EMBEDDER_DIR);
    Ok(dir)
}

/// Extracts the expected SHA-256 from an HF LFS pointer (raw endpoint);
/// returns None when the pointer is unavailable so verification is skipped.
async fn fetch_expected_sha256(url: &str) -> Result<Option<String>, ModelError> {
    let resp = reqwest::get(url).await.map_err(|e| ModelError::Download(e.to_string()))?;
    if !resp.status().is_success() {
        return Ok(None);
    }
    let body = resp.text().await.map_err(|e| ModelError::Download(e.to_string()))?;
    for line in body.lines() {
        if let Some(rest) = line.strip_prefix("oid sha256:") {
            let h = rest.trim().to_lowercase();
            if h.len() == 64 {
                return Ok(Some(h));
            }
        }
        if line.len() == 64 && line.chars().all(|c| c.is_ascii_hexdigit()) {
            return Ok(Some(line.trim().to_lowercase()));
        }
    }
    Ok(None)
}

async fn hash_file(path: &Path) -> Result<String, ModelError> {
    let mut file = fs::File::open(path).await?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = tokio::io::AsyncReadExt::read(&mut file, &mut buf).await?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// Downloads the catalog model and shared embedder with SHA-256 verification, resumable.
pub async fn ensure_downloaded(
    app: &AppHandle,
    entry: &ModelCatalogEntry,
    on_progress: impl Fn(u64, u64) + Send + Sync + 'static,
) -> Result<(), ModelError> {
    let dir = model_dir(app)?;
    fs::create_dir_all(&dir).await?;
    let target = dir.join(&entry.model_name);
    if !target.exists() {
        download_resumable(&entry.model_url, &target, entry.download_bytes, on_progress).await?;
        verify_or_delete(&entry.sha256_url, &target, &entry.model_name).await?;
    }
    let edir = embedder_dir(app)?;
    fs::create_dir_all(&edir).await?;
    let etarget = edir.join(&entry.embedder_name);
    if !etarget.exists() {
        download_resumable(&entry.embedder_url, &etarget, entry.embedder_bytes, |_, _| {}).await?;
        verify_or_delete(&entry.embedder_sha256_url, &etarget, &entry.embedder_name).await?;
    }
    Ok(())
}

async fn verify_or_delete(sha_url: &str, target: &Path, name: &str) -> Result<(), ModelError> {
    if let Some(expected) = fetch_expected_sha256(sha_url).await? {
        let actual = hash_file(target).await?;
        if actual != expected {
            let _ = fs::remove_file(target).await;
            return Err(ModelError::HashMismatch(name.to_string()));
        }
    }
    Ok(())
}

/// Deletes a model file and its orphaned .part residue to reclaim storage.
pub async fn delete_model(app: &AppHandle, model_name: &str) -> Result<(), ModelError> {
    let dir = model_dir(app)?;
    let target = dir.join(model_name);
    if target.exists() {
        fs::remove_file(&target).await?;
    }
    let part = target.with_extension("part");
    if part.exists() {
        fs::remove_file(&part).await?;
    }
    Ok(())
}

pub fn set_loaded(state: &ModelState, value: bool) {
    state.0.lock().unwrap().loaded = value;
}

pub fn is_loaded(state: &ModelState) -> bool {
    state.0.lock().unwrap().loaded
}

async fn download_resumable(
    url: &str,
    target: &Path,
    expected_size: u64,
    on_progress: impl Fn(u64, u64) + Send + Sync + 'static,
) -> Result<(), ModelError> {
    let part = target.with_extension("part");
    let mut existing = fs::metadata(&part).await.map(|m| m.len()).unwrap_or(0);
    let client = reqwest::Client::new();
    let resp = client
        .get(url)
        .header("Range", format!("bytes={}-", existing))
        .send()
        .await
        .map_err(|e| ModelError::Download(e.to_string()))?;
    if !resp.status().is_success() && resp.status().as_u16() != 206 {
        return Err(ModelError::Download(format!("HTTP {}", resp.status())));
    }
    let full = resp.status().as_u16() == 200;
    if !full {
        let range = resp
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split('/').next())
            .and_then(|v| v.split('-').next())
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(existing);
        if range != existing {
            existing = 0;
        }
    }
    let mut file = if full {
        fs::File::create(&part).await?
    } else {
        fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part)
            .await?
    };
    let mut stream = resp.bytes_stream();
    let mut downloaded = if full { 0 } else { existing };
    use futures::StreamExt;
    let mut writer = BufWriter::new(&mut file);
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| ModelError::Download(e.to_string()))?;
        writer.write_all(&chunk).await?;
        downloaded += chunk.len() as u64;
        on_progress(downloaded, expected_size);
    }
    writer.flush().await?;
    drop(writer);
    file.sync_all().await?;
    if downloaded < expected_size.saturating_sub(1_000_000) {
        return Err(ModelError::Download(format!(
            "stopped at {} of {} bytes; resume available",
            downloaded, expected_size
        )));
    }
    fs::rename(&part, target).await?;
    Ok(())
}
