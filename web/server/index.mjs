import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hashPasscode, openSaasDb } from "./db.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_DIR = join(__dirname, "..", "dist");
const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-google-token, x-admin-token, x-device-id",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return {};
  }
  return JSON.parse(raw);
}

function maskKey(key) {
  const trimmed = String(key || "").trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.length <= 10) {
    return "••••••••";
  }
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

function getSetting(db, key, fallback = "") {
  const row = db.prepare("SELECT value FROM admin_settings WHERE key = ?").get(key);
  return row ? row.value : fallback;
}

function setSetting(db, key, value) {
  db.prepare(
    "INSERT INTO admin_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(key, String(value));
}

function formatPlanRow(row, includeModel = false) {
  let features = [];
  try {
    features = JSON.parse(row.features_json || "[]");
  } catch {
    features = [];
  }
  const out = {
    id: row.id,
    name: row.name,
    tagline: row.tagline,
    badge_color: row.badge_color,
    monthly_price_inr: row.monthly_price_inr,
    annual_price_inr: row.annual_price_inr,
    multi_user_addon_inr: row.multi_user_addon_inr,
    monthly_ai_queries: row.monthly_ai_queries,
    monthly_briefs_limit: row.monthly_briefs_limit,
    monthly_drafts_limit: row.monthly_drafts_limit,
    max_seats_multi: row.max_seats_multi,
    allow_offline_local: Boolean(row.allow_offline_local),
    features,
    sort_order: row.sort_order,
  };
  if (includeModel) {
    out.openrouter_model = row.openrouter_model;
  }
  return out;
}

function resolveMemberAccount(db, email) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) {
    return null;
  }
  const row = db
    .prepare(
      `SELECT m.id AS member_id, m.firm_id, m.member_name, m.email AS member_email,
              m.role AS member_role, m.status AS member_status,
              m.queries_used AS member_queries_used, m.briefs_used AS member_briefs_used,
              m.drafts_used AS member_drafts_used,
              f.name AS firm_name, f.owner_email, f.plan_id, f.billing_cycle, f.seat_mode,
              f.max_seats, f.status AS firm_status, f.period_start, f.period_end,
              f.queries_used AS firm_queries_used, f.briefs_used AS firm_briefs_used,
              f.drafts_used AS firm_drafts_used,
              p.name AS plan_name, p.openrouter_model, p.monthly_ai_queries,
              p.monthly_briefs_limit, p.monthly_drafts_limit, p.allow_offline_local
       FROM firm_members m
       JOIN firms f ON f.id = m.firm_id
       JOIN subscription_plans p ON p.id = f.plan_id
       WHERE lower(m.email) = ?`
    )
    .get(cleanEmail);
  return row || null;
}

function buildClientStatusPayload(db, acc) {
  const seatCountRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM firm_members WHERE firm_id = ? AND status = 'active'")
    .get(acc.firm_id);
  const pendingReq = db
    .prepare(
      `SELECT id, requested_plan_id, billing_cycle, seat_mode, requested_seats, status, created_at
       FROM upgrade_requests
       WHERE (firm_id = ? OR lower(email) = ?) AND status = 'pending'
       ORDER BY id DESC LIMIT 1`
    )
    .get(acc.firm_id, acc.member_email.toLowerCase());

  return {
    registered: true,
    firm_id: acc.firm_id,
    firm_name: acc.firm_name,
    member_name: acc.member_name,
    email: acc.member_email,
    role: acc.member_role,
    plan_id: acc.plan_id,
    plan_name: acc.plan_name,
    billing_cycle: acc.billing_cycle,
    seat_mode: acc.seat_mode,
    max_seats: acc.max_seats,
    active_seats: Number(seatCountRow?.cnt || 1),
    status: acc.firm_status === "active" && acc.member_status === "active" ? "active" : "suspended",
    period_start: acc.period_start,
    period_end: acc.period_end,
    queries_used: acc.firm_queries_used,
    queries_limit: acc.monthly_ai_queries,
    briefs_used: acc.firm_briefs_used,
    briefs_limit: acc.monthly_briefs_limit,
    drafts_used: acc.firm_drafts_used,
    drafts_limit: acc.monthly_drafts_limit,
    member_queries_used: acc.member_queries_used,
    allow_offline_local: Boolean(acc.allow_offline_local),
    pending_upgrade: pendingReq || null,
  };
}

/**
 * Verifies a Google OAuth access token directly with Google userinfo API.
 */
async function verifyGoogleAccessToken(accessToken) {
  const resp = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) {
    throw new Error("Google sign-in expired or invalid. Please reconnect Google in Privacy & Sync.");
  }
  const info = await resp.json();
  const email = String(info?.email || "").trim().toLowerCase();
  if (!email) {
    throw new Error("Google account did not return a verified email address.");
  }
  return {
    email,
    name: String(info?.name || email).trim(),
  };
}

/**
 * Calls OpenRouter Chat Completions using the admin-configured server key and model.
 */
async function callOpenRouterManaged({ apiKey, model, systemPrompt, userPrompt, zdrEnforced }) {
  const payload = {
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.2,
  };
  if (zdrEnforced) {
    payload.provider = {
      zdr: true,
      data_collection: "deny",
    };
  }
  const resp = await fetch(OPENROUTER_CHAT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://lawyours.in",
      "X-Title": "LawYours Chambers Managed AI",
    },
    body: JSON.stringify(payload),
  });
  const text = await resp.text();
  if (!resp.ok) {
    let msg = `OpenRouter returned HTTP ${resp.status}`;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error?.message) {
        msg = `OpenRouter error (${resp.status}): ${parsed.error.message}`;
      }
    } catch {
      msg = `OpenRouter error (${resp.status})`;
    }
    throw new Error(msg);
  }
  const json = JSON.parse(text);
  const content = json?.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("OpenRouter returned an empty completion.");
  }
  const totalTokens = Number(json?.usage?.total_tokens || 0);
  return { content, totalTokens };
}

/**
 * Creates the LawYours SaaS HTTP server (Landing Page, Admin Console, Firm Groups, and Managed OpenRouter Proxy).
 */
export function createSaasServer(options = {}) {
  const db = openSaasDb(options.dbPath);
  const adminSessions = new Set();
  const tokenCache = new Map();
  const completionHandler = options.completionHandler || callOpenRouterManaged;
  const googleVerifier = options.googleVerifier || verifyGoogleAccessToken;

  function requireAdmin(req, res) {
    const tok = req.headers["x-admin-token"];
    if (!tok || !adminSessions.has(String(tok))) {
      sendJson(res, 401, { error: "Admin authentication required." });
      return false;
    }
    return true;
  }

  function extractGoogleToken(req) {
    const headerTok = req.headers["x-google-token"];
    if (headerTok) {
      return String(headerTok).trim();
    }
    const auth = req.headers.authorization;
    if (auth && String(auth).startsWith("Bearer ")) {
      return String(auth).slice(7).trim();
    }
    return "";
  }

  async function authenticateGoogleUser(req) {
    const rawToken = extractGoogleToken(req);
    if (!rawToken) {
      const err = new Error("Sign in with Google first to access your subscription.");
      err.statusCode = 401;
      throw err;
    }
    const digest = createHash("sha256").update(rawToken).digest("hex");
    const cached = tokenCache.get(digest);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.user;
    }
    try {
      const user = await googleVerifier(rawToken);
      tokenCache.set(digest, { user, expiresAt: Date.now() + 5 * 60 * 1000 });
      return user;
    } catch (e) {
      const err = new Error(String(e?.message || e));
      err.statusCode = 401;
      throw err;
    }
  }

  const server = createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") {
        sendJson(res, 200, { ok: true });
        return;
      }

      const urlObj = new URL(req.url || "/", "http://127.0.0.1");
      const path = urlObj.pathname;

      if (req.method === "GET" && path === "/api/health") {
        sendJson(res, 200, { ok: true, service: "lawyours-saas" });
        return;
      }

      if (req.method === "GET" && path === "/api/public/plans") {
        const rows = db
          .prepare("SELECT * FROM subscription_plans ORDER BY sort_order ASC")
          .all();
        sendJson(res, 200, {
          plans: rows.map((r) => formatPlanRow(r, false)),
          currency: "INR",
        });
        return;
      }

      if (req.method === "POST" && path === "/api/public/request-plan") {
        const body = await readJsonBody(req);
        const email = String(body.email || "").trim().toLowerCase();
        const accountName = String(body.account_name || "").trim();
        const requestedPlan = String(body.requested_plan_id || "gold").trim();
        const billingCycle = body.billing_cycle === "annual" ? "annual" : "monthly";
        const seatMode = body.seat_mode === "multi" ? "multi" : "single";
        const requestedSeats = Math.max(1, Number(body.requested_seats || 1));
        const notes = String(body.notes || "").trim();

        if (!email || !accountName) {
          sendJson(res, 400, { error: "Account name and email are required." });
          return;
        }
        const planExists = db
          .prepare("SELECT id FROM subscription_plans WHERE id = ?")
          .get(requestedPlan);
        if (!planExists) {
          sendJson(res, 400, { error: "Selected plan does not exist." });
          return;
        }
        const info = db
          .prepare(
            `INSERT INTO upgrade_requests(
              email, account_name, current_plan_id, requested_plan_id, billing_cycle, seat_mode, requested_seats, notes
            ) VALUES (?, ?, 'none', ?, ?, ?, ?, ?)`
          )
          .run(email, accountName, requestedPlan, billingCycle, seatMode, requestedSeats, notes);
        sendJson(res, 201, {
          id: Number(info.lastInsertRowid),
          message: "Activation request submitted. An admin will add your firm/account shortly.",
        });
        return;
      }

      if (req.method === "GET" && path === "/api/client/subscription") {
        const gUser = await authenticateGoogleUser(req);
        const publicPlans = db
          .prepare("SELECT * FROM subscription_plans ORDER BY sort_order ASC")
          .all()
          .map((r) => formatPlanRow(r, false));
        const acc = resolveMemberAccount(db, gUser.email);
        if (!acc) {
          const pendingReq = db
            .prepare(
              `SELECT id, requested_plan_id, billing_cycle, seat_mode, requested_seats, status, created_at
               FROM upgrade_requests WHERE lower(email) = ? AND status = 'pending' ORDER BY id DESC LIMIT 1`
            )
            .get(gUser.email);
          sendJson(res, 200, {
            subscription: {
              registered: false,
              email: gUser.email,
              member_name: gUser.name,
              pending_upgrade: pendingReq || null,
            },
            available_plans: publicPlans,
          });
          return;
        }
        sendJson(res, 200, {
          subscription: buildClientStatusPayload(db, acc),
          available_plans: publicPlans,
        });
        return;
      }

      if (req.method === "POST" && path === "/api/client/upgrade-request") {
        const gUser = await authenticateGoogleUser(req);
        const acc = resolveMemberAccount(db, gUser.email);
        const body = await readJsonBody(req);
        const requestedPlan = String(body.requested_plan_id || "").trim();
        const plan = db
          .prepare("SELECT id FROM subscription_plans WHERE id = ?")
          .get(requestedPlan);
        if (!plan) {
          sendJson(res, 400, { error: "Invalid target plan." });
          return;
        }
        const billingCycle = body.billing_cycle === "annual" ? "annual" : acc?.billing_cycle || "monthly";
        const seatMode = body.seat_mode === "multi" ? "multi" : acc?.seat_mode || "single";
        const requestedSeats = Math.max(1, Number(body.requested_seats || acc?.max_seats || 1));
        const notes = String(body.notes || "").trim();

        const info = db
          .prepare(
            `INSERT INTO upgrade_requests(
              email, account_name, firm_id, current_plan_id, requested_plan_id, billing_cycle, seat_mode, requested_seats, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            gUser.email,
            acc ? acc.firm_name : gUser.name,
            acc ? acc.firm_id : null,
            acc ? acc.plan_id : "none",
            requestedPlan,
            billingCycle,
            seatMode,
            requestedSeats,
            notes
          );
        sendJson(res, 201, {
          id: Number(info.lastInsertRowid),
          status: "pending",
          message: `Request for ${requestedPlan.toUpperCase()} sent to LawYours Admin.`,
        });
        return;
      }

      if (req.method === "POST" && path === "/api/client/ai/complete") {
        const gUser = await authenticateGoogleUser(req);
        const acc = resolveMemberAccount(db, gUser.email);
        if (!acc) {
          sendJson(res, 403, {
            error: `Google account ${gUser.email} is not yet assigned to an active LawYours plan. Request activation in Plan & AI Access.`,
          });
          return;
        }
        if (acc.firm_status !== "active" || acc.member_status !== "active") {
          sendJson(res, 403, {
            error: "Your firm or member seat is currently suspended. Contact your firm administrator or LawYours Admin.",
          });
          return;
        }

        const body = await readJsonBody(req);
        const actionType = ["crag", "brief", "draft_assist", "translate", "grammar_check"].includes(body.action_type)
          ? body.action_type
          : "crag";
        const systemPrompt = String(body.system_prompt || "");
        const userPrompt = String(body.user_prompt || "");
        if (!userPrompt.trim()) {
          sendJson(res, 400, { error: "Prompt cannot be empty." });
          return;
        }

        if (acc.firm_queries_used >= acc.monthly_ai_queries) {
          sendJson(res, 429, {
            error: `Monthly firm AI query limit reached (${acc.firm_queries_used}/${acc.monthly_ai_queries}) on ${acc.plan_name} plan. Request an upgrade or switch to Offline Mode.`,
          });
          return;
        }
        if (actionType === "brief" && acc.firm_briefs_used >= acc.monthly_briefs_limit) {
          sendJson(res, 429, {
            error: `Monthly Case Brief limit reached (${acc.firm_briefs_used}/${acc.monthly_briefs_limit}) on ${acc.plan_name} plan.`,
          });
          return;
        }
        if (actionType === "draft_assist" && acc.firm_drafts_used >= acc.monthly_drafts_limit) {
          sendJson(res, 429, {
            error: `Monthly Draft Assistant limit reached (${acc.firm_drafts_used}/${acc.monthly_drafts_limit}) on ${acc.plan_name} plan.`,
          });
          return;
        }

        const apiKey = getSetting(db, "openrouter_api_key", "").trim();
        if (!apiKey) {
          sendJson(res, 503, {
            error: "LawYours Cloud AI key is not yet configured in the Admin Console.",
          });
          return;
        }
        const zdrEnforced = getSetting(db, "zdr_enforced", "true") !== "false";

        const result = await completionHandler({
          apiKey,
          model: acc.openrouter_model,
          systemPrompt,
          userPrompt,
          zdrEnforced,
        });

        const briefInc = actionType === "brief" ? 1 : 0;
        const draftInc = actionType === "draft_assist" ? 1 : 0;

        db.prepare(
          `UPDATE firms
           SET queries_used = queries_used + 1,
               briefs_used = briefs_used + ?,
               drafts_used = drafts_used + ?
           WHERE id = ?`
        ).run(briefInc, draftInc, acc.firm_id);

        db.prepare(
          `UPDATE firm_members
           SET queries_used = queries_used + 1,
               briefs_used = briefs_used + ?,
               drafts_used = drafts_used + ?,
               last_active_at = datetime('now')
           WHERE id = ?`
        ).run(briefInc, draftInc, acc.member_id);

        const estTokens =
          result.totalTokens ||
          Math.ceil((systemPrompt.length + userPrompt.length + result.content.length) / 4);
        db.prepare(
          "INSERT INTO usage_logs(firm_id, member_id, email, action_type, model_used, tokens_est) VALUES (?, ?, ?, ?, ?, ?)"
        ).run(acc.firm_id, acc.member_id, acc.member_email, actionType, acc.openrouter_model, estTokens);

        const updatedAcc = resolveMemberAccount(db, gUser.email);
        sendJson(res, 200, {
          content: result.content,
          plan_name: updatedAcc.plan_name,
          firm_name: updatedAcc.firm_name,
          zdr_enforced: zdrEnforced,
          usage: buildClientStatusPayload(db, updatedAcc),
        });
        return;
      }

      if (req.method === "POST" && path === "/api/admin/login") {
        const body = await readJsonBody(req);
        const passcode = String(body.passcode || "");
        const expectedHash = getSetting(db, "admin_passcode_hash", "");
        if (!passcode || hashPasscode(passcode) !== expectedHash) {
          sendJson(res, 401, { error: "Invalid admin passcode." });
          return;
        }
        const token = randomBytes(24).toString("hex");
        adminSessions.add(token);
        sendJson(res, 200, { token });
        return;
      }

      if (req.method === "GET" && path === "/api/admin/overview") {
        if (!requireAdmin(req, res)) {
          return;
        }
        const plans = db
          .prepare("SELECT * FROM subscription_plans ORDER BY sort_order ASC")
          .all()
          .map((r) => formatPlanRow(r, true));
        const firmRows = db
          .prepare(
            `SELECT f.*, p.name AS plan_name, p.openrouter_model,
                    p.monthly_ai_queries, p.monthly_briefs_limit, p.monthly_drafts_limit
             FROM firms f
             JOIN subscription_plans p ON p.id = f.plan_id
             ORDER BY f.id DESC`
          )
          .all();
        const membersStmt = db.prepare("SELECT * FROM firm_members WHERE firm_id = ? ORDER BY id ASC");
        const firms = firmRows.map((f) => ({
          ...f,
          members: membersStmt.all(f.id),
        }));
        const upgradeRequests = db
          .prepare("SELECT * FROM upgrade_requests ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, id DESC")
          .all();
        const usageLogs = db
          .prepare(
            `SELECT l.*, COALESCE(f.name, '') AS firm_name
             FROM usage_logs l
             LEFT JOIN firms f ON f.id = l.firm_id
             ORDER BY l.id DESC LIMIT 50`
          )
          .all();
        const rawKey = getSetting(db, "openrouter_api_key", "");
        const zdrEnforced = getSetting(db, "zdr_enforced", "true") !== "false";

        sendJson(res, 200, {
          settings: {
            has_openrouter_key: Boolean(rawKey.trim()),
            masked_openrouter_key: maskKey(rawKey),
            zdr_enforced: zdrEnforced,
          },
          plans,
          firms,
          upgrade_requests: upgradeRequests,
          usage_logs: usageLogs,
        });
        return;
      }

      if (req.method === "POST" && path === "/api/admin/settings") {
        if (!requireAdmin(req, res)) {
          return;
        }
        const body = await readJsonBody(req);
        if (body.clear_openrouter_key) {
          setSetting(db, "openrouter_api_key", "");
        } else if (typeof body.openrouter_api_key === "string" && body.openrouter_api_key.trim()) {
          setSetting(db, "openrouter_api_key", body.openrouter_api_key.trim());
        }
        if (typeof body.zdr_enforced === "boolean") {
          setSetting(db, "zdr_enforced", body.zdr_enforced ? "true" : "false");
        }
        if (typeof body.new_admin_passcode === "string" && body.new_admin_passcode.trim().length >= 6) {
          setSetting(db, "admin_passcode_hash", hashPasscode(body.new_admin_passcode.trim()));
        }
        const rawKey = getSetting(db, "openrouter_api_key", "");
        sendJson(res, 200, {
          has_openrouter_key: Boolean(rawKey.trim()),
          masked_openrouter_key: maskKey(rawKey),
          zdr_enforced: getSetting(db, "zdr_enforced", "true") !== "false",
        });
        return;
      }

      if (req.method === "POST" && path === "/api/admin/test-openrouter") {
        if (!requireAdmin(req, res)) {
          return;
        }
        const body = await readJsonBody(req);
        const rawKey = String(body.openrouter_api_key || "").trim() || getSetting(db, "openrouter_api_key", "").trim();
        const model = String(body.model || "openai/gpt-4o-mini").trim();
        const zdrEnforced = typeof body.zdr_enforced === "boolean"
          ? body.zdr_enforced
          : getSetting(db, "zdr_enforced", "true") !== "false";
        if (!rawKey) {
          sendJson(res, 400, { error: "Provide or save an OpenRouter API key first." });
          return;
        }
        const out = await completionHandler({
          apiKey: rawKey,
          model,
          systemPrompt: "Reply with one brief sentence.",
          userPrompt: "Confirm LawYours managed OpenRouter ZDR route is operational.",
          zdrEnforced,
        });
        sendJson(res, 200, { reply: out.content, model });
        return;
      }

      const planMatch = path.match(/^\/api\/admin\/plans\/([a-z0-9_-]+)$/);
      if (req.method === "PUT" && planMatch) {
        if (!requireAdmin(req, res)) {
          return;
        }
        const planId = planMatch[1];
        const body = await readJsonBody(req);
        const existing = db.prepare("SELECT * FROM subscription_plans WHERE id = ?").get(planId);
        if (!existing) {
          sendJson(res, 404, { error: "Plan not found." });
          return;
        }
        db.prepare(
          `UPDATE subscription_plans
           SET tagline = ?, monthly_price_inr = ?, annual_price_inr = ?, multi_user_addon_inr = ?,
               openrouter_model = ?, monthly_ai_queries = ?, monthly_briefs_limit = ?,
               monthly_drafts_limit = ?, max_seats_multi = ?, allow_offline_local = ?
           WHERE id = ?`
        ).run(
          String(body.tagline ?? existing.tagline),
          Number(body.monthly_price_inr ?? existing.monthly_price_inr),
          Number(body.annual_price_inr ?? existing.annual_price_inr),
          Number(body.multi_user_addon_inr ?? existing.multi_user_addon_inr),
          String(body.openrouter_model ?? existing.openrouter_model).trim(),
          Number(body.monthly_ai_queries ?? existing.monthly_ai_queries),
          Number(body.monthly_briefs_limit ?? existing.monthly_briefs_limit),
          Number(body.monthly_drafts_limit ?? existing.monthly_drafts_limit),
          Number(body.max_seats_multi ?? existing.max_seats_multi),
          body.allow_offline_local === false ? 0 : 1,
          planId
        );
        const updated = db.prepare("SELECT * FROM subscription_plans WHERE id = ?").get(planId);
        sendJson(res, 200, { plan: formatPlanRow(updated, true) });
        return;
      }

      if (req.method === "POST" && path === "/api/admin/firms") {
        if (!requireAdmin(req, res)) {
          return;
        }
        const body = await readJsonBody(req);
        const firmName = String(body.name || "").trim();
        const ownerEmail = String(body.owner_email || "").trim().toLowerCase();
        const ownerName = String(body.owner_name || firmName).trim();
        const planId = String(body.plan_id || "gold").trim();
        const billingCycle = body.billing_cycle === "annual" ? "annual" : "monthly";
        const seatMode = body.seat_mode === "multi" ? "multi" : "single";
        const maxSeats = seatMode === "multi" ? Math.max(2, Number(body.max_seats || 5)) : 1;
        if (!firmName || !ownerEmail) {
          sendJson(res, 400, { error: "Firm/Advocate name and owner Google email are required." });
          return;
        }
        const days = billingCycle === "annual" ? 365 : 30;
        const info = db
          .prepare(
            `INSERT INTO firms(
              name, owner_email, plan_id, billing_cycle, seat_mode, max_seats, status, period_end
            ) VALUES (?, ?, ?, ?, ?, ?, 'active', datetime('now', ?))`
          )
          .run(firmName, ownerEmail, planId, billingCycle, seatMode, maxSeats, `+${days} days`);
        const firmId = Number(info.lastInsertRowid);
        db.prepare(
          "INSERT INTO firm_members(firm_id, member_name, email, role, status) VALUES (?, ?, ?, ?, 'active')"
        ).run(firmId, ownerName, ownerEmail, seatMode === "multi" ? "Managing Partner" : "Advocate");
        const created = db.prepare("SELECT * FROM firms WHERE id = ?").get(firmId);
        sendJson(res, 201, { firm: created });
        return;
      }

      const firmPatchMatch = path.match(/^\/api\/admin\/firms\/(\d+)$/);
      if (req.method === "PATCH" && firmPatchMatch) {
        if (!requireAdmin(req, res)) {
          return;
        }
        const firmId = Number(firmPatchMatch[1]);
        const existing = db.prepare("SELECT * FROM firms WHERE id = ?").get(firmId);
        if (!existing) {
          sendJson(res, 404, { error: "Firm group not found." });
          return;
        }
        const body = await readJsonBody(req);
        if (body.reset_usage) {
          db.prepare("UPDATE firms SET queries_used = 0, briefs_used = 0, drafts_used = 0 WHERE id = ?").run(firmId);
          db.prepare("UPDATE firm_members SET queries_used = 0, briefs_used = 0, drafts_used = 0 WHERE firm_id = ?").run(firmId);
        }
        const nextName = String(body.name ?? existing.name).trim();
        const nextPlan = String(body.plan_id ?? existing.plan_id);
        const nextBilling = body.billing_cycle === "annual" || body.billing_cycle === "monthly" ? body.billing_cycle : existing.billing_cycle;
        const nextSeatMode = body.seat_mode === "multi" || body.seat_mode === "single" ? body.seat_mode : existing.seat_mode;
        const nextMaxSeats = nextSeatMode === "single" ? 1 : Math.max(2, Number(body.max_seats ?? existing.max_seats));
        const nextStatus = ["active", "suspended", "pending"].includes(body.status) ? body.status : existing.status;

        db.prepare(
          `UPDATE firms
           SET name = ?, plan_id = ?, billing_cycle = ?, seat_mode = ?, max_seats = ?, status = ?
           WHERE id = ?`
        ).run(nextName, nextPlan, nextBilling, nextSeatMode, nextMaxSeats, nextStatus, firmId);
        const updated = db.prepare("SELECT * FROM firms WHERE id = ?").get(firmId);
        sendJson(res, 200, { firm: updated });
        return;
      }

      const firmMemberAddMatch = path.match(/^\/api\/admin\/firms\/(\d+)\/members$/);
      if (req.method === "POST" && firmMemberAddMatch) {
        if (!requireAdmin(req, res)) {
          return;
        }
        const firmId = Number(firmMemberAddMatch[1]);
        const firm = db.prepare("SELECT * FROM firms WHERE id = ?").get(firmId);
        if (!firm) {
          sendJson(res, 404, { error: "Firm group not found." });
          return;
        }
        const currentCount = db
          .prepare("SELECT COUNT(*) AS cnt FROM firm_members WHERE firm_id = ?")
          .get(firmId).cnt;
        if (currentCount >= firm.max_seats) {
          sendJson(res, 400, { error: `Seat limit reached (${currentCount}/${firm.max_seats}). Increase max seats or upgrade plan first.` });
          return;
        }
        const body = await readJsonBody(req);
        const memberName = String(body.member_name || "").trim();
        const email = String(body.email || "").trim().toLowerCase();
        const role = String(body.role || "Associate").trim();
        if (!memberName || !email) {
          sendJson(res, 400, { error: "Member name and Google email are required." });
          return;
        }
        const info = db
          .prepare(
            "INSERT INTO firm_members(firm_id, member_name, email, role, status) VALUES (?, ?, ?, ?, 'active')"
          )
          .run(firmId, memberName, email, role);
        const created = db.prepare("SELECT * FROM firm_members WHERE id = ?").get(info.lastInsertRowid);
        sendJson(res, 201, { member: created });
        return;
      }

      const memberMatch = path.match(/^\/api\/admin\/members\/(\d+)$/);
      if (req.method === "PATCH" && memberMatch) {
        if (!requireAdmin(req, res)) {
          return;
        }
        const memberId = Number(memberMatch[1]);
        const existing = db.prepare("SELECT * FROM firm_members WHERE id = ?").get(memberId);
        if (!existing) {
          sendJson(res, 404, { error: "Member not found." });
          return;
        }
        const body = await readJsonBody(req);
        const nextRole = String(body.role ?? existing.role).trim();
        const nextStatus = ["active", "suspended"].includes(body.status) ? body.status : existing.status;
        const nextFirmId = body.firm_id ? Number(body.firm_id) : existing.firm_id;
        db.prepare("UPDATE firm_members SET firm_id = ?, role = ?, status = ? WHERE id = ?").run(
          nextFirmId,
          nextRole,
          nextStatus,
          memberId
        );
        const updated = db.prepare("SELECT * FROM firm_members WHERE id = ?").get(memberId);
        sendJson(res, 200, { member: updated });
        return;
      }

      if (req.method === "DELETE" && memberMatch) {
        if (!requireAdmin(req, res)) {
          return;
        }
        const memberId = Number(memberMatch[1]);
        db.prepare("DELETE FROM firm_members WHERE id = ?").run(memberId);
        sendJson(res, 200, { deleted: memberId });
        return;
      }

      const reqResolveMatch = path.match(/^\/api\/admin\/upgrade-requests\/(\d+)\/resolve$/);
      if (req.method === "POST" && reqResolveMatch) {
        if (!requireAdmin(req, res)) {
          return;
        }
        const reqId = Number(reqResolveMatch[1]);
        const upgradeReq = db.prepare("SELECT * FROM upgrade_requests WHERE id = ?").get(reqId);
        if (!upgradeReq) {
          sendJson(res, 404, { error: "Request not found." });
          return;
        }
        const body = await readJsonBody(req);
        const action = body.action === "reject" ? "rejected" : "approved";

        if (action === "approved") {
          const existingAcc = resolveMemberAccount(db, upgradeReq.email);
          const days = upgradeReq.billing_cycle === "annual" ? 365 : 30;
          const maxSeats = upgradeReq.seat_mode === "single" ? 1 : Math.max(2, upgradeReq.requested_seats || 5);
          if (existingAcc) {
            db.prepare(
              `UPDATE firms
               SET plan_id = ?, billing_cycle = ?, seat_mode = ?, max_seats = ?, status = 'active',
                   period_end = datetime('now', ?)
               WHERE id = ?`
            ).run(
              upgradeReq.requested_plan_id,
              upgradeReq.billing_cycle,
              upgradeReq.seat_mode,
              maxSeats,
              `+${days} days`,
              existingAcc.firm_id
            );
          } else {
            const info = db
              .prepare(
                `INSERT INTO firms(
                  name, owner_email, plan_id, billing_cycle, seat_mode, max_seats, status, period_end
                ) VALUES (?, ?, ?, ?, ?, ?, 'active', datetime('now', ?))`
              )
              .run(
                upgradeReq.account_name || upgradeReq.email,
                upgradeReq.email.toLowerCase(),
                upgradeReq.requested_plan_id,
                upgradeReq.billing_cycle,
                upgradeReq.seat_mode,
                maxSeats,
                `+${days} days`
              );
            db.prepare(
              "INSERT INTO firm_members(firm_id, member_name, email, role, status) VALUES (?, ?, ?, ?, 'active')"
            ).run(
              Number(info.lastInsertRowid),
              upgradeReq.account_name || upgradeReq.email,
              upgradeReq.email.toLowerCase(),
              upgradeReq.seat_mode === "multi" ? "Managing Partner" : "Advocate"
            );
          }
        }

        db.prepare(
          "UPDATE upgrade_requests SET status = ?, resolved_at = datetime('now') WHERE id = ?"
        ).run(action, reqId);
        sendJson(res, 200, { id: reqId, status: action });
        return;
      }

      if (req.method === "GET" && existsSync(DIST_DIR)) {
        const normalizedPath = path.replace(/\/+$/, "") || "/";
        if (normalizedPath === "/admin" || normalizedPath.startsWith("/admin/")) {
          sendJson(res, 404, { error: "Not found" });
          return;
        }
        const cleanPath = path === "/" ? "index.html" : path.replace(/^\/+/, "");
        const candidate = join(DIST_DIR, cleanPath);
        const target = existsSync(candidate) ? candidate : join(DIST_DIR, "index.html");
        const ext = extname(target);
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        res.end(readFileSync(target));
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const code = Number(err?.statusCode || 500);
      sendJson(res, code, { error: String(err?.message || err) });
    }
  });

  return { server, db };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || "0.0.0.0";
  const { server } = createSaasServer();
  server.listen(port, host, () => {
    console.log(`LawYours SaaS API & Admin server listening on http://${host}:${port}`);
  });
}
