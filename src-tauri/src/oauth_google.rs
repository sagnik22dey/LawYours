use crate::ledger;
use aes_gcm::aead::{rand_core::RngCore, OsRng};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const GOOGLE_AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT: &str = "https://www.googleapis.com/oauth2/v3/userinfo";
const GOOGLE_REVOKE_ENDPOINT: &str = "https://oauth2.googleapis.com/revoke";

const DEFAULT_SCOPES: &str = "openid email profile https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/calendar.events";

/// Refresh this many seconds before the access token actually expires.
const ACCESS_TOKEN_MARGIN_SECS: u64 = 300;

#[derive(Debug, thiserror::Error)]
pub enum OAuthError {
    #[error("google oauth client id is not configured")]
    MissingClientId,
    #[error("not signed in with google")]
    NotSignedIn,
    #[error("oauth state mismatch")]
    StateMismatch,
    #[error("oauth callback timed out")]
    Timeout,
    #[error("oauth authorization failed: {0}")]
    AuthFailed(String),
    #[error("Google session expired — sign in with Google again in Privacy & Sync")]
    TokenExpired,
    #[error("http error: {0}")]
    Http(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("ledger error: {0}")]
    Ledger(#[from] ledger::LedgerError),
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GoogleOAuthConfig {
    pub desktop_client_id: String,
    pub desktop_client_secret: String,
    pub android_client_id: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GoogleTokenBundle {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at_epoch: u64,
    pub email: String,
    pub name: String,
    pub scope: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct GoogleAuthStatus {
    pub connected: bool,
    pub email: String,
    pub name: String,
    pub desktop_client_configured: bool,
    pub android_client_configured: bool,
    pub is_android: bool,
    pub scopes: Vec<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct MobileAuthStart {
    pub auth_url: String,
    pub redirect_uri: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct PendingPkce {
    state: String,
    code_verifier: String,
    redirect_uri: String,
    client_id: String,
    client_secret: String,
}

fn now_epoch() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn generate_pkce_verifier() -> String {
    let mut raw = [0u8; 48];
    OsRng.fill_bytes(&mut raw);
    URL_SAFE_NO_PAD.encode(raw)
}

fn generate_state_token() -> String {
    let mut raw = [0u8; 24];
    OsRng.fill_bytes(&mut raw);
    URL_SAFE_NO_PAD.encode(raw)
}

fn pkce_challenge(verifier: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(hasher.finalize())
}

/// Loads saved Google Cloud Console OAuth client credentials, falling back to compile-time env vars.
pub fn load_oauth_config(conn: &Connection) -> GoogleOAuthConfig {
    let desktop_client_id = ledger::get_setting(conn, "google_desktop_client_id")
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| option_env!("LAWYOURS_GOOGLE_DESKTOP_CLIENT_ID").map(|s| s.to_string()))
        .unwrap_or_default();
    let desktop_client_secret = ledger::get_setting(conn, "google_desktop_client_secret")
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| option_env!("LAWYOURS_GOOGLE_DESKTOP_CLIENT_SECRET").map(|s| s.to_string()))
        .unwrap_or_default();
    let android_client_id = ledger::get_setting(conn, "google_android_client_id")
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| option_env!("LAWYOURS_GOOGLE_ANDROID_CLIENT_ID").map(|s| s.to_string()))
        .unwrap_or_default();
    GoogleOAuthConfig {
        desktop_client_id,
        desktop_client_secret,
        android_client_id,
    }
}

/// Persists Google Cloud Console OAuth client IDs locally for desktop and mobile PKCE flows.
pub fn save_oauth_config(conn: &Connection, cfg: &GoogleOAuthConfig) -> Result<GoogleOAuthConfig, OAuthError> {
    ledger::set_setting(conn, "google_desktop_client_id", cfg.desktop_client_id.trim())?;
    ledger::set_setting(conn, "google_desktop_client_secret", cfg.desktop_client_secret.trim())?;
    ledger::set_setting(conn, "google_android_client_id", cfg.android_client_id.trim())?;
    Ok(load_oauth_config(conn))
}

fn load_token_bundle(conn: &Connection) -> Option<GoogleTokenBundle> {
    let raw = ledger::get_setting(conn, "google_oauth_tokens").ok().flatten()?;
    serde_json::from_str::<GoogleTokenBundle>(&raw).ok()
}

fn save_token_bundle(conn: &Connection, bundle: &GoogleTokenBundle) -> Result<(), OAuthError> {
    let json = serde_json::to_string(bundle).map_err(|e| OAuthError::Http(e.to_string()))?;
    ledger::set_setting(conn, "google_oauth_tokens", &json)?;
    Ok(())
}

/// Returns the current Google sign-in status and configured client state without leaking tokens.
pub fn get_auth_status(conn: &Connection) -> GoogleAuthStatus {
    let cfg = load_oauth_config(conn);
    let bundle = load_token_bundle(conn);
    let (connected, email, name, scopes) = match bundle {
        Some(b) if !b.refresh_token.is_empty() || !b.access_token.is_empty() => {
            let list = b
                .scope
                .split_whitespace()
                .map(|s| s.to_string())
                .collect();
            (true, b.email, b.name, list)
        }
        _ => (false, String::new(), String::new(), Vec::new()),
    };
    GoogleAuthStatus {
        connected,
        email,
        name,
        desktop_client_configured: !cfg.desktop_client_id.trim().is_empty(),
        android_client_configured: !cfg.android_client_id.trim().is_empty(),
        is_android: cfg!(target_os = "android"),
        scopes,
    }
}

fn build_auth_url(client_id: &str, redirect_uri: &str, state: &str, challenge: &str) -> String {
    format!(
        "{}?client_id={}&redirect_uri={}&response_type=code&scope={}&state={}&code_challenge={}&code_challenge_method=S256&access_type=offline&prompt=consent",
        GOOGLE_AUTH_ENDPOINT,
        urlencoding::encode(client_id),
        urlencoding::encode(redirect_uri),
        urlencoding::encode(DEFAULT_SCOPES),
        urlencoding::encode(state),
        urlencoding::encode(challenge)
    )
}

fn parse_query_params(query: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            let dk = urlencoding::decode(k).map(|c| c.into_owned()).unwrap_or_else(|_| k.to_string());
            let dv = urlencoding::decode(v).map(|c| c.into_owned()).unwrap_or_else(|_| v.to_string());
            map.insert(dk, dv);
        }
    }
    map
}

#[cfg(not(target_os = "android"))]
fn open_system_browser(url: &str) -> Result<(), OAuthError> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|e| OAuthError::Http(format!("failed to open browser: {e}")))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| OAuthError::Http(format!("failed to open browser: {e}")))?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| OAuthError::Http(format!("failed to open browser: {e}")))?;
        return Ok(());
    }
}

async fn exchange_code_for_tokens(
    client_id: &str,
    client_secret: &str,
    code: &str,
    code_verifier: &str,
    redirect_uri: &str,
) -> Result<GoogleTokenBundle, OAuthError> {
    let mut params = vec![
        ("code", code.to_string()),
        ("client_id", client_id.to_string()),
        ("code_verifier", code_verifier.to_string()),
        ("redirect_uri", redirect_uri.to_string()),
        ("grant_type", "authorization_code".to_string()),
    ];
    if !client_secret.trim().is_empty() {
        params.push(("client_secret", client_secret.trim().to_string()));
    }

    let client = reqwest::Client::new();
    let resp = client
        .post(GOOGLE_TOKEN_ENDPOINT)
        .form(&params)
        .send()
        .await
        .map_err(|e| OAuthError::Http(e.to_string()))?;

    let status = resp.status();
    let body: serde_json::Value = resp.json().await.map_err(|e| OAuthError::Http(e.to_string()))?;
    if !status.is_success() {
        let msg = body["error_description"]
            .as_str()
            .or_else(|| body["error"].as_str())
            .unwrap_or("token exchange failed");
        return Err(OAuthError::AuthFailed(msg.to_string()));
    }

    let access_token = body["access_token"].as_str().unwrap_or_default().to_string();
    let refresh_token = body["refresh_token"].as_str().unwrap_or_default().to_string();
    let expires_in = body["expires_in"].as_u64().unwrap_or(3600);
    let scope = body["scope"].as_str().unwrap_or(DEFAULT_SCOPES).to_string();

    let (email, name) = fetch_userinfo(&client, &access_token).await.unwrap_or_default();

    Ok(GoogleTokenBundle {
        access_token,
        refresh_token,
        expires_at_epoch: now_epoch() + expires_in,
        email,
        name,
        scope,
    })
}

async fn fetch_userinfo(client: &reqwest::Client, access_token: &str) -> Result<(String, String), OAuthError> {
    let resp = client
        .get(GOOGLE_USERINFO_ENDPOINT)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| OAuthError::Http(e.to_string()))?;
    if !resp.status().is_success() {
        return Ok((String::new(), String::new()));
    }
    let v: serde_json::Value = resp.json().await.map_err(|e| OAuthError::Http(e.to_string()))?;
    Ok((
        v["email"].as_str().unwrap_or_default().to_string(),
        v["name"].as_str().unwrap_or_default().to_string(),
    ))
}

/// Runs the desktop OAuth 2.0 PKCE authorization flow via a local loopback listener.
#[cfg(not(target_os = "android"))]
pub async fn sign_in_desktop(
    client_id: String,
    client_secret: String,
) -> Result<GoogleTokenBundle, OAuthError> {
    if client_id.trim().is_empty() {
        return Err(OAuthError::MissingClientId);
    }
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let port = listener.local_addr()?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let state = generate_state_token();
    let verifier = generate_pkce_verifier();
    let challenge = pkce_challenge(&verifier);
    let auth_url = build_auth_url(client_id.trim(), &redirect_uri, &state, &challenge);

    open_system_browser(&auth_url)?;

    let expected_state = state.clone();
    let code = tokio::task::spawn_blocking(move || -> Result<String, OAuthError> {
        listener.set_nonblocking(true)?;
        let deadline = std::time::Instant::now() + Duration::from_secs(180);
        loop {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                    let mut buf = [0u8; 4096];
                    let n = stream.read(&mut buf).unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let first_line = req.lines().next().unwrap_or("");
                    let path_part = first_line.split_whitespace().nth(1).unwrap_or("");
                    let query = path_part.split_once('?').map(|(_, q)| q).unwrap_or("");
                    let params = parse_query_params(query);

                    if let Some(err) = params.get("error") {
                        let html = format!(
                            "<html><body style='font-family:sans-serif;padding:40px'><h2>LawYours Sign-In Cancelled</h2><p>{}</p></body></html>",
                            err
                        );
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                            html.len(),
                            html
                        );
                        let _ = stream.write_all(resp.as_bytes());
                        return Err(OAuthError::AuthFailed(err.clone()));
                    }

                    if params.get("state").map(|s| s.as_str()) != Some(expected_state.as_str()) {
                        let html = "<html><body style='font-family:sans-serif;padding:40px'><h2>Invalid OAuth State</h2></body></html>";
                        let resp = format!(
                            "HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                            html.len(),
                            html
                        );
                        let _ = stream.write_all(resp.as_bytes());
                        return Err(OAuthError::StateMismatch);
                    }

                    if let Some(auth_code) = params.get("code") {
                        let html = "<html><body style='font-family:sans-serif;padding:40px;background:#f9f7f2;color:#14213d'><h2>Connected to LawYours</h2><p>Google Drive &amp; Calendar authorization succeeded. You may close this browser tab and return to LawYours.</p></body></html>";
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                            html.len(),
                            html
                        );
                        let _ = stream.write_all(resp.as_bytes());
                        return Ok(auth_code.clone());
                    }
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    if std::time::Instant::now() >= deadline {
                        return Err(OAuthError::Timeout);
                    }
                    std::thread::sleep(Duration::from_millis(120));
                }
                Err(e) => return Err(OAuthError::Io(e)),
            }
        }
    })
    .await
    .map_err(|e| OAuthError::Http(e.to_string()))??;

    exchange_code_for_tokens(
        client_id.trim(),
        client_secret.trim(),
        &code,
        &verifier,
        &redirect_uri,
    )
    .await
}

/// Builds the Google-approved Android redirect URI from an Android OAuth client ID.
fn android_redirect_uri(client_id: &str) -> String {
    let numeric = client_id
        .trim()
        .strip_suffix(".apps.googleusercontent.com")
        .unwrap_or(client_id.trim());
    format!("com.googleusercontent.apps.{numeric}:/oauth2redirect")
}

/// Prepares an Android PKCE authorization request and persists pending state locally.
pub fn begin_mobile_auth(conn: &Connection) -> Result<MobileAuthStart, OAuthError> {
    let cfg = load_oauth_config(conn);
    let client_id = if !cfg.android_client_id.trim().is_empty() {
        cfg.android_client_id.trim().to_string()
    } else if !cfg.desktop_client_id.trim().is_empty() {
        cfg.desktop_client_id.trim().to_string()
    } else {
        return Err(OAuthError::MissingClientId);
    };
    let redirect_uri = android_redirect_uri(&client_id);
    let state = generate_state_token();
    let verifier = generate_pkce_verifier();
    let challenge = pkce_challenge(&verifier);
    let auth_url = build_auth_url(&client_id, &redirect_uri, &state, &challenge);

    let pending = PendingPkce {
        state,
        code_verifier: verifier,
        redirect_uri: redirect_uri.clone(),
        client_id,
        client_secret: String::new(),
    };
    let json = serde_json::to_string(&pending).map_err(|e| OAuthError::Http(e.to_string()))?;
    ledger::set_setting(conn, "google_pending_pkce", &json)?;

    Ok(MobileAuthStart {
        auth_url,
        redirect_uri,
    })
}

/// Completes an Android PKCE redirect callback URL and returns the saved token bundle.
pub async fn complete_mobile_auth(
    pending_json: &str,
    callback_url: &str,
) -> Result<GoogleTokenBundle, OAuthError> {
    let pending: PendingPkce =
        serde_json::from_str(pending_json).map_err(|e| OAuthError::Http(e.to_string()))?;
    let query = callback_url
        .split_once('?')
        .map(|(_, q)| q)
        .unwrap_or(callback_url);
    let params = parse_query_params(query);
    if let Some(err) = params.get("error") {
        return Err(OAuthError::AuthFailed(err.clone()));
    }
    if params.get("state").map(|s| s.as_str()) != Some(pending.state.as_str()) {
        return Err(OAuthError::StateMismatch);
    }
    let code = params
        .get("code")
        .ok_or_else(|| OAuthError::AuthFailed("missing authorization code in redirect".into()))?;
    exchange_code_for_tokens(
        &pending.client_id,
        &pending.client_secret,
        code,
        &pending.code_verifier,
        &pending.redirect_uri,
    )
    .await
}

/// Saves a completed Google token bundle into local SQLite settings.
pub fn persist_tokens(conn: &Connection, bundle: &GoogleTokenBundle) -> Result<(), OAuthError> {
    save_token_bundle(conn, bundle)
}

/// Returns a valid Google OAuth access token, refreshing automatically when near expiry.
pub async fn ensure_valid_access_token(
    bundle: GoogleTokenBundle,
    cfg: GoogleOAuthConfig,
) -> Result<(String, Option<GoogleTokenBundle>), OAuthError> {
    let now = now_epoch();
    if !bundle.access_token.is_empty() && bundle.expires_at_epoch > now + ACCESS_TOKEN_MARGIN_SECS {
        return Ok((bundle.access_token, None));
    }
    refresh_access_token(bundle, cfg).await.map(|(t, b)| (t, Some(b)))
}

/// Refreshes the access token unconditionally, used after a 401 from Google.
pub async fn force_refresh_access_token(
    bundle: GoogleTokenBundle,
    cfg: GoogleOAuthConfig,
) -> Result<(String, GoogleTokenBundle), OAuthError> {
    refresh_access_token(bundle, cfg).await
}

async fn refresh_access_token(
    bundle: GoogleTokenBundle,
    cfg: GoogleOAuthConfig,
) -> Result<(String, GoogleTokenBundle), OAuthError> {
    if bundle.refresh_token.trim().is_empty() {
        return Err(OAuthError::NotSignedIn);
    }

    let client_id = if cfg!(target_os = "android") && !cfg.android_client_id.trim().is_empty() {
        cfg.android_client_id.trim().to_string()
    } else {
        cfg.desktop_client_id.trim().to_string()
    };
    if client_id.is_empty() {
        return Err(OAuthError::MissingClientId);
    }

    let mut params = vec![
        ("client_id", client_id),
        ("refresh_token", bundle.refresh_token.clone()),
        ("grant_type", "refresh_token".to_string()),
    ];
    if !cfg!(target_os = "android") && !cfg.desktop_client_secret.trim().is_empty() {
        params.push(("client_secret", cfg.desktop_client_secret.trim().to_string()));
    }

    let client = reqwest::Client::new();
    let resp = client
        .post(GOOGLE_TOKEN_ENDPOINT)
        .form(&params)
        .send()
        .await
        .map_err(|e| OAuthError::Http(e.to_string()))?;
    let status = resp.status();
    let body: serde_json::Value = resp.json().await.map_err(|e| OAuthError::Http(e.to_string()))?;
    if !status.is_success() {
        let code = body["error"].as_str().unwrap_or_default();
        if code == "invalid_grant" {
            return Err(OAuthError::TokenExpired);
        }
        let msg = body["error_description"]
            .as_str()
            .or_else(|| body["error"].as_str())
            .unwrap_or("token refresh failed");
        return Err(OAuthError::AuthFailed(msg.to_string()));
    }

    let new_access = body["access_token"].as_str().unwrap_or_default().to_string();
    let expires_in = body["expires_in"].as_u64().unwrap_or(3600);
    let mut updated = bundle;
    updated.access_token = new_access.clone();
    updated.expires_at_epoch = now_epoch() + expires_in;
    Ok((new_access, updated))
}

/// Reads the stored token bundle or returns NotSignedIn.
pub fn require_token_bundle(conn: &Connection) -> Result<(GoogleTokenBundle, GoogleOAuthConfig), OAuthError> {
    let bundle = load_token_bundle(conn).ok_or(OAuthError::NotSignedIn)?;
    let cfg = load_oauth_config(conn);
    Ok((bundle, cfg))
}

/// Removes a dead token bundle so the UI stops reporting a stale signed-in state.
pub fn clear_token_bundle(conn: &Connection) -> Result<(), OAuthError> {
    ledger::set_setting(conn, "google_oauth_tokens", "")?;
    Ok(())
}

/// Revokes Google OAuth tokens remotely and clears local credentials.
pub async fn revoke_and_clear(token_to_revoke: Option<String>) -> Result<(), OAuthError> {
    if let Some(tok) = token_to_revoke {
        if !tok.trim().is_empty() {
            let client = reqwest::Client::new();
            let _ = client
                .post(GOOGLE_REVOKE_ENDPOINT)
                .form(&[("token", tok)])
                .send()
                .await;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_and_loads_desktop_and_android_oauth_clients() {
        let dir = std::env::temp_dir().join(format!("lawyours_oauth_test_{}", std::process::id()));
        let conn = ledger::open(&dir.join("oauth.sqlite")).unwrap();

        let initial_status = get_auth_status(&conn);
        assert_eq!(
            initial_status.desktop_client_configured,
            option_env!("LAWYOURS_GOOGLE_DESKTOP_CLIENT_ID").is_some_and(|v| !v.trim().is_empty())
        );

        let saved = save_oauth_config(
            &conn,
            &GoogleOAuthConfig {
                desktop_client_id: "test-desktop-client-id".into(),
                desktop_client_secret: "test-desktop-secret".into(),
                android_client_id: "test-android-client-id".into(),
            },
        )
        .unwrap();

        assert_eq!(saved.desktop_client_id, "test-desktop-client-id");
        assert_eq!(saved.desktop_client_secret, "test-desktop-secret");
        assert_eq!(saved.android_client_id, "test-android-client-id");

        let status = get_auth_status(&conn);
        assert!(status.desktop_client_configured);
        assert!(status.android_client_configured);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
