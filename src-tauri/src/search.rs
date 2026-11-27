use serde::Serialize;

/// Errors returned by the PII-screened legal web search backends.
#[derive(Debug, thiserror::Error)]
pub enum SearchError {
    #[error("http error: {0}")]
    Http(String),
    #[error("invalid search configuration: {0}")]
    InvalidConfig(String),
    #[error("{0}")]
    BotChallenge(String),
    #[error("rate limited, retry later")]
    RateLimited,
}

/// Single normalized web search hit returned to the frontend.
#[derive(Debug, Serialize, Clone)]
pub struct SearchHit {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

/// Search response payload identifying which backend fulfilled the query.
#[derive(Debug, Serialize, Clone)]
pub struct SearchOutcome {
    pub backend: String,
    pub hits: Vec<SearchHit>,
}

/// Ranked judicial precedent hit enriched with court tier, year, citation, and case relevance.
#[derive(Debug, Serialize, Clone)]
pub struct RankedPrecedentHit {
    pub title: String,
    pub url: String,
    pub snippet: String,
    pub court_level: String,
    pub judgment_year: String,
    pub citation: String,
    pub ratio_excerpt: String,
    pub relevance_score: i64,
    pub matched_terms: Vec<String>,
    pub fetch_status: String,
}

/// Full-text precedent analysis returned when inspecting a specific judgment link.
#[derive(Debug, Serialize, Clone)]
pub struct PrecedentAnalysis {
    pub title: String,
    pub url: String,
    pub court_level: String,
    pub judgment_year: String,
    pub citation: String,
    pub ratio_excerpt: String,
    pub relevance_score: i64,
    pub matched_terms: Vec<String>,
    pub fetch_status: String,
}

/// Rejects queries containing PII markers before any network call.
/// Covers party names, mobile numbers, Aadhaar-pattern digits, case numbers,
/// addresses, and Indian personal identifiers — per DPDP Act 2023 §4(1).
pub fn assert_pii_free(query: &str) -> Result<(), SearchError> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err(SearchError::InvalidConfig("query cannot be empty".into()));
    }
    let lower = trimmed.to_lowercase();

    let party_flags = [
        "advocate", "petitioner vs", "respondent vs", "vs.", "s/o", "d/o", "w/o",
        "c/o", "@ ", "son of", "daughter of", "wife of", "r/o", "residing at",
        "address:", "mobile:", "ph:", "phone:",
    ];
    for f in party_flags {
        if lower.contains(f) {
            return Err(SearchError::Http(format!(
                "DPDP Act block: query contains party-identifying marker ('{f}'). \
                 Use generic statutory terms only."
            )));
        }
    }

    let digit_runs: Vec<&str> = trimmed
        .split(|c: char| !c.is_ascii_digit())
        .filter(|s| !s.is_empty())
        .collect();
    for run in &digit_runs {
        if run.len() == 10 || run.len() == 12 {
            return Err(SearchError::Http(
                "DPDP Act block: query contains a 10/12-digit number resembling a mobile \
                 or Aadhaar number."
                    .into(),
            ));
        }
    }

    let total_digits: usize = trimmed.chars().filter(|c| c.is_ascii_digit()).count();
    if total_digits > 8 {
        return Err(SearchError::Http(
            "DPDP Act block: query contains too many digits (resembles a case, FIR, \
             or ID number). Strip identifiers before searching."
                .into(),
        ));
    }

    if lower.contains('@') && lower.contains('.') {
        return Err(SearchError::Http(
            "DPDP Act block: query appears to contain an email address.".into(),
        ));
    }

    Ok(())
}

/// Applies an optional Indian legal domain filter to a PII-screened search query.
pub fn apply_search_scope(query: &str, scope: Option<&str>) -> String {
    let trimmed = query.trim();
    match scope.unwrap_or("all").trim() {
        "indiacode" => format!("{trimmed} site:indiacode.nic.in"),
        "supremecourt" => {
            format!("{trimmed} (site:sci.gov.in OR (site:indiankanoon.org \"Supreme Court\"))")
        }
        "highcourts" => {
            format!("{trimmed} (site:indiankanoon.org \"High Court\" OR site:judgments.ecourts.gov.in \"High Court\")")
        }
        "districtcourts" => {
            format!("{trimmed} (site:judgments.ecourts.gov.in OR (site:indiankanoon.org (\"District Court\" OR \"Sessions Judge\" OR \"Magistrate\" OR \"Tribunal\" OR \"NCLAT\" OR \"NCDRC\")))")
        }
        "ecourts" => format!("{trimmed} site:judgments.ecourts.gov.in"),
        "indiankanoon" => format!("{trimmed} site:indiankanoon.org"),
        _ => trimmed.to_string(),
    }
}

/// Builds a PII-checked URL for opening a visible browser or WebView research session.
pub fn build_research_url(query: &str, engine: &str) -> Result<String, SearchError> {
    assert_pii_free(query)?;
    let encoded = urlencoding::encode(query.trim());
    match engine {
        "duckduckgo" => Ok(format!("https://duckduckgo.com/?q={encoded}")),
        "indiankanoon" => Ok(format!("https://indiankanoon.org/search/?formInput={encoded}")),
        "indiacode" => Ok(format!("https://www.indiacode.nic.in/simple-search?query={encoded}")),
        "supremecourt" => Ok(format!("https://www.sci.gov.in/?s={encoded}")),
        "highcourts" => Ok(format!(
            "https://indiankanoon.org/search/?formInput={encoded}%20High%20Court"
        )),
        "districtcourts" => Ok(format!(
            "https://indiankanoon.org/search/?formInput={encoded}%20District%20Court"
        )),
        "ecourts" => Ok(format!(
            "https://judgments.ecourts.gov.in/pdfsearch/?search={encoded}"
        )),
        _ => Err(SearchError::InvalidConfig(format!(
            "unsupported research engine '{engine}'"
        ))),
    }
}

/// Executes a PII-free legal search across SearXNG (if configured) or DuckDuckGo, with optional Tavily fallback.
pub async fn web_search(
    query: &str,
    scope: Option<&str>,
    searxng_url: Option<&str>,
    tavily_key: Option<&str>,
) -> Result<SearchOutcome, SearchError> {
    assert_pii_free(query)?;
    let scoped_query = apply_search_scope(query, scope);
    let clean_searxng = searxng_url.map(str::trim).filter(|s| !s.is_empty());
    let clean_tavily = tavily_key.map(str::trim).filter(|s| !s.is_empty());

    let primary_res = match clean_searxng {
        Some(url) => searxng_search(&scoped_query, url).await,
        None => ddg_search(&scoped_query).await,
    };

    match primary_res {
        Ok(res) => Ok(res),
        Err(primary_err) => {
            if let Some(key) = clean_tavily {
                if let Ok(res) = tavily_search(&scoped_query, key).await {
                    return Ok(res);
                }
            }
            Err(primary_err)
        }
    }
}

/// Queries a user-configured SearXNG instance using its keyless JSON endpoint.
async fn searxng_search(query: &str, base_url: &str) -> Result<SearchOutcome, SearchError> {
    let normalized = base_url.trim().trim_end_matches('/');
    if !normalized.starts_with("http://") && !normalized.starts_with("https://") {
        return Err(SearchError::InvalidConfig(
            "SearXNG URL must start with http:// or https://".into(),
        ));
    }
    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) LawYours/0.1")
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| SearchError::Http(e.to_string()))?;
    let endpoint = format!(
        "{normalized}/search?q={}&format=json",
        urlencoding::encode(query.trim())
    );
    let resp = client
        .get(&endpoint)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|e| SearchError::Http(format!("SearXNG request failed: {e}")))?;
    let status = resp.status();
    if status.as_u16() == 429 {
        return Err(SearchError::RateLimited);
    }
    if !status.is_success() {
        return Err(SearchError::Http(format!(
            "SearXNG returned HTTP {}",
            status.as_u16()
        )));
    }
    let v: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| SearchError::Http(format!("invalid SearXNG JSON response: {e}")))?;
    let hits = v["results"]
        .as_array()
        .map(|a| {
            a.iter()
                .take(8)
                .map(|r| {
                    let raw_snippet = r["content"]
                        .as_str()
                        .or_else(|| r["snippet"].as_str())
                        .unwrap_or("");
                    SearchHit {
                        title: r["title"].as_str().unwrap_or("").trim().into(),
                        url: r["url"].as_str().unwrap_or("").trim().into(),
                        snippet: raw_snippet.trim().chars().take(300).collect(),
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(SearchOutcome {
        backend: "searxng".into(),
        hits,
    })
}

/// Queries the optional Tavily fallback API when a key is provided.
async fn tavily_search(query: &str, key: &str) -> Result<SearchOutcome, SearchError> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| SearchError::Http(e.to_string()))?;
    let body = serde_json::json!({ "query": query.trim(), "max_results": 8, "search_depth": "basic" });
    let resp = client
        .post("https://api.tavily.com/search")
        .bearer_auth(key)
        .json(&body)
        .send()
        .await
        .map_err(|e| SearchError::Http(e.to_string()))?;
    let status = resp.status();
    if status.as_u16() == 429 {
        return Err(SearchError::RateLimited);
    }
    if !status.is_success() {
        return Err(SearchError::Http(format!(
            "Tavily returned HTTP {}",
            status.as_u16()
        )));
    }
    let v: serde_json::Value = resp.json().await.map_err(|e| SearchError::Http(e.to_string()))?;
    let hits = v["results"]
        .as_array()
        .map(|a| {
            a.iter()
                .map(|r| SearchHit {
                    title: r["title"].as_str().unwrap_or("").into(),
                    url: r["url"].as_str().unwrap_or("").into(),
                    snippet: r["content"].as_str().unwrap_or("").chars().take(300).collect(),
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(SearchOutcome {
        backend: "tavily".into(),
        hits,
    })
}

/// Queries DuckDuckGo HTML endpoint and surfaces anti-bot challenges without attempting to bypass them.
async fn ddg_search(query: &str) -> Result<SearchOutcome, SearchError> {
    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) LawYours/0.1")
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| SearchError::Http(e.to_string()))?;
    let resp = client
        .get(format!(
            "https://html.duckduckgo.com/html/?q={}",
            urlencoding::encode(query.trim())
        ))
        .send()
        .await
        .map_err(|e| SearchError::Http(e.to_string()))?;
    let status = resp.status();
    if status.as_u16() == 429 {
        return Err(SearchError::RateLimited);
    }
    let html = resp.text().await.map_err(|e| SearchError::Http(e.to_string()))?;
    if status.as_u16() == 202
        || html.contains("anomaly-modal")
        || html.contains("Unfortunately, bots use DuckDuckGo too")
    {
        return Err(SearchError::BotChallenge(
            "DuckDuckGo blocked automated search with a bot verification challenge (HTTP 202). Use the visible WebView / browser buttons below, or configure a SearXNG URL.".into(),
        ));
    }
    if !status.is_success() {
        return Err(SearchError::Http(format!(
            "DuckDuckGo returned HTTP {}",
            status.as_u16()
        )));
    }
    let mut hits = Vec::new();
    for cap in RESULT_RE.captures_iter(&html).take(8) {
        let raw_url = decode_entities(cap.get(1).map(|m| m.as_str()).unwrap_or(""));
        let resolved_url = extract_ddg_target(&raw_url);
        let title = strip_tags(&decode_entities(cap.get(2).map(|m| m.as_str()).unwrap_or("")));
        let snippet = strip_tags(&decode_entities(cap.get(3).map(|m| m.as_str()).unwrap_or("")))
            .chars()
            .take(300)
            .collect();
        if !title.is_empty() && !resolved_url.is_empty() {
            hits.push(SearchHit {
                title,
                url: resolved_url,
                snippet,
            });
        }
    }
    if hits.is_empty() {
        return Err(SearchError::Http(
            "DuckDuckGo returned no parseable inline results. Use the visible WebView / browser buttons below, or configure a SearXNG URL.".into(),
        ));
    }
    Ok(SearchOutcome {
        backend: "duckduckgo".into(),
        hits,
    })
}

/// Extracts the destination URL from a DuckDuckGo `/l/?uddg=...` redirect link when present.
fn extract_ddg_target(raw_url: &str) -> String {
    if let Some(pos) = raw_url.find("uddg=") {
        let rest = &raw_url[pos + 5..];
        let encoded = rest.split('&').next().unwrap_or(rest);
        if let Ok(decoded) = urlencoding::decode(encoded) {
            return decoded.into_owned();
        }
    }
    if raw_url.starts_with("//") {
        format!("https:{raw_url}")
    } else {
        raw_url.to_string()
    }
}

/// Strips inline HTML tags and collapses extra whitespace from scraped snippets.
fn strip_tags(s: &str) -> String {
    let cleaned = TAG_RE.replace_all(s, " ");
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

static RESULT_RE: once_cell::sync::Lazy<regex::Regex> = once_cell::sync::Lazy::new(|| {
    regex::Regex::new(
        r#"(?s)<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>(.*?)</a>.*?class="[^"]*result__snippet[^"]*"[^>]*>(.*?)</(?:a|div|span)>"#,
    )
    .unwrap()
});

static TAG_RE: once_cell::sync::Lazy<regex::Regex> = once_cell::sync::Lazy::new(|| {
    regex::Regex::new(r#"<[^>]+>"#).unwrap()
});

fn decode_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#x27;", "'")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
}

static SCRIPT_STYLE_RE: once_cell::sync::Lazy<regex::Regex> = once_cell::sync::Lazy::new(|| {
    regex::Regex::new(r#"(?is)<(script|style|noscript|nav|header|footer)[^>]*>.*?</\1>"#).unwrap()
});

static BLOCK_BREAK_RE: once_cell::sync::Lazy<regex::Regex> = once_cell::sync::Lazy::new(|| {
    regex::Regex::new(r#"(?i)</?(p|div|br|li|blockquote|h[1-6]|tr)[^>]*>"#).unwrap()
});

static YEAR_RE: once_cell::sync::Lazy<regex::Regex> = once_cell::sync::Lazy::new(|| {
    regex::Regex::new(r#"\b(19[5-9]\d|20[0-2]\d)\b"#).unwrap()
});

static CITATION_RE: once_cell::sync::Lazy<regex::Regex> = once_cell::sync::Lazy::new(|| {
    regex::Regex::new(
        r#"(?i)(AIR\s+\d{4}\s+[A-Z]+\s+\d+|\(\d{4}\)\s+\d+\s+SCC\s+\d+|\d{4}\s+INSC\s+\d+|\d{4}\s+SCC\s+OnLine\s+[A-Za-z]+\s+\d+|\(\d{4}\)\s+\d+\s+SCR\s+\d+)"#,
    )
    .unwrap()
});

const HIGH_COURTS: &[(&str, &str)] = &[
    ("delhi high court", "Delhi High Court"),
    ("high court of delhi", "Delhi High Court"),
    ("bombay high court", "Bombay High Court"),
    ("high court of bombay", "Bombay High Court"),
    ("calcutta high court", "Calcutta High Court"),
    ("high court at calcutta", "Calcutta High Court"),
    ("madras high court", "Madras High Court"),
    ("high court of madras", "Madras High Court"),
    ("karnataka high court", "Karnataka High Court"),
    ("allahabad high court", "Allahabad High Court"),
    ("punjab and haryana high court", "Punjab & Haryana High Court"),
    ("gujarat high court", "Gujarat High Court"),
    ("rajasthan high court", "Rajasthan High Court"),
    ("kerala high court", "Kerala High Court"),
    ("madhya pradesh high court", "Madhya Pradesh High Court"),
    ("telangana high court", "Telangana High Court"),
    ("andhra pradesh high court", "Andhra Pradesh High Court"),
    ("patna high court", "Patna High Court"),
    ("orissa high court", "Orissa High Court"),
    ("jharkhand high court", "Jharkhand High Court"),
    ("gauhati high court", "Gauhati High Court"),
    ("chhattisgarh high court", "Chhattisgarh High Court"),
    ("uttarakhand high court", "Uttarakhand High Court"),
    ("himachal pradesh high court", "Himachal Pradesh High Court"),
];

/// Infers the Indian court hierarchy tier from judgment title, URL, and excerpt text.
pub fn infer_court_level(title: &str, url: &str, text: &str) -> String {
    let combined = format!("{title} {text}").to_lowercase();
    let lower_url = url.to_lowercase();
    if lower_url.contains("sci.gov.in")
        || combined.contains("supreme court of india")
        || combined.contains("hon'ble supreme court")
        || combined.contains("air ") && combined.contains(" sc ")
        || combined.contains(" insc ")
    {
        return "Supreme Court of India".into();
    }
    for (needle, label) in HIGH_COURTS {
        if combined.contains(needle) {
            return (*label).into();
        }
    }
    if combined.contains("high court") {
        return "High Court".into();
    }
    if combined.contains("nclat")
        || combined.contains("nclt")
        || combined.contains("ncdrc")
        || combined.contains("itat")
        || combined.contains("tribunal")
    {
        return "Tribunal / Commission".into();
    }
    if combined.contains("district court")
        || combined.contains("sessions judge")
        || combined.contains("magistrate")
        || combined.contains("civil judge")
        || combined.contains("family court")
        || lower_url.contains("judgments.ecourts.gov.in")
    {
        return "District / Trial Court".into();
    }
    if combined.contains("supreme court") {
        return "Supreme Court of India".into();
    }
    "Indian Case Law".into()
}

/// Extracts the most plausible judgment year (1950–2029) from title, URL, or text header.
pub fn extract_judgment_year(title: &str, url: &str, text: &str) -> String {
    for source in [title, url, &text.chars().take(1200).collect::<String>()] {
        if let Some(m) = YEAR_RE.find(source) {
            return m.as_str().to_string();
        }
    }
    String::new()
}

/// Extracts standard reporter citations (AIR, SCC, INSC, SCR, SCC OnLine) when present.
pub fn extract_citation(title: &str, text: &str) -> String {
    for source in [title, &text.chars().take(2500).collect::<String>()] {
        if let Some(m) = CITATION_RE.find(source) {
            return m.as_str().trim().to_string();
        }
    }
    String::new()
}

/// Computes a transparent 0-100 relevance score and matched terms against anonymized case terms and statutes.
pub fn score_precedent_relevance(
    title: &str,
    text: &str,
    case_terms: &[String],
    statutory_terms: &[String],
) -> (i64, Vec<String>) {
    let haystack = format!("{title}\n{text}").to_lowercase();
    let title_lower = title.to_lowercase();
    let mut score: i64 = 12;
    let mut matched: Vec<String> = Vec::new();

    for st in statutory_terms {
        let clean = st.trim();
        if clean.len() < 2 {
            continue;
        }
        let lower = clean.to_lowercase();
        if haystack.contains(&lower) {
            score += if title_lower.contains(&lower) { 22 } else { 15 };
            if !matched.iter().any(|m| m.eq_ignore_ascii_case(clean)) {
                matched.push(clean.to_string());
            }
        }
    }

    for term in case_terms {
        let clean = term.trim();
        if clean.len() < 3 {
            continue;
        }
        let lower = clean.to_lowercase();
        if haystack.contains(&lower) {
            score += if title_lower.contains(&lower) { 10 } else { 6 };
            if !matched.iter().any(|m| m.eq_ignore_ascii_case(clean)) {
                matched.push(clean.to_string());
            }
        }
    }

    if haystack.contains("supreme court") {
        score += 6;
    } else if haystack.contains("high court") {
        score += 4;
    }

    (score.clamp(5, 99), matched.into_iter().take(8).collect())
}

/// Extracts key holding / ratio decidendi paragraphs from plain text of a judgment.
pub fn extract_ratio_excerpts(text: &str, case_terms: &[String]) -> String {
    let ratio_cues = [
        "held",
        "it is settled",
        "well settled",
        "ratio",
        "we are of the view",
        "we hold",
        "observed",
        "concluded",
        "guidelines",
        "accused",
        "bail",
        "jurisdiction",
        "maintainable",
        "section",
        "article",
    ];
    let mut scored: Vec<(i32, usize, String)> = Vec::new();
    for (idx, raw_para) in text.split('\n').enumerate() {
        let clean = raw_para.split_whitespace().collect::<Vec<_>>().join(" ");
        let len = clean.len();
        if !(80..=1400).contains(&len) {
            continue;
        }
        let lower = clean.to_lowercase();
        if lower.contains("cookie")
            || lower.contains("privacy policy")
            || lower.contains("javascript")
            || lower.contains("subscribe")
        {
            continue;
        }
        let mut s: i32 = 0;
        for cue in ratio_cues {
            if lower.contains(cue) {
                s += 3;
            }
        }
        for t in case_terms {
            let tl = t.trim().to_lowercase();
            if tl.len() >= 3 && lower.contains(&tl) {
                s += 4;
            }
        }
        if s > 0 {
            scored.push((s, idx, clean));
        }
    }
    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    let chosen: Vec<String> = scored
        .into_iter()
        .take(3)
        .map(|(_, _, p)| p)
        .collect();
    if chosen.is_empty() {
        return text.chars().take(650).collect();
    }
    let joined = chosen.join("\n\n");
    joined.chars().take(1200).collect()
}

fn is_safe_public_url(raw_url: &str) -> bool {
    let lower = raw_url.trim().to_lowercase();
    if !lower.starts_with("https://") && !lower.starts_with("http://") {
        return false;
    }
    let host_part = lower
        .split("://")
        .nth(1)
        .unwrap_or("")
        .split('/')
        .next()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("");
    if host_part.is_empty()
        || host_part == "localhost"
        || host_part.starts_with("127.")
        || host_part.starts_with("10.")
        || host_part.starts_with("192.168.")
        || host_part.starts_with("169.254.")
        || host_part == "0.0.0.0"
        || host_part == "::1"
    {
        return false;
    }
    true
}

fn html_to_readable_paragraphs(html: &str) -> String {
    let no_scripts = SCRIPT_STYLE_RE.replace_all(html, " ");
    let with_breaks = BLOCK_BREAK_RE.replace_all(&no_scripts, "\n");
    let stripped = TAG_RE.replace_all(&with_breaks, " ");
    let decoded = decode_entities(&stripped);
    decoded
        .lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

/// Fetches a public court judgment HTML/PDF URL (without bypassing CAPTCHAs) to extract its ratio and relevance score.
pub async fn inspect_precedent_url(
    url: &str,
    title_hint: &str,
    snippet_hint: &str,
    case_terms: &[String],
    statutory_terms: &[String],
) -> PrecedentAnalysis {
    let fallback = |status: &str| {
        let court_level = infer_court_level(title_hint, url, snippet_hint);
        let judgment_year = extract_judgment_year(title_hint, url, snippet_hint);
        let citation = extract_citation(title_hint, snippet_hint);
        let (relevance_score, matched_terms) =
            score_precedent_relevance(title_hint, snippet_hint, case_terms, statutory_terms);
        PrecedentAnalysis {
            title: title_hint.to_string(),
            url: url.to_string(),
            court_level,
            judgment_year,
            citation,
            ratio_excerpt: snippet_hint.to_string(),
            relevance_score,
            matched_terms,
            fetch_status: status.to_string(),
        }
    };

    if !is_safe_public_url(url) {
        return fallback("invalid_url");
    }

    let client = match reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) LawYours/0.1")
        .timeout(std::time::Duration::from_secs(12))
        .build()
    {
        Ok(c) => c,
        Err(_) => return fallback("http_client_error"),
    };

    let resp = match client.get(url).send().await {
        Ok(r) => r,
        Err(_) => return fallback("network_error"),
    };

    let status_code = resp.status().as_u16();
    if status_code == 403 || status_code == 429 || status_code == 503 {
        return fallback("captcha_or_blocked");
    }
    if !resp.status().is_success() {
        return fallback("http_error");
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();

    let bytes = match resp.bytes().await {
        Ok(b) => b,
        Err(_) => return fallback("read_error"),
    };
    let max_bytes = 1_500_000;
    let slice = if bytes.len() > max_bytes {
        &bytes[..max_bytes]
    } else {
        &bytes[..]
    };

    let is_pdf = content_type.contains("application/pdf")
        || url.to_lowercase().ends_with(".pdf")
        || slice.starts_with(b"%PDF-");

    let extracted_text = if is_pdf {
        match pdf_extract::extract_text_from_mem(slice) {
            Ok(txt) if !txt.trim().is_empty() => txt,
            _ => return fallback("pdf_unreadable"),
        }
    } else {
        let html = String::from_utf8_lossy(slice);
        let lower_html = html.to_lowercase();
        if lower_html.contains("cf-turnstile")
            || lower_html.contains("g-recaptcha")
            || lower_html.contains("hcaptcha")
            || lower_html.contains("verify you are human")
            || lower_html.contains("anomaly-modal")
        {
            return fallback("captcha_or_blocked");
        }
        html_to_readable_paragraphs(&html)
    };

    if extracted_text.trim().is_empty() {
        return fallback("empty_page");
    }

    let court_level = infer_court_level(title_hint, url, &extracted_text);
    let judgment_year = extract_judgment_year(title_hint, url, &extracted_text);
    let citation = extract_citation(title_hint, &extracted_text);
    let ratio_excerpt = extract_ratio_excerpts(&extracted_text, case_terms);
    let scoring_window: String = extracted_text.chars().take(12_000).collect();
    let (relevance_score, matched_terms) =
        score_precedent_relevance(title_hint, &scoring_window, case_terms, statutory_terms);

    PrecedentAnalysis {
        title: title_hint.to_string(),
        url: url.to_string(),
        court_level,
        judgment_year,
        citation,
        ratio_excerpt,
        relevance_score,
        matched_terms,
        fetch_status: "full_text_extracted".into(),
    }
}

/// Scores and optionally enriches a list of search hits into ranked judicial precedents.
pub async fn rank_search_hits(
    hits: Vec<SearchHit>,
    case_terms: &[String],
    statutory_terms: &[String],
    inspect_top_n: usize,
) -> Vec<RankedPrecedentHit> {
    let mut initial: Vec<(i64, usize, SearchHit, String, String, String, Vec<String>)> = hits
        .into_iter()
        .enumerate()
        .map(|(idx, hit)| {
            let court_level = infer_court_level(&hit.title, &hit.url, &hit.snippet);
            let judgment_year = extract_judgment_year(&hit.title, &hit.url, &hit.snippet);
            let citation = extract_citation(&hit.title, &hit.snippet);
            let (score, matched) =
                score_precedent_relevance(&hit.title, &hit.snippet, case_terms, statutory_terms);
            (score, idx, hit, court_level, judgment_year, citation, matched)
        })
        .collect();

    initial.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));

    let mut ranked = Vec::with_capacity(initial.len());
    for (pos, (score, _, hit, court_level, judgment_year, citation, matched)) in
        initial.into_iter().enumerate()
    {
        if pos < inspect_top_n {
            let analysis = inspect_precedent_url(
                &hit.url,
                &hit.title,
                &hit.snippet,
                case_terms,
                statutory_terms,
            )
            .await;
            ranked.push(RankedPrecedentHit {
                title: hit.title,
                url: hit.url,
                snippet: hit.snippet,
                court_level: analysis.court_level,
                judgment_year: analysis.judgment_year,
                citation: analysis.citation,
                ratio_excerpt: analysis.ratio_excerpt,
                relevance_score: analysis.relevance_score,
                matched_terms: analysis.matched_terms,
                fetch_status: analysis.fetch_status,
            });
        } else {
            ranked.push(RankedPrecedentHit {
                title: hit.title,
                url: hit.url,
                snippet: hit.snippet.clone(),
                court_level,
                judgment_year,
                citation,
                ratio_excerpt: hit.snippet,
                relevance_score: score,
                matched_terms: matched,
                fetch_status: "snippet_only".into(),
            });
        }
    }
    ranked.sort_by(|a, b| b.relevance_score.cmp(&a.relevance_score));
    ranked
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_duckduckgo_indian_kanoon_and_india_code_urls_and_blocks_pii() {
        let ddg = build_research_url("anticipatory bail 438 CrPC", "duckduckgo").unwrap();
        assert!(ddg.starts_with("https://duckduckgo.com/?q="));
        let ik = build_research_url("Section 138 NI Act", "indiankanoon").unwrap();
        assert!(ik.starts_with("https://indiankanoon.org/search/?formInput="));
        let ic = build_research_url("Section 482 BNSS", "indiacode").unwrap();
        assert!(ic.starts_with("https://www.indiacode.nic.in/simple-search?query="));
        let sc = build_research_url("Article 226 writ", "supremecourt").unwrap();
        assert!(sc.starts_with("https://www.sci.gov.in/?s="));
        assert_eq!(
            apply_search_scope("Section 138 NI Act", Some("indiacode")),
            "Section 138 NI Act site:indiacode.nic.in"
        );
        assert!(build_research_url("Ramesh vs. Suresh", "duckduckgo").is_err());
        assert!(build_research_url("FIR 1234567890", "duckduckgo").is_err());
        assert!(apply_search_scope("bail", Some("highcourts")).contains("High Court"));
        assert!(apply_search_scope("bail", Some("districtcourts")).contains("judgments.ecourts.gov.in"));
        assert!(build_research_url("anticipatory bail", "ecourts")
            .unwrap()
            .starts_with("https://judgments.ecourts.gov.in/"));
    }

    #[test]
    fn infers_court_year_citation_and_relevance_score() {
        let title = "Arnesh Kumar vs State of Bihar (2014) 8 SCC 273 - Supreme Court of India";
        let body = "It is well settled that Section 41 CrPC guidelines must be followed before arrest.\n\nWe hold that mechanical arrest under Section 498A IPC without magistrate satisfaction violates constitutional liberty.";
        assert_eq!(infer_court_level(title, "https://indiankanoon.org/doc/1/", body), "Supreme Court of India");
        assert_eq!(extract_judgment_year(title, "", body), "2014");
        assert_eq!(extract_citation(title, body), "(2014) 8 SCC 273");
        let (score, matched) = score_precedent_relevance(
            title,
            body,
            &["arrest".into(), "guidelines".into()],
            &["Section 41 CrPC".into(), "498A".into()],
        );
        assert!(score >= 45);
        assert!(matched.iter().any(|m| m.contains("41")));
        let ratio = extract_ratio_excerpts(body, &["guidelines".into(), "arrest".into()]);
        assert!(ratio.contains("Section 41 CrPC"));

        let hc_title = "XYZ vs State (Delhi High Court 1998)";
        assert_eq!(infer_court_level(hc_title, "https://indiankanoon.org/doc/2/", ""), "Delhi High Court");
        assert_eq!(extract_judgment_year(hc_title, "", ""), "1998");
    }

    #[test]
    fn extracts_ddg_redirect_and_multiline_results() {
        let raw = "//duckduckgo.com/l/?uddg=https%3A%2F%2Findiankanoon.org%2Fdoc%2F123%2F&rut=abc";
        assert_eq!(extract_ddg_target(raw), "https://indiankanoon.org/doc/123/");
        let sample = r##"
            <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fcase">
                <b>Section 438</b> CrPC Bail
            </a>
            <div class="result__extras"></div>
            <a class="result__snippet" href="#">
                Supreme Court guidelines on <b>anticipatory</b> bail.
            </a>
        "##;
        let cap = RESULT_RE.captures(sample).expect("regex should match multiline DDG HTML");
        assert_eq!(
            extract_ddg_target(&decode_entities(&cap[1])),
            "https://example.org/case"
        );
        assert_eq!(strip_tags(&decode_entities(&cap[2])), "Section 438 CrPC Bail");
        assert_eq!(
            strip_tags(&decode_entities(&cap[3])),
            "Supreme Court guidelines on anticipatory bail."
        );
    }
}
