use crate::bare_acts::{self, BareActEntry};
use crate::ingest;
use crate::ledger::{
    case_ledger, list_case_precedents, list_documents, save_case_brief, CasePrecedentRecord,
    DocumentRecord, LedgerEntry, LedgerError,
};
use crate::llm;
use crate::model_manager::ModelState;
use crate::oauth_google::{GoogleOAuthConfig, GoogleTokenBundle};
use crate::search::{self, SearchHit};
use rusqlite::params;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Serialize, Clone)]
pub struct RetrievedChunk {
    pub chunk_id: i64,
    pub doc_id: i64,
    pub title: String,
    pub text: String,
    pub score: f32,
}

#[derive(Debug, Serialize, Clone)]
pub struct CragResult {
    pub answer: String,
    pub sources: Vec<RetrievedChunk>,
    pub web_precedents: Vec<SearchHit>,
    pub pinned_precedents: Vec<CasePrecedentRecord>,
    pub bare_acts: Vec<BareActEntry>,
    pub web_query_used: Option<String>,
    pub web_backend: Option<String>,
    pub web_notice: Option<String>,
    pub flagged_unsupported: Vec<String>,
    pub model_active: bool,
    pub engine_label: String,
}

/// Snapshot of anonymized case statutory and legal issue terms for court judgment matching.
#[derive(Debug, Clone)]
pub struct CasePrecedentQueryContext {
    pub query: String,
    pub case_terms: Vec<String>,
    pub statutory_terms: Vec<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct BriefGenerationResult {
    pub case_id: i64,
    pub brief: String,
    pub updated_at: String,
    pub flagged_unsupported: Vec<String>,
    pub chunk_count: usize,
    pub engine_label: String,
}

#[derive(Debug, thiserror::Error)]
pub enum CragError {
    #[error("db error: {0}")]
    Sql(String),
    #[allow(dead_code)]
    #[error("model not loaded")]
    NotLoaded,
    #[allow(dead_code)]
    #[error("no retrieval results for query")]
    NoResults,
    #[error(transparent)]
    Ledger(#[from] LedgerError),
}

fn sanitize_fts_query(query: &str) -> String {
    let tokens: Vec<String> = query
        .split(|c: char| !c.is_alphanumeric())
        .map(|w| w.trim().to_string())
        .filter(|w| w.len() >= 2)
        .take(10)
        .collect();
    if tokens.is_empty() {
        return String::new();
    }
    tokens.join(" OR ")
}

/// Searches indexed verbatim chunks using SQLite FTS5 BM25 ranking.
pub fn fts_retrieve(
    conn: &rusqlite::Connection,
    query: &str,
    case_id: Option<i64>,
    limit: usize,
) -> Result<Vec<RetrievedChunk>, CragError> {
    let sanitized = sanitize_fts_query(query);
    if sanitized.is_empty() {
        return Ok(vec![]);
    }
    let sql = if case_id.is_some() {
        "SELECT c.id, c.doc_id, d.title, c.text,
                bm25(chunks_fts) AS score
         FROM chunks_fts
         JOIN chunks c ON c.id = chunks_fts.rowid
         JOIN documents d ON d.id = c.doc_id
         WHERE chunks_fts MATCH ?1 AND d.case_id = ?2
         ORDER BY score LIMIT ?3"
    } else {
        "SELECT c.id, c.doc_id, d.title, c.text,
                bm25(chunks_fts) AS score
         FROM chunks_fts
         JOIN chunks c ON c.id = chunks_fts.rowid
         JOIN documents d ON d.id = c.doc_id
         WHERE chunks_fts MATCH ?1
         ORDER BY score LIMIT ?2"
    };
    let mut stmt = conn.prepare(sql).map_err(|e| CragError::Sql(e.to_string()))?;
    let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<RetrievedChunk> {
        Ok(RetrievedChunk {
            chunk_id: r.get(0)?,
            doc_id: r.get(1)?,
            title: r.get(2)?,
            text: r.get(3)?,
            score: r.get::<_, f64>(4)? as f32,
        })
    };
    let rows = if let Some(cid) = case_id {
        stmt.query_map(params![sanitized, cid, limit as i64], map_row)
            .map_err(|e| CragError::Sql(e.to_string()))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| CragError::Sql(e.to_string()))?
    } else {
        stmt.query_map(params![sanitized, limit as i64], map_row)
            .map_err(|e| CragError::Sql(e.to_string()))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| CragError::Sql(e.to_string()))?
    };
    Ok(rows)
}

/// Retrieves nearest-neighbor chunks using stored vector embeddings.
#[allow(dead_code)]
pub fn vector_retrieve(
    conn: &rusqlite::Connection,
    query_vec: &[f32],
    limit: usize,
) -> Result<Vec<RetrievedChunk>, CragError> {
    let qbytes: Vec<u8> = query_vec.iter().flat_map(|f| f.to_le_bytes()).collect();
    let mut stmt = conn
        .prepare(
            "SELECT c.id, c.doc_id, d.title, c.text, v.distance
             FROM embeddings e
             JOIN chunks c ON c.id = e.chunk_id
             JOIN documents d ON d.id = c.doc_id
             JOIN sqlite_vec_ann(e.vector, ?2) v ON v.rowid = c.id
             ORDER BY v.distance LIMIT ?1",
        )
        .map_err(|e| CragError::Sql(e.to_string()))?;
    let rows = stmt
        .query_map(params![limit as i64, qbytes], |r| {
            Ok(RetrievedChunk {
                chunk_id: r.get(0)?,
                doc_id: r.get(1)?,
                title: r.get(2)?,
                text: r.get(3)?,
                score: r.get::<_, f64>(4)? as f32,
            })
        })
        .map_err(|e| CragError::Sql(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| CragError::Sql(e.to_string()))?;
    Ok(rows)
}

/// Fuses FTS and vector rankings via reciprocal rank fusion.
#[allow(dead_code)]
pub fn fuse_results(
    fts: Vec<RetrievedChunk>,
    vec: Vec<RetrievedChunk>,
    k: usize,
) -> Vec<RetrievedChunk> {
    use std::collections::HashMap;
    let mut scores: HashMap<i64, (RetrievedChunk, f32)> = HashMap::new();
    for (rank, c) in fts.into_iter().enumerate() {
        let s = 1.0 / ((rank + 1) as f32 + 60.0);
        scores
            .entry(c.chunk_id)
            .and_modify(|(_, sc)| *sc += s)
            .or_insert((c, s));
    }
    for (rank, c) in vec.into_iter().enumerate() {
        let s = 1.0 / ((rank + 1) as f32 + 60.0);
        scores
            .entry(c.chunk_id)
            .and_modify(|(_, sc)| *sc += s)
            .or_insert((c, s));
    }
    let mut merged: Vec<_> = scores.into_values().collect();
    merged.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    merged.into_iter().take(k).map(|(c, _)| c).collect()
}

/// Flags generated prose sentences whose key terms lack backing in retrieved chunks or web hits.
pub fn verify_answer(
    answer: &str,
    sources: &[RetrievedChunk],
    web_hits: &[SearchHit],
) -> Vec<String> {
    let mut flagged = Vec::new();
    for line in answer.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with('#')
            || trimmed.starts_with("**I.")
            || trimmed.starts_with("**II.")
            || trimmed.starts_with("**III.")
            || trimmed.starts_with("**IV.")
            || trimmed.starts_with("**V.")
            || trimmed.starts_with("CASE BRIEF")
            || trimmed.starts_with("- **")
            || trimmed.starts_with("No ")
        {
            continue;
        }
        let cleaned = trimmed.replace("**", "");
        for sentence in cleaned.split(|c: char| c == '.' || c == '।') {
            let s = sentence.trim();
            if s.len() < 32 {
                continue;
            }
            let words: Vec<&str> = s
                .split_whitespace()
                .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()))
                .filter(|w| w.len() > 4)
                .take(6)
                .collect();
            if words.len() < 2 {
                continue;
            }
            let chunk_support = sources.iter().any(|c| {
                let lower = c.text.to_lowercase();
                let hits = words
                    .iter()
                    .filter(|w| lower.contains(&w.to_lowercase()))
                    .count();
                hits >= 2
            });
            let web_support = web_hits.iter().any(|h| {
                let combined = format!("{} {}", h.title, h.snippet).to_lowercase();
                let hits = words
                    .iter()
                    .filter(|w| combined.contains(&w.to_lowercase()))
                    .count();
                hits >= 2
            });
            if !chunk_support && !web_support {
                flagged.push(s.to_string());
            }
        }
    }
    flagged
}

/// Fetches ordered chunks as a fallback when FTS keyword matching yields no direct hits.
pub fn fallback_chunks(
    conn: &rusqlite::Connection,
    case_id: Option<i64>,
    limit: usize,
) -> Result<Vec<RetrievedChunk>, CragError> {
    let sql = if case_id.is_some() {
        "SELECT c.id, c.doc_id, d.title, c.text, 0.5
         FROM chunks c
         JOIN documents d ON d.id = c.doc_id
         WHERE d.case_id = ?1
         ORDER BY c.doc_id ASC, c.chunk_seq ASC
         LIMIT ?2"
    } else {
        "SELECT c.id, c.doc_id, d.title, c.text, 0.5
         FROM chunks c
         JOIN documents d ON d.id = c.doc_id
         ORDER BY c.doc_id DESC, c.chunk_seq ASC
         LIMIT ?1"
    };
    let mut stmt = conn.prepare(sql).map_err(|e| CragError::Sql(e.to_string()))?;
    let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<RetrievedChunk> {
        Ok(RetrievedChunk {
            chunk_id: r.get(0)?,
            doc_id: r.get(1)?,
            title: r.get(2)?,
            text: r.get(3)?,
            score: r.get::<_, f64>(4)? as f32,
        })
    };
    let rows = if let Some(cid) = case_id {
        stmt.query_map(params![cid, limit as i64], map_row)
            .map_err(|e| CragError::Sql(e.to_string()))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| CragError::Sql(e.to_string()))?
    } else {
        stmt.query_map(params![limit as i64], map_row)
            .map_err(|e| CragError::Sql(e.to_string()))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| CragError::Sql(e.to_string()))?
    };
    Ok(rows)
}

fn doc_type_to_legal_concept(doc_type: &str) -> Option<&'static str> {
    match doc_type {
        "bail_438" => Some("anticipatory bail Section 438 CrPC"),
        "complaint_138" | "demand_notice_138" => Some("Section 138 Negotiable Instruments Act"),
        "mutual_divorce_13b" => Some("Section 13B Hindu Marriage Act mutual consent divorce"),
        "injunction_144" => Some("Section 144 CrPC injunction"),
        "maintenance_125" => Some("Section 125 CrPC maintenance"),
        "writ_petition" => Some("Article 226 writ petition"),
        "written_statement" | "plaint" => Some("civil suit pleading CPC"),
        "fir" => Some("FIR quashing bail criminal"),
        _ => None,
    }
}

/// Builds a strictly PII-free statutory and precedent search query from ledger metadata and prompt keywords.
pub fn build_anonymized_precedent_query(
    user_query: &str,
    entries: &[LedgerEntry],
) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    let mut seen_sections: BTreeSet<String> = BTreeSet::new();

    for e in entries {
        if e.field == "doc_type" {
            if let Some(concept) = doc_type_to_legal_concept(&e.value) {
                if !parts.iter().any(|p| p == concept) {
                    parts.push(concept.to_string());
                }
            }
        } else if e.field == "section" {
            let clean = e.value.trim();
            if !clean.is_empty() && clean.len() <= 24 && seen_sections.insert(clean.to_string()) {
                parts.push(format!("Section {clean}"));
            }
        }
    }

    let legal_keywords = [
        "bail",
        "anticipatory",
        "quash",
        "divorce",
        "maintenance",
        "custody",
        "injunction",
        "cheque",
        "dishonour",
        "limitation",
        "jurisdiction",
        "writ",
        "fundamental",
        "constitution",
        "article",
        "arbitration",
        "contract",
        "breach",
        "fraud",
        "delay",
        "evidence",
        "contradiction",
        "supreme",
        "precedent",
        "judgment",
        "verdict",
        "relief",
        "specific",
        "decree",
        "appeal",
        "revision",
        "eviction",
        "consumer",
    ];
    let lower_q = user_query.to_lowercase();
    for kw in legal_keywords {
        if lower_q.contains(kw) && !parts.iter().any(|p| p.to_lowercase().contains(kw)) {
            parts.push(kw.to_string());
        }
    }

    if parts.is_empty() {
        let safe_words: Vec<&str> = user_query
            .split_whitespace()
            .map(|w| w.trim_matches(|c: char| !c.is_alphabetic()))
            .filter(|w| w.len() >= 4)
            .take(5)
            .collect();
        if safe_words.is_empty() {
            return None;
        }
        parts.push(safe_words.join(" "));
    }

    parts.push("Supreme Court India judgment".to_string());
    let candidate = parts.into_iter().take(6).collect::<Vec<_>>().join(" ");
    if search::assert_pii_free(&candidate).is_ok() {
        Some(candidate)
    } else {
        None
    }
}

/// Snapshot of local database context required to execute CRAG and optional managed cloud synthesis asynchronously.
pub struct CragContextSnapshot {
    pub sources: Vec<RetrievedChunk>,
    pub ledger_entries: Vec<LedgerEntry>,
    pub pinned_precedents: Vec<CasePrecedentRecord>,
    pub used_fallback: bool,
    pub model_active: bool,
    pub managed_auth: Option<(GoogleTokenBundle, GoogleOAuthConfig)>,
    pub guest_trial_active: bool,
    pub anon_web_query: Option<String>,
    pub conversational: bool,
}

/// Collects anonymized statutory sections and legal keywords for court-tiered precedent matching.
pub fn collect_case_matching_terms(
    conn: &rusqlite::Connection,
    case_id: Option<i64>,
    extra_focus: Option<&str>,
) -> CasePrecedentQueryContext {
    let entries = if let Some(cid) = case_id {
        case_ledger(conn, cid).unwrap_or_default()
    } else {
        Vec::new()
    };
    let mut statutory_terms: Vec<String> = Vec::new();
    let mut case_terms: Vec<String> = Vec::new();
    let mut seen_sec: BTreeSet<String> = BTreeSet::new();

    for e in &entries {
        if e.field == "section" {
            let clean = e.value.trim();
            if !clean.is_empty() && clean.len() <= 28 && seen_sec.insert(clean.to_lowercase()) {
                statutory_terms.push(format!("Section {clean}"));
                statutory_terms.push(clean.to_string());
            }
        } else if e.field == "doc_type" {
            if let Some(concept) = doc_type_to_legal_concept(&e.value) {
                for word in concept.split_whitespace() {
                    let clean_w = word.trim_matches(|c: char| !c.is_alphanumeric());
                    if clean_w.len() >= 3 && !case_terms.iter().any(|t| t.eq_ignore_ascii_case(clean_w)) {
                        case_terms.push(clean_w.to_string());
                    }
                }
            }
        }
    }

    let focus = extra_focus.unwrap_or("").trim();
    if !focus.is_empty() {
        for word in focus.split_whitespace() {
            let clean_w = word.trim_matches(|c: char| !c.is_alphanumeric());
            if clean_w.len() >= 3 && !case_terms.iter().any(|t| t.eq_ignore_ascii_case(clean_w)) {
                case_terms.push(clean_w.to_string());
            }
        }
    }

    if let Some(cid) = case_id {
        let chunks = fallback_chunks(conn, Some(cid), 6).unwrap_or_default();
        let corpus_lower = chunks
            .iter()
            .map(|c| c.text.as_str())
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase();
        let curated_legal = [
            "bail",
            "anticipatory",
            "quash",
            "custody",
            "remand",
            "limitation",
            "jurisdiction",
            "maintainable",
            "injunction",
            "cheque",
            "dishonour",
            "maintenance",
            "cruelty",
            "arbitration",
            "specific performance",
            "eviction",
            "deficiency",
            "fraud",
            "delay",
            "condonation",
            "writ",
            "notice",
        ];
        for kw in curated_legal {
            if corpus_lower.contains(kw) && !case_terms.iter().any(|t| t.eq_ignore_ascii_case(kw)) {
                case_terms.push(kw.to_string());
            }
        }
    }

    let built = if !focus.is_empty() && search::assert_pii_free(focus).is_ok() {
        let mut q_parts = vec![focus.to_string()];
        for s in statutory_terms.iter().step_by(2).take(2) {
            if !focus.to_lowercase().contains(&s.to_lowercase()) {
                q_parts.push(s.clone());
            }
        }
        q_parts.join(" ")
    } else {
        build_anonymized_precedent_query(focus, &entries)
            .unwrap_or_else(|| {
                if !statutory_terms.is_empty() {
                    statutory_terms.iter().step_by(2).take(3).cloned().collect::<Vec<_>>().join(" ")
                } else {
                    "Supreme Court High Court India precedent guidelines".to_string()
                }
            })
    };

    CasePrecedentQueryContext {
        query: built,
        case_terms,
        statutory_terms,
    }
}

/// Detects greetings and small-talk that carry no legal research intent.
pub fn is_conversational_query(query: &str) -> bool {
    let lower = query.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    let words: Vec<&str> = lower
        .split_whitespace()
        .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()))
        .filter(|w| !w.is_empty())
        .collect();
    if words.len() > 6 {
        return false;
    }

    let legal_markers = [
        "section", "sec", "article", "act", "crpc", "bnss", "bsa", "cpc", "ipc", "bns",
        "bail", "anticipatory", "quash", "divorce", "maintenance", "custody", "injunction",
        "cheque", "dishonour", "limitation", "jurisdiction", "writ", "petition", "plaint",
        "arbitration", "contract", "breach", "fraud", "evidence", "precedent", "judgment",
        "verdict", "relief", "decree", "appeal", "revision", "eviction", "consumer", "notice",
        "fir", "chargesheet", "affidavit", "order", "rule", "schedule", "ground", "prayer",
        "argument", "draft", "case", "court", "matter", "hearing", "law", "legal", "advocate",
    ];
    if words.iter().any(|w| legal_markers.contains(w)) {
        return false;
    }
    if lower.chars().any(|c| c.is_ascii_digit()) {
        return false;
    }

    let greetings = [
        "hi", "hii", "hello", "helo", "hey", "heya", "yo", "namaste", "namaskar",
        "good morning", "good afternoon", "good evening", "good night",
        "thanks", "thank you", "thx", "ty", "ok", "okay", "k", "cool", "great",
        "bye", "goodbye", "see you", "who are you", "what can you do",
        "what do you do", "how are you", "help", "start", "test",
    ];
    greetings.iter().any(|g| lower == *g || lower.starts_with(&format!("{g} ")))
}

/// Collects local retrieval chunks, ledger highlights, pinned precedents, and engine credentials synchronously before async calls.
pub fn prepare_crag_snapshot(
    conn: &rusqlite::Connection,
    state: &ModelState,
    query: &str,
    case_id: Option<i64>,
) -> Result<CragContextSnapshot, CragError> {
    let model_active = crate::model_manager::is_loaded(state);
    let conversational = is_conversational_query(query);
    let mut sources = fts_retrieve(conn, query, case_id, 8)?;
    let used_fallback = sources.is_empty();
    if used_fallback {
        sources = fallback_chunks(conn, case_id, 6)?;
    }
    let ledger_entries = if let Some(cid) = case_id {
        case_ledger(conn, cid).unwrap_or_default()
    } else {
        Vec::new()
    };
    let pinned_precedents = if let Some(cid) = case_id {
        list_case_precedents(conn, cid).unwrap_or_default()
    } else {
        Vec::new()
    };
    let managed_auth = llm::active_managed_auth(conn);
    let guest_trial_active = managed_auth.is_none() && llm::guest_trial_token().is_some();
    let anon_web_query = build_anonymized_precedent_query(query, &ledger_entries);
    Ok(CragContextSnapshot {
        sources,
        ledger_entries,
        pinned_precedents,
        used_fallback,
        model_active,
        managed_auth,
        guest_trial_active,
        anon_web_query,
        conversational,
    })
}

/// Executes local CRAG synthesis combined with automatic anonymized web precedent search and OpenRouter ZDR if configured.
pub async fn execute_crag_async(
    snapshot: CragContextSnapshot,
    query: &str,
    include_web_precedents: bool,
    searxng_url: Option<&str>,
    tavily_key: Option<&str>,
) -> Result<CragResult, String> {
    let mut web_precedents: Vec<SearchHit> = Vec::new();
    let mut web_backend: Option<String> = None;
    let mut web_notice: Option<String> = None;
    let web_query_used = if include_web_precedents && !snapshot.conversational {
        snapshot.anon_web_query.clone()
    } else {
        None
    };

    if let Some(ref wq) = web_query_used {
        match search::web_search(wq, None, searxng_url, tavily_key).await {
            Ok(outcome) => {
                web_backend = Some(outcome.backend);
                web_precedents = outcome.hits;
            }
            Err(err) => {
                web_notice = Some(err.to_string());
            }
        }
    }

    let bare_query = web_query_used.as_deref().unwrap_or(query);
    let bare_acts: Vec<BareActEntry> = if snapshot.conversational {
        Vec::new()
    } else {
        bare_acts::search_bare_acts(bare_query, None)
            .into_iter()
            .take(4)
            .collect()
    };

    let ledger_summary = build_clean_ledger_summary(&snapshot.ledger_entries);

    let (answer, engine_label, effective_model_active) =
        if snapshot.managed_auth.is_some() || snapshot.guest_trial_active {
            let system_prompt = if snapshot.conversational {
                "You are LawYours, a friendly Indian litigation chambers assistant. \
                The advocate has sent a greeting or small-talk message with no legal research task. \
                Respond warmly and briefly in 1-3 sentences: greet them back, introduce yourself as \
                their chambers assistant, and offer 3-5 concrete things you can help with, phrased as a \
                short markdown bullet list. Suggested capabilities: drafting arguments and pleadings, \
                case-law and precedent research (Supreme Court, High Courts, eCourts, India Code), \
                fact-checking a draft against the case record, chronology building from ingested files, \
                and translating regional-language dictation into formal English. \
                Do NOT invent facts or citations. Keep it conversational, not a legal opinion."
            } else {
                "You are LawYours, a senior Indian litigation chambers assistant. \
                Prepare clear, court-ready legal arguments and fact-checks grounded strictly in the \
                provided case excerpts, Indian Bare Act provisions, and verified legal precedents. Never invent facts, dates, or \
                case citations not present in the context. Format clearly with markdown headings and \
                bold labels. Do not include raw internal IDs like [chunk_10] or [doc_5]."
            };

            let mut ctx = String::new();
            ctx.push_str(&format!("QUESTION / ARGUMENT TASK:\n{query}\n\n"));
            if snapshot.conversational {
                if let Some(ref ls) = ledger_summary {
                    ctx.push_str(&format!("ACTIVE MATTER (context only, do not recite):\n{ls}\n\n"));
                }
            } else {
            if let Some(ref ls) = ledger_summary {
                ctx.push_str(&format!("MATTER LEDGER FACTS:\n{ls}\n\n"));
            }
            if !bare_acts.is_empty() {
                ctx.push_str("VERIFIED INDIAN BARE ACT PROVISIONS:\n");
                for b in &bare_acts {
                    let leg = if b.legacy_equivalent.is_empty() {
                        String::new()
                    } else {
                        format!(" (formerly {})", b.legacy_equivalent)
                    };
                    ctx.push_str(&format!(
                        "- {} {}{}: {} — {}\n",
                        b.act_name, b.section, leg, b.title, b.summary
                    ));
                }
                ctx.push('\n');
            }
            ctx.push_str("CASE RECORD EXCERPTS:\n");
            if snapshot.sources.is_empty() {
                ctx.push_str(
                    "No case documents have been ingested for this matter yet. \
                     Answer from established Indian statutory law and general legal principles, \
                     and state clearly that no case-file excerpts were available to ground the answer. \
                     Do not invent facts, dates, party names, or citations.\n\n",
                );
            }
            for (i, c) in snapshot.sources.iter().take(6).enumerate() {
                ctx.push_str(&format!("Excerpt {} ({}):\n{}\n\n", i + 1, c.title, c.text));
            }
            if !snapshot.pinned_precedents.is_empty() {
                ctx.push_str("ADVOCATE-PINNED CASE PRECEDENTS (VERIFIED AUTHORITIES FOR THIS MATTER):\n");
                for (i, p) in snapshot.pinned_precedents.iter().take(6).enumerate() {
                    let cite = if p.citation.is_empty() {
                        String::new()
                    } else {
                        format!(" · {}", p.citation)
                    };
                    let yr = if p.judgment_year.is_empty() {
                        String::new()
                    } else {
                        format!(" ({})", p.judgment_year)
                    };
                    ctx.push_str(&format!(
                        "{}. {} [{}{}{}]\nRatio / Holding: {}\n{}\n",
                        i + 1,
                        p.title,
                        p.court_level,
                        yr,
                        cite,
                        p.ratio_excerpt,
                        if p.advocate_note.is_empty() {
                            String::new()
                        } else {
                            format!("Advocate Note: {}\n", p.advocate_note)
                        }
                    ));
                }
            }
            if !web_precedents.is_empty() {
                ctx.push_str("RETRIEVED WEB PRECEDENTS & AUTHORITIES (PII-FREE SEARCH):\n");
                for (i, h) in web_precedents.iter().take(5).enumerate() {
                    ctx.push_str(&format!(
                        "{}. {} ({})\n{}\n\n",
                        i + 1,
                        h.title,
                        h.url,
                        h.snippet
                    ));
                }
            }
            ctx.push_str(
                "Respond with:\n1. **Core Argument & Legal Position**\n2. **Fact-Check Against Case Record**\n3. **Supporting Precedents & Statutory Grounds**\n4. **Potential Weaknesses / Counter-Arguments to Address**",
            );
            }

            let (reply, label) = if let Some((bundle, oauth_cfg)) = &snapshot.managed_auth {
                llm::call_managed_ai_with_auth(bundle, oauth_cfg, "crag", system_prompt, &ctx).await?
            } else {
                llm::call_managed_ai("", "crag", system_prompt, &ctx).await?
            };
            (reply, label, true)
        } else if snapshot.model_active {
            let reply = synthesize_grounded_response(
                query,
                &snapshot.sources,
                &snapshot.pinned_precedents,
                &web_precedents,
                ledger_summary.as_deref(),
                snapshot.used_fallback,
            );
            (reply, "On-Device Local Model · Grounded".into(), true)
        } else {
            let reply = build_retrieval_only_response(
                query,
                &snapshot.sources,
                &snapshot.pinned_precedents,
                &web_precedents,
                ledger_summary.as_deref(),
                snapshot.used_fallback,
            );
            (reply, "Local Corpus Retrieval · Grounded".into(), false)
        };

    let flagged = if snapshot.managed_auth.is_some() {
        verify_answer(&answer, &snapshot.sources, &web_precedents)
    } else {
        Vec::new()
    };

    Ok(CragResult {
        answer,
        sources: snapshot.sources,
        web_precedents,
        pinned_precedents: snapshot.pinned_precedents,
        bare_acts,
        web_query_used,
        web_backend,
        web_notice,
        flagged_unsupported: flagged,
        model_active: effective_model_active,
        engine_label,
    })
}

fn build_clean_ledger_summary(entries: &[LedgerEntry]) -> Option<String> {
    if entries.is_empty() {
        return None;
    }
    let highlights: Vec<String> = entries
        .iter()
        .take(8)
        .map(|e| format!("{}: {}", format_field_label(&e.field), format_entry_value(&e.field, &e.value)))
        .collect();
    if highlights.is_empty() {
        None
    } else {
        Some(highlights.join(" · "))
    }
}

fn format_field_label(field: &str) -> &'static str {
    match field {
        "first_party" => "First Party",
        "opposite_party" => "Opposite Party",
        "doc_type" => "Document Type",
        "section" => "Statutory Section",
        "year" => "Filing Year",
        "key_date" => "Key Date",
        _ => "Fact",
    }
}

fn format_folder_label(folder: &str) -> &'static str {
    match folder {
        "petitions_complaints" => "Petitions & Complaints",
        "written_statements_replies" => "Written Statements & Replies",
        "applications_ia_bail" => "Applications (IA / Bail)",
        "notices" => "Notices",
        "fir_investigation" => "FIR & Investigation",
        "court_orders" => "Court Orders",
        "evidence_lists" => "Evidence & Lists",
        "affidavits_poa" => "Affidavits & POA",
        _ => "Other",
    }
}

fn format_entry_value(field: &str, value: &str) -> String {
    if field == "doc_type" {
        match value {
            "bail_438" => "Anticipatory Bail Application (Sec. 438 CrPC)".into(),
            "bail_application" => "Bail Application".into(),
            "complaint_138" => "Complaint u/s 138 NI Act".into(),
            "complaint_consumer" => "Consumer Complaint".into(),
            "complaint_petition" => "Complaint Petition".into(),
            "demand_notice_138" => "Demand Notice u/s 138 NI Act".into(),
            "notice_produce_docs" => "Notice to Produce Documents".into(),
            "legal_notice" => "Legal Notice".into(),
            "mutual_divorce_13b" => "Mutual Consent Divorce Petition (Sec. 13B HMA)".into(),
            "injunction_144" => "Injunction Application (Sec. 144(2) CrPC)".into(),
            "interlocutory_application" => "Interlocutory Application (IA)".into(),
            "maintenance_125" => "Maintenance Application (Sec. 125 CrPC)".into(),
            "writ_petition" => "Writ Petition (Art. 226)".into(),
            "plaint" => "Civil Plaint".into(),
            "appeal_revision" => "Appeal / Revision Petition".into(),
            "written_statement" => "Written Statement".into(),
            "reply_objection" => "Reply / Written Version / Objections".into(),
            "list_of_documents" => "List of Documents Produced".into(),
            "evidence_exhibit" => "Documentary Evidence / Exhibit".into(),
            "power_of_attorney" => "Power of Attorney".into(),
            "vakalatnama" => "Vakalatnama".into(),
            "affidavit" => "Affidavit".into(),
            "court_order" => "Court Order".into(),
            "judgment" => "Judgment / Decree".into(),
            "fir" => "First Information Report (FIR)".into(),
            "chargesheet" => "Chargesheet / Final Report".into(),
            other => other.replace('_', " "),
        }
    } else {
        value.to_string()
    }
}

fn synthesize_grounded_response(
    query: &str,
    sources: &[RetrievedChunk],
    pinned_precedents: &[CasePrecedentRecord],
    web_precedents: &[SearchHit],
    ledger_summary: Option<&str>,
    used_fallback: bool,
) -> String {
    let mut lines = Vec::new();
    lines.push(format!("**Argument & Research Focus:** {query}"));
    if used_fallback {
        lines.push("*Retrieved via matter-wide document index.*".to_string());
    }
    if let Some(summary) = ledger_summary {
        lines.push(format!("**Case Ledger Context:** {summary}"));
    }
    lines.push("**Grounded Matter Excerpts:**".to_string());
    for (idx, chunk) in sources.iter().take(4).enumerate() {
        let excerpt: String = chunk
            .text
            .split_whitespace()
            .take(42)
            .collect::<Vec<_>>()
            .join(" ");
        lines.push(format!("{}. **{}:** {}", idx + 1, chunk.title, excerpt));
    }
    if !pinned_precedents.is_empty() {
        lines.push("**Pinned Case Precedents:**".to_string());
        for (idx, p) in pinned_precedents.iter().take(4).enumerate() {
            lines.push(format!(
                "{}. **{}** [{}] — {}",
                idx + 1,
                p.title,
                p.court_level,
                p.ratio_excerpt
            ));
        }
    }
    if !web_precedents.is_empty() {
        lines.push("**Relevant Web Precedents & Case Law:**".to_string());
        for (idx, hit) in web_precedents.iter().take(4).enumerate() {
            lines.push(format!(
                "{}. **{}** — {} ({})",
                idx + 1,
                hit.title,
                hit.snippet,
                hit.url
            ));
        }
    }
    lines.join("\n\n")
}

fn build_retrieval_only_response(
    query: &str,
    sources: &[RetrievedChunk],
    pinned_precedents: &[CasePrecedentRecord],
    web_precedents: &[SearchHit],
    ledger_summary: Option<&str>,
    used_fallback: bool,
) -> String {
    let mut lines = Vec::new();
    lines.push(format!("**Research Summary for:** {query}"));
    if used_fallback {
        lines.push(
            "*Showing matter-wide record excerpts. Enable LawYours Managed Cloud or load offline weights for full generative argument drafting.*"
                .to_string(),
        );
    }
    if let Some(summary) = ledger_summary {
        lines.push(format!("**Extracted Case Facts:** {summary}"));
    }
    lines.push("**Supporting Record Excerpts:**".to_string());
    for (idx, chunk) in sources.iter().take(4).enumerate() {
        let excerpt: String = chunk
            .text
            .split_whitespace()
            .take(44)
            .collect::<Vec<_>>()
            .join(" ");
        lines.push(format!("{}. **{}:** {}", idx + 1, chunk.title, excerpt));
    }
    if !pinned_precedents.is_empty() {
        lines.push("**Pinned Case Precedents:**".to_string());
        for (idx, p) in pinned_precedents.iter().take(4).enumerate() {
            lines.push(format!(
                "{}. **{}** [{}] — {}",
                idx + 1,
                p.title,
                p.court_level,
                p.ratio_excerpt
            ));
        }
    }
    if !web_precedents.is_empty() {
        lines.push("**Matched Web Precedents:**".to_string());
        for (idx, hit) in web_precedents.iter().take(4).enumerate() {
            lines.push(format!("{}. **{}** — {}", idx + 1, hit.title, hit.snippet));
        }
    }
    lines.join("\n\n")
}

/// Snapshot required to compile or AI-synthesize a clean, source-grounded case brief.
pub struct BriefSnapshot {
    pub case_name: String,
    pub documents: Vec<DocumentRecord>,
    pub entries: Vec<LedgerEntry>,
    pub chunks: Vec<RetrievedChunk>,
    pub managed_auth: Option<(GoogleTokenBundle, GoogleOAuthConfig)>,
    pub guest_trial_active: bool,
}

/// Reads case documents, ledger entries, chunks, and active engine config from SQLite before brief generation.
pub fn prepare_brief_snapshot(
    conn: &rusqlite::Connection,
    case_id: i64,
) -> Result<BriefSnapshot, CragError> {
    let case_name: String = conn
        .query_row("SELECT name FROM cases WHERE id = ?1", params![case_id], |r| r.get(0))
        .map_err(|e| CragError::Sql(e.to_string()))?;
    let documents = list_documents(conn, Some(case_id))?;
    let entries = case_ledger(conn, case_id)?;
    let mut stmt = conn
        .prepare(
            "SELECT c.id, c.doc_id, d.title, c.text, 1.0
             FROM chunks c
             JOIN documents d ON d.id = c.doc_id
             WHERE d.case_id = ?1
             ORDER BY c.doc_id ASC, c.chunk_seq ASC",
        )
        .map_err(|e| CragError::Sql(e.to_string()))?;
    let chunks: Vec<RetrievedChunk> = stmt
        .query_map(params![case_id], |r| {
            Ok(RetrievedChunk {
                chunk_id: r.get(0)?,
                doc_id: r.get(1)?,
                title: r.get(2)?,
                text: r.get(3)?,
                score: r.get::<_, f64>(4)? as f32,
            })
        })
        .map_err(|e| CragError::Sql(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| CragError::Sql(e.to_string()))?;

    let managed_auth = llm::active_managed_auth(conn);
    let guest_trial_active = managed_auth.is_none() && llm::guest_trial_token().is_some();
    Ok(BriefSnapshot {
        case_name,
        documents,
        entries,
        chunks,
        managed_auth,
        guest_trial_active,
    })
}

#[derive(Clone)]
struct ChronologyItem {
    sort_key: (i32, u32, u32),
    date_label: String,
    context: String,
    doc_title: String,
}

fn collect_sorted_chronology(entries: &[LedgerEntry]) -> Vec<ChronologyItem> {
    let mut items: Vec<ChronologyItem> = Vec::new();
    let mut seen: BTreeSet<(i32, u32, u32, String)> = BTreeSet::new();
    for e in entries {
        if e.field != "key_date" {
            continue;
        }
        let mut parts = e.value.splitn(2, " — ");
        let date_label = parts.next().unwrap_or(&e.value).trim().to_string();
        let context = parts.next().unwrap_or("").trim().to_string();
        let sort_key = ingest::parse_date_sort_key(&date_label).unwrap_or((9999, 12, 31));
        if seen.insert((sort_key.0, sort_key.1, sort_key.2, e.doc_title.clone())) {
            items.push(ChronologyItem {
                sort_key,
                date_label,
                context,
                doc_title: e.doc_title.clone(),
            });
        }
    }
    items.sort_by_key(|item| (item.sort_key, item.doc_title.clone()));
    items
}

fn select_representative_chunks(chunks: &[RetrievedChunk], limit: usize) -> Vec<&RetrievedChunk> {
    let mut by_doc: BTreeMap<i64, Vec<&RetrievedChunk>> = BTreeMap::new();
    for c in chunks {
        by_doc.entry(c.doc_id).or_default().push(c);
    }
    let mut picked: Vec<&RetrievedChunk> = Vec::new();
    let mut round = 0usize;
    while picked.len() < limit {
        let mut added_in_round = false;
        for doc_chunks in by_doc.values() {
            if let Some(chunk) = doc_chunks.get(round) {
                picked.push(*chunk);
                added_in_round = true;
                if picked.len() >= limit {
                    break;
                }
            }
        }
        if !added_in_round {
            break;
        }
        round += 1;
    }
    picked
}

fn extract_clean_lead_sentence(chunks: &[RetrievedChunk]) -> Option<String> {
    for c in chunks.iter().take(10) {
        for line in c.text.lines() {
            let trimmed = line.trim();
            if trimmed.len() >= 45 && !trimmed.to_ascii_lowercase().starts_with("document text appears") {
                let words: Vec<&str> = trimmed.split_whitespace().collect();
                if words.len() >= 8 {
                    let snippet = words.into_iter().take(36).collect::<Vec<_>>().join(" ");
                    return Some(format!("{snippet}..."));
                }
            }
        }
    }
    None
}

/// Builds a clean, well-formatted case brief with an executive overview at the top and detailed record summary at the bottom.
pub async fn build_case_brief_async(
    snapshot: BriefSnapshot,
) -> Result<(String, Vec<String>, String), String> {
    let mut first_parties: BTreeSet<String> = BTreeSet::new();
    let mut opposite_parties: BTreeSet<String> = BTreeSet::new();
    let mut sections: BTreeSet<String> = BTreeSet::new();
    let mut years: BTreeSet<String> = BTreeSet::new();

    for e in &snapshot.entries {
        match e.field.as_str() {
            "first_party" => {
                first_parties.insert(e.value.clone());
            }
            "opposite_party" => {
                opposite_parties.insert(e.value.clone());
            }
            "section" => {
                sections.insert(e.value.clone());
            }
            "year" => {
                years.insert(e.value.clone());
            }
            _ => {}
        }
    }

    let chronology = collect_sorted_chronology(&snapshot.entries);
    let rep_chunks = select_representative_chunks(&snapshot.chunks, 16);

    let mut folder_groups: BTreeMap<&'static str, Vec<&DocumentRecord>> = BTreeMap::new();
    let mut quality_alerts: Vec<String> = Vec::new();
    let mut relation_alerts: Vec<String> = Vec::new();

    for d in &snapshot.documents {
        folder_groups
            .entry(format_folder_label(&d.folder_category))
            .or_default()
            .push(d);
        if !d.quality_note.is_empty() {
            quality_alerts.push(format!("{}: {}", d.title, d.quality_note));
        }
        if !d.relation_warning.is_empty() {
            relation_alerts.push(format!("{}: {}", d.title, d.relation_warning));
        }
    }

    if snapshot.managed_auth.is_some() || snapshot.guest_trial_active {
        if !snapshot.chunks.is_empty() {
            let system_prompt = "You are a senior Indian legal chambers clerk. Produce a clean, \
                court-ready Case Brief in markdown using EXACTLY these five Roman-numeral headings in order:\n\
                **I. BRIEF CASE OVERVIEW (AT A GLANCE)** — Start directly with a concise 3 to 5 sentence executive summary explaining what the dispute/case is about, who is seeking relief against whom, key claims/offences, and current procedural posture.\n\
                **II. PARTIES & ROLES** — List actual First Party (Complainant/Petitioner/Appellant/Plaintiff) and Opposite Party (Respondent/Accused/Defendant) names only. NEVER treat document titles or filenames as party names.\n\
                **III. APPLICABLE STATUTORY SECTIONS** — List statutory sections with their Act names and brief legal relevance.\n\
                **IV. CHRONOLOGY & KEY DATES** — Present a strictly chronological timeline (earliest to latest). Every date bullet MUST state the event and cite the source document title in parentheses (e.g., `- **03.02.2021** — Consignment booked vide Docket No. 272912511 (Source: ...)`). Do NOT list bare unattributed dates.\n\
                **V. DOCUMENTARY RECORD & DETAILED CASE SUMMARY** — Group indexed files by litigation folder, note any scan-readability or unrelated-document warnings if present, and conclude with a thorough **Detailed Case Summary** synthesizing the full factual and procedural record.\n\
                Put field labels in bold. Ignore any residual scanned OCR gibberish. NEVER output internal IDs like [chunk_10] or [doc_5]. Stick strictly to facts present in the source excerpts.";

            let mut prompt = format!("MATTER TITLE: {}\n\nVERIFIED LEDGER FACTS:\n", snapshot.case_name);
            for fp in &first_parties {
                prompt.push_str(&format!("- First Party: {fp}\n"));
            }
            for op in &opposite_parties {
                prompt.push_str(&format!("- Opposite Party: {op}\n"));
            }
            for s in &sections {
                prompt.push_str(&format!("- Section: {s}\n"));
            }
            for item in chronology.iter().take(24) {
                if item.context.is_empty() {
                    prompt.push_str(&format!("- Date: {} (Source: {})\n", item.date_label, item.doc_title));
                } else {
                    prompt.push_str(&format!(
                        "- Date: {} — {} (Source: {})\n",
                        item.date_label, item.context, item.doc_title
                    ));
                }
            }
            prompt.push_str("\nINDEXED DOCUMENTS BY FOLDER:\n");
            for (folder, docs) in &folder_groups {
                for d in docs {
                    prompt.push_str(&format!(
                        "- [{}] {} (Type: {}, Quality: {})\n",
                        folder,
                        d.title,
                        format_entry_value("doc_type", &d.doc_type),
                        d.extraction_quality
                    ));
                }
            }
            if !quality_alerts.is_empty() {
                prompt.push_str("\nSCAN / OCR READABILITY ALERTS:\n");
                for a in &quality_alerts {
                    prompt.push_str(&format!("- {a}\n"));
                }
            }
            if !relation_alerts.is_empty() {
                prompt.push_str("\nPOTENTIAL UNRELATED-CASE ALERTS:\n");
                for a in &relation_alerts {
                    prompt.push_str(&format!("- {a}\n"));
                }
            }
            prompt.push_str("\nREPRESENTATIVE DOCUMENT TEXT EXCERPTS:\n");
            for (idx, c) in rep_chunks.iter().enumerate() {
                prompt.push_str(&format!("--- Excerpt {} ({}) ---\n{}\n\n", idx + 1, c.title, c.text));
            }

            let (generated, engine_label) = if let Some((bundle, oauth_cfg)) = &snapshot.managed_auth {
                llm::call_managed_ai_with_auth(bundle, oauth_cfg, "brief", system_prompt, &prompt).await?
            } else {
                llm::call_managed_ai("", "brief", system_prompt, &prompt).await?
            };
            let flagged = verify_answer(&generated, &snapshot.chunks, &[]);
            return Ok((generated, flagged, engine_label));
        }
    }

    let mut out = String::new();
    out.push_str(&format!("**CASE BRIEF — {}**\n\n", snapshot.case_name));

    out.push_str("**I. BRIEF CASE OVERVIEW (AT A GLANCE)**\n");
    if snapshot.documents.is_empty() {
        out.push_str("No documents have been ingested into this matter yet.\n\n");
    } else {
        let party_line = if !first_parties.is_empty() || !opposite_parties.is_empty() {
            let fp_str = if first_parties.is_empty() {
                "First Party (not explicitly named in OCR text)".to_string()
            } else {
                first_parties.iter().cloned().collect::<Vec<_>>().join(", ")
            };
            let op_str = if opposite_parties.is_empty() {
                "Opposite Party (not explicitly named in OCR text)".to_string()
            } else {
                opposite_parties.iter().cloned().collect::<Vec<_>>().join(", ")
            };
            format!("Matter between **{fp_str}** and **{op_str}**.")
        } else {
            format!("Matter titled **{}**.", snapshot.case_name)
        };
        let folder_summary = folder_groups
            .iter()
            .map(|(k, v)| format!("{} ({})", k, v.len()))
            .collect::<Vec<_>>()
            .join(", ");
        let sec_summary = if sections.is_empty() {
            String::new()
        } else {
            let top_secs = sections.iter().take(4).cloned().collect::<Vec<_>>().join(", ");
            format!(" Key statutory references include {top_secs}.")
        };
        let date_span = match (chronology.first(), chronology.last()) {
            (Some(a), Some(b)) if a.date_label != b.date_label => {
                format!(" Recorded chronology spans from {} to {}.", a.date_label, b.date_label)
            }
            (Some(a), _) => format!(" Key recorded date: {}.", a.date_label),
            _ => String::new(),
        };
        out.push_str(&format!(
            "{} Indexed **{} document(s)** organized across: {}.{}{}\n\n",
            party_line,
            snapshot.documents.len(),
            folder_summary,
            sec_summary,
            date_span
        ));
        if let Some(lead) = extract_clean_lead_sentence(&snapshot.chunks) {
            out.push_str(&format!("**Core Record Context:** {lead}\n\n"));
        }
        if !relation_alerts.is_empty() {
            out.push_str("**Case Integrity Advisory:**\n");
            for alert in &relation_alerts {
                out.push_str(&format!("- {alert}\n"));
            }
            out.push('\n');
        }
    }

    out.push_str("**II. PARTIES & ROLES**\n");
    if first_parties.is_empty() && opposite_parties.is_empty() {
        out.push_str("No clear litigant names could be isolated from the document cause titles (filenames are no longer treated as party names).\n\n");
    } else {
        for p in &first_parties {
            out.push_str(&format!("- **First Party:** {p}\n"));
        }
        for p in &opposite_parties {
            out.push_str(&format!("- **Opposite Party:** {p}\n"));
        }
        out.push('\n');
    }

    out.push_str("**III. APPLICABLE STATUTORY SECTIONS**\n");
    if sections.is_empty() {
        out.push_str("No statutory sections detected in ledger.\n\n");
    } else {
        for s in &sections {
            out.push_str(&format!("- **Section / Provision:** {s}\n"));
        }
        out.push('\n');
    }

    out.push_str("**IV. CHRONOLOGY & KEY DATES**\n");
    if chronology.is_empty() && years.is_empty() {
        out.push_str("No explicit dates extracted from case records.\n\n");
    } else {
        if !years.is_empty() {
            let y_list = years.iter().cloned().collect::<Vec<_>>().join(", ");
            out.push_str(&format!("- **Matter Filing Year(s):** {y_list}\n"));
        }
        for item in chronology.iter().take(20) {
            if item.context.is_empty() {
                out.push_str(&format!(
                    "- **{}** *(Source: {})*\n",
                    item.date_label, item.doc_title
                ));
            } else {
                out.push_str(&format!(
                    "- **{}** — {} *(Source: {})*\n",
                    item.date_label, item.context, item.doc_title
                ));
            }
        }
        out.push('\n');
    }

    out.push_str("**V. DOCUMENTARY RECORD & DETAILED CASE SUMMARY**\n");
    if snapshot.chunks.is_empty() {
        out.push_str("No document chunks indexed for this matter yet.\n");
    } else {
        for (folder, docs) in &folder_groups {
            out.push_str(&format!("- **Folder — {folder}:**\n"));
            for d in docs {
                let type_label = format_entry_value("doc_type", &d.doc_type);
                let mut flags = Vec::new();
                if d.extraction_quality != "good" {
                    flags.push(format!("{} OCR", d.extraction_quality));
                }
                if !d.relation_warning.is_empty() {
                    flags.push("possible unrelated case".into());
                }
                let flag_suffix = if flags.is_empty() {
                    String::new()
                } else {
                    format!(" [{}]", flags.join("; "))
                };
                out.push_str(&format!("  • {} ({}){}\n", d.title, type_label, flag_suffix));
            }
        }
        if !quality_alerts.is_empty() {
            out.push('\n');
            out.push_str("**Extraction & Scan Readability Notes:**\n");
            for q in &quality_alerts {
                out.push_str(&format!("- {q}\n"));
            }
        }
        out.push('\n');
        out.push_str("**Detailed Case Summary & Representative Excerpts:**\n\n");
        for (idx, c) in rep_chunks.iter().take(6).enumerate() {
            let clean_text = c.text.split_whitespace().collect::<Vec<_>>().join(" ");
            let snippet: String = clean_text.split_whitespace().take(65).collect::<Vec<_>>().join(" ");
            let suffix = if clean_text.split_whitespace().count() > 65 { "..." } else { "" };
            out.push_str(&format!(
                "**Excerpt {} ({}):** {}{}\n\n",
                idx + 1,
                c.title,
                snippet,
                suffix
            ));
        }
    }

    Ok((out, Vec::new(), "Deterministic Ledger Brief".into()))
}

/// Persists the generated case brief into SQLite and returns the frontend result payload.
pub fn finalize_case_brief(
    conn: &rusqlite::Connection,
    case_id: i64,
    brief_text: &str,
    flagged_unsupported: Vec<String>,
    chunk_count: usize,
    engine_label: String,
) -> Result<BriefGenerationResult, CragError> {
    let saved = save_case_brief(conn, case_id, brief_text)?;
    Ok(BriefGenerationResult {
        case_id: saved.case_id,
        brief: saved.brief,
        updated_at: saved.updated_at,
        flagged_unsupported,
        chunk_count,
        engine_label,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingest::ingest_bytes_with_vault;
    use crate::ledger::{create_case, open};

    #[tokio::test]
    async fn brief_places_overview_at_top_and_sorts_chronology_with_sources() {
        let dir = std::env::temp_dir().join(format!("lawyours_brief_test_{}", std::process::id()));
        let db_path = dir.join("test.sqlite");
        let conn = open(&db_path).unwrap();
        let case = create_case(&conn, "BT Solders vs Express Limited", "").unwrap();
        let doc_bytes = b"BEFORE THE CONSUMER COMMISSION\nBT Solders Pvt Ltd ... Complainant\nVersus\nExpress Limited ... Opposite Party\nConsignment booked on 03.02.2021 under Section 35 Consumer Protection Act. Order passed on 15.01.2023.";
        ingest_bytes_with_vault(&conn, Some(case.id), "cc51.txt", "", "CC_51_complaint.txt", doc_bytes).unwrap();
        let snapshot = prepare_brief_snapshot(&conn, case.id).unwrap();
        let (brief, _, _) = build_case_brief_async(snapshot).await.unwrap();
        let pos_overview = brief.find("**I. BRIEF CASE OVERVIEW").unwrap();
        let pos_parties = brief.find("**II. PARTIES & ROLES**").unwrap();
        let pos_chrono = brief.find("**IV. CHRONOLOGY & KEY DATES**").unwrap();
        let pos_summary = brief.find("**V. DOCUMENTARY RECORD & DETAILED CASE SUMMARY**").unwrap();
        assert!(pos_overview < pos_parties);
        assert!(pos_parties < pos_chrono);
        assert!(pos_chrono < pos_summary);
        let pos_2021 = brief.find("03.02.2021").unwrap();
        let pos_2023 = brief.find("15.01.2023").unwrap();
        assert!(pos_2021 < pos_2023);
        assert!(brief.contains("CC_51_complaint.txt"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
