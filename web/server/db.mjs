import { createHash } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

function resolveDefaultDbPath() {
  if (process.env.LAWYOURS_DB_PATH) {
    return process.env.LAWYOURS_DB_PATH;
  }
  if (existsSync("/data")) {
    return "/data/lawyours-saas.sqlite";
  }
  return join(__dirname, "..", "data", "lawyours-saas.sqlite");
}

/**
 * Computes a salted SHA-256 digest for storing the admin passcode.
 */
export function hashPasscode(passcode, salt = "lawyours_admin_salt_v1") {
  return createHash("sha256").update(`${salt}:${passcode}`).digest("hex");
}

/**
 * Opens and initializes the LawYours SaaS SQLite database with Law Firm groups, members, plans, and usage tracking.
 */
export function openSaasDb(dbPath = resolveDefaultDbPath()) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS admin_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      badge_color TEXT NOT NULL,
      monthly_price_inr INTEGER NOT NULL,
      annual_price_inr INTEGER NOT NULL,
      multi_user_addon_inr INTEGER NOT NULL,
      openrouter_model TEXT NOT NULL,
      monthly_ai_queries INTEGER NOT NULL,
      monthly_briefs_limit INTEGER NOT NULL,
      monthly_drafts_limit INTEGER NOT NULL,
      max_seats_multi INTEGER NOT NULL,
      allow_offline_local INTEGER NOT NULL DEFAULT 1,
      features_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS firms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      owner_email TEXT NOT NULL UNIQUE,
      plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      seat_mode TEXT NOT NULL DEFAULT 'single',
      max_seats INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      period_start TEXT NOT NULL DEFAULT (datetime('now')),
      period_end TEXT NOT NULL DEFAULT (datetime('now', '+30 days')),
      queries_used INTEGER NOT NULL DEFAULT 0,
      briefs_used INTEGER NOT NULL DEFAULT 0,
      drafts_used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS firm_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm_id INTEGER NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
      member_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'Advocate',
      status TEXT NOT NULL DEFAULT 'active',
      queries_used INTEGER NOT NULL DEFAULT 0,
      briefs_used INTEGER NOT NULL DEFAULT 0,
      drafts_used INTEGER NOT NULL DEFAULT 0,
      last_active_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS upgrade_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      account_name TEXT NOT NULL DEFAULT '',
      firm_id INTEGER,
      current_plan_id TEXT NOT NULL DEFAULT 'none',
      requested_plan_id TEXT NOT NULL,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      seat_mode TEXT NOT NULL DEFAULT 'single',
      requested_seats INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS usage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm_id INTEGER REFERENCES firms(id) ON DELETE SET NULL,
      member_id INTEGER REFERENCES firm_members(id) ON DELETE SET NULL,
      email TEXT NOT NULL,
      action_type TEXT NOT NULL,
      model_used TEXT NOT NULL,
      tokens_est INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS trial_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      identity_type TEXT NOT NULL,
      identity_key TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      guest_token TEXT UNIQUE,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL DEFAULT (datetime('now', '+7 days')),
      queries_used INTEGER NOT NULL DEFAULT 0,
      briefs_used INTEGER NOT NULL DEFAULT 0,
      drafts_used INTEGER NOT NULL DEFAULT 0,
      briefs_synthesized INTEGER NOT NULL DEFAULT 0,
      drafts_created INTEGER NOT NULL DEFAULT 0,
      converted_firm_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_trial_email ON trial_accounts(email);
    CREATE INDEX IF NOT EXISTS idx_trial_token ON trial_accounts(guest_token);

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL DEFAULT (datetime('now', '+12 hours'))
    );
  `);

  const setIfMissing = db.prepare(
    "INSERT OR IGNORE INTO admin_settings(key, value) VALUES (?, ?)"
  );
  const envPasscode = String(process.env.LAWYOURS_ADMIN_PASSCODE || "").trim();
  if (envPasscode) {
    db.prepare(
      "INSERT INTO admin_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run("admin_passcode_hash", hashPasscode(envPasscode));
  } else {
    setIfMissing.run("admin_passcode_hash", hashPasscode("lawyours-admin-2026"));
  }
  setIfMissing.run("openrouter_api_key", process.env.OPENROUTER_API_KEY || "");
  setIfMissing.run("zdr_enforced", "true");

  const planCount = db.prepare("SELECT COUNT(*) AS cnt FROM subscription_plans").get().cnt;
  if (planCount === 0) {
    const insertPlan = db.prepare(`
      INSERT INTO subscription_plans(
        id, name, tagline, badge_color, monthly_price_inr, annual_price_inr,
        multi_user_addon_inr, openrouter_model, monthly_ai_queries,
        monthly_briefs_limit, monthly_drafts_limit, max_seats_multi,
        allow_offline_local, features_json, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertPlan.run(
      "gold",
      "Gold",
      "Essential private AI chambers assistant for solo practitioners.",
      "gold",
      999,
      9590,
      499,
      "openai/gpt-4o-mini",
      200,
      25,
      50,
      5,
      1,
      JSON.stringify([
        "200 managed ZDR AI queries / month",
        "25 case brief syntheses / month",
        "50 AI-assisted drafts & built-in masked templates",
        "Google Calendar hearing alerts & per-case Drive sync",
        "Optional offline local model fallback",
      ]),
      1
    );

    insertPlan.run(
      "platinum",
      "Platinum",
      "High-throughput litigation intelligence for active trial & appellate counsel.",
      "navy",
      2499,
      23990,
      899,
      "google/gemini-2.5-flash",
      800,
      120,
      250,
      15,
      1,
      JSON.stringify([
        "800 managed ZDR AI queries / month",
        "120 case brief syntheses / month",
        "250 AI-assisted drafts + full CRAG precedent synthesis",
        "Multi-device Laptop + Mobile E2EE sync",
        "Law Firm Group support (up to 15 advocates)",
      ]),
      2
    );

    insertPlan.run(
      "diamond",
      "Diamond",
      "Flagship chambers & senior law firm tier with frontier legal reasoning.",
      "emerald",
      4999,
      47990,
      1299,
      "anthropic/claude-3.5-sonnet",
      3000,
      500,
      1200,
      50,
      1,
      JSON.stringify([
        "3,000 managed ZDR AI queries / month",
        "500 case brief syntheses / month",
        "1,200 AI-assisted drafts with frontier reasoning model",
        "Firm-wide multi-user groups (up to 50 advocates)",
        "Dedicated DPDP compliance audit trail & priority support",
      ]),
      3
    );
  }

  db.prepare(
    "UPDATE subscription_plans SET features_json = replace(features_json, '42 masked templates', 'built-in masked templates') WHERE features_json LIKE '%42 masked templates%'"
  ).run();

  const firmCount = db.prepare("SELECT COUNT(*) AS cnt FROM firms").get().cnt;
  if (firmCount === 0) {
    const info = db.prepare(`
      INSERT INTO firms(
        name, owner_email, plan_id, billing_cycle, seat_mode, max_seats, status, period_end
      ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+365 days'))
    `).run(
      "Chambers of Sagnik Dey",
      "deysagnik00@gmail.com",
      "platinum",
      "annual",
      "multi",
      10,
      "active"
    );
    db.prepare(`
      INSERT INTO firm_members(firm_id, member_name, email, role, status)
      VALUES (?, ?, ?, ?, 'active')
    `).run(Number(info.lastInsertRowid), "Sagnik Dey", "deysagnik00@gmail.com", "Managing Partner");
  }

  return db;
}
