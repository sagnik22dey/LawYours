use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Serialize, Clone)]
pub struct Template {
    pub id: String,
    pub title: String,
    pub category: String,
    pub fields: Vec<TemplateField>,
    pub body: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct TemplateField {
    pub key: String,
    pub label: String,
    pub auto_fill_from: Option<String>,
    pub required: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum TemplateError {
    #[error("unknown template: {0}")]
    NotFound(String),
    #[error("missing required field: {0}")]
    MissingField(String),
    #[allow(dead_code)]
    #[error("bad registry: {0}")]
    Registry(String),
}

pub const REGISTRY: &[(&str, &str)] = &[
    ("writ_petition", "Writ Petition (Art. 226)"),
    ("habeas_corpus_writ", "Writ of Habeas Corpus (Art. 226 / Art. 32)"),
    ("mandamus_certiorari_writ", "Writ of Mandamus & Certiorari (Art. 226)"),
    ("public_interest_litigation", "Public Interest Litigation (PIL — Art. 226 / 32)"),
    ("slp_article_136", "Special Leave Petition (Art. 136)"),
    ("review_petition_137", "Review Petition (Art. 137 / Order XLVII CPC)"),
    ("quashing_petition_482", "Quashing Petition (Sec 482 CrPC / Sec 528 BNSS)"),
    ("bail_438", "Anticipatory Bail Application (Sec 438 CrPC)"),
    ("anticipatory_bail_anticipatory", "High Court Anticipatory Bail (Sec 438 CrPC)"),
    ("bail_regular_439", "Regular Bail Application (Sec 439 CrPC)"),
    ("complaint_138", "Complaint u/s 138 NI Act"),
    ("demand_notice_138", "Demand Notice u/s 138 NI Act"),
    ("mutual_divorce_13b", "Mutual Divorce Petition (Sec 13B HMA)"),
    ("contested_divorce_13", "Contested Divorce Petition (Sec 13 HMA)"),
    ("maintenance_125", "Maintenance Application (Sec 125 CrPC)"),
    ("domestic_violence_12", "Domestic Violence Application (Sec 12 PWDVA)"),
    ("injunction_144", "Injunction Application (Sec 144(2) CrPC)"),
    ("revision_petition", "Criminal Revision Petition (Sec 397 / 401 CrPC)"),
    ("criminal_appeal", "Criminal Appeal"),
    ("plaint", "Civil Plaint"),
    ("written_statement", "Written Statement"),
    ("execution_petition", "Execution Petition (Order XXI CPC)"),
    ("caveat_petition_148a", "Caveat Petition (Sec 148A CPC)"),
    ("consumer_complaint", "Consumer Complaint (CPA 2019)"),
    ("arbitration_notice_21", "Notice Invoking Arbitration (Sec 21)"),
    ("legal_notice_general", "General Legal Notice"),
    ("nda_bilateral", "Non-Disclosure Agreement (Mutual)"),
    ("service_agreement", "Service Agreement"),
    ("mou_agreement", "Memorandum of Understanding (MoU)"),
    ("rental_agreement", "Leave and License / Rental Agreement"),
    ("lease_deed", "Lease Deed (Transfer of Property Act)"),
    ("employment_contract", "Employment Contract"),
    ("partnership_deed", "Partnership Deed"),
    ("sale_deed", "Sale Deed (Immovable Property)"),
    ("gift_deed", "Gift Deed (Sec 122 TPA)"),
    ("will_testament", "Last Will and Testament"),
    ("indemnity_bond", "Indemnity Bond"),
    ("vakalatnama", "Vakalatnama"),
    ("power_of_attorney", "Power of Attorney"),
    ("memo", "Memo of Appearance"),
    ("affidavit", "General Affidavit"),
    ("consent_letter", "Consent Letter"),
];

/// Loads a bundled masked template by identifier along with extracted placeholder fields.
pub fn load_template(id: &str) -> Result<Template, TemplateError> {
    let title = REGISTRY
        .iter()
        .find(|(tid, _)| *tid == id)
        .map(|(_, t)| t.to_string())
        .ok_or_else(|| TemplateError::NotFound(id.to_string()))?;
    let body = bundled_body(id)?;
    let fields = extract_fields(&body);
    Ok(Template {
        id: id.to_string(),
        title,
        category: category_for(id),
        fields,
        body,
    })
}

fn category_for(id: &str) -> String {
    match id {
        "writ_petition"
        | "habeas_corpus_writ"
        | "mandamus_certiorari_writ"
        | "public_interest_litigation"
        | "slp_article_136"
        | "review_petition_137"
        | "quashing_petition_482" => "constitutional",
        "bail_438"
        | "anticipatory_bail_anticipatory"
        | "bail_regular_439"
        | "injunction_144"
        | "maintenance_125"
        | "complaint_138"
        | "demand_notice_138"
        | "mutual_divorce_13b"
        | "contested_divorce_13"
        | "domestic_violence_12"
        | "revision_petition"
        | "criminal_appeal" => "criminal_family",
        "plaint"
        | "written_statement"
        | "execution_petition"
        | "caveat_petition_148a"
        | "consumer_complaint"
        | "arbitration_notice_21"
        | "legal_notice_general" => "civil",
        "nda_bilateral"
        | "service_agreement"
        | "mou_agreement"
        | "rental_agreement"
        | "lease_deed"
        | "employment_contract"
        | "partnership_deed"
        | "sale_deed"
        | "gift_deed"
        | "will_testament"
        | "indemnity_bond" => "contracts",
        _ => "general",
    }
    .to_string()
}

fn bundled_body(id: &str) -> Result<String, TemplateError> {
    let masked = include_str!("../templates/masked.yaml");
    let doc = yaml_doc(masked, id)?;
    Ok(doc)
}

fn yaml_doc(raw: &str, id: &str) -> Result<String, TemplateError> {
    let mut capture = false;
    let mut in_body = false;
    let mut out = String::new();
    for line in raw.lines() {
        if line.starts_with("  - id:") {
            capture = line.trim_start_matches("  - id:").trim() == id;
            in_body = false;
            continue;
        }
        if capture && line.starts_with("    body: |") {
            in_body = true;
            continue;
        }
        if capture && in_body {
            if let Some(stripped) = line.strip_prefix("      ") {
                out.push_str(stripped);
                out.push('\n');
            } else if line.trim().is_empty() {
                out.push('\n');
            }
        }
    }
    if out.is_empty() {
        return Err(TemplateError::NotFound(id.to_string()));
    }
    Ok(out)
}

/// Scans template body text for unique `{{field_key}}` placeholders.
pub fn extract_fields(body: &str) -> Vec<TemplateField> {
    let mut seen: BTreeMap<String, TemplateField> = BTreeMap::new();
    let mut scan = String::new();
    let mut in_brace = false;
    for c in body.chars() {
        if c == '{' {
            in_brace = true;
            scan.clear();
        } else if c == '}' && in_brace {
            in_brace = false;
            let key = scan.trim().to_string();
            if key.chars().all(|c| c.is_alphanumeric() || c == '_')
                && !key.is_empty()
                && !seen.contains_key(&key)
            {
                seen.insert(
                    key.clone(),
                    TemplateField {
                        label: key.replace('_', " "),
                        key,
                        auto_fill_from: None,
                        required: true,
                    },
                );
            }
        } else if in_brace {
            scan.push(c);
        }
    }
    seen.into_values().collect()
}

/// Substitutes field values into a template body after validating required keys.
pub fn fill_template(
    template: &Template,
    values: &std::collections::HashMap<String, String>,
) -> Result<String, TemplateError> {
    for f in &template.fields {
        if f.required && !values.contains_key(&f.key) {
            return Err(TemplateError::MissingField(f.key.clone()));
        }
    }
    let mut out = template.body.clone();
    for (k, v) in values {
        out = out.replace(&format!("{{{{{k}}}}}"), v);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_all_registered_templates_with_fields() {
        assert_eq!(REGISTRY.len(), 42);
        for (id, _) in REGISTRY {
            let tpl = load_template(id).unwrap_or_else(|e| panic!("failed loading {id}: {e}"));
            assert!(!tpl.body.trim().is_empty(), "empty body for {id}");
            assert!(!tpl.fields.is_empty(), "expected fields for {id}");
        }
    }
}
