use docx_rs::{AlignmentType, Docx, PageMargin, Paragraph, Run, RunFonts};
use serde::Serialize;
use std::path::Path;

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

fn calibri_fonts() -> RunFonts {
    RunFonts::new()
        .ascii("Calibri")
        .hi_ansi("Calibri")
        .east_asia("Calibri")
        .cs("Calibri")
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

/// Writes plain text suitable for e-filing portal pasting.
pub fn export_txt(content: &str, target: &Path) -> Result<ExportResult, ExportError> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(target, content)?;
    Ok(ExportResult {
        path: target.to_string_lossy().into(),
        format: "txt".into(),
    })
}

/// Writes a court-formatted .docx document in Calibri with 1.25-inch margins, centered 15pt headers, and 12pt bold headings.
pub fn export_docx(content: &str, target: &Path) -> Result<ExportResult, ExportError> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let margins = PageMargin {
        top: 1800,
        left: 1800,
        bottom: 1800,
        right: 1800,
        header: 720,
        footer: 720,
        gutter: 0,
    };
    let mut doc = Docx::new().page_margin(margins);

    for (idx, raw_para) in content.split('\n').enumerate() {
        let para_text = raw_para.trim_end();
        if para_text.trim().is_empty() {
            doc = doc.add_paragraph(
                Paragraph::new().add_run(
                    Run::new()
                        .add_text("")
                        .fonts(calibri_fonts())
                        .size(24),
                ),
            );
            continue;
        }

        let clean_text = para_text.replace("**", "");
        if is_centered_court_header(&clean_text, idx) {
            let run = Run::new()
                .add_text(&clean_text)
                .fonts(calibri_fonts())
                .size(30)
                .bold();
            let p = Paragraph::new().add_run(run).align(AlignmentType::Center);
            doc = doc.add_paragraph(p);
        } else if is_centered_versus(&clean_text) {
            let run = Run::new()
                .add_text(&clean_text)
                .fonts(calibri_fonts())
                .size(24)
                .bold();
            let p = Paragraph::new().add_run(run).align(AlignmentType::Center);
            doc = doc.add_paragraph(p);
        } else if is_bold_subheader_or_case_line(&clean_text) {
            let run = Run::new()
                .add_text(&clean_text)
                .fonts(calibri_fonts())
                .size(24)
                .bold();
            let p = Paragraph::new().add_run(run).align(AlignmentType::Left);
            doc = doc.add_paragraph(p);
        } else {
            let mut p = Paragraph::new();
            if para_text.contains("**") {
                for (seg_idx, seg) in para_text.split("**").enumerate() {
                    if seg.is_empty() {
                        continue;
                    }
                    let mut run = Run::new().add_text(seg).fonts(calibri_fonts()).size(24);
                    if seg_idx % 2 == 1 {
                        run = run.bold();
                    }
                    p = p.add_run(run);
                }
            } else {
                p = p.add_run(Run::new().add_text(&clean_text).fonts(calibri_fonts()).size(24));
            }
            let align = if is_body_justify_candidate(&clean_text) {
                AlignmentType::Both
            } else {
                AlignmentType::Left
            };
            doc = doc.add_paragraph(p.align(align));
        }
    }

    let file = std::fs::File::create(target)?;
    doc.build()
        .pack(file)
        .map_err(|e| ExportError::Docx(e.to_string()))?;
    Ok(ExportResult {
        path: target.to_string_lossy().into(),
        format: "docx".into(),
    })
}

/// Writes a valid multi-page PDF 1.4 document with generous margins and bold court headings.
pub fn export_pdf(content: &str, target: &Path) -> Result<ExportResult, ExportError> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let clean_content = content.replace("**", "");
    let wrapped = wrap_lines(&clean_content, 72);
    let lines_per_page = 42;
    let total_pages = wrapped.len().div_ceil(lines_per_page).max(1);
    let mut objects: Vec<String> = Vec::new();
    let mut page_ids: Vec<usize> = Vec::new();

    objects.push("<< /Type /Catalog /Pages 2 0 R >>".to_string());
    objects.push(String::new());
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string());
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>".to_string());

    for p in 0..total_pages {
        let page_obj_id = objects.len() + 1;
        let content_obj_id = page_obj_id + 1;
        page_ids.push(page_obj_id);

        let mut stream = String::from("BT\n/F1 11 Tf\n90 752 Td\n15 TL\n");
        for (idx, line) in wrapped
            .iter()
            .skip(p * lines_per_page)
            .take(lines_per_page)
            .enumerate()
        {
            let global_idx = p * lines_per_page + idx;
            let is_header = is_centered_court_header(line, global_idx);
            let is_bold = is_header || is_bold_subheader_or_case_line(line) || is_centered_versus(line);
            let esc = line
                .replace('\\', "\\\\")
                .replace('(', "\\(")
                .replace(')', "\\)");
            if idx > 0 {
                stream.push_str("T*\n");
            }
            if is_header {
                stream.push_str("/F2 13 Tf\n");
            } else if is_bold {
                stream.push_str("/F2 11 Tf\n");
            } else {
                stream.push_str("/F1 11 Tf\n");
            }
            stream.push_str(&format!("({}) Tj\n", esc));
        }
        stream.push_str("ET");

        objects.push(format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {} 0 R >>",
            content_obj_id
        ));
        objects.push(format!(
            "<< /Length {} >>\nstream\n{}\nendstream",
            stream.len(),
            stream
        ));
    }

    let kids = page_ids
        .iter()
        .map(|id| format!("{id} 0 R"))
        .collect::<Vec<_>>()
        .join(" ");
    objects[1] = format!("<< /Type /Pages /Kids [{}] /Count {} >>", kids, total_pages);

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

fn wrap_lines(content: &str, max_chars: usize) -> Vec<String> {
    let mut out = Vec::new();
    for raw_line in content.split('\n') {
        let line = raw_line.trim_end();
        if line.is_empty() {
            out.push(String::new());
            continue;
        }
        let mut current = String::new();
        for word in line.split_whitespace() {
            if !current.is_empty() && current.len() + word.len() + 1 > max_chars {
                out.push(current);
                current = String::new();
            }
            if !current.is_empty() {
                current.push(' ');
            }
            current.push_str(word);
        }
        if !current.is_empty() {
            out.push(current);
        }
    }
    out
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
        let res = export_docx(sample, &target).unwrap();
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
}
