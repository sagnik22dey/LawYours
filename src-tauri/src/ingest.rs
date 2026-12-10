use crate::ledger::{
    get_case, insert_chunk, insert_document, insert_ledger_entry, list_documents, LedgerError,
    NewDocumentMeta,
};
use regex::Regex;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::io::{Cursor, Read};
use std::path::Path;

pub const CHUNK_TOKENS: usize = 384;

#[derive(Debug, thiserror::Error)]
pub enum IngestError {
    #[error("unsupported file type: {0}")]
    Unsupported(String),
    #[error("read error: {0}")]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Ledger(#[from] LedgerError),
    #[error("document parse error: {0}")]
    Docx(String),
}

#[derive(Debug, Clone)]
pub struct CleanedExtraction {
    pub text: String,
    pub quality: String,
    pub note: String,
}

#[derive(Debug, Clone)]
pub struct IngestOutcome {
    pub doc_id: i64,
    pub folder_category: String,
    #[allow(dead_code)]
    pub doc_type: String,
    #[allow(dead_code)]
    pub extraction_quality: String,
    pub quality_note: String,
    pub relation_warning: String,
}

/// Computes the SHA-256 hex digest of an in-memory byte slice.
pub fn bytes_hash(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

/// Computes the SHA-256 hex digest of a file read in place.
#[allow(dead_code)]
pub fn file_hash(path: &Path) -> Result<String, IngestError> {
    let mut f = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// Infers document format from filename extension or magic bytes.
pub fn detect_extension(name_or_path: &str, bytes: &[u8]) -> String {
    let clean = name_or_path.split('?').next().unwrap_or(name_or_path);
    let ext = Path::new(clean)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if matches!(ext.as_str(), "docx" | "pdf" | "txt" | "md") {
        return ext;
    }
    if bytes.starts_with(b"%PDF-") {
        return "pdf".into();
    }
    if bytes.starts_with(b"PK\x03\x04") {
        return "docx".into();
    }
    if std::str::from_utf8(bytes).is_ok() {
        return "txt".into();
    }
    ext
}

/// Extracts plain text and page break offsets from docx, pdf, txt, or md files.
#[allow(dead_code)]
pub fn extract_text(path: &Path) -> Result<(String, Vec<usize>), IngestError> {
    let bytes = std::fs::read(path)?;
    let name = path.to_string_lossy();
    extract_text_from_bytes(&name, &bytes)
}

/// Extracts plain text and page break offsets from an in-memory document buffer.
pub fn extract_text_from_bytes(
    name_or_path: &str,
    bytes: &[u8],
) -> Result<(String, Vec<usize>), IngestError> {
    let ext = detect_extension(name_or_path, bytes);
    match ext.as_str() {
        "docx" => extract_docx_from_bytes(bytes),
        "pdf" => extract_pdf_from_bytes(bytes),
        "txt" | "md" => {
            let text = String::from_utf8_lossy(bytes).into_owned();
            Ok((text, vec![]))
        }
        other => Err(IngestError::Unsupported(other.to_string())),
    }
}

fn decode_xml_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
}

fn extract_docx_from_bytes(bytes: &[u8]) -> Result<(String, Vec<usize>), IngestError> {
    let cursor = Cursor::new(bytes);
    let mut archive = zip::ZipArchive::new(cursor).map_err(|e| IngestError::Docx(e.to_string()))?;
    let mut xml = archive
        .by_name("word/document.xml")
        .map_err(|e| IngestError::Docx(format!("missing document.xml: {e}")))?;
    let mut xml_bytes = Vec::new();
    xml.read_to_end(&mut xml_bytes)
        .map_err(|e| IngestError::Docx(e.to_string()))?;
    drop(xml);
    let raw = String::from_utf8_lossy(&xml_bytes);
    let mut out = String::with_capacity(raw.len() / 2);
    let mut para = String::new();
    let mut page_breaks: Vec<usize> = Vec::new();
    let mut tag = String::new();
    let mut in_tag = false;
    let mut active_tag = String::new();

    for ch in raw.chars() {
        if ch == '<' {
            in_tag = true;
            tag.clear();
        } else if ch == '>' && in_tag {
            in_tag = false;
            let trimmed = tag.trim();
            let self_closing = trimmed.ends_with('/');
            let is_closing = trimmed.starts_with('/');
            let clean = trimmed.trim_start_matches('/').trim_end_matches('/');
            let name = clean.split_whitespace().next().unwrap_or("");
            if is_closing {
                if name == "w:p" {
                    out.push_str(&decode_xml_entities(&para));
                    out.push('\n');
                    para.clear();
                } else if name == "w:t" || name == "w:delText" {
                    active_tag.clear();
                }
            } else {
                if name == "w:br" {
                    if clean.contains("page") {
                        page_breaks.push(out.len() + para.len());
                    }
                    para.push('\n');
                } else if name == "w:tab" {
                    para.push('\t');
                }
                if self_closing {
                    active_tag.clear();
                } else {
                    active_tag.clear();
                    active_tag.push_str(name);
                }
            }
        } else if in_tag {
            tag.push(ch);
        } else if active_tag == "w:t" || active_tag == "w:delText" {
            para.push(ch);
        }
    }

    if !para.is_empty() {
        out.push_str(&decode_xml_entities(&para));
    }
    Ok((out, page_breaks))
}

fn extract_pdf_from_bytes(bytes: &[u8]) -> Result<(String, Vec<usize>), IngestError> {
    let parsed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        pdf_extract::extract_text_from_mem(bytes)
    }));
    let out = match parsed {
        Ok(Ok(text)) => text,
        Ok(Err(e)) => return Err(IngestError::Docx(format!("pdf: {e}"))),
        Err(_) => {
            return Err(IngestError::Docx(
                "pdf parser could not decode this file (possibly malformed or encrypted)".into(),
            ))
        }
    };
    if out.trim().is_empty() {
        return Err(IngestError::Docx(
            "PDF contains no extractable text (scanned image PDFs without an embedded OCR text layer cannot be indexed)".into(),
        ));
    }
    let mut page_marks = Vec::new();
    for (idx, _) in out.match_indices('\u{c}') {
        page_marks.push(idx);
    }
    Ok((out, page_marks))
}

fn is_valid_short_legal_token(lower: &str) -> bool {
    matches!(
        lower,
        "a" | "i"
            | "in"
            | "on"
            | "at"
            | "to"
            | "of"
            | "or"
            | "as"
            | "by"
            | "is"
            | "it"
            | "be"
            | "no"
            | "no."
            | "dt"
            | "dt."
            | "cc"
            | "ia"
            | "ws"
            | "wp"
            | "os"
            | "cr"
            | "ps"
            | "fir"
            | "vs"
            | "vs."
            | "v."
            | "u/s"
            | "s."
            | "mr"
            | "mr."
            | "ms"
            | "ms."
            | "dr"
            | "dr."
            | "sh"
            | "st"
            | "1st"
            | "2nd"
            | "3rd"
            | "an"
            | "if"
            | "we"
            | "he"
            | "my"
            | "up"
            | "do"
            | "so"
            | "us"
            | "rs"
            | "rs."
            | "wb"
            | "ka"
            | "mh"
            | "dl"
            | "tn"
            | "kl"
            | "up."
            | "&"
    )
}

fn is_ocr_noise_token(token: &str) -> bool {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return false;
    }
    if trimmed.chars().all(|c| !c.is_alphanumeric()) {
        return trimmed.len() >= 2 && !matches!(trimmed, "--" | "—" | "&");
    }
    let alpha_count = trimmed.chars().filter(|c| c.is_alphabetic()).count();
    let digit_count = trimmed.chars().filter(|c| c.is_numeric()).count();
    let weird_punct = trimmed
        .chars()
        .filter(|c| matches!(c, '!' | '|' | '~' | '^' | '`' | '*' | '=' | '$'))
        .count();
    if weird_punct > 0 {
        return true;
    }
    if trimmed.contains("..") && !trimmed.ends_with("...") {
        return true;
    }
    let slash_count = trimmed.chars().filter(|&c| c == '/').count();
    if slash_count > 0 && !trimmed.eq_ignore_ascii_case("u/s") && !trimmed.eq_ignore_ascii_case("v/s") && !trimmed.eq_ignore_ascii_case("m/s") {
        let has_digits = digit_count > 0;
        let only_short_parts = trimmed.split('/').all(|p| p.len() <= 2);
        if !has_digits && only_short_parts {
            return true;
        }
    }
    let core = trimmed.trim_matches(|c: char| !c.is_alphanumeric() && c != '.');
    let lower = core.to_ascii_lowercase();
    if is_valid_short_legal_token(&lower) {
        return false;
    }
    if digit_count > 0 && alpha_count == 0 {
        return false;
    }
    if alpha_count > 0 && digit_count > 0 && core.len() >= 6 {
        let upper_or_digit = core.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '-' || c == '/');
        if upper_or_digit {
            return false;
        }
        let transitions = core
            .as_bytes()
            .windows(2)
            .filter(|w| w[0].is_ascii_alphabetic() != w[1].is_ascii_alphabetic())
            .count();
        if transitions >= 3 {
            return true;
        }
    }
    if core.len() <= 2 && alpha_count > 0 && digit_count == 0 {
        return true;
    }
    if core.len() >= 4 && alpha_count >= 3 && digit_count == 0 {
        let vowels = core
            .chars()
            .filter(|c| matches!(c.to_ascii_lowercase(), 'a' | 'e' | 'i' | 'o' | 'u' | 'y'))
            .count();
        if vowels == 0 && !core.chars().all(|c| c.is_ascii_uppercase()) {
            return true;
        }
    }
    false
}

fn is_readable_word_token(token: &str) -> bool {
    if is_ocr_noise_token(token) {
        return false;
    }
    let core = token.trim_matches(|c: char| !c.is_alphanumeric());
    if core.len() < 2 {
        return is_valid_short_legal_token(&core.to_ascii_lowercase());
    }
    core.chars().any(|c| c.is_alphanumeric())
}

fn clean_line_tokens(line: &str) -> Option<(String, usize, usize)> {
    let tokens: Vec<&str> = line.split_whitespace().collect();
    if tokens.is_empty() {
        return None;
    }
    let noise_flags: Vec<bool> = tokens.iter().map(|t| is_ocr_noise_token(t)).collect();
    let total = tokens.len();
    let noise_count = noise_flags.iter().filter(|&&b| b).count();

    if total >= 4 && (noise_count * 100 / total) >= 55 {
        let mut best_start = None;
        for idx in 0..total {
            if !noise_flags[idx] {
                let run = noise_flags[idx..]
                    .iter()
                    .take_while(|&&is_noise| !is_noise)
                    .count();
                if run >= 4 {
                    best_start = Some(idx);
                    break;
                }
            }
        }
        if let Some(start) = best_start {
            let kept = tokens[start..].join(" ");
            let kept_readable = tokens[start..]
                .iter()
                .filter(|t| is_readable_word_token(t))
                .count();
            return Some((kept, kept_readable, start));
        }
        return None;
    }

    let mut start_trim = 0usize;
    if total >= 6 {
        let leading_noise = noise_flags.iter().take_while(|&&n| n).count();
        if leading_noise >= 3 {
            start_trim = leading_noise;
        } else {
            let mut noisy_prefix_len = 0usize;
            let mut prefix_noise = 0usize;
            for (idx, &is_noise) in noise_flags.iter().enumerate().take(18) {
                if is_noise {
                    prefix_noise += 1;
                }
                if idx >= 5 && (prefix_noise * 100 / (idx + 1)) >= 60 {
                    noisy_prefix_len = idx + 1;
                }
            }
            if noisy_prefix_len >= 6 {
                let mut advance = noisy_prefix_len;
                while advance < total && noise_flags[advance] {
                    advance += 1;
                }
                if total - advance >= 3 {
                    start_trim = advance;
                }
            }
        }
    }

    let slice = &tokens[start_trim..];
    let mut cleaned_tokens = Vec::with_capacity(slice.len());
    let mut dropped_here = start_trim;
    let mut i = 0usize;
    while i < slice.len() {
        if noise_flags[start_trim + i] {
            let run = noise_flags[(start_trim + i)..]
                .iter()
                .take_while(|&&n| n)
                .count();
            if run >= 3 {
                dropped_here += run;
                i += run;
                continue;
            }
        }
        cleaned_tokens.push(slice[i]);
        i += 1;
    }

    if cleaned_tokens.is_empty() {
        return None;
    }
    let readable = cleaned_tokens
        .iter()
        .filter(|t| is_readable_word_token(t))
        .count();
    Some((cleaned_tokens.join(" "), readable, dropped_here))
}

/// Sanitizes extracted document text by filtering scanned OCR garbage while preserving legal prose and structure.
pub fn clean_extracted_text(raw: &str) -> CleanedExtraction {
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n").replace('\u{000c}', "\n");
    let mut out_lines: Vec<String> = Vec::new();
    let mut total_tokens = 0usize;
    let mut readable_tokens = 0usize;
    let mut dropped_tokens = 0usize;

    for raw_line in normalized.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let raw_count = trimmed.split_whitespace().count();
        total_tokens += raw_count;
        match clean_line_tokens(trimmed) {
            Some((cleaned, readable, dropped)) => {
                readable_tokens += readable;
                dropped_tokens += dropped;
                out_lines.push(cleaned);
            }
            None => {
                dropped_tokens += raw_count;
            }
        }
    }

    let cleaned_text = out_lines.join("\n");
    let readable_ratio = if total_tokens == 0 {
        0.0
    } else {
        readable_tokens as f64 / total_tokens as f64
    };
    let dropped_pct = if total_tokens == 0 {
        100
    } else {
        (dropped_tokens * 100) / total_tokens
    };

    if readable_tokens < 15 || readable_ratio < 0.48 {
        let fallback = if cleaned_text.trim().is_empty() {
            "Document text appears heavily degraded or scanned without a clear OCR text layer.".to_string()
        } else {
            cleaned_text
        };
        return CleanedExtraction {
            text: fallback,
            quality: "low".into(),
            note: format!(
                "Low text readability ({readable_tokens} readable words, ~{dropped_pct}% OCR noise filtered). Original scan may be blurred or image-based."
            ),
        };
    }

    if dropped_pct >= 12 || readable_ratio < 0.78 {
        return CleanedExtraction {
            text: cleaned_text,
            quality: "partial".into(),
            note: format!(
                "Scanned OCR noise filtered (~{dropped_pct}% garbled stamp/header fragments removed). Verify critical figures against the original file."
            ),
        };
    }

    CleanedExtraction {
        text: cleaned_text,
        quality: "good".into(),
        note: String::new(),
    }
}

/// Splits extracted text into paragraph-aligned chunks sized for small-context models.
pub fn chunk_text(text: &str) -> Vec<(usize, String)> {
    let mut chunks = Vec::new();
    let mut current = String::new();
    let mut seq = 0usize;
    for para in text.split('\n') {
        let para = para.trim();
        if para.is_empty() {
            continue;
        }
        if current.chars().count() + para.chars().count() + 1 > CHUNK_TOKENS * 4 && !current.is_empty() {
            chunks.push((seq, current.trim().to_string()));
            seq += 1;
            current.clear();
        }
        current.push_str(para);
        current.push('\n');
    }
    if !current.trim().is_empty() {
        chunks.push((seq, current.trim().to_string()));
    }
    chunks
}

/// Maps any document type identifier to one of the nine canonical Indian litigation folders.
pub fn folder_for_doc_type(doc_type: &str) -> &'static str {
    match doc_type {
        "complaint_138"
        | "complaint_petition"
        | "complaint_consumer"
        | "mutual_divorce_13b"
        | "maintenance_125"
        | "writ_petition"
        | "plaint"
        | "appeal_revision" => "petitions_complaints",
        "written_statement" | "reply_objection" => "written_statements_replies",
        "bail_438" | "bail_application" | "interlocutory_application" | "injunction_144" => {
            "applications_ia_bail"
        }
        "demand_notice_138" | "notice_produce_docs" | "legal_notice" => "notices",
        "fir" | "chargesheet" => "fir_investigation",
        "court_order" | "judgment" => "court_orders",
        "list_of_documents" | "evidence_exhibit" => "evidence_lists",
        "affidavit" | "power_of_attorney" | "vakalatnama" => "affidavits_poa",
        _ => "other",
    }
}

/// Infers the specific Indian legal document type and canonical folder from filename and cleaned text.
pub fn classify_document(path: &Path, text: &str) -> (&'static str, &'static str) {
    let doc_type = guess_doc_type(path, text);
    (doc_type, folder_for_doc_type(doc_type))
}

/// Infers the Indian legal document type from filename patterns and body headings.
pub fn guess_doc_type(path: &Path, text: &str) -> &'static str {
    let head: String = text.chars().take(2500).collect::<String>().to_lowercase();
    let lower = text.to_lowercase();
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();

    if stem.contains("list of doc")
        || stem.contains("documents produced")
        || head.contains("list of documents")
    {
        return "list_of_documents";
    }
    if stem.contains("notice")
        || head.contains("notice to produce")
        || head.contains("notice of produce")
        || head.contains("notice under order")
    {
        if stem.contains("138") || head.contains("section 138") {
            return "demand_notice_138";
        }
        if stem.contains("produce") || head.contains("produce") {
            return "notice_produce_docs";
        }
        return "legal_notice";
    }
    if stem.starts_with("ws ")
        || stem.contains("ws petition")
        || stem.contains("written statement")
        || head.contains("written statement")
    {
        return "written_statement";
    }
    if stem.contains("rejoinder")
        || stem.contains("objection")
        || stem.contains("counter")
        || stem.contains("reply")
        || head.contains("written version")
        || head.contains("counter affidavit")
    {
        return "reply_objection";
    }
    if stem.starts_with("ia ")
        || stem.contains(" ia ")
        || stem.contains("interlocutory")
        || head.contains("interlocutory application")
    {
        return "interlocutory_application";
    }
    if stem.starts_with("438") || head.contains("anticipatory bail") || head.contains("section 438") {
        return "bail_438";
    }
    if stem.contains("bail") || head.contains("bail application") || head.contains("section 439") {
        return "bail_application";
    }
    if stem.starts_with("144") || head.contains("section 144") || stem.contains("injunction") {
        return "injunction_144";
    }
    if stem.contains("fir")
        || stem.contains("f.i.r")
        || head.contains("first information report")
    {
        return "fir";
    }
    if stem.contains("chargesheet")
        || stem.contains("charge sheet")
        || head.contains("final report")
    {
        return "chargesheet";
    }
    if stem.contains("power of attorney")
        || stem.contains("poa")
        || head.contains("power of attorney")
    {
        return "power_of_attorney";
    }
    if stem.contains("vakalatnama") || head.contains("vakalatnama") {
        return "vakalatnama";
    }
    if stem.contains("affidavit") || head.contains("solemnly affirm") || head.contains("affidavit") {
        return "affidavit";
    }
    if stem.contains("judgment")
        || stem.contains("judgement")
        || head.contains("judgment")
    {
        return "judgment";
    }
    if stem.contains("order") || head.contains("court order") || head.contains("daily order") {
        return "court_order";
    }
    if stem.contains("writ") || head.contains("writ petition") {
        return "writ_petition";
    }
    if stem.starts_with("138") || head.contains("negotiable instruments act") {
        return "complaint_138";
    }
    if stem.starts_with("13b") || head.contains("section 13b") {
        return "mutual_divorce_13b";
    }
    if stem.starts_with("125") || stem.starts_with("127") {
        return "maintenance_125";
    }
    if stem.contains("complaint")
        || head.contains("consumer dispute")
        || head.contains("complaint under section 35")
    {
        if head.contains("consumer") {
            return "complaint_consumer";
        }
        return "complaint_petition";
    }
    if stem.contains("plaint") || head.contains("plaint") {
        return "plaint";
    }
    if stem.contains("appeal") || stem.contains("revision") {
        return "appeal_revision";
    }
    if lower.contains("exhibit") || lower.contains("annexure") || lower.contains("invoice") {
        return "evidence_exhibit";
    }
    "unknown"
}

fn is_document_title_noise(candidate: &str) -> bool {
    let lower = candidate.to_ascii_lowercase();
    let blocked = [
        "complaint",
        "petition",
        "notice",
        "produce",
        "document",
        "written statement",
        "ws ",
        "application",
        "affidavit",
        "order",
        "exhibit",
        "annexure",
        "part ",
        "list of",
        "civil procedure",
        "consumer",
        "commission",
        "hon'ble",
        "court",
        "under order",
        "under section",
        "opp. side",
        "opposite party",
        "complainant",
        "petitioner",
        "respondent",
        "appellant",
        "defendant",
        "plaintiff",
        "accused",
        "between",
        "versus",
        "cc ",
        "ia ",
        "wp ",
        "fir",
    ];
    if blocked.iter().any(|b| lower.contains(b)) {
        return true;
    }
    let words: Vec<&str> = candidate.split_whitespace().collect();
    if words.is_empty() || words.len() > 10 {
        return true;
    }
    let alpha_chars = candidate.chars().filter(|c| c.is_alphabetic()).count();
    alpha_chars < 3 || candidate.chars().next().map(|c| c.is_numeric()).unwrap_or(false)
}

fn clean_party_candidate(raw: &str) -> Option<String> {
    let role_strip = Regex::new(
        r"(?i)\b(complainant|petitioner|appellant|plaintiff|applicant|claimant|decree\s+holder|opposite\s+party|opposite\s+parties|respondent|accused|defendant|judgment\s+debtor|versus|v/s|vs\.?|between|and|through)\b.*$",
    )
    .unwrap();
    let mut s = role_strip.replace(raw, "").to_string();
    s = s
        .trim_matches(|c: char| !c.is_alphanumeric() && c != ')' && c != '.')
        .replace("...", "")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let prefix_num = Regex::new(r"^\d+[\.\)]\s*").unwrap();
    s = prefix_num.replace(&s, "").trim().to_string();
    if s.len() < 3 || s.len() > 90 || is_document_title_noise(&s) {
        return None;
    }
    Some(s)
}

fn push_unique_party(target: &mut Vec<String>, candidate: String) {
    let lower = candidate.to_ascii_lowercase();
    if !target.iter().any(|existing| existing.to_ascii_lowercase() == lower) {
        target.push(candidate);
    }
}

/// Extracts actual litigant names and roles from legal cause titles and pleading headers.
pub fn extract_parties_from_text(text: &str, filename_stem: &str) -> (Vec<String>, Vec<String>) {
    let mut first_parties: Vec<String> = Vec::new();
    let mut opposite_parties: Vec<String> = Vec::new();
    let head: String = text.chars().take(5000).collect();

    let inline_first_re = Regex::new(
        r"(?im)^(.{3,85}?)\s*(?:\.\.\.|[-–—])?\s*\(?(?:complainant|petitioner|appellant|plaintiff|applicant|claimant)\)?\s*$",
    )
    .unwrap();
    let inline_opp_re = Regex::new(
        r"(?im)^(.{3,85}?)\s*(?:\.\.\.|[-–—])?\s*\(?(?:opposite\s+part(?:y|ies)|respondent|accused|defendant)\)?\s*$",
    )
    .unwrap();

    for cap in inline_first_re.captures_iter(&head).take(4) {
        if let Some(m) = cap.get(1).and_then(|g| clean_party_candidate(g.as_str())) {
            push_unique_party(&mut first_parties, m);
        }
    }
    for cap in inline_opp_re.captures_iter(&head).take(4) {
        if let Some(m) = cap.get(1).and_then(|g| clean_party_candidate(g.as_str())) {
            push_unique_party(&mut opposite_parties, m);
        }
    }

    let lines: Vec<&str> = head.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    for (idx, line) in lines.iter().enumerate() {
        let lower = line.to_ascii_lowercase();
        let is_first_marker = lower.contains("complainant")
            || lower.contains("petitioner")
            || lower.contains("appellant")
            || lower.contains("plaintiff");
        let is_opp_marker = lower.contains("opposite party")
            || lower.contains("opposite parties")
            || lower.contains("respondent")
            || lower.contains("accused")
            || lower.contains("defendant");

        if is_first_marker && first_parties.len() < 3 {
            if let Some(c) = clean_party_candidate(line) {
                push_unique_party(&mut first_parties, c);
            } else if idx > 0 {
                if let Some(prev) = clean_party_candidate(lines[idx - 1]) {
                    push_unique_party(&mut first_parties, prev);
                }
            }
        }
        if is_opp_marker && opposite_parties.len() < 3 {
            if let Some(c) = clean_party_candidate(line) {
                push_unique_party(&mut opposite_parties, c);
            } else if idx > 0 {
                if let Some(prev) = clean_party_candidate(lines[idx - 1]) {
                    push_unique_party(&mut opposite_parties, prev);
                }
            }
        }
    }

    let versus_re = Regex::new(r"(?im)^(.{3,70}?)\s+(?:vs\.?|v/s|versus)\s+(.{3,70}?)$").unwrap();
    for cap in versus_re.captures_iter(&head).take(2) {
        if let Some(lhs) = cap.get(1).and_then(|g| clean_party_candidate(g.as_str())) {
            push_unique_party(&mut first_parties, lhs);
        }
        if let Some(rhs) = cap.get(2).and_then(|g| clean_party_candidate(g.as_str())) {
            push_unique_party(&mut opposite_parties, rhs);
        }
    }

    if first_parties.is_empty() && opposite_parties.is_empty() {
        if let Some(cap) = versus_re.captures(filename_stem) {
            if let Some(lhs) = cap.get(1).and_then(|g| clean_party_candidate(g.as_str())) {
                push_unique_party(&mut first_parties, lhs);
            }
            if let Some(rhs) = cap.get(2).and_then(|g| clean_party_candidate(g.as_str())) {
                push_unique_party(&mut opposite_parties, rhs);
            }
        }
    }

    (first_parties, opposite_parties)
}

/// Extracts filing year and explicit statutory section citations from filename and body text.
pub fn parse_filename_metadata(path: &Path) -> (Vec<String>, Vec<String>, Option<i64>) {
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
    let year = Regex::new(r"\b(20\d{2}|19\d{2})\b")
        .ok()
        .and_then(|re| re.captures(stem))
        .and_then(|c| c.get(1))
        .and_then(|m| m.as_str().parse::<i64>().ok());

    let mut sections = Vec::new();
    let explicit_sec_re =
        Regex::new(r"(?i)\b(?:Sec\.?|Section|u/s)\s*(\d{1,4}[A-Z]?(?:\(\d+\))?)\b").unwrap();
    for cap in explicit_sec_re.captures_iter(stem) {
        if let Some(m) = cap.get(1) {
            let s = m.as_str().trim().to_string();
            if !sections.contains(&s) {
                sections.push(s);
            }
        }
    }
    if sections.is_empty() {
        let leading_known_re = Regex::new(r"^\s*(138|13B|438|439|144|125|127|302|420|498A)\b").unwrap();
        if let Some(cap) = leading_known_re.captures(stem) {
            if let Some(m) = cap.get(1) {
                sections.push(m.as_str().trim().to_string());
            }
        }
    }
    (Vec::new(), sections, year)
}

fn normalize_section_citation(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Extracts statutory sections and Order/Rule citations along with Act names from legal text.
pub fn extract_sections_from_text(text: &str) -> Vec<String> {
    let sec_re = Regex::new(
        r"(?i)\b(?:Section|Sec\.?|u/s)\s+(\d{1,4}[A-Z]?(?:\(\d+\))?(?:\s+(?:of\s+(?:the\s+)?)?(?:IPC|CrPC|BNS|BNSS|BSA|NI\s+Act|CPC|HMA|Evidence\s+Act|Consumer\s+Protection\s+Act|Arbitration\s+Act|Civil\s+Procedure\s+Code))?)",
    )
    .unwrap();
    let order_re = Regex::new(
        r"(?i)\b(Order\s+[IVXLCDM\d]+\s+Rule\s+\d+(?:\s+(?:of\s+(?:the\s+)?)?(?:CPC|Civil\s+Procedure\s+Code))?)",
    )
    .unwrap();
    let article_re = Regex::new(r"(?i)\b(Article\s+\d{1,3}[A-Z]?)\b").unwrap();

    let mut found = Vec::new();
    for cap in sec_re.captures_iter(text).take(16) {
        if let Some(m) = cap.get(1) {
            let s = normalize_section_citation(m.as_str());
            if !s.is_empty() && !found.iter().any(|x: &String| x.eq_ignore_ascii_case(&s)) {
                found.push(s);
            }
        }
    }
    for cap in order_re.captures_iter(text).take(8) {
        if let Some(m) = cap.get(1) {
            let s = normalize_section_citation(m.as_str());
            if !s.is_empty() && !found.iter().any(|x: &String| x.eq_ignore_ascii_case(&s)) {
                found.push(s);
            }
        }
    }
    for cap in article_re.captures_iter(text).take(8) {
        if let Some(m) = cap.get(1) {
            let s = normalize_section_citation(m.as_str());
            if !s.is_empty() && !found.iter().any(|x: &String| x.eq_ignore_ascii_case(&s)) {
                found.push(s);
            }
        }
    }
    found
}

fn month_name_to_num(mon: &str) -> Option<u32> {
    match mon.to_ascii_lowercase().get(..3).unwrap_or("") {
        "jan" => Some(1),
        "feb" => Some(2),
        "mar" => Some(3),
        "apr" => Some(4),
        "may" => Some(5),
        "jun" => Some(6),
        "jul" => Some(7),
        "aug" => Some(8),
        "sep" => Some(9),
        "oct" => Some(10),
        "nov" => Some(11),
        "dec" => Some(12),
        _ => None,
    }
}

/// Parses an Indian or ISO date string into a sortable `(year, month, day)` key.
pub fn parse_date_sort_key(date_str: &str) -> Option<(i32, u32, u32)> {
    let trimmed = date_str.trim();
    let dmy = Regex::new(r"^(\d{1,2})[./-](\d{1,2})[./-]((?:19|20)\d{2})$").unwrap();
    if let Some(c) = dmy.captures(trimmed) {
        let d: u32 = c.get(1)?.as_str().parse().ok()?;
        let m: u32 = c.get(2)?.as_str().parse().ok()?;
        let y: i32 = c.get(3)?.as_str().parse().ok()?;
        if (1..=31).contains(&d) && (1..=12).contains(&m) && (1950..=2035).contains(&y) {
            return Some((y, m, d));
        }
        return None;
    }
    let ymd = Regex::new(r"^((?:19|20)\d{2})[./-](\d{1,2})[./-](\d{1,2})$").unwrap();
    if let Some(c) = ymd.captures(trimmed) {
        let y: i32 = c.get(1)?.as_str().parse().ok()?;
        let m: u32 = c.get(2)?.as_str().parse().ok()?;
        let d: u32 = c.get(3)?.as_str().parse().ok()?;
        if (1..=31).contains(&d) && (1..=12).contains(&m) && (1950..=2035).contains(&y) {
            return Some((y, m, d));
        }
        return None;
    }
    let named = Regex::new(r"^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+((?:19|20)\d{2})$").unwrap();
    if let Some(c) = named.captures(trimmed) {
        let d: u32 = c.get(1)?.as_str().parse().ok()?;
        let m: u32 = month_name_to_num(c.get(2)?.as_str())?;
        let y: i32 = c.get(3)?.as_str().parse().ok()?;
        if (1..=31).contains(&d) && (1950..=2035).contains(&y) {
            return Some((y, m, d));
        }
    }
    None
}

fn snippet_for_date(text: &str, start: usize, end: usize) -> String {
    let mut left = start;
    while left > 0 {
        let prev = text[..left].chars().next_back();
        match prev {
            Some('\n') | Some('.') | Some(';') => {
                if left < start && text[left..].starts_with("Dt.") {
                    left -= 1;
                    continue;
                }
                break;
            }
            Some(c) => {
                if start - left > 70 {
                    break;
                }
                left -= c.len_utf8();
            }
            None => break,
        }
    }
    let mut right = end;
    while right < text.len() {
        let next = text[right..].chars().next();
        match next {
            Some('\n') | Some(';') => break,
            Some('.') => {
                let rest = &text[right + 1..];
                if rest.starts_with(' ') || rest.is_empty() {
                    break;
                }
                right += 1;
            }
            Some(c) => {
                if right - end > 75 {
                    break;
                }
                right += c.len_utf8();
            }
            None => break,
        }
    }
    let raw_ctx = text[left..right].trim();
    let cleaned_words: Vec<&str> = raw_ctx
        .split_whitespace()
        .filter(|w| !is_ocr_noise_token(w))
        .take(14)
        .collect();
    cleaned_words.join(" ")
}

/// Extracts validated dates along with concise surrounding event context for ledger chronology.
pub fn extract_dates_with_context(text: &str) -> Vec<(String, String)> {
    let re = Regex::new(
        r"(?i)(?:Dt\.?\s*)?\b(\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*,?\s+(?:19|20)\d{2})\b",
    )
    .unwrap();
    let mut seen_keys: HashSet<(i32, u32, u32)> = HashSet::new();
    let mut out: Vec<(String, String)> = Vec::new();
    for cap in re.captures_iter(text) {
        if let Some(m) = cap.get(1) {
            let date_str = m.as_str().trim().to_string();
            if let Some(key) = parse_date_sort_key(&date_str) {
                if seen_keys.insert(key) {
                    let ctx = snippet_for_date(text, m.start(), m.end());
                    let entry = if ctx.len() > date_str.len() + 4 {
                        format!("{date_str} — {ctx}")
                    } else {
                        date_str.clone()
                    };
                    out.push((date_str, entry));
                    if out.len() >= 12 {
                        break;
                    }
                }
            }
        }
    }
    out
}

fn extract_case_identifiers(text: &str) -> HashSet<String> {
    let re = Regex::new(
        r"(?i)\b(CC|C\.C\.|WP|W\.P\.|IA|I\.A\.|OS|O\.S\.|CR|CRL\.?P?|FIR|F\.I\.R\.|CS|C\.S\.|MA|M\.A\.)\s*(?:No\.?\s*)?(\d{1,6})(?:[/\-]((?:19|20)\d{2}))?",
    )
    .unwrap();
    let mut ids = HashSet::new();
    for cap in re.captures_iter(text) {
        let prefix = cap
            .get(1)
            .map(|m| m.as_str().replace('.', "").to_ascii_uppercase())
            .unwrap_or_default();
        let num = cap.get(2).map(|m| m.as_str()).unwrap_or_default();
        if !prefix.is_empty() && !num.is_empty() {
            ids.insert(format!("{prefix}:{num}"));
        }
    }
    ids
}

fn salient_tokens(text: &str) -> HashSet<String> {
    let stop = [
        "petition", "complaint", "notice", "order", "court", "document", "documents",
        "opposite", "party", "parties", "complainant", "petitioner", "respondent",
        "section", "under", "matter", "case", "file", "files", "state", "india",
        "limited", "private", "between", "versus", "before", "honble", "default",
        "chambers", "ingest", "orders", "client", "memos", "place",
    ];
    text.split(|c: char| !c.is_alphanumeric())
        .map(|w| w.trim().to_ascii_lowercase())
        .filter(|w| w.len() >= 4 && !stop.contains(&w.as_str()))
        .collect()
}

/// Checks whether a newly ingested document appears unrelated to the active case matter and existing documents.
pub fn assess_case_relation(
    conn: &rusqlite::Connection,
    case_id: Option<i64>,
    current_source_path: &str,
    title: &str,
    text: &str,
    doc_parties: &[String],
) -> String {
    let Some(cid) = case_id else {
        return String::new();
    };
    let case_row = match get_case(conn, cid) {
        Ok(Some(c)) => c,
        _ => return String::new(),
    };
    let existing_docs = list_documents(conn, Some(cid)).unwrap_or_default();
    let peer_docs: Vec<_> = existing_docs
        .into_iter()
        .filter(|d| d.source_path != current_source_path)
        .collect();

    let doc_ids = extract_case_identifiers(&format!("{title}\n{}", text.chars().take(2500).collect::<String>()));
    let mut case_ref_text = format!("{} {}", case_row.name, case_row.notes);
    let mut case_party_tokens: HashSet<String> = salient_tokens(&case_row.name);
    for d in &peer_docs {
        case_ref_text.push(' ');
        case_ref_text.push_str(&d.title);
        for p in &d.party_names {
            case_ref_text.push(' ');
            case_ref_text.push_str(p);
            case_party_tokens.extend(salient_tokens(p));
        }
    }
    let case_ids = extract_case_identifiers(&case_ref_text);
    let doc_tokens = salient_tokens(&format!("{title}\n{}", text.chars().take(2500).collect::<String>()));
    let doc_party_tokens: HashSet<String> = doc_parties.iter().flat_map(|p| salient_tokens(p)).collect();

    let id_overlap = !doc_ids.is_empty() && !case_ids.is_empty() && doc_ids.intersection(&case_ids).next().is_some();
    let party_overlap = !doc_party_tokens.is_empty()
        && !case_party_tokens.is_empty()
        && doc_party_tokens.intersection(&case_party_tokens).next().is_some();
    let token_overlap = doc_tokens.intersection(&case_party_tokens).count();

    if peer_docs.is_empty() {
        if !case_party_tokens.is_empty()
            && token_overlap == 0
            && !doc_party_tokens.is_empty()
            && !id_overlap
        {
            return format!(
                "Possible mismatch: Document parties ({}) do not match matter title '{}'.",
                doc_parties.join(" vs "),
                case_row.name
            );
        }
        return String::new();
    }

    if id_overlap || party_overlap || token_overlap >= 2 {
        return String::new();
    }

    if !doc_ids.is_empty() && !case_ids.is_empty() {
        let doc_id_list: Vec<String> = doc_ids.into_iter().take(2).collect();
        let case_id_list: Vec<String> = case_ids.into_iter().take(2).collect();
        return format!(
            "Possible unrelated case: references {} while this matter tracks {} with no overlapping parties.",
            doc_id_list.join(", "),
            case_id_list.join(", ")
        );
    }

    if !doc_party_tokens.is_empty() && !case_party_tokens.is_empty() && token_overlap == 0 {
        return format!(
            "Possible unrelated file: detected parties ({}) have no overlap with '{}'.",
            doc_parties.join(", "),
            case_row.name
        );
    }

    String::new()
}

/// Reads a case file in place, extracts text and metadata, chunks it, and populates the ledger.
#[allow(dead_code)]
pub fn ingest_file(
    conn: &rusqlite::Connection,
    case_id: Option<i64>,
    path: &Path,
) -> Result<i64, IngestError> {
    let bytes = std::fs::read(path)?;
    let title = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("untitled")
        .to_string();
    ingest_bytes(conn, case_id, &path.to_string_lossy(), &title, &bytes)
}

/// Extracts, cleans, classifies, chunks, and indexes document bytes into SQLite with optional vault path.
pub fn ingest_bytes(
    conn: &rusqlite::Connection,
    case_id: Option<i64>,
    source_path: &str,
    title: &str,
    bytes: &[u8],
) -> Result<i64, IngestError> {
    let outcome = ingest_bytes_with_vault(conn, case_id, source_path, "", title, bytes)?;
    Ok(outcome.doc_id)
}

/// Extracts, cleans, classifies, checks case relevance, chunks, and stores document metadata with vault path.
pub fn ingest_bytes_with_vault(
    conn: &rusqlite::Connection,
    case_id: Option<i64>,
    source_path: &str,
    vault_path: &str,
    title: &str,
    bytes: &[u8],
) -> Result<IngestOutcome, IngestError> {
    let hash = bytes_hash(bytes);
    let (raw_text, _pages) = extract_text_from_bytes(title, bytes)?;
    let cleaned = clean_extracted_text(&raw_text);
    let meta_path = Path::new(title);
    let stem = meta_path.file_stem().and_then(|s| s.to_str()).unwrap_or(title);
    let (doc_type, folder_category) = classify_document(meta_path, &cleaned.text);
    let (_, mut sections, year) = parse_filename_metadata(meta_path);

    let (first_parties, opposite_parties) = extract_parties_from_text(&cleaned.text, stem);
    let mut all_parties = first_parties.clone();
    for op in &opposite_parties {
        if !all_parties.iter().any(|p| p.eq_ignore_ascii_case(op)) {
            all_parties.push(op.clone());
        }
    }

    for s in extract_sections_from_text(&cleaned.text) {
        if !sections.iter().any(|x| x.eq_ignore_ascii_case(&s)) {
            sections.push(s);
        }
    }

    let relation_warning =
        assess_case_relation(conn, case_id, source_path, title, &cleaned.text, &all_parties);

    let doc_id = insert_document(
        conn,
        &NewDocumentMeta {
            case_id,
            source_path,
            vault_path,
            folder_category,
            doc_type,
            title,
            party_names: &all_parties,
            sections: &sections,
            year,
            file_hash: &hash,
            extraction_quality: &cleaned.quality,
            quality_note: &cleaned.note,
            relation_warning: &relation_warning,
        },
    )?;

    let chunks = chunk_text(&cleaned.text);
    let mut first_chunk_id: Option<i64> = None;
    let mut doc_dates_count = 0usize;
    let mut seen_date_keys: HashSet<(i32, u32, u32)> = HashSet::new();

    for (seq, chunk) in chunks {
        let chunk_id = insert_chunk(conn, doc_id, seq as i64, &chunk, None)?;
        if first_chunk_id.is_none() {
            first_chunk_id = Some(chunk_id);
        }
        if doc_dates_count < 10 {
            for (raw_date, contextual_date) in extract_dates_with_context(&chunk) {
                if let Some(dk) = parse_date_sort_key(&raw_date) {
                    if seen_date_keys.insert(dk) {
                        insert_ledger_entry(conn, doc_id, "key_date", &contextual_date, Some(chunk_id), 0.92)?;
                        doc_dates_count += 1;
                        if doc_dates_count >= 10 {
                            break;
                        }
                    }
                }
            }
        }
        for s in extract_sections_from_text(&chunk) {
            insert_ledger_entry(conn, doc_id, "section", &s, Some(chunk_id), 0.95)?;
        }
    }

    if let Some(cid) = first_chunk_id {
        for fp in &first_parties {
            insert_ledger_entry(conn, doc_id, "first_party", fp, Some(cid), 0.9)?;
        }
        for op in &opposite_parties {
            insert_ledger_entry(conn, doc_id, "opposite_party", op, Some(cid), 0.9)?;
        }
        for s in &sections {
            insert_ledger_entry(conn, doc_id, "section", s, Some(cid), 1.0)?;
        }
        if let Some(y) = year {
            insert_ledger_entry(conn, doc_id, "year", &y.to_string(), Some(cid), 1.0)?;
        }
        insert_ledger_entry(conn, doc_id, "doc_type", doc_type, Some(cid), 1.0)?;
    }

    Ok(IngestOutcome {
        doc_id,
        folder_category: folder_category.to_string(),
        doc_type: doc_type.to_string(),
        extraction_quality: cleaned.quality,
        quality_note: cleaned.note,
        relation_warning,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ledger::{create_case, list_chunks, open};
    use std::io::Write;

    fn build_minimal_docx(document_xml: &str) -> Vec<u8> {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut buf);
            let options = zip::write::SimpleFileOptions::default();
            zip.start_file("word/document.xml", options).unwrap();
            zip.write_all(document_xml.as_bytes()).unwrap();
            zip.finish().unwrap();
        }
        buf.into_inner()
    }

    #[test]
    fn extracts_multibyte_utf8_docx_without_panicking() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:r><w:t xml:space="preserve">“Petitioner’s claim” — ₹50,000 &amp; न्यायालय</w:t></w:r></w:p>
            <w:p><w:r><w:t>Section 438 CrPC bail application</w:t></w:r></w:p>
          </w:body>
        </w:document>"#;
        let bytes = build_minimal_docx(xml);
        let (text, _) = extract_text_from_bytes("sample.docx", &bytes).unwrap();
        assert!(text.contains("“Petitioner’s claim” — ₹50,000 & न्यायालय"));
        assert!(text.contains("Section 438 CrPC bail application"));
    }

    #[test]
    fn rejects_malformed_pdf_without_panicking() {
        let res = extract_text_from_bytes("broken.pdf", b"%PDF-1.4\n%%%corrupt-stream");
        assert!(res.is_err());
    }

    #[test]
    fn filters_ocr_garbled_prefix_while_keeping_meaningful_prose() {
        let raw = "t/ m Li Dl..t Co M ot tet Pu LD Pr fls ST w!' ocumtA7 Ta 7 I Ad Ack u IT- dt !1o t- dt 1 -Ca Adust\nBT SOLDERS PVT LTD No 11, AECS Layout, Bangalore 560 094\nBooked vide Docket No. 272912511 Dt.03.02.2021 for delivery of goods.";
        let cleaned = clean_extracted_text(raw);
        assert!(!cleaned.text.contains("ocumtA7"));
        assert!(!cleaned.text.contains("Dl..t"));
        assert!(cleaned.text.contains("BT SOLDERS PVT LTD"));
        assert!(cleaned.text.contains("Dt.03.02.2021"));
    }

    #[test]
    fn never_extracts_document_filenames_as_party_names() {
        let path = Path::new("CC 51 & 52 list of Documents produced in the Court part 1.pdf");
        let text = "BEFORE THE CONSUMER DISPUTES COMMISSION\nBT Solders Pvt Ltd ... Complainant\nVersus\nExpress Limited, Mysuru ... Opposite Party\nNotice under Order XI Rule 12 CPC.";
        let (doc_type, folder) = classify_document(path, text);
        assert_eq!(doc_type, "list_of_documents");
        assert_eq!(folder, "evidence_lists");
        let (first, opp) = extract_parties_from_text(text, "CC 51 & 52 list of Documents produced in the Court part 1");
        assert_eq!(first, vec!["BT Solders Pvt Ltd"]);
        assert_eq!(opp, vec!["Express Limited, Mysuru"]);
    }

    #[test]
    fn reingesting_same_document_updates_ledger_cleanly() {
        let dir = std::env::temp_dir().join(format!("lawyours_test_{}", std::process::id()));
        let db_path = dir.join("test.sqlite");
        let conn = open(&db_path).unwrap();
        let case = create_case(&conn, "Test Matter", "").unwrap();
        let bytes = build_minimal_docx(
            r#"<w:document><w:body><w:p><w:r><w:t>Section 138 NI Act notice dated 12.01.2025</w:t></w:r></w:p></w:body></w:document>"#,
        );
        let doc1 = ingest_bytes(&conn, Some(case.id), "C:\\tmp\\138_test.docx", "138_test.docx", &bytes).unwrap();
        let doc2 = ingest_bytes(&conn, Some(case.id), "C:\\tmp\\138_test.docx", "138_test.docx", &bytes).unwrap();
        assert_eq!(doc1, doc2);
        assert!(!list_chunks(&conn, doc2).unwrap().is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn flags_unrelated_case_document_without_blocking() {
        let dir = std::env::temp_dir().join(format!("lawyours_rel_test_{}", std::process::id()));
        let db_path = dir.join("test.sqlite");
        let conn = open(&db_path).unwrap();
        let case = create_case(&conn, "BT Solders vs Express Limited CC 51/2022", "").unwrap();
        let doc_a = b"BEFORE THE COMMISSION\nCC 51/2022\nBT Solders Pvt Ltd ... Complainant\nVersus\nExpress Limited ... Opposite Party\nDeficiency in courier consignment.";
        let out_a = ingest_bytes_with_vault(&conn, Some(case.id), "a.txt", "", "CC_51_complaint.txt", doc_a).unwrap();
        assert!(out_a.relation_warning.is_empty());

        let doc_b = b"HIGH COURT WRIT\nWP 994/2024\nRamesh Verma ... Petitioner\nVersus\nMunicipal Corporation ... Respondent\nProperty tax dispute.";
        let out_b = ingest_bytes_with_vault(&conn, Some(case.id), "b.txt", "", "WP_994_tax.txt", doc_b).unwrap();
        assert!(!out_b.relation_warning.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
