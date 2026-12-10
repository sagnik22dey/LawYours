use serde::Serialize;
use std::path::Path;
use std::io::Write;

#[derive(Debug, thiserror::Error)]
pub enum ExportError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("docx generation error: {0}")]
    Docx(String),
}

#[derive(Debug, Serialize)]
pub struct ExportResult {
    pub path: String,
    pub format: String,
}

fn xml_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn is_centered_court_header(line: &str, idx: usize) -> bool {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return false;
    }
    let upper = trimmed.to_uppercase();
    if idx <= 2
        && (upper.starts_with("IN THE COURT OF")
            || upper.starts_with("IN THE HON'BLE")
            || upper.starts_with("IN THE SUPREME COURT")
            || upper.starts_with("IN THE HIGH COURT")
            || upper.starts_with("BEFORE THE")
            || upper.starts_with("BEFORE:")
            || upper.ends_with("JURISDICTION")
            || upper.starts_with("DEMAND NOTICE UNDER")
            || upper == "LEGAL NOTICE"
            || upper == "NON-DISCLOSURE AGREEMENT"
            || upper == "(BILATERAL / MUTUAL)"
            || upper == "SERVICE AGREEMENT"
            || upper == "LEAVE AND LICENSE AGREEMENT"
            || upper == "LEASE DEED"
            || upper == "EMPLOYMENT CONTRACT"
            || upper == "PARTNERSHIP DEED"
            || upper == "SALE DEED"
            || upper == "GIFT DEED"
            || upper == "MEMORANDUM OF UNDERSTANDING"
            || upper == "LAST WILL AND TESTAMENT"
            || upper == "INDEMNITY BOND"
            || upper == "MEMO OF APPEARANCE"
            || upper == "AFFIDAVIT"
            || upper == "VAKALATNAMA"
            || upper == "CONSENT LETTER")
    {
        return true;
    }
    false
}

fn is_bold_subheader_or_case_line(line: &str) -> bool {
    let trimmed = line.trim();
    let lower = trimmed.to_lowercase();
    let prefixes = [
        "anticipatory bail application no.",
        "bail application no.",
        "criminal miscellaneous petition no.",
        "criminal revision no.",
        "criminal appeal no.",
        "complaint case no.",
        "matrimonial suit no.",
        "misc. case no.",
        "maintenance case no.",
        "writ petition",
        "special leave petition",
        "title suit no.",
        "execution petition no.",
        "consumer complaint no.",
        "caveat petition no.",
        "application no.",
        "case no.",
        "in the matter of",
        "prayer:",
        "verification",
        "affidavit:",
        "schedule of property",
        "recitals",
        "terms and conditions",
        "grounds of appeal:",
        "grounds:",
        "witnesses:",
        "in witness whereof",
    ];
    if prefixes.iter().any(|p| lower.starts_with(p)) {
        return true;
    }
    if trimmed.len() <= 60
        && trimmed
            .chars()
            .next()
            .map(|c| c.is_ascii_digit())
            .unwrap_or(false)
        && trimmed.contains('.')
        && trimmed
            .split_once('.')
            .map(|(_, rest)| {
                let r = rest.trim();
                !r.is_empty()
                    && r.chars()
                        .all(|ch| ch.is_uppercase() || ch.is_whitespace() || ch == '&' || ch == '/')
            })
            .unwrap_or(false)
    {
        return true;
    }
    false
}

fn is_centered_versus(line: &str) -> bool {
    let lower = line.trim().to_lowercase();
    lower == "versus" || lower == "vs." || lower == "vs"
}

fn is_body_justify_candidate(line: &str) -> bool {
    let trimmed = line.trim();
    trimmed.len() > 85
        && !trimmed.starts_with("Date:")
        && !trimmed.starts_with("Place:")
        && !trimmed.starts_with("Signature:")
        && !trimmed.contains("_____")
}

/// Inline character styling carried by draft markers: **bold**, *italic*, __underline__, ==highlight==.
#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub struct InlineStyle {
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub highlight: bool,
}

const MARKER_RE: &str = r"(\*\*[^*]+\*\*)|(==[^=]+==)|(__[^_]+__)|(\*[^*\s][^*]*\*)";

fn marker_regex() -> regex::Regex {
    regex::Regex::new(MARKER_RE).expect("marker regex is valid")
}

/// Splits one draft line into styled segments. An unbalanced marker is emitted literally so the
/// document never loses text.
pub fn parse_marker_runs(line: &str) -> Vec<(String, InlineStyle)> {
    let re = marker_regex();
    let mut out = Vec::new();
    let mut cursor = 0;
    for caps in re.captures_iter(line) {
        let whole = caps.get(0).expect("group 0 always present");
        if whole.start() > cursor {
            out.push((line[cursor..whole.start()].to_string(), InlineStyle::default()));
        }
        let raw = whole.as_str();
        let (style, trim) = if raw.starts_with("**") {
            (InlineStyle { bold: true, ..InlineStyle::default() }, 2)
        } else if raw.starts_with("==") {
            (InlineStyle { highlight: true, ..InlineStyle::default() }, 2)
        } else if raw.starts_with("__") {
            (InlineStyle { underline: true, ..InlineStyle::default() }, 2)
        } else {
            (InlineStyle { italic: true, ..InlineStyle::default() }, 1)
        };
        out.push((raw[trim..raw.len() - trim].to_string(), style));
        cursor = whole.end();
    }
    if cursor < line.len() {
        out.push((line[cursor..].to_string(), InlineStyle::default()));
    }
    if out.is_empty() {
        out.push((line.to_string(), InlineStyle::default()));
    }
    out
}

/// Removes formatting markers, leaving surrounding text and {{placeholders}} intact.
pub fn strip_markers(text: &str) -> String {
    let re = marker_regex();
    re.replace_all(text, |caps: &regex::Captures| {
        let raw = caps.get(0).unwrap().as_str();
        let trim = if raw.starts_with("*") && !raw.starts_with("**") { 1 } else { 2 };
        raw[trim..raw.len() - trim].to_string()
    })
    .to_string()
}

/// Writes plain text suitable for e-filing portal pasting, with formatting markers removed.
pub fn export_txt(content: &str, target: &Path) -> Result<ExportResult, ExportError> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let body = content.lines().map(strip_markers).collect::<Vec<_>>().join("\n");
    std::fs::write(target, body)?;
    Ok(ExportResult {
        path: target.to_string_lossy().into(),
        format: "txt".into(),
    })
}

/// Writes a court-formatted .docx document in Calibri with 1.25-inch margins, centered headers,
/// and inline **bold** / *italic* / __underline__ / ==highlight== runs from draft markers.
/// `base_pt` is the body text size in points (headers render 3pt larger).
pub fn export_docx(content: &str, target: &Path, base_pt: u32) -> Result<ExportResult, ExportError> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let base = base_pt.clamp(8, 20);
    let body_hp = (base as usize) * 2;
    let head_hp = (base as usize + 3) * 2;

    let mut document = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1800" w:right="1800" w:bottom="1800" w:left="1800" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>"#,
    );

    for (idx, raw_para) in content.split('\n').enumerate() {
        let para_text = raw_para.trim_end();
        if para_text.trim().is_empty() {
            document.push_str(&format!(r#"<w:p><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="{body_hp}"/></w:rPr><w:t xml:space="preserve"></w:t></w:r></w:p>"#));
            continue;
        }

        let plain = strip_markers(para_text);
        let forced_bold = is_centered_court_header(&plain, idx)
            || is_centered_versus(&plain)
            || is_bold_subheader_or_case_line(&plain);
        let size_hp = if is_centered_court_header(&plain, idx) { head_hp } else { body_hp };
        let align = if is_centered_court_header(&plain, idx) || is_centered_versus(&plain) {
            "center"
        } else if is_body_justify_candidate(&plain) {
            "both"
        } else {
            "left"
        };
        document.push_str(&format!(r#"<w:p><w:pPr><w:jc w:val="{align}"/></w:pPr>"#));
        for (seg, style) in parse_marker_runs(para_text) {
            if seg.is_empty() {
                continue;
            }
            document.push_str(r#"<w:r><w:rPr>"#);
            document.push_str(r#"<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>"#);
            document.push_str(&format!(r#"<w:sz w:val="{size_hp}"/>"#));
            if style.bold || forced_bold {
                document.push_str(r#"<w:b />"#);
            }
            if style.italic {
                document.push_str(r#"<w:i />"#);
            }
            if style.underline {
                document.push_str(r#"<w:u w:val="single" />"#);
            }
            if style.highlight {
                document.push_str(r#"<w:highlight w:val="yellow" />"#);
            }
            document.push_str(r#"</w:rPr><w:t xml:space="preserve">"#);
            document.push_str(&xml_escape(&seg));
            document.push_str(r#"</w:t></w:r>"#);
        }
        document.push_str(r#"</w:p>"#);
    }
    document.push_str(r#"</w:body></w:document>"#);

    let file = std::fs::File::create(target)?;
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default();
    zip.start_file("[Content_Types].xml", options).map_err(|e| ExportError::Docx(e.to_string()))?;
    zip.write_all(br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#).map_err(|e| ExportError::Docx(e.to_string()))?;
    zip.start_file("_rels/.rels", options).map_err(|e| ExportError::Docx(e.to_string()))?;
    zip.write_all(br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#).map_err(|e| ExportError::Docx(e.to_string()))?;
    zip.start_file("word/document.xml", options).map_err(|e| ExportError::Docx(e.to_string()))?;
    zip.write_all(document.as_bytes()).map_err(|e| ExportError::Docx(e.to_string()))?;
    zip.finish().map_err(|e| ExportError::Docx(e.to_string()))?;
    Ok(ExportResult {
        path: target.to_string_lossy().into(),
        format: "docx".into(),
    })
}

/// Helvetica advance widths for ASCII 32..=126, in 1/1000 em (Adobe standard metrics).
const HELV_WIDTHS: [f64; 95] = [
    278.0, 278.0, 355.0, 556.0, 556.0, 889.0, 667.0, 191.0, 333.0, 333.0, 389.0, 584.0, 278.0, 333.0,
    278.0, 278.0, 556.0, 556.0, 556.0, 556.0, 556.0, 556.0, 556.0, 556.0, 556.0, 556.0, 278.0, 278.0,
    584.0, 584.0, 584.0, 556.0, 1015.0, 667.0, 667.0, 722.0, 722.0, 667.0, 611.0, 778.0, 722.0, 278.0,
    500.0, 667.0, 556.0, 833.0, 722.0, 778.0, 667.0, 778.0, 722.0, 667.0, 611.0, 722.0, 667.0, 944.0,
    667.0, 667.0, 611.0, 278.0, 278.0, 278.0, 469.0, 556.0, 333.0, 556.0, 611.0, 556.0, 611.0, 556.0,
    278.0, 611.0, 611.0, 222.0, 222.0, 556.0, 222.0, 889.0, 611.0, 611.0, 611.0, 611.0, 389.0, 556.0,
    278.0, 611.0, 556.0, 778.0, 556.0, 556.0, 500.0, 280.0, 278.0, 280.0, 584.0,
];

fn run_width(text: &str, size: f64) -> f64 {
    text.chars()
        .map(|c| {
            let idx = (c as u32).checked_sub(32);
            match idx {
                Some(i) if (i as usize) < HELV_WIDTHS.len() => HELV_WIDTHS[i as usize],
                _ => 556.0,
            }
        })
        .sum::<f64>()
        * size
        / 1000.0
}

fn pdf_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('(', "\\(").replace(')', "\\)")
}

/// One typeset atom: a word plus the styling that applies to it.
struct PdfWord {
    text: String,
    style: InlineStyle,
    forced_bold: bool,
}

impl PdfWord {
    fn font(&self) -> &'static str {
        match (self.style.bold || self.forced_bold, self.style.italic) {
            (true, true) => "F4",
            (true, false) => "F2",
            (false, true) => "F3",
            (false, false) => "F1",
        }
    }
    fn width(&self, size: f64) -> f64 {
        run_width(&self.text, size)
    }
}

/// Writes a multi-page A4 PDF honouring draft markers: **bold**, *italic*, __underline__ and
/// ==highlight== are rendered as real styled runs.
pub fn export_pdf(content: &str, target: &Path, base_pt: u32) -> Result<ExportResult, ExportError> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let base = base_pt.clamp(8, 20) as f64;
    let head_size = base + 3.0;
    let leading = (base * 1.5).round().max(12.0);
    let page_w = 595.0;
    let page_h = 842.0;
    let margin = 90.0;
    let usable = page_w - margin * 2.0;
    let top_y = page_h - margin;
    let lines_per_page = ((page_h - margin * 2.0) / leading).floor() as usize;

    let mut physical: Vec<(Vec<PdfWord>, bool, f64)> = Vec::new();

    for (idx, raw_line) in content.split('\n').enumerate() {
        let plain = strip_markers(raw_line.trim_end());
        let is_head = is_centered_court_header(&plain, idx);
        let is_versus = is_centered_versus(&plain);
        let forced_bold = is_head || is_versus || is_bold_subheader_or_case_line(&plain);
        let size = if is_head { head_size } else { base };

        if plain.trim().is_empty() {
            physical.push((Vec::new(), is_head || is_versus, size));
            continue;
        }

        let mut words: Vec<PdfWord> = Vec::new();
        for (seg, style) in parse_marker_runs(raw_line.trim_end()) {
            for w in seg.split_whitespace() {
                words.push(PdfWord { text: w.to_string(), style, forced_bold });
            }
        }

        let mut cur: Vec<PdfWord> = Vec::new();
        let mut cur_w = 0.0;
        for word in words {
            let ww = word.width(size);
            let space = if cur.is_empty() { 0.0 } else { run_width(" ", size) };
            if !cur.is_empty() && cur_w + space + ww > usable {
                physical.push((std::mem::take(&mut cur), is_head || is_versus, size));
                cur_w = 0.0;
            }
            if !cur.is_empty() {
                cur_w += run_width(" ", size);
            }
            cur.push(word);
            cur_w += ww;
        }
        physical.push((std::mem::take(&mut cur), is_head || is_versus, size));
    }

    let total_pages = physical.len().div_ceil(lines_per_page).max(1);
    let mut objects: Vec<String> = Vec::new();
    let mut page_ids: Vec<usize> = Vec::new();

    objects.push("<< /Type /Catalog /Pages 2 0 R >>".to_string());
    objects.push(String::new());
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string());
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>".to_string());
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>".to_string());
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-BoldOblique >>".to_string());
    let font_refs = "<< /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>";

    for p in 0..total_pages {
        let page_obj_id = objects.len() + 1;
        let content_obj_id = page_obj_id + 1;
        page_ids.push(page_obj_id);

        let mut stream = String::new();
        for (row, (line_words, centered, size)) in physical
            .iter()
            .skip(p * lines_per_page)
            .take(lines_per_page)
            .enumerate()
        {
            let y = top_y - (row as f64) * leading;
            if line_words.is_empty() {
                continue;
            }

            let line_w: f64 = line_words.iter().map(|w| w.width(*size)).sum::<f64>()
                + run_width(" ", *size) * (line_words.len() - 1) as f64;
            let mut x = if *centered { (page_w - line_w) / 2.0 } else { margin };

            for (wi, word) in line_words.iter().enumerate() {
                let ww = word.width(*size);
                if word.style.highlight {
                    stream.push_str(&format!(
                        "1 0.92 0.40 rg\n{x:.2} {:.2} {ww:.2} {:.2} re f\n",
                        y - size * 0.28,
                        size * 1.18
                    ));
                }
                stream.push_str(&format!(
                    "BT\n/{} {:.1} Tf\n{x:.2} {y:.2} Td\n({}) Tj\nET\n",
                    word.font(),
                    size,
                    pdf_escape(&word.text)
                ));
                if word.style.underline {
                    stream.push_str(&format!(
                        "0 0 0 rg\n{x:.2} {:.2} {ww:.2} 0.6 re f\n",
                        y - size * 0.22
                    ));
                }
                x += ww;
                if wi + 1 < line_words.len() {
                    x += run_width(" ", *size);
                }
            }
        }

        objects.push(format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font {font_refs} >> /Contents {content_obj_id} 0 R >>"
        ));
        objects.push(format!("<< /Length {} >>\nstream\n{}\nendstream", stream.len(), stream));
    }

    let kids = page_ids.iter().map(|id| format!("{id} 0 R")).collect::<Vec<_>>().join(" ");
    objects[1] = format!("<< /Type /Pages /Kids [{kids}] /Count {total_pages} >>");

    let mut pdf = String::from("%PDF-1.4\n");
    let mut offsets: Vec<usize> = Vec::with_capacity(objects.len());
    for (idx, obj) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.push_str(&format!("{} 0 obj\n{}\nendobj\n", idx + 1, obj));
    }
    let xref_pos = pdf.len();
    pdf.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1));
    for off in offsets {
        pdf.push_str(&format!("{:010} 00000 n \n", off));
    }
    pdf.push_str(&format!(
        "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
        objects.len() + 1,
        xref_pos
    ));

    std::fs::write(target, pdf.as_bytes())?;
    Ok(ExportResult {
        path: target.to_string_lossy().into(),
        format: "pdf".into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn exports_calibri_docx_with_margins_and_bold_headers() {
        let dir = std::env::temp_dir().join(format!("lawyours_docx_test_{}", std::process::id()));
        let target = dir.join("bail_test.docx");
        let sample = "IN THE COURT OF THE DISTRICT AND SESSIONS JUDGE AT {{district}}\nAnticipatory Bail Application No. 123\nIN THE MATTER OF:\nAnup Rana vs State\n1. That the Applicant seeks bail.";
        let res = export_docx(sample, &target, 12).unwrap();
        assert_eq!(res.format, "docx");
        let file = std::fs::File::open(&target).unwrap();
        let mut archive = zip::ZipArchive::new(file).unwrap();
        let mut doc_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut doc_xml)
            .unwrap();
        assert!(doc_xml.contains("Calibri"));
        assert!(doc_xml.contains("w:sz w:val=\"30\""));
        assert!(doc_xml.contains("w:pgMar"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn docx_renders_inline_markers_as_real_runs() {
        let dir = std::env::temp_dir().join(format!("lawyours_marker_test_{}", std::process::id()));
        let target = dir.join("markers.docx");
        let sample = "The applicant was **detained illegally** and *misled* by __the investigating officer__ under ==section 438 CrPC==.";
        export_docx(sample, &target, 12).unwrap();
        let file = std::fs::File::open(&target).unwrap();
        let mut archive = zip::ZipArchive::new(file).unwrap();
        let mut xml = String::new();
        archive.by_name("word/document.xml").unwrap().read_to_string(&mut xml).unwrap();

        assert!(xml.contains("<w:b />"), "bold run missing");
        assert!(xml.contains("<w:i />"), "italic run missing");
        assert!(xml.contains(r#"<w:u w:val="single" />"#), "underline run missing");
        assert!(xml.contains(r#"<w:highlight w:val="yellow" />"#), "highlight run missing");
        assert!(xml.contains(r#"w:w="11906" w:h="16838""#), "page is not A4 (11906x16838 twips)");
        assert!(!xml.contains("**"), "raw bold marker leaked into the document");
        assert!(!xml.contains("=="), "raw highlight marker leaked into the document");
        assert!(!xml.contains("__"), "raw underline marker leaked into the document");
        assert!(xml.contains("detained illegally"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn base_font_size_changes_docx_run_sizes() {
        let dir = std::env::temp_dir().join(format!("lawyours_size_test_{}", std::process::id()));
        let target = dir.join("size14.docx");
        export_docx("That the applicant seeks bail.", &target, 14).unwrap();
        let file = std::fs::File::open(&target).unwrap();
        let mut archive = zip::ZipArchive::new(file).unwrap();
        let mut xml = String::new();
        archive.by_name("word/document.xml").unwrap().read_to_string(&mut xml).unwrap();
        assert!(xml.contains("w:sz w:val=\"28\""), "14pt body should serialise as 28 half-points");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parse_marker_runs_splits_styled_segments() {
        let runs = parse_marker_runs("plain **bold** *ital* __under__ ==high== tail");
        let text: String = runs.iter().map(|(t, _)| t.clone()).collect();
        assert_eq!(text, "plain bold ital under high tail");
        assert!(runs.iter().any(|(t, s)| t == "bold" && s.bold));
        assert!(runs.iter().any(|(t, s)| t == "ital" && s.italic));
        assert!(runs.iter().any(|(t, s)| t == "under" && s.underline));
        assert!(runs.iter().any(|(t, s)| t == "high" && s.highlight));
        assert!(runs.iter().any(|(t, s)| t == "plain " && !s.bold && !s.italic && !s.underline && !s.highlight));
        assert!(runs.iter().any(|(t, s)| t == " tail" && !s.bold));
    }

    #[test]
    fn unbalanced_marker_is_emitted_literally_without_losing_text() {
        let runs = parse_marker_runs("broken **bold tail");
        let joined: String = runs.iter().map(|(t, _)| t.clone()).collect();
        assert_eq!(joined, "broken **bold tail");
    }

    #[test]
    fn strip_markers_keeps_placeholders_and_drops_syntax() {
        assert_eq!(strip_markers("a **b** c *d* e __f__ g ==h=="), "a b c d e f g h");
        assert_eq!(strip_markers("filed at {{place}} **today**"), "filed at {{place}} today");
    }

    #[test]
    fn txt_export_has_no_markers() {
        let dir = std::env::temp_dir().join(format!("lawyours_txt_test_{}", std::process::id()));
        let target = dir.join("out.txt");
        export_txt("The **applicant** was *present*.\nNext line {{place}}.", &target).unwrap();
        let body = std::fs::read_to_string(&target).unwrap();
        assert_eq!(body, "The applicant was present.\nNext line {{place}}.");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pdf_export_is_well_formed_and_contains_styled_text() {
        let dir = std::env::temp_dir().join(format!("lawyours_pdf_test_{}", std::process::id()));
        let target = dir.join("out.pdf");
        let long = format!(
            "IN THE HIGH COURT OF DELHI\nVersus\n{}",
            "That the **petitioner** most respectfully submits to this Hon'ble Court the ==grounds== set out below in detail. ".repeat(30)
        );
        let res = export_pdf(&long, &target, 12).unwrap();
        assert_eq!(res.format, "pdf");
        let bytes = std::fs::read(&target).unwrap();
        let head = String::from_utf8_lossy(&bytes[..8.min(bytes.len())]).to_string();
        assert!(head.starts_with("%PDF-1."), "bad pdf header: {head}");
        let body = String::from_utf8_lossy(&bytes).to_string();
        assert!(body.contains("%%EOF"), "missing EOF marker");
        assert!(body.contains("startxref"), "missing xref pointer");
        assert!(body.contains("/Helvetica-BoldOblique") || body.contains("/F4"), "italic font not registered");
        assert!(body.contains("petitioner"));
        assert!(!body.contains("**"), "raw marker leaked into PDF");
        let pages = body.matches("/Type /Page ").count();
        assert!(pages >= 2, "expected multi-page flow, got {pages}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
