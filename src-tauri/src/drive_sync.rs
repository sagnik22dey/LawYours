use serde::Serialize;
use std::path::Path;

#[derive(Debug, thiserror::Error)]
pub enum DriveError {
    #[error("not connected: sign in with Google first")]
    NotConnected,
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("http error: {0}")]
    Http(String),
    #[error("token refresh failed")]
    TokenExpired,
}

#[derive(Debug, Serialize)]
pub struct DriveUpload {
    pub file_id: String,
    pub name: String,
    pub web_link: String,
}

const APP_DATA_UPLOAD_ENDPOINT: &str = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink";
const DRIVE_FILES_ENDPOINT: &str = "https://www.googleapis.com/drive/v3/files";

fn mime_for_ext(ext: &str) -> &'static str {
    match ext {
        "pdf" => "application/pdf",
        "txt" => "text/plain",
        _ => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }
}

async fn ensure_folder(
    client: &reqwest::Client,
    access_token: &str,
    folder_name: &str,
    parent_id: Option<&str>,
) -> Result<String, DriveError> {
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
        .get(DRIVE_FILES_ENDPOINT)
        .bearer_auth(access_token)
        .query(&[("q", q.as_str()), ("fields", "files(id,name)")])
        .send()
        .await
        .map_err(|e| DriveError::Http(e.to_string()))?;
    if resp.status().as_u16() == 401 {
        return Err(DriveError::TokenExpired);
    }
    let body: serde_json::Value = resp.json().await.map_err(|e| DriveError::Http(e.to_string()))?;
    if let Some(id) = body["files"].as_array().and_then(|arr| arr.first()).and_then(|f| f["id"].as_str()) {
        return Ok(id.to_string());
    }
    let mut meta = serde_json::json!({
        "name": folder_name,
        "mimeType": "application/vnd.google-apps.folder"
    });
    if let Some(pid) = parent_id {
        meta["parents"] = serde_json::json!([pid]);
    }
    let create_resp = client
        .post(DRIVE_FILES_ENDPOINT)
        .bearer_auth(access_token)
        .json(&meta)
        .send()
        .await
        .map_err(|e| DriveError::Http(e.to_string()))?;
    if !create_resp.status().is_success() {
        return Err(DriveError::Http(format!("failed to create Drive folder: {}", create_resp.status())));
    }
    let created: serde_json::Value = create_resp.json().await.map_err(|e| DriveError::Http(e.to_string()))?;
    Ok(created["id"].as_str().unwrap_or_default().to_string())
}

async fn ensure_lawyours_folder(
    client: &reqwest::Client,
    access_token: &str,
    case_name: Option<&str>,
) -> Result<String, DriveError> {
    let root_id = ensure_folder(client, access_token, "LawYours", None).await?;
    let cases_id = ensure_folder(client, access_token, "Cases", Some(&root_id)).await?;
    if let Some(cname) = case_name.map(str::trim).filter(|s| !s.is_empty()) {
        let safe_case: String = cname
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || matches!(c, ' ' | '-' | '_') { c } else { '_' })
            .take(56)
            .collect();
        let case_id = ensure_folder(client, access_token, safe_case.trim(), Some(&cases_id)).await?;
        return ensure_folder(client, access_token, "Drafts", Some(&case_id)).await;
    }
    ensure_folder(client, access_token, "Drafts", Some(&root_id)).await
}

/// Uploads a user-generated export file to the user's private Google Drive appDataFolder or LawYours per-case Drafts folder.
pub async fn upload_generated(
    access_token: &str,
    local_path: &Path,
    name: &str,
    visible_drive_folder: bool,
    case_name: Option<&str>,
) -> Result<DriveUpload, DriveError> {
    if access_token.trim().is_empty() {
        return Err(DriveError::NotConnected);
    }
    let ext = local_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(ext.as_str(), "docx" | "pdf" | "txt") {
        return Err(DriveError::Http(
            "DPDP Act guard: only user-generated draft exports (.docx/.pdf/.txt) may be uploaded."
                .into(),
        ));
    }
    let client = reqwest::Client::new();
    let parent_id = if visible_drive_folder {
        ensure_lawyours_folder(&client, access_token, case_name).await?
    } else {
        "appDataFolder".to_string()
    };

    let meta = serde_json::json!({
        "name": name,
        "parents": [parent_id],
        "mimeType": mime_for_ext(&ext)
    });
    let boundary = "lawyours_31415";
    let body = std::fs::read(local_path)?;
    let meta_json = serde_json::to_string(&meta).map_err(|e| DriveError::Http(e.to_string()))?;
    let full = format!(
        "--{b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{b}\r\nContent-Type: application/octet-stream\r\n\r\n",
        b = boundary,
        meta = meta_json
    );
    let mut payload = full.into_bytes();
    payload.extend_from_slice(&body);
    payload.extend_from_slice(format!("\r\n--{b}--", b = boundary).as_bytes());

    let resp = client
        .post(APP_DATA_UPLOAD_ENDPOINT)
        .bearer_auth(access_token)
        .header("Content-Type", format!("multipart/related; boundary={boundary}"))
        .body(payload)
        .send()
        .await
        .map_err(|e| DriveError::Http(e.to_string()))?;
    if resp.status().as_u16() == 401 {
        return Err(DriveError::TokenExpired);
    }
    let v: serde_json::Value = resp.json().await.map_err(|e| DriveError::Http(e.to_string()))?;
    Ok(DriveUpload {
        file_id: v["id"].as_str().unwrap_or_default().into(),
        name: v["name"].as_str().unwrap_or_default().into(),
        web_link: v["webViewLink"].as_str().unwrap_or_default().into(),
    })
}
