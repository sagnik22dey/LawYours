use serde::Serialize;

/// Curated Indian Bare Act section record with 2023 criminal law crosswalk and official India Code link.
#[derive(Debug, Serialize, Clone)]
pub struct BareActEntry {
    pub act_code: String,
    pub act_name: String,
    pub section: String,
    pub legacy_equivalent: String,
    pub title: String,
    pub summary: String,
    pub india_code_url: String,
}

struct BareActSeed {
    act_code: &'static str,
    act_name: &'static str,
    section: &'static str,
    legacy_equivalent: &'static str,
    title: &'static str,
    summary: &'static str,
    keywords: &'static str,
}

const BARE_ACT_SEEDS: &[BareActSeed] = &[
    BareActSeed {
        act_code: "CONST",
        act_name: "Constitution of India",
        section: "Article 14",
        legacy_equivalent: "",
        title: "Equality before law",
        summary: "The State shall not deny to any person equality before the law or the equal protection of the laws within the territory of India. Bars arbitrariness and unreasonable classification in State action.",
        keywords: "equality arbitrariness classification fundamental right",
    },
    BareActSeed {
        act_code: "CONST",
        act_name: "Constitution of India",
        section: "Article 21",
        legacy_equivalent: "",
        title: "Protection of life and personal liberty",
        summary: "No person shall be deprived of his life or personal liberty except according to procedure established by law, which must be fair, just, and reasonable (Maneka Gandhi principle). Grounds bail, speedy trial, and privacy.",
        keywords: "life liberty bail speedy trial privacy natural justice",
    },
    BareActSeed {
        act_code: "CONST",
        act_name: "Constitution of India",
        section: "Article 32",
        legacy_equivalent: "",
        title: "Remedies for enforcement of rights (Supreme Court Writs)",
        summary: "Guarantees the right to move the Supreme Court by appropriate proceedings for enforcement of Fundamental Rights via writs of habeas corpus, mandamus, prohibition, quo warranto, and certiorari.",
        keywords: "writ supreme court fundamental rights habeas corpus mandamus certiorari",
    },
    BareActSeed {
        act_code: "CONST",
        act_name: "Constitution of India",
        section: "Article 136",
        legacy_equivalent: "",
        title: "Special leave to appeal by the Supreme Court (SLP)",
        summary: "Discretionary extraordinary jurisdiction empowering the Supreme Court to grant special leave to appeal from any judgment, decree, determination, sentence, or order passed by any court or tribunal in India.",
        keywords: "slp special leave petition supreme court appeal tribunal",
    },
    BareActSeed {
        act_code: "CONST",
        act_name: "Constitution of India",
        section: "Article 226",
        legacy_equivalent: "",
        title: "Power of High Courts to issue certain writs",
        summary: "Empowers High Courts to issue writs for enforcement of Fundamental Rights and for 'any other purpose'. Alternative statutory remedy is a rule of discretion, not a bar where natural justice or jurisdiction is violated.",
        keywords: "writ high court mandamus certiorari habeas corpus alternative remedy",
    },
    BareActSeed {
        act_code: "CONST",
        act_name: "Constitution of India",
        section: "Article 227",
        legacy_equivalent: "",
        title: "Power of superintendence over all courts by the High Court",
        summary: "Confers judicial and administrative superintendence over subordinate courts and tribunals within the High Court's territorial jurisdiction to correct patent illegality or jurisdictional error.",
        keywords: "superintendence high court civil revision tribunal error",
    },
    BareActSeed {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 35",
        legacy_equivalent: "Sec 41 / 41A CrPC",
        title: "When police may arrest without warrant & notice of appearance",
        summary: "Restricts automatic arrest for offences punishable up to 7 years; mandates recorded reasons and notice of appearance (Arnesh Kumar safeguards) before arrest.",
        keywords: "arrest notice appearance 41a 41 crpc arnesh kumar police",
    },
    BareActSeed {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 173",
        legacy_equivalent: "Sec 154 CrPC",
        title: "Information in cognizable cases (Zero FIR & e-FIR)",
        summary: "Mandates registration of FIR for cognizable offences irrespective of territorial jurisdiction (Zero FIR) and permits electronic information signed within 3 days; preliminary inquiry allowed for 3–7 year offences.",
        keywords: "fir zero fir efir 154 crpc cognizable police station",
    },
    BareActSeed {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 187",
        legacy_equivalent: "Sec 167 CrPC",
        title: "Procedure when investigation cannot be completed in 24 hours (Default Bail)",
        summary: "Governs police/judicial custody remand and statutory default bail if chargesheet is not filed within 60 days (or 90 days for offences punishable with death, life, or 10+ years imprisonment).",
        keywords: "remand custody default bail 167 crpc 60 days 90 days chargesheet",
    },
    BareActSeed {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 144",
        legacy_equivalent: "Sec 125 CrPC",
        title: "Order for maintenance of wives, children and parents",
        summary: "Summary remedy for maintenance where a person having sufficient means neglects or refuses to maintain wife, minor/disabled children, or dependent parents. Interim maintenance and affidavit of assets apply (Rajnesh v. Neha).",
        keywords: "maintenance 125 crpc wife children parents interim rajnesh",
    },
    BareActSeed {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 163",
        legacy_equivalent: "Sec 144 CrPC",
        title: "Power to issue order in urgent cases of nuisance or apprehended danger",
        summary: "Empowers District/Sub-Divisional/Executive Magistrate to issue time-bound prohibitory orders (up to 2 months, extendable to 6 months by State) to prevent obstruction, danger, or disturbance.",
        keywords: "injunction magistrate nuisance 144 crpc prohibitory order",
    },
    BareActSeed {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 480",
        legacy_equivalent: "Sec 437 CrPC",
        title: "When bail may be taken in case of non-bailable offence (Magistrate)",
        summary: "Governs regular bail before a Magistrate in non-bailable offences; includes special proviso favouring women, minors under 18, sick, or infirm persons.",
        keywords: "regular bail magistrate non bailable 437 crpc",
    },
    BareActSeed {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 482",
        legacy_equivalent: "Sec 438 CrPC",
        title: "Direction for grant of bail to person apprehending arrest (Anticipatory Bail)",
        summary: "Empowers High Court or Court of Session to grant pre-arrest bail considering nature/gravity of accusation, antecedents, flight risk, and whether accusation aims to injure/humiliate (Gurbaksh Singh Sibbia & Sushila Aggarwal principles).",
        keywords: "anticipatory bail pre arrest 438 crpc sessions high court",
    },
    BareActSeed {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 483",
        legacy_equivalent: "Sec 439 CrPC",
        title: "Special powers of High Court or Court of Session regarding bail",
        summary: "Confers wide concurrent power on Sessions Court and High Court to grant regular bail, impose conditions, or cancel bail previously granted.",
        keywords: "regular bail cancellation 439 crpc high court sessions",
    },
    BareActSeed {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 438 / 442",
        legacy_equivalent: "Sec 397 / 401 CrPC",
        title: "Criminal Revision powers of Sessions & High Court",
        summary: "Authorizes calling for records of inferior criminal courts to examine correctness, legality, or propriety of orders (barred against purely interlocutory orders).",
        keywords: "criminal revision 397 401 crpc interlocutory legality",
    },
    BareActSeed {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 528",
        legacy_equivalent: "Sec 482 CrPC",
        title: "Saving of inherent powers of High Court (Quashing FIR / Proceedings)",
        summary: "Preserves High Court's inherent power to prevent abuse of process or secure ends of justice, including quashing FIRs/chargesheets under Bhajan Lal parameters or compoundable/matrimonial settlements.",
        keywords: "quashing 482 crpc inherent power fir bhajan lal settlement",
    },
    BareActSeed {
        act_code: "BNS",
        act_name: "Bharatiya Nyaya Sanhita, 2023",
        section: "Section 85",
        legacy_equivalent: "Sec 498A IPC",
        title: "Husband or relative of husband subjecting woman to cruelty",
        summary: "Penalizes wilful conduct likely to drive a woman to suicide or cause grave injury, or harassment aimed at unlawful dowry demands; punishable up to 3 years and fine.",
        keywords: "cruelty dowry matrimonial 498a ipc husband",
    },
    BareActSeed {
        act_code: "BNS",
        act_name: "Bharatiya Nyaya Sanhita, 2023",
        section: "Section 103",
        legacy_equivalent: "Sec 302 IPC",
        title: "Punishment for murder",
        summary: "Prescribes death or imprisonment for life, and fine, for murder; Sec 103(2) addresses mob lynching by five or more persons on specified discriminatory grounds.",
        keywords: "murder 302 ipc homicide life imprisonment",
    },
    BareActSeed {
        act_code: "BNS",
        act_name: "Bharatiya Nyaya Sanhita, 2023",
        section: "Section 316",
        legacy_equivalent: "Sec 406 / 409 IPC",
        title: "Criminal breach of trust",
        summary: "Requires entrustment of property and dishonest misappropriation or conversion in violation of legal direction/contract. Mere civil breach of contract without initial dishonest intent is insufficient.",
        keywords: "criminal breach trust entrustment misappropriation 406 409 ipc",
    },
    BareActSeed {
        act_code: "BNS",
        act_name: "Bharatiya Nyaya Sanhita, 2023",
        section: "Section 318",
        legacy_equivalent: "Sec 415 / 420 IPC",
        title: "Cheating and dishonestly inducing delivery of property",
        summary: "Requires fraudulent or dishonest deception present at the very inception of the transaction inducing delivery of property or valuable security; distinguishes civil commercial disputes from criminal cheating.",
        keywords: "cheating fraud deception 420 415 ipc commercial dispute",
    },
    BareActSeed {
        act_code: "BNS",
        act_name: "Bharatiya Nyaya Sanhita, 2023",
        section: "Section 336",
        legacy_equivalent: "Sec 465 / 468 IPC",
        title: "Forgery & forgery for purpose of cheating",
        summary: "Making a false document or electronic record with intent to cause damage, support a false claim, or commit fraud/cheating.",
        keywords: "forgery false document 465 468 471 ipc",
    },
    BareActSeed {
        act_code: "BNS",
        act_name: "Bharatiya Nyaya Sanhita, 2023",
        section: "Section 351",
        legacy_equivalent: "Sec 506 IPC",
        title: "Criminal intimidation",
        summary: "Threatening another with injury to person, reputation, or property with intent to cause alarm or compel an act not legally bound to do.",
        keywords: "intimidation threat 506 ipc",
    },
    BareActSeed {
        act_code: "BSA",
        act_name: "Bharatiya Sakshya Adhiniyam, 2023",
        section: "Section 63",
        legacy_equivalent: "Sec 65B Evidence Act",
        title: "Admissibility of electronic records (Certificate)",
        summary: "Electronic output (chats, emails, CCTV, server logs) is admissible as document only when accompanied by a statutory certificate signed by the person in charge of the device and an expert under the Schedule (Arjun Panditrao principles).",
        keywords: "electronic evidence certificate 65b iea digital whatsapp cctv",
    },
    BareActSeed {
        act_code: "BSA",
        act_name: "Bharatiya Sakshya Adhiniyam, 2023",
        section: "Section 23",
        legacy_equivalent: "Sec 25–27 Evidence Act",
        title: "Confession to police officer & discovery of fact",
        summary: "Confessions made to a police officer or in police custody cannot be proved against an accused, except so much of information as distinctly leads to discovery of a fact.",
        keywords: "confession police discovery 25 26 27 evidence act",
    },
    BareActSeed {
        act_code: "CPC",
        act_name: "Code of Civil Procedure, 1908",
        section: "Section 11",
        legacy_equivalent: "",
        title: "Res judicata",
        summary: "Bars a court from trying any suit or issue directly and substantially in issue in a former suit between the same parties (or privies) heard and finally decided by a competent court.",
        keywords: "res judicata civil suit finality bar",
    },
    BareActSeed {
        act_code: "CPC",
        act_name: "Code of Civil Procedure, 1908",
        section: "Section 148A",
        legacy_equivalent: "",
        title: "Right to lodge a caveat",
        summary: "Entitles a person claiming a right to appear before the court to lodge a caveat (valid 90 days) so no ex-parte interim order is passed without serving notice on the caveator.",
        keywords: "caveat 90 days ex parte notice civil",
    },
    BareActSeed {
        act_code: "CPC",
        act_name: "Code of Civil Procedure, 1908",
        section: "Order VII Rule 11",
        legacy_equivalent: "",
        title: "Rejection of plaint",
        summary: "Plaint shall be rejected where it discloses no cause of action, relief is undervalued/insufficiently stamped despite time, or suit appears barred by law (e.g., limitation) from averments in the plaint alone.",
        keywords: "order 7 rule 11 rejection plaint cause of action limitation",
    },
    BareActSeed {
        act_code: "CPC",
        act_name: "Code of Civil Procedure, 1908",
        section: "Order XXXIX Rules 1 & 2",
        legacy_equivalent: "",
        title: "Temporary injunctions and interlocutory orders",
        summary: "Applicant must satisfy the triple test: (1) prima facie case, (2) balance of convenience, and (3) irreparable injury that cannot be compensated in money.",
        keywords: "temporary injunction stay order 39 prima facie balance convenience",
    },
    BareActSeed {
        act_code: "CPC",
        act_name: "Code of Civil Procedure, 1908",
        section: "Section 151",
        legacy_equivalent: "",
        title: "Saving of inherent powers of Civil Court",
        summary: "Nothing in the Code limits the inherent power of the civil court to make orders necessary for the ends of justice or to prevent abuse of the process of the court.",
        keywords: "inherent powers civil court justice abuse process",
    },
    BareActSeed {
        act_code: "NI_ACT",
        act_name: "Negotiable Instruments Act, 1881",
        section: "Section 138",
        legacy_equivalent: "",
        title: "Dishonour of cheque for insufficiency of funds",
        summary: "Mandatory statutory timeline: (1) Cheque presented within validity (3 months), (2) Demand notice within 30 days of return memo, (3) Drawer fails to pay within 15 days of receipt, (4) Complaint filed within 30 days thereafter under Sec 142.",
        keywords: "138 ni act cheque bounce dishonour demand notice 15 days 30 days",
    },
    BareActSeed {
        act_code: "NI_ACT",
        act_name: "Negotiable Instruments Act, 1881",
        section: "Section 139 & 141",
        legacy_equivalent: "",
        title: "Presumption in favour of holder & offences by companies",
        summary: "Sec 139 raises a rebuttable statutory presumption that the cheque was issued for a legally enforceable debt (Rangappa v. Mohan). Under Sec 141, vicarious liability of directors requires specific averment of being in charge of and responsible for day-to-day business.",
        keywords: "139 141 ni act presumption legally enforceable debt company director",
    },
    BareActSeed {
        act_code: "NI_ACT",
        act_name: "Negotiable Instruments Act, 1881",
        section: "Section 143A",
        legacy_equivalent: "",
        title: "Power to direct interim compensation",
        summary: "Trial court may direct the drawer of the cheque to pay interim compensation up to 20% of the cheque amount upon pleading not guilty (discretionary, requires recorded reasons per Rakesh Ranjan Shrivastava).",
        keywords: "143a ni act interim compensation 20 percent",
    },
    BareActSeed {
        act_code: "HMA",
        act_name: "Hindu Marriage Act, 1955",
        section: "Section 13",
        legacy_equivalent: "",
        title: "Divorce (Contested grounds)",
        summary: "Provides grounds for dissolution of marriage including cruelty, desertion (continuous 2+ years), adultery, unsoundness of mind, or non-resumption of cohabitation after judicial separation/restitution decree.",
        keywords: "divorce cruelty desertion 13 hma hindu marriage",
    },
    BareActSeed {
        act_code: "HMA",
        act_name: "Hindu Marriage Act, 1955",
        section: "Section 13B",
        legacy_equivalent: "",
        title: "Divorce by mutual consent",
        summary: "Both spouses living separately for 1+ year may jointly petition; 6-month statutory cooling-off period between first and second motion may be waived at court's discretion (Amardeep Singh v. Harveen Kaur).",
        keywords: "mutual consent divorce 13b hma cooling off waiver",
    },
    BareActSeed {
        act_code: "PWDVA",
        act_name: "Protection of Women from Domestic Violence Act, 2005",
        section: "Section 12 / 18–20",
        legacy_equivalent: "",
        title: "Application to Magistrate & Protection / Monetary / Residence Orders",
        summary: "Allows an aggrieved woman in a domestic relationship to seek protection orders (Sec 18), residence/shared household protection (Sec 19), monetary relief (Sec 20), and interim/ex-parte orders (Sec 23).",
        keywords: "domestic violence pwdva 12 18 19 20 residence monetary maintenance",
    },
    BareActSeed {
        act_code: "CPA_2019",
        act_name: "Consumer Protection Act, 2019",
        section: "Section 35 / 34 / 69",
        legacy_equivalent: "Sec 12 CPA 1986",
        title: "Consumer complaint, District Commission jurisdiction & 2-year limitation",
        summary: "Permits consumer complaints for defect in goods, deficiency in service, or unfair trade practice where complainant resides/works; District Commission up to ₹50 lakh (revised Rules), limitation 2 years from cause of action under Sec 69.",
        keywords: "consumer complaint deficiency service unfair trade 35 69 limitation",
    },
    BareActSeed {
        act_code: "ARB",
        act_name: "Arbitration and Conciliation Act, 1996",
        section: "Section 9 / 11 / 21 / 34",
        legacy_equivalent: "",
        title: "Interim measures, Arbitrator appointment, Notice & Setting aside award",
        summary: "Sec 9 allows court interim protection; Sec 21 marks commencement upon receipt of arbitration notice (key for limitation); Sec 11 covers HC/SC appointment; Sec 34 sets narrow patent-illegality/public-policy grounds within 3 months (+30 days).",
        keywords: "arbitration 9 11 21 34 interim award notice setting aside",
    },
    BareActSeed {
        act_code: "ICA",
        act_name: "Indian Contract Act, 1872",
        section: "Section 73 & 74",
        legacy_equivalent: "",
        title: "Compensation for loss or damage caused by breach of contract",
        summary: "Sec 73 awards compensation for natural/foreseeable loss (excluding remote/indirect loss); Sec 74 caps liquidated damages/penalty at reasonable compensation not exceeding the named sum.",
        keywords: "breach contract damages compensation 73 74 liquidated",
    },
    BareActSeed {
        act_code: "LIM",
        act_name: "Limitation Act, 1963",
        section: "Section 5",
        legacy_equivalent: "",
        title: "Extension of prescribed period in certain cases (Condonation of Delay)",
        summary: "Permits admission of an appeal or application (not original suits) after the prescribed limitation period if the applicant satisfies the court that they had 'sufficient cause' for not preferring it in time.",
        keywords: "limitation delay condonation sufficient cause section 5 appeal",
    },
];

fn to_entry(seed: &BareActSeed) -> BareActEntry {
    let q = format!("{} {}", seed.act_name, seed.section);
    BareActEntry {
        act_code: seed.act_code.to_string(),
        act_name: seed.act_name.to_string(),
        section: seed.section.to_string(),
        legacy_equivalent: seed.legacy_equivalent.to_string(),
        title: seed.title.to_string(),
        summary: seed.summary.to_string(),
        india_code_url: format!(
            "https://www.indiacode.nic.in/simple-search?query={}",
            urlencoding::encode(&q)
        ),
    }
}

/// Searches the bundled offline Indian Bare Acts and BNS/BNSS/BSA 2023 crosswalk index.
pub fn search_bare_acts(query: &str, act_filter: Option<&str>) -> Vec<BareActEntry> {
    let clean_filter = act_filter
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "ALL")
        .map(|s| s.to_ascii_uppercase());
    let q = query.trim().to_ascii_lowercase();
    let tokens: Vec<&str> = q
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| t.len() >= 2)
        .collect();

    let mut scored: Vec<(i32, BareActEntry)> = Vec::new();
    for seed in BARE_ACT_SEEDS {
        if let Some(ref f) = clean_filter {
            if seed.act_code != f {
                continue;
            }
        }
        if tokens.is_empty() {
            scored.push((1, to_entry(seed)));
            continue;
        }
        let sec_l = seed.section.to_ascii_lowercase();
        let leg_l = seed.legacy_equivalent.to_ascii_lowercase();
        let act_l = format!("{} {}", seed.act_code, seed.act_name).to_ascii_lowercase();
        let title_l = seed.title.to_ascii_lowercase();
        let sum_l = seed.summary.to_ascii_lowercase();
        let kw_l = seed.keywords.to_ascii_lowercase();

        let mut score = 0i32;
        for tok in &tokens {
            if sec_l.contains(tok) || leg_l.contains(tok) {
                score += 12;
            } else if act_l.contains(tok) || title_l.contains(tok) {
                score += 6;
            } else if kw_l.contains(tok) {
                score += 4;
            } else if sum_l.contains(tok) {
                score += 2;
            }
        }
        if score > 0 {
            scored.push((score, to_entry(seed)));
        }
    }

    scored.sort_by(|a, b| b.0.cmp(&a.0));
    scored.into_iter().take(12).map(|(_, e)| e).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_bnss_equivalent_when_searching_legacy_crpc_section() {
        let hits = search_bare_acts("438 anticipatory bail", None);
        assert!(!hits.is_empty());
        assert_eq!(hits[0].act_code, "BNSS");
        assert!(hits[0].section.contains("482"));
        assert!(hits[0].india_code_url.starts_with("https://www.indiacode.nic.in/simple-search?query="));
    }

    #[test]
    fn finds_ni_act_138_and_respects_act_filter() {
        let hits = search_bare_acts("cheque dishonour 138", Some("NI_ACT"));
        assert!(!hits.is_empty());
        assert!(hits.iter().all(|h| h.act_code == "NI_ACT"));
    }
}
