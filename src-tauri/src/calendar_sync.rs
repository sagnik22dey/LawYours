use crate::ledger::{self, CaseEventRecord};
use chrono::Local;
use rusqlite::Connection;
use serde::Serialize;

const CALENDAR_EVENTS_BASE: &str = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

#[derive(Debug, thiserror::Error)]
pub enum CalendarError {
    #[error("google calendar sync consent not granted in Privacy & Data")]
    ConsentRequired,
    #[error("http error: {0}")]
    Http(String),
    #[error("token expired or unauthorized")]
    Unauthorized,
    #[error("ledger error: {0}")]
    Ledger(#[from] ledger::LedgerError),
    #[error("db error: {0}")]
    Sql(#[from] rusqlite::Error),
}

#[derive(Debug, Serialize, Clone, Default)]
pub struct CalendarSyncReport {
    pub created: usize,
    pub updated: usize,
    pub deleted: usize,
    pub skipped: usize,
    pub pulled: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct SuggestedHearingDate {
    pub iso_date: String,
    pub source_label: String,
    pub doc_title: String,
}

#[derive(Debug, Clone)]
pub struct CalendarLinkUpdate {
    pub event_id: i64,
    pub google_event_id: String,
    pub google_calendar_id: String,
    pub google_etag: String,
}

fn format_rfc3339(date: &str, time: &str) -> String {
    let offset = Local::now().offset().to_string();
    let clean_time = if time.trim().len() == 5 {
        format!("{}:00", time.trim())
    } else if time.trim().is_empty() {
        "10:30:00".to_string()
    } else {
        time.trim().to_string()
    };
    format!("{}T{}{}", date.trim(), clean_time, offset)
}

fn event_type_label(event_type: &str) -> &'static str {
    match event_type {
        "argument" => "Arguments",
        "filing" => "Filing Deadline",
        "evidence" => "Evidence / Cross-Exam",
        "conference" => "Client Conference",
        _ => "Court Hearing",
    }
}

fn build_google_event_payload(ev: &CaseEventRecord, pii_minimized: bool) -> serde_json::Value {
    let type_lbl = event_type_label(&ev.event_type);
    let summary = if pii_minimized {
        format!("[LawYours] {}: {}", type_lbl, ev.title)
    } else if ev.case_name.trim().is_empty() {
        format!("[LawYours] {}: {}", type_lbl, ev.title)
    } else {
        format!("[LawYours] {} — {} ({})", ev.case_name, ev.title, type_lbl)
    };

    let description = if pii_minimized {
        format!(
            "Scheduled via LawYours.\nType: {}\nCourt / Venue: {}\nDetails kept on-device under DPDP Act 2023.",
            type_lbl,
            if ev.court_hall.trim().is_empty() { "Not specified" } else { ev.court_hall.trim() }
        )
    } else {
        format!(
            "Case: {}\nType: {}\nCourt / Venue: {}\nNotes: {}",
            ev.case_name,
            type_lbl,
            ev.court_hall,
            ev.notes
        )
    };

    let mut overrides = Vec::new();
    if ev.reminder_minutes_primary > 0 {
        overrides.push(serde_json::json!({ "method": "popup", "minutes": ev.reminder_minutes_primary }));
        overrides.push(serde_json::json!({ "method": "email", "minutes": ev.reminder_minutes_primary }));
    }
    if ev.reminder_minutes_secondary > 0 && ev.reminder_minutes_secondary != ev.reminder_minutes_primary {
        overrides.push(serde_json::json!({ "method": "popup", "minutes": ev.reminder_minutes_secondary }));
        overrides.push(serde_json::json!({ "method": "email", "minutes": ev.reminder_minutes_secondary }));
    }

    serde_json::json!({
        "summary": summary,
        "location": ev.court_hall,
        "description": description,
        "start": {
            "dateTime": format_rfc3339(&ev.event_date, &ev.start_time)
        },
        "end": {
            "dateTime": format_rfc3339(&ev.event_date, &ev.end_time)
        },
        "reminders": {
            "useDefault": false,
            "overrides": overrides
        },
        "extendedProperties": {
            "private": {
                "lawyoursSyncId": ev.sync_id
            }
        }
    })
}

/// Pushes local hearing and argument events to the user's primary Google Calendar with reminders.
pub async fn sync_events_remote(
    access_token: &str,
    events: Vec<CaseEventRecord>,
    pii_minimized: bool,
) -> Result<(CalendarSyncReport, Vec<CalendarLinkUpdate>), CalendarError> {
    let client = reqwest::Client::new();
    let mut report = CalendarSyncReport::default();
    let mut link_updates = Vec::new();

    for ev in events {
        if ev.deleted_at.is_some() {
            if let Some(geid) = &ev.google_event_id {
                let cal_id = ev.google_calendar_id.as_deref().unwrap_or("primary");
                let url = format!(
                    "https://www.googleapis.com/calendar/v3/calendars/{}/events/{}",
                    urlencoding::encode(cal_id),
                    urlencoding::encode(geid)
                );
                let resp = client
                    .delete(&url)
                    .bearer_auth(access_token)
                    .send()
                    .await
                    .map_err(|e| CalendarError::Http(e.to_string()))?;
                if resp.status().as_u16() == 401 {
                    return Err(CalendarError::Unauthorized);
                }
                if resp.status().is_success() || resp.status().as_u16() == 404 || resp.status().as_u16() == 410 {
                    report.deleted += 1;
                } else {
                    report.errors.push(format!("Delete failed for '{}': HTTP {}", ev.title, resp.status()));
                }
            }
            continue;
        }

        if !ev.sync_to_calendar {
            report.skipped += 1;
            continue;
        }

        let payload = build_google_event_payload(&ev, pii_minimized);
        if let Some(geid) = &ev.google_event_id {
            let cal_id = ev.google_calendar_id.as_deref().unwrap_or("primary");
            let url = format!(
                "https://www.googleapis.com/calendar/v3/calendars/{}/events/{}",
                urlencoding::encode(cal_id),
                urlencoding::encode(geid)
            );
            let resp = client
                .patch(&url)
                .bearer_auth(access_token)
                .json(&payload)
                .send()
                .await
                .map_err(|e| CalendarError::Http(e.to_string()))?;
            if resp.status().as_u16() == 401 {
                return Err(CalendarError::Unauthorized);
            }
            if resp.status().is_success() {
                let v: serde_json::Value = resp.json().await.map_err(|e| CalendarError::Http(e.to_string()))?;
                link_updates.push(CalendarLinkUpdate {
                    event_id: ev.id,
                    google_event_id: v["id"].as_str().unwrap_or(geid).to_string(),
                    google_calendar_id: cal_id.to_string(),
                    google_etag: v["etag"].as_str().unwrap_or_default().to_string(),
                });
                report.updated += 1;
                continue;
            }
            if resp.status().as_u16() != 404 && resp.status().as_u16() != 410 {
                let text = resp.text().await.unwrap_or_default();
                report.errors.push(format!("Update failed for '{}': {}", ev.title, text));
                continue;
            }
        }

        let resp = client
            .post(CALENDAR_EVENTS_BASE)
            .bearer_auth(access_token)
            .json(&payload)
            .send()
            .await
            .map_err(|e| CalendarError::Http(e.to_string()))?;
        if resp.status().as_u16() == 401 {
            return Err(CalendarError::Unauthorized);
        }
        if resp.status().is_success() {
            let v: serde_json::Value = resp.json().await.map_err(|e| CalendarError::Http(e.to_string()))?;
            let new_id = v["id"].as_str().unwrap_or_default().to_string();
            let new_etag = v["etag"].as_str().unwrap_or_default().to_string();
            if !new_id.is_empty() {
                link_updates.push(CalendarLinkUpdate {
                    event_id: ev.id,
                    google_event_id: new_id,
                    google_calendar_id: "primary".to_string(),
                    google_etag: new_etag,
                });
            }
            report.created += 1;
        } else {
            let text = resp.text().await.unwrap_or_default();
            report.errors.push(format!("Create failed for '{}': {}", ev.title, text));
        }
    }

    Ok((report, link_updates))
}

/// Lists all case events including deleted ones awaiting Google Calendar removal.
pub fn collect_events_for_calendar_sync(
    conn: &Connection,
    case_id: Option<i64>,
) -> Result<Vec<CaseEventRecord>, CalendarError> {
    let mut stmt = if case_id.is_some() {
        conn.prepare(
            "SELECT e.id, e.sync_id, e.case_id, COALESCE(c.name, ''), e.title, e.event_type,
                    e.event_date, e.start_time, e.end_time, e.court_hall, e.notes,
                    e.reminder_minutes_primary, e.reminder_minutes_secondary,
                    e.google_event_id, e.google_calendar_id, e.google_etag,
                    e.sync_to_calendar, e.version, e.created_at, e.updated_at,
                    e.updated_by_device, e.deleted_at
             FROM case_events e
             JOIN cases c ON c.id = e.case_id
             WHERE e.case_id = ?1 AND (e.deleted_at IS NULL OR e.google_event_id IS NOT NULL)",
        )?
    } else {
        conn.prepare(
            "SELECT e.id, e.sync_id, e.case_id, COALESCE(c.name, ''), e.title, e.event_type,
                    e.event_date, e.start_time, e.end_time, e.court_hall, e.notes,
                    e.reminder_minutes_primary, e.reminder_minutes_secondary,
                    e.google_event_id, e.google_calendar_id, e.google_etag,
                    e.sync_to_calendar, e.version, e.created_at, e.updated_at,
                    e.updated_by_device, e.deleted_at
             FROM case_events e
             JOIN cases c ON c.id = e.case_id
             WHERE e.deleted_at IS NULL OR e.google_event_id IS NOT NULL",
        )?
    };
    let map_fn = |r: &rusqlite::Row<'_>| -> rusqlite::Result<CaseEventRecord> {
        Ok(CaseEventRecord {
            id: r.get(0)?,
            sync_id: r.get(1)?,
            case_id: r.get(2)?,
            case_name: r.get(3)?,
            title: r.get(4)?,
            event_type: r.get(5)?,
            event_date: r.get(6)?,
            start_time: r.get(7)?,
            end_time: r.get(8)?,
            court_hall: r.get(9)?,
            notes: r.get(10)?,
            reminder_minutes_primary: r.get(11)?,
            reminder_minutes_secondary: r.get(12)?,
            google_event_id: r.get(13)?,
            google_calendar_id: r.get(14)?,
            google_etag: r.get(15)?,
            sync_to_calendar: r.get::<_, i64>(16)? != 0,
            version: r.get(17)?,
            created_at: r.get(18)?,
            updated_at: r.get(19)?,
            updated_by_device: r.get(20)?,
            deleted_at: r.get(21)?,
        })
    };
    let rows = if let Some(cid) = case_id {
        stmt.query_map([cid], map_fn)?.collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map([], map_fn)?.collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

fn try_parse_iso_date(raw: &str) -> Option<String> {
    let token = raw.split(" — ").next().unwrap_or(raw).trim();
    let normalized = token.replace('/', ".").replace('-', ".");
    let parts: Vec<&str> = normalized.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    if parts[0].len() == 4 {
        let y: i32 = parts[0].parse().ok()?;
        let m: u32 = parts[1].parse().ok()?;
        let d: u32 = parts[2].parse().ok()?;
        if (1..=12).contains(&m) && (1..=31).contains(&d) && (1990..=2100).contains(&y) {
            return Some(format!("{y:04}-{m:02}-{d:02}"));
        }
    } else if parts[2].len() == 4 {
        let d: u32 = parts[0].parse().ok()?;
        let m: u32 = parts[1].parse().ok()?;
        let y: i32 = parts[2].parse().ok()?;
        if (1..=12).contains(&m) && (1..=31).contains(&d) && (1990..=2100).contains(&y) {
            return Some(format!("{y:04}-{m:02}-{d:02}"));
        }
    }
    None
}

/// Extracts candidate hearing or deadline dates from a case's structured extraction ledger.
pub fn suggest_dates_from_ledger(conn: &Connection, case_id: i64) -> Result<Vec<SuggestedHearingDate>, CalendarError> {
    let entries = ledger::case_ledger(conn, case_id)?;
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for e in entries {
        if e.field != "key_date" {
            continue;
        }
        if let Some(iso) = try_parse_iso_date(&e.value) {
            if seen.insert(iso.clone()) {
                out.push(SuggestedHearingDate {
                    iso_date: iso,
                    source_label: e.value,
                    doc_title: e.doc_title,
                });
            }
        }
    }
    Ok(out)
}

fn parse_google_times(start_raw: &str, end_raw: &str) -> (String, String, String) {
    let date = start_raw.get(0..10).unwrap_or("").to_string();
    let start_time = start_raw.get(11..16).unwrap_or("10:30").to_string();
    let end_time = end_raw.get(11..16).unwrap_or("11:30").to_string();
    (date, start_time, end_time)
}

fn parse_google_event(item: &serde_json::Value) -> Option<ledger::PulledEvent> {
    if item["status"].as_str() == Some("cancelled") {
        return None;
    }
    let google_event_id = item["id"].as_str()?.to_string();
    let start_raw = item["start"]["dateTime"]
        .as_str()
        .or_else(|| item["start"]["date"].as_str())
        .unwrap_or("");
    let end_raw = item["end"]["dateTime"]
        .as_str()
        .or_else(|| item["end"]["date"].as_str())
        .unwrap_or("");
    let (event_date, start_time, end_time) = parse_google_times(start_raw, end_raw);
    if event_date.is_empty() {
        return None;
    }
    Some(ledger::PulledEvent {
        google_event_id,
        etag: item["etag"].as_str().unwrap_or("").to_string(),
        summary: item["summary"]
            .as_str()
            .unwrap_or("Untitled Hearing")
            .trim()
            .to_string(),
        location: item["location"].as_str().unwrap_or("").trim().to_string(),
        description: item["description"].as_str().unwrap_or("").trim().to_string(),
        event_date,
        start_time,
        end_time,
        sync_id: item["extendedProperties"]["private"]["lawyoursSyncId"]
            .as_str()
            .map(|s| s.to_string()),
    })
}

/// Pulls hearing and argument events from the user's primary Google Calendar for a date window.
pub async fn pull_events_remote(
    access_token: &str,
    time_min: &str,
    time_max: &str,
) -> Result<Vec<ledger::PulledEvent>, CalendarError> {
    let client = reqwest::Client::new();
    let url = format!(
        "{}?timeMin={}&timeMax={}&singleEvents=true&orderBy=startTime&maxResults=250",
        CALENDAR_EVENTS_BASE,
        urlencoding::encode(time_min),
        urlencoding::encode(time_max)
    );
    let resp = client
        .get(&url)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| CalendarError::Http(e.to_string()))?;
    if resp.status().as_u16() == 401 {
        return Err(CalendarError::Unauthorized);
    }
    if !resp.status().is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(CalendarError::Http(format!("calendar pull failed: {}", text)));
    }
    let v: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| CalendarError::Http(e.to_string()))?;
    let items = v["items"].as_array().cloned().unwrap_or_default();
    Ok(items.iter().filter_map(parse_google_event).collect())
}
