export interface PlanRecord {
  id: string;
  name: string;
  tagline: string;
  badge_color: string;
  monthly_price_inr: number;
  annual_price_inr: number;
  multi_user_addon_inr: number;
  openrouter_model?: string;
  monthly_ai_queries: number;
  monthly_briefs_limit: number;
  monthly_drafts_limit: number;
  max_seats_multi: number;
  allow_offline_local: boolean;
  features: string[];
  sort_order: number;
}

export interface FirmMemberRecord {
  id: number;
  firm_id: number;
  member_name: string;
  email: string;
  role: string;
  status: "active" | "suspended";
  queries_used: number;
  briefs_used: number;
  drafts_used: number;
  last_active_at: string | null;
  created_at: string;
}

export interface FirmGroupRecord {
  id: number;
  name: string;
  owner_email: string;
  plan_id: string;
  plan_name: string;
  openrouter_model: string;
  billing_cycle: "monthly" | "annual";
  seat_mode: "single" | "multi";
  max_seats: number;
  status: "active" | "suspended" | "pending";
  period_start: string;
  period_end: string;
  queries_used: number;
  briefs_used: number;
  drafts_used: number;
  monthly_ai_queries: number;
  monthly_briefs_limit: number;
  monthly_drafts_limit: number;
  members: FirmMemberRecord[];
  created_at: string;
}

export interface UpgradeRequestRecord {
  id: number;
  email: string;
  account_name: string;
  firm_id: number | null;
  current_plan_id: string;
  requested_plan_id: string;
  billing_cycle: "monthly" | "annual";
  seat_mode: "single" | "multi";
  requested_seats: number;
  notes: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

export interface UsageLogRecord {
  id: number;
  firm_id: number;
  firm_name: string;
  email: string;
  action_type: string;
  model_used: string;
  tokens_est: number;
  created_at: string;
}

export interface TrialAccountRecord {
  id: number;
  identity_type: "guest" | "email";
  identity_key: string;
  email: string;
  display_name: string;
  started_at: string;
  expires_at: string;
  queries_used: number;
  briefs_used: number;
  drafts_used: number;
  briefs_synthesized: number;
  drafts_created: number;
  converted_firm_id: number | null;
  expired: boolean;
}

export interface AdminDiscrepancy {
  level: "error" | "warn";
  code: string;
  message: string;
}

export interface AdminStats {
  firm_count: number;
  member_count: number;
  trial_count: number;
  expired_trial_count: number;
  pending_requests: number;
  total_queries: number;
}

export interface AdminOverview {
  settings: {
    has_openrouter_key: boolean;
    masked_openrouter_key: string;
    zdr_enforced: boolean;
    trial_model: string;
    trial_limits: {
      days: number;
      queries: number;
      briefs: number;
      drafts: number;
      briefsSynthesized: number;
      draftsCreated: number;
    };
  };
  stats: AdminStats;
  discrepancies: AdminDiscrepancy[];
  plans: PlanRecord[];
  firms: FirmGroupRecord[];
  upgrade_requests: UpgradeRequestRecord[];
  trials: TrialAccountRecord[];
  usage_logs: UsageLogRecord[];
}

/**
 * Error carrying the HTTP status so callers can distinguish auth failures from transport errors.
 */
export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(url, init);
  } catch (err) {
    throw new ApiError(`Cannot reach the LawYours server: ${String(err)}`, 0);
  }
  let data: unknown;
  try {
    data = await resp.json();
  } catch {
    throw new ApiError(`Server returned HTTP ${resp.status} with no JSON body.`, resp.status);
  }
  if (!resp.ok) {
    const message =
      (data as { error?: string })?.error || `HTTP ${resp.status}`;
    throw new ApiError(message, resp.status);
  }
  return data as T;
}

/**
 * Fetches public Gold, Platinum, and Diamond plans for the landing page.
 */
export async function fetchPublicPlans(): Promise<{ plans: PlanRecord[]; currency: string }> {
  return reqJson("/api/public/plans");
}

/**
 * Submits a new subscription activation request from the landing page.
 */
export async function submitPlanRequest(payload: {
  account_name: string;
  email: string;
  requested_plan_id: string;
  billing_cycle: "monthly" | "annual";
  seat_mode: "single" | "multi";
  requested_seats: number;
  notes: string;
}): Promise<{ id: number; message: string }> {
  return reqJson("/api/public/request-plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/**
 * Signs into the LawYours Admin Console and returns a session token.
 */
export async function adminLogin(passcode: string): Promise<{ token: string }> {
  return reqJson("/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passcode }),
  });
}

/**
 * Loads admin overview including OpenRouter key state, plans, firm groups, requests, and usage logs.
 */
export async function fetchAdminOverview(token: string): Promise<AdminOverview> {
  return reqJson("/api/admin/overview", {
    headers: { "x-admin-token": token },
  });
}

/**
 * Updates server-side OpenRouter API key, ZDR policy, or admin passcode.
 */
export async function saveAdminSettings(
  token: string,
  payload: {
    openrouter_api_key?: string;
    clear_openrouter_key?: boolean;
    zdr_enforced?: boolean;
    new_admin_passcode?: string;
  },
): Promise<{ has_openrouter_key: boolean; masked_openrouter_key: string; zdr_enforced: boolean }> {
  return reqJson("/api/admin/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-token": token },
    body: JSON.stringify(payload),
  });
}

/**
 * Tests the server-side OpenRouter connection for a target model and ZDR policy.
 */
export async function testAdminOpenRouter(
  token: string,
  payload: { openrouter_api_key?: string; model: string; zdr_enforced: boolean },
): Promise<{ reply: string; model: string }> {
  return reqJson("/api/admin/test-openrouter", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-token": token },
    body: JSON.stringify(payload),
  });
}

/**
 * Updates a subscription tier's OpenRouter model, INR pricing, and usage limits.
 */
export async function updateAdminPlan(token: string, plan: PlanRecord): Promise<{ plan: PlanRecord }> {
  return reqJson(`/api/admin/plans/${plan.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "x-admin-token": token },
    body: JSON.stringify(plan),
  });
}

/**
 * Creates a new solo or multi-user Law Firm group and adds its owner member.
 */
export async function createAdminFirm(
  token: string,
  payload: {
    name: string;
    owner_name: string;
    owner_email: string;
    plan_id: string;
    billing_cycle: "monthly" | "annual";
    seat_mode: "single" | "multi";
    max_seats: number;
  },
): Promise<{ firm: FirmGroupRecord }> {
  return reqJson("/api/admin/firms", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-token": token },
    body: JSON.stringify(payload),
  });
}

/**
 * Updates a Law Firm group's tier, seat limit, status, or resets its monthly usage counters.
 */
export async function patchAdminFirm(
  token: string,
  firmId: number,
  payload: Record<string, unknown>,
): Promise<{ firm: FirmGroupRecord }> {
  return reqJson(`/api/admin/firms/${firmId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-admin-token": token },
    body: JSON.stringify(payload),
  });
}

/**
 * Adds a new Google-authenticated advocate or staff member into a Law Firm group.
 */
export async function addFirmMember(
  token: string,
  firmId: number,
  payload: { member_name: string; email: string; role: string },
): Promise<{ member: FirmMemberRecord }> {
  return reqJson(`/api/admin/firms/${firmId}/members`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-token": token },
    body: JSON.stringify(payload),
  });
}

/**
 * Updates a firm member's role, active status, or reassigns them to another firm group.
 */
export async function patchFirmMember(
  token: string,
  memberId: number,
  payload: Record<string, unknown>,
): Promise<{ member: FirmMemberRecord }> {
  return reqJson(`/api/admin/members/${memberId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-admin-token": token },
    body: JSON.stringify(payload),
  });
}

/**
 * Removes a member seat from a Law Firm group.
 */
export async function deleteFirmMember(token: string, memberId: number): Promise<void> {
  await reqJson(`/api/admin/members/${memberId}`, {
    method: "DELETE",
    headers: { "x-admin-token": token },
  });
}

/**
 * Approves or rejects a pending plan activation or upgrade request.
 */
export async function resolveUpgradeRequest(
  token: string,
  id: number,
  action: "approve" | "reject",
): Promise<{ id: number; status: string }> {
  return reqJson(`/api/admin/upgrade-requests/${id}/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-token": token },
    body: JSON.stringify({ action }),
  });
}
