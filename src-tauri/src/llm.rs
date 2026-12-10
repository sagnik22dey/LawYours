use crate::ledger;
use crate::oauth_google::{self, GoogleOAuthConfig, GoogleTokenBundle};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

const DEFAULT_SAAS_URL: &str = "http://127.0.0.1:8787";

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AiEngineConfig {
    pub mode: String,
}

#[derive(Debug, Deserialize)]
pub struct SaveAiConfigInput {
    pub mode: String,
}

/// Returns the compile-time configured LawYours SaaS API base URL.
pub fn saas_base_url() -> String {
    option_env!("LAWYOURS_SAAS_URL")
        .unwrap_or(DEFAULT_SAAS_URL)
        .trim_end_matches('/')
        .to_string()
}

/// Loads the user's execution mode (Managed Cloud vs Offline Fallback) from local SQLite.
pub fn load_ai_config(conn: &Connection) -> AiEngineConfig {
    let raw_mode = ledger::get_setting(conn, "ai_mode")
        .ok()
        .flatten()
        .unwrap_or_else(|| "cloud".into());
    let mode = if raw_mode == "local" {
        "local".to_string()
    } else {
        "cloud".to_string()
    };
    AiEngineConfig { mode }
}

/// Persists execution mode (Managed Cloud vs Offline Fallback) in local SQLite.
pub fn save_ai_config(conn: &Connection, input: SaveAiConfigInput) -> Result<AiEngineConfig, String> {
    let mode = if input.mode == "local" { "local" } else { "cloud" };
    ledger::set_setting(conn, "ai_mode", mode).map_err(|e| e.to_string())?;
    Ok(load_ai_config(conn))
}

static GUEST_TOKEN_DIR: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

/// Records the app data directory used to persist the guest trial token.
pub fn init_guest_token_store(dir: std::path::PathBuf) {
    let _ = GUEST_TOKEN_DIR.set(dir);
}

/// Reads the stored guest trial token, if the user chose to continue without Google.
pub fn guest_trial_token() -> Option<String> {
    let path = guest_trial_token_path()?;
    std::fs::read_to_string(path)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn guest_trial_token_path() -> Option<std::path::PathBuf> {
    let dir = GUEST_TOKEN_DIR.get()?.clone();
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join("guest_trial.txt"))
}

/// Persists the guest trial token so managed AI calls are attributed to this device's trial.
pub fn store_guest_trial_token(token: &str) -> Result<(), String> {
    let path = guest_trial_token_path().ok_or_else(|| "app data directory unavailable".to_string())?;
    std::fs::write(path, token.trim()).map_err(|e| e.to_string())
}

/// Removes the stored guest trial token when the user signs in with Google instead.
pub fn clear_guest_trial_token() {
    if let Some(path) = guest_trial_token_path() {
        let _ = std::fs::remove_file(path);
    }
}

/// Captures the Google token bundle and OAuth config synchronously when Managed Cloud mode is active.
pub fn active_managed_auth(conn: &Connection) -> Option<(GoogleTokenBundle, GoogleOAuthConfig)> {
    let cfg = load_ai_config(conn);
    if cfg.mode != "cloud" {
        return None;
    }
    oauth_google::require_token_bundle(conn).ok()
}

/// Sends a Google-authenticated completion request through the LawYours Managed ZDR AI Proxy.
pub async fn call_managed_ai_with_auth(
    bundle: &GoogleTokenBundle,
    oauth_cfg: &GoogleOAuthConfig,
    action_type: &str,
    system_prompt: &str,
    user_prompt: &str,
) -> Result<(String, String), String> {
    let (access_token, _) = oauth_google::ensure_valid_access_token(bundle.clone(), oauth_cfg.clone())
        .await
        .map_err(|e| match e {
            oauth_google::OAuthError::TokenExpired => e.to_string(),
            other => format!("Sign in with Google in Privacy & Sync to use Managed AI: {other}"),
        })?;
    call_managed_ai(&access_token, action_type, system_prompt, user_prompt).await
}

/// Sends a completion request using a valid Google OAuth access token, or a guest trial token.
pub async fn call_managed_ai(
    google_access_token: &str,
    action_type: &str,
    system_prompt: &str,
    user_prompt: &str,
) -> Result<(String, String), String> {
    let guest_token = guest_trial_token().unwrap_or_default();
    if google_access_token.trim().is_empty() && guest_token.trim().is_empty() {
        return Err("Sign in with Google or continue as a guest to use LawYours Managed Cloud AI.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(75))
        .build()
        .map_err(|e| e.to_string())?;

    let endpoint = format!("{}/api/client/ai/complete", saas_base_url());
    let mut request = client.post(&endpoint).json(&serde_json::json!({
        "action_type": action_type,
        "system_prompt": system_prompt,
        "user_prompt": user_prompt,
        "guest_token": guest_token
    }));
    if !google_access_token.trim().is_empty() {
        request = request.bearer_auth(google_access_token.trim());
    }
    let resp = request
        .send()
        .await
        .map_err(|e| format!("LawYours Cloud service unreachable: {e}"))?;

    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("Failed reading LawYours Cloud response: {e}"))?;

    if !status.is_success() {
        if let Ok(err_json) = serde_json::from_str::<serde_json::Value>(&text) {
            if let Some(msg) = err_json["error"].as_str() {
                return Err(msg.to_string());
            }
        }
        return Err(format!("LawYours Cloud returned HTTP {}", status.as_u16()));
    }

    let json: serde_json::Value =
        serde_json::from_str(&text).map_err(|e| format!("Invalid LawYours Cloud JSON: {e}"))?;
    let content = json["content"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "LawYours Cloud returned an empty response.".to_string())?;
    let plan_name = json["plan_name"].as_str().unwrap_or("Managed");
    Ok((content.to_string(), format!("LawYours Cloud · {plan_name} ZDR")))
}

/// Translates regional Indian language legal speech text into formal English via Managed ZDR AI.
pub async fn translate_to_english(
    google_access_token: &str,
    text: &str,
    source_language_label: &str,
) -> Result<(String, String), String> {
    let system_prompt = "You are a bilingual Indian legal translator and court interpreter. \
        Translate the advocate's spoken input from the specified Indian language into clear, \
        natural, formal English suitable for Indian court pleadings or argument notes. \
        Preserve any English legal terms, section numbers, line numbers (e.g. 'line 2', 'section B'), \
        dates, and party names accurately. Return ONLY the translated English text without quotes or commentary.";
    let user_prompt = format!(
        "SOURCE LANGUAGE: {source_language_label}\nSPOKEN INPUT:\n{text}"
    );
    call_managed_ai(google_access_token, "translate", system_prompt, &user_prompt).await
}

/// Starts or resumes a guest trial keyed to this device and persists the issued token.
pub async fn start_guest_trial(device_id: &str) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let endpoint = format!("{}/api/client/trial/guest", saas_base_url());
    let resp = client
        .post(&endpoint)
        .json(&serde_json::json!({ "device_id": device_id }))
        .send()
        .await
        .map_err(|e| format!("Unable to reach LawYours service: {e}"))?;
    let status = resp.status();
    let v: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(v["error"].as_str().unwrap_or("Guest trial start failed").to_string());
    }
    if let Some(tok) = v["guest_token"].as_str() {
        store_guest_trial_token(tok)?;
    }
    Ok(v)
}

/// Reports that a draft was created so trial draft caps stay server-authoritative.
pub async fn report_trial_draft_created(google_access_token: Option<&str>) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let endpoint = format!("{}/api/client/trial/draft-created", saas_base_url());
    let mut request = client.post(&endpoint).json(&serde_json::json!({
        "guest_token": guest_trial_token().unwrap_or_default()
    }));
    if let Some(tok) = google_access_token.filter(|t| !t.trim().is_empty()) {
        request = request.bearer_auth(tok.trim());
    }
    let resp = request
        .send()
        .await
        .map_err(|e| format!("Unable to reach LawYours service: {e}"))?;
    let status = resp.status();
    let v: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(v["error"].as_str().unwrap_or("Trial draft accounting failed").to_string());
    }
    Ok(v)
}

/// Reports that a brief was successfully synthesized for trial accounting.
pub async fn report_trial_brief_built(google_access_token: Option<&str>) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let endpoint = format!("{}/api/client/trial/brief-built", saas_base_url());
    let mut request = client.post(&endpoint).json(&serde_json::json!({
        "guest_token": guest_trial_token().unwrap_or_default()
    }));
    if let Some(tok) = google_access_token.filter(|t| !t.trim().is_empty()) {
        request = request.bearer_auth(tok.trim());
    }
    let resp = request
        .send()
        .await
        .map_err(|e| format!("Unable to reach LawYours service: {e}"))?;
    let status = resp.status();
    let v: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(v["error"].as_str().unwrap_or("Trial brief accounting failed").to_string());
    }
    Ok(v)
}

/// Fetches the current guest trial usage counters, if a guest session is active.
pub async fn fetch_guest_trial() -> Result<serde_json::Value, String> {
    let token = guest_trial_token().ok_or_else(|| "No guest trial session on this device.".to_string())?;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let endpoint = format!("{}/api/client/trial?guest_token={}", saas_base_url(), token);
    let resp = client
        .get(&endpoint)
        .send()
        .await
        .map_err(|e| format!("Unable to reach LawYours service: {e}"))?;
    let status = resp.status();
    let v: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(v["error"].as_str().unwrap_or("Guest trial lookup failed").to_string());
    }
    Ok(v)
}

/// Fetches the signed-in Google user's firm group, tier, and monthly quota usage.
pub async fn fetch_subscription_status(google_access_token: &str) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let endpoint = format!("{}/api/client/subscription", saas_base_url());
    let resp = client
        .get(&endpoint)
        .bearer_auth(google_access_token.trim())
        .send()
        .await
        .map_err(|e| format!("Unable to reach LawYours service: {e}"))?;
    let status = resp.status();
    let v: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(v["error"].as_str().unwrap_or("Subscription lookup failed").to_string());
    }
    Ok(v)
}

/// Submits a plan upgrade or activation request for the signed-in Google user.
pub async fn request_plan_upgrade(
    google_access_token: &str,
    requested_plan_id: &str,
    billing_cycle: Option<&str>,
    seat_mode: Option<&str>,
    requested_seats: Option<i64>,
    notes: Option<&str>,
) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let endpoint = format!("{}/api/client/upgrade-request", saas_base_url());
    let resp = client
        .post(&endpoint)
        .bearer_auth(google_access_token.trim())
        .json(&serde_json::json!({
            "requested_plan_id": requested_plan_id,
            "billing_cycle": billing_cycle,
            "seat_mode": seat_mode,
            "requested_seats": requested_seats,
            "notes": notes.unwrap_or("")
        }))
        .send()
        .await
        .map_err(|e| format!("Unable to reach LawYours service: {e}"))?;
    let status = resp.status();
    let v: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(v["error"].as_str().unwrap_or("Plan request failed").to_string());
    }
    Ok(v)
}
