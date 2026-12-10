export type Phase = "library" | "ledger" | "brief" | "calendar" | "draft" | "research" | "engine" | "privacy";

export type ModelTier = "Tiny" | "Small" | "Medium" | "Large";

export interface ModelCatalogEntry {
  id: string;
  label: string;
  tier: ModelTier;
  model_name: string;
  model_url: string;
  sha256_url: string;
  download_bytes: number;
  context_size: number;
  gpu_layers: number;
  min_ram_gb: number;
  is_android: boolean;
  embedder_name: string;
  embedder_url: string;
  embedder_sha256_url: string;
  embedder_bytes: number;
}

export interface TierConfig {
  tier: ModelTier;
  model_name: string;
  model_url: string;
  sha256_url: string;
  download_bytes: number;
  context_size: number;
  gpu_layers: number;
  embedder_name: string;
  embedder_url: string;
  embedder_sha256_url: string;
  embedder_bytes: number;
}

export interface TierStatus {
  active_model_id: string;
  config: TierConfig;
  ram_gb: number;
  is_android: boolean;
  free_disk_bytes: number;
  disk_ok: boolean;
  model_exists: boolean;
  embedder_exists: boolean;
  loaded: boolean;
  model_dir: string;
  db_path: string;
  catalog: ModelCatalogEntry[];
  downloaded_models: string[];
  models_dir_bytes: number;
}

export interface AiEngineConfig {
  mode: "local" | "cloud";
}

export interface SaveAiConfigInput {
  mode: "local" | "cloud";
}

export interface PublicPlanOption {
  id: string;
  name: string;
  tagline: string;
  badge_color: string;
  monthly_price_inr: number;
  annual_price_inr: number;
  multi_user_addon_inr: number;
  monthly_ai_queries: number;
  monthly_briefs_limit: number;
  monthly_drafts_limit: number;
  max_seats_multi: number;
  allow_offline_local: boolean;
  features: string[];
}

export interface ClientSubscriptionInfo {
  registered: boolean;
  firm_id?: number;
  firm_name?: string;
  member_name: string;
  email: string;
  role?: string;
  plan_id?: string;
  plan_name?: string;
  billing_cycle?: "monthly" | "annual";
  seat_mode?: "single" | "multi";
  max_seats?: number;
  active_seats?: number;
  status?: string;
  period_start?: string;
  period_end?: string;
  queries_used?: number;
  queries_limit?: number;
  briefs_used?: number;
  briefs_limit?: number;
  drafts_used?: number;
  drafts_limit?: number;
  member_queries_used?: number;
  trial?: boolean;
  briefs_synthesized?: number;
  briefs_synthesized_limit?: number;
  drafts_created?: number;
  drafts_created_limit?: number;
  trial_expired?: boolean;
  allow_offline_local?: boolean;
  pending_upgrade: {
    id: number;
    requested_plan_id: string;
    billing_cycle: string;
    seat_mode: string;
    requested_seats: number;
    status: string;
    created_at: string;
  } | null;
}

export interface SubscriptionOverviewResponse {
  subscription: ClientSubscriptionInfo;
  available_plans: PublicPlanOption[];
}

export interface AppConsentStatus {
  accepted: boolean;
  accepted_at: string | null;
}

export interface DraftAssistResult {
  updated_draft: string;
  assistant_reply: string;
  engine_label: string;
}

export interface TranslateSpeechResult {
  english_text: string;
  original_text: string;
  source_language: string;
  translated: boolean;
  engine_label: string;
}

export interface GrammarIssue {
  line_number: number;
  severity: "error" | "warning" | "info" | string;
  category: string;
  original_text: string;
  suggestion: string;
  explanation: string;
}

export interface GrammarCheckResult {
  issues: GrammarIssue[];
  corrected_draft: string | null;
  engine_label: string;
  summary: string;
}

export interface DownloadProgressPayload {
  downloaded: number;
  total: number;
  stage: string;
}

export interface CaseRecord {
  id: number;
  sync_id: string;
  name: string;
  notes: string;
  created_at: string;
  updated_at: string;
  revision: number;
  doc_count: number;
  draft_count: number;
  event_count: number;
  deleted_at: string | null;
}

export const CASE_FOLDERS = [
  { id: "petitions_complaints", label: "Petitions & Complaints" },
  { id: "written_statements_replies", label: "Written Statements & Replies" },
  { id: "applications_ia_bail", label: "Applications (IA / Bail)" },
  { id: "notices", label: "Notices" },
  { id: "fir_investigation", label: "FIR & Investigation" },
  { id: "court_orders", label: "Court Orders" },
  { id: "evidence_lists", label: "Evidence & Lists" },
  { id: "affidavits_poa", label: "Affidavits & POA" },
  { id: "other", label: "Other" },
] as const;

export interface DocumentRecord {
  id: number;
  case_id: number | null;
  source_path: string;
  vault_path: string;
  folder_category: string;
  doc_type: string;
  title: string;
  party_names: string[];
  sections: string[];
  year: number | null;
  file_hash: string;
  ingested_at: string;
  chunk_count: number;
  extraction_quality: string;
  quality_note: string;
  relation_warning: string;
}

export interface IngestFilesResult {
  doc_ids: number[];
  warnings: string[];
}

export interface ChunkRecord {
  id: number;
  doc_id: number;
  chunk_seq: number;
  page_hint: number | null;
  text: string;
  summary: string;
  anchor_date: string | null;
}

export interface LedgerEntry {
  id: number;
  doc_id: number;
  doc_title: string;
  field: string;
  value: string;
  chunk_id: number | null;
  confidence: number;
}

export interface CaseBriefRecord {
  case_id: number;
  brief: string;
  updated_at: string;
}

export interface BriefGenerationResult {
  case_id: number;
  brief: string;
  updated_at: string;
  flagged_unsupported: string[];
  chunk_count: number;
  engine_label: string;
}

export interface TemplateSummary {
  id: string;
  title: string;
  category: string;
}

export interface TemplateField {
  key: string;
  label: string;
  auto_fill_from: string | null;
  required: boolean;
}

export interface TemplateDetail {
  id: string;
  title: string;
  category: string;
  fields: TemplateField[];
  body: string;
}

export interface AutoFillResult {
  values: Record<string, string>;
  matched_fields: string[];
}

export interface ExportResult {
  path: string;
  format: string;
}

export interface RetrievedChunk {
  chunk_id: number;
  doc_id: number;
  title: string;
  text: string;
  score: number;
}

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

export interface BareActEntry {
  act_code: string;
  act_name: string;
  section: string;
  legacy_equivalent: string;
  title: string;
  summary: string;
  india_code_url: string;
}

export interface CragResult {
  answer: string;
  sources: RetrievedChunk[];
  web_precedents: SearchHit[];
  pinned_precedents: CasePrecedentRecord[];
  bare_acts: BareActEntry[];
  web_query_used: string | null;
  web_backend: string | null;
  web_notice: string | null;
  flagged_unsupported: string[];
  model_active: boolean;
  engine_label: string;
}

export interface RankedPrecedentHit {
  title: string;
  url: string;
  snippet: string;
  court_level: string;
  judgment_year: string;
  citation: string;
  ratio_excerpt: string;
  relevance_score: number;
  matched_terms: string[];
  fetch_status: string;
}

export interface PrecedentAnalysis {
  title: string;
  url: string;
  court_level: string;
  judgment_year: string;
  citation: string;
  ratio_excerpt: string;
  relevance_score: number;
  matched_terms: string[];
  fetch_status: string;
}

export interface FindPrecedentsResult {
  backend: string;
  query_used: string;
  hits: RankedPrecedentHit[];
}

export interface CasePrecedentRecord {
  id: number;
  sync_id: string;
  case_id: number;
  title: string;
  court_level: string;
  judgment_year: string;
  citation: string;
  url: string;
  snippet: string;
  ratio_excerpt: string;
  relevance_score: number;
  matched_terms: string[];
  advocate_note: string;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

export interface SavePrecedentInput {
  id?: number | null;
  case_id: number;
  title: string;
  court_level: string;
  judgment_year: string;
  citation: string;
  url: string;
  snippet: string;
  ratio_excerpt: string;
  relevance_score: number;
  matched_terms: string[];
  advocate_note?: string | null;
}

export interface CaseArgumentRecord {
  id: number;
  sync_id: string;
  case_id: number;
  title: string;
  prompt: string;
  content: string;
  engine_label: string;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

export interface DraftVersionRecord {
  id: number;
  draft_id: number;
  case_id: number;
  version: number;
  title: string;
  content: string;
  field_values_json: string;
  status: string;
  created_at: string;
  updated_by_device: string;
}

export interface CaseChatMessageRecord {
  id: number;
  sync_id: string;
  case_id: number;
  surface: string;
  role: string;
  content: string;
  prompt: string;
  engine_label: string;
  error: string | null;
  payload_json: string;
  created_at: string;
  updated_at: string;
  updated_by_device: string;
  deleted_at: string | null;
}

export interface SaveChatMessageInput {
  sync_id?: string | null;
  case_id: number;
  surface: string;
  role: string;
  content: string;
  prompt?: string | null;
  engine_label?: string | null;
  error?: string | null;
  payload_json?: string | null;
}

export interface SaveArgumentInput {
  id?: number | null;
  sync_id?: string | null;
  case_id: number;
  title: string;
  prompt: string;
  content: string;
  engine_label?: string | null;
}

export interface SearchOutcome {
  backend: string;
  hits: SearchHit[];
}

export interface DriveUpload {
  file_id: string;
  name: string;
  web_link: string;
}

export interface CaseDraftRecord {
  id: number;
  sync_id: string;
  case_id: number;
  template_id: string;
  title: string;
  content: string;
  field_values_json: string;
  status: string;
  version: number;
  conflict_of: string | null;
  exported_vault_path: string;
  created_at: string;
  updated_at: string;
  updated_by_device: string;
  deleted_at: string | null;
  base_pt: number;
}

export interface SaveDraftInput {
  id?: number | null;
  sync_id?: string | null;
  case_id: number;
  template_id: string;
  title: string;
  content: string;
  field_values_json: string;
  status?: string | null;
  exported_vault_path?: string | null;
  base_pt?: number | null;
}

export type CaseEventType = "hearing" | "argument" | "filing" | "evidence" | "conference";

export interface CaseEventRecord {
  id: number;
  sync_id: string;
  case_id: number;
  case_name: string;
  title: string;
  event_type: CaseEventType;
  event_date: string;
  start_time: string;
  end_time: string;
  court_hall: string;
  notes: string;
  reminder_minutes_primary: number;
  reminder_minutes_secondary: number;
  google_event_id: string | null;
  google_calendar_id: string | null;
  google_etag: string | null;
  sync_to_calendar: boolean;
  version: number;
  created_at: string;
  updated_at: string;
  updated_by_device: string;
  deleted_at: string | null;
}

export interface SaveCaseEventInput {
  id?: number | null;
  sync_id?: string | null;
  case_id: number;
  title: string;
  event_type: string;
  event_date: string;
  start_time: string;
  end_time: string;
  court_hall: string;
  notes: string;
  reminder_minutes_primary: number;
  reminder_minutes_secondary: number;
  sync_to_calendar: boolean;
}

export interface SuggestedHearingDate {
  iso_date: string;
  source_label: string;
  doc_title: string;
}

export interface CalendarSyncReport {
  created: number;
  updated: number;
  deleted: number;
  skipped: number;
  errors: string[];
}

export interface GoogleOAuthConfig {
  desktop_client_id: string;
  desktop_client_secret: string;
  android_client_id: string;
}

export interface GoogleAuthStatus {
  connected: boolean;
  email: string;
  name: string;
  desktop_client_configured: boolean;
  android_client_configured: boolean;
  is_android: boolean;
  scopes: string[];
}

export interface MobileAuthStart {
  auth_url: string;
  redirect_uri: string;
}

export interface SyncAuditEntry {
  id: number;
  sync_type: string;
  summary: string;
  device_id: string;
  created_at: string;
}

export interface SyncSettingsStatus {
  has_passphrase: boolean;
  last_synced_at: string | null;
  device_id: string;
  calendar_pii_minimized: boolean;
  audit_retention_days: number;
  audit_logs: SyncAuditEntry[];
}

export interface SyncReport {
  pushed_cases: number;
  pulled_cases: number;
  published_drive_files: number;
  total_sync_bytes: number;
  conflict_copies: number;
  last_synced_at: string;
  warnings: string[];
}

export interface GeneratedOutputItem {
  folder: string;
  file_name: string;
  drive_path: string;
  size_bytes: number;
  updated_at: string;
  content: string;
}

export interface CaseGeneratedFolderTree {
  case_id: number;
  case_name: string;
  root_drive_path: string;
  total_bytes: number;
  items: GeneratedOutputItem[];
}

export interface ConsentPurposeRecord {
  purpose: string;
  consented: boolean;
  consented_at: string | null;
  withdrawn_at: string | null;
  consent_version: string;
}

export interface ConsentStatus {
  drive_backup_consented: boolean;
  consented_at: string | null;
  withdrawn_at: string | null;
}

const PREVIEW_CONSENT_KEY = "lawyours.previewAppConsent";
const PREVIEW_AI_CONFIG_KEY = "lawyours.previewAiConfig";

const PREVIEW_PLANS: PublicPlanOption[] = [
  {
    id: "gold",
    name: "Gold",
    tagline: "Essential private AI chambers assistant for solo practitioners.",
    badge_color: "gold",
    monthly_price_inr: 999,
    annual_price_inr: 9590,
    multi_user_addon_inr: 499,
    monthly_ai_queries: 200,
    monthly_briefs_limit: 25,
    monthly_drafts_limit: 50,
    max_seats_multi: 5,
    allow_offline_local: true,
    features: ["200 AI queries / month", "25 case briefs / month", "50 drafts / month"],
  },
  {
    id: "platinum",
    name: "Platinum",
    tagline: "High-throughput litigation intelligence for active trial & appellate counsel.",
    badge_color: "navy",
    monthly_price_inr: 2499,
    annual_price_inr: 23990,
    multi_user_addon_inr: 899,
    monthly_ai_queries: 800,
    monthly_briefs_limit: 120,
    monthly_drafts_limit: 250,
    max_seats_multi: 15,
    allow_offline_local: true,
    features: ["800 AI queries / month", "120 case briefs / month", "250 drafts / month"],
  },
  {
    id: "diamond",
    name: "Diamond",
    tagline: "Flagship chambers & senior law firm tier with frontier legal reasoning.",
    badge_color: "emerald",
    monthly_price_inr: 4999,
    annual_price_inr: 47990,
    multi_user_addon_inr: 1299,
    monthly_ai_queries: 3000,
    monthly_briefs_limit: 500,
    monthly_drafts_limit: 1200,
    max_seats_multi: 50,
    allow_offline_local: true,
    features: ["3,000 AI queries / month", "500 case briefs / month", "1,200 drafts / month"],
  },
];

/**
 * Checks whether the frontend is running inside the native Tauri webview runtime.
 */
export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function callTauri<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

/**
 * Returns whether the user has accepted the initial DPDP/GDPR application consent gate.
 */
export async function getAppConsent(): Promise<AppConsentStatus> {
  if (!isTauriRuntime()) {
    try {
      const raw = window.localStorage.getItem(PREVIEW_CONSENT_KEY);
      if (raw) {
        return JSON.parse(raw) as AppConsentStatus;
      }
    } catch {
      return { accepted: false, accepted_at: null };
    }
    return { accepted: false, accepted_at: null };
  }
  return callTauri<AppConsentStatus>("get_app_consent");
}

/**
 * Persists user acceptance of the DPDP/GDPR application consent gate.
 */
export async function acceptAppConsent(): Promise<AppConsentStatus> {
  if (!isTauriRuntime()) {
    const status: AppConsentStatus = { accepted: true, accepted_at: new Date().toISOString() };
    try {
      window.localStorage.setItem(PREVIEW_CONSENT_KEY, JSON.stringify(status));
    } catch {
      return status;
    }
    return status;
  }
  return callTauri<AppConsentStatus>("accept_app_consent");
}

/**
 * Loads active execution mode (Managed Cloud vs Offline Fallback).
 */
export async function getAiConfig(): Promise<AiEngineConfig> {
  if (!isTauriRuntime()) {
    try {
      const raw = window.localStorage.getItem(PREVIEW_AI_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AiEngineConfig>;
        return { mode: parsed.mode === "local" ? "local" : "cloud" };
      }
    } catch {
      return { mode: "cloud" };
    }
    return { mode: "cloud" };
  }
  return callTauri<AiEngineConfig>("get_ai_config");
}

/**
 * Saves execution mode (Managed Cloud vs Offline Fallback).
 */
export async function saveAiConfig(input: SaveAiConfigInput): Promise<AiEngineConfig> {
  if (!isTauriRuntime()) {
    const next: AiEngineConfig = { mode: input.mode };
    try {
      window.localStorage.setItem(PREVIEW_AI_CONFIG_KEY, JSON.stringify(next));
    } catch {
      return next;
    }
    return next;
  }
  return callTauri<AiEngineConfig>("save_ai_config", { input });
}

/**
 * Fetches live Law Firm group, tier, and quota usage for the signed-in Google user.
 */
export async function getSubscriptionStatus(): Promise<SubscriptionOverviewResponse> {
  if (!isTauriRuntime()) {
    return {
      subscription: {
        registered: true,
        firm_id: 1,
        firm_name: "Chambers of Sagnik Dey",
        member_name: "Sagnik Dey",
        email: "deysagnik00@gmail.com",
        role: "Managing Partner",
        plan_id: "platinum",
        plan_name: "Platinum",
        billing_cycle: "annual",
        seat_mode: "multi",
        max_seats: 10,
        active_seats: 3,
        status: "active",
        period_start: "2026-11-01",
        period_end: "2027-11-01",
        queries_used: 42,
        queries_limit: 800,
        briefs_used: 6,
        briefs_limit: 120,
        drafts_used: 14,
        drafts_limit: 250,
        member_queries_used: 18,
        allow_offline_local: true,
        pending_upgrade: null,
      },
      available_plans: PREVIEW_PLANS,
    };
  }
  return callTauri<SubscriptionOverviewResponse>("get_subscription_status");
}

/**
 * Submits a plan upgrade or activation request (Gold, Platinum, or Diamond) to LawYours Admin.
 */
export async function requestPlanUpgrade(
  requestedPlanId: string,
  billingCycle?: "monthly" | "annual",
  seatMode?: "single" | "multi",
  requestedSeats?: number,
  notes?: string,
): Promise<{ id: number; status: string; message: string }> {
  if (!isTauriRuntime()) {
    return {
      id: 1,
      status: "pending",
      message: `Preview: plan change request to ${requestedPlanId.toUpperCase()} noted.`,
    };
  }
  return callTauri<{ id: number; status: string; message: string }>("request_plan_upgrade", {
    requestedPlanId,
    billingCycle: billingCycle ?? null,
    seatMode: seatMode ?? null,
    requestedSeats: requestedSeats ?? null,
    notes: notes ?? null,
  });
}

/**
 * Applies natural-language edits to the active legal draft via the floating assistant.
 */
export async function assistDraft(
  currentDraft: string,
  instruction: string,
  templateTitle: string,
  caseId: number | null,
): Promise<DraftAssistResult> {
  if (!isTauriRuntime()) {
    return {
      updated_draft: `${currentDraft.trimEnd()}\n\n[Draft Assistant Note]: ${instruction.trim()}`,
      assistant_reply: "Preview mode applied note insertion. Launch Tauri for AI-assisted drafting.",
      engine_label: "Preview Helper",
    };
  }
  return callTauri<DraftAssistResult>("assist_draft", {
    currentDraft,
    instruction,
    templateTitle,
    caseId,
  });
}

/**
 * Translates spoken Indian regional language text into formal English legal text via Managed ZDR AI.
 */
export async function translateSpeechToEnglish(
  text: string,
  sourceLanguage: string,
): Promise<TranslateSpeechResult> {
  if (!isTauriRuntime()) {
    return {
      english_text: text.trim(),
      original_text: text.trim(),
      source_language: sourceLanguage,
      translated: false,
      engine_label: "Preview Direct",
    };
  }
  return callTauri<TranslateSpeechResult>("translate_speech_to_english", {
    text,
    sourceLanguage,
  });
}

/**
 * Runs instant local spelling/formatting checks and optional Managed ZDR AI grammar review on a legal draft.
 */
export async function checkDraftGrammar(
  content: string,
  templateTitle: string,
  useAi = true,
): Promise<GrammarCheckResult> {
  if (!isTauriRuntime()) {
    return {
      issues: [],
      corrected_draft: null,
      engine_label: "Preview Local Linter",
      summary: "Launch inside LawYours desktop or mobile for full spelling & grammar analysis.",
    };
  }
  return callTauri<GrammarCheckResult>("check_draft_grammar", {
    content,
    templateTitle,
    useAi,
  });
}

/**
 * Queries hardware tier, available RAM, disk space, and local model status.
 */
export async function getTierStatus(): Promise<TierStatus> {
  if (!isTauriRuntime()) {
    const catalogEntry: ModelCatalogEntry = {
      id: "qwen3-1.7b",
      label: "Qwen3 1.7B — balanced (~1.3 GB)",
      tier: "Medium",
      model_name: "Qwen3-1.7B-Q4_K_M.gguf",
      model_url: "https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF",
      sha256_url: "",
      download_bytes: 1_282_439_264,
      context_size: 4096,
      gpu_layers: 0,
      min_ram_gb: 6.0,
      is_android: false,
      embedder_name: "bge-small-en-v1.5-q8_0.gguf",
      embedder_url: "https://huggingface.co/CompendiumLabs/bge-small-en-v1.5-gguf",
      embedder_sha256_url: "",
      embedder_bytes: 36_806_944,
    };
    return {
      active_model_id: "qwen3-1.7b",
      config: {
        tier: "Medium",
        model_name: "Qwen3-1.7B-Q4_K_M.gguf",
        model_url: "https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF",
        sha256_url: "",
        download_bytes: 1_282_439_264,
        context_size: 4096,
        gpu_layers: 0,
        embedder_name: "bge-small-en-v1.5-q8_0.gguf",
        embedder_url: "https://huggingface.co/CompendiumLabs/bge-small-en-v1.5-gguf",
        embedder_sha256_url: "",
        embedder_bytes: 36_806_944,
      },
      ram_gb: 8.0,
      is_android: false,
      free_disk_bytes: 42_000_000_000,
      disk_ok: true,
      model_exists: false,
      embedder_exists: false,
      loaded: false,
      model_dir: "%LOCALAPPDATA%\\com.lawyours.app\\models",
      db_path: "%LOCALAPPDATA%\\com.lawyours.app\\lawyours.sqlite",
      catalog: [catalogEntry],
      downloaded_models: [],
      models_dir_bytes: 0,
    };
  }
  return callTauri<TierStatus>("get_tier");
}

/**
 * Starts resumable model and embedder download with SHA-256 verification.
 */
export async function downloadModel(): Promise<void> {
  return callTauri<void>("download_model");
}

/**
 * Switches the active local model before it is loaded into RAM.
 */
export async function selectModel(modelId: string): Promise<void> {
  return callTauri<void>("select_model", { modelId });
}

/**
 * Deletes a downloaded model file from disk to reclaim storage.
 */
export async function deleteModel(modelId: string): Promise<void> {
  return callTauri<void>("delete_model_cmd", { modelId });
}

/**
 * Loads the verified local GGUF model into memory.
 */
export async function loadModel(): Promise<boolean> {
  return callTauri<boolean>("load_model");
}

/**
 * Unloads the local GGUF model from memory.
 */
export async function unloadModel(): Promise<boolean> {
  return callTauri<boolean>("unload_model");
}

/**
 * Subscribes to model download progress events from the Rust backend.
 */
export async function onDownloadProgress(
  handler: (payload: DownloadProgressPayload) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  const { listen } = await import("@tauri-apps/api/event");
  return listen<DownloadProgressPayload>("model-download-progress", (e) => handler(e.payload));
}

/**
 * Lists all cases stored in the local SQLite ledger.
 */
export async function listCases(): Promise<CaseRecord[]> {
  if (!isTauriRuntime()) {
    return [
      {
        id: 1,
        sync_id: "preview-case-1",
        name: "Default Chambers Matter (Preview)",
        notes: "Run via `cargo tauri dev` to persist and ingest real local case files.",
        created_at: "2026-11-25 13:30:00",
        updated_at: "2026-11-25 13:30:00",
        revision: 1,
        doc_count: 0,
        draft_count: 0,
        event_count: 0,
        deleted_at: null,
      },
    ];
  }
  return callTauri<CaseRecord[]>("list_cases");
}

/**
 * Creates a new case matter in the local SQLite database.
 */
export async function createCase(name: string, notes: string): Promise<CaseRecord> {
  return callTauri<CaseRecord>("create_case", { name, notes });
}

/**
 * Renames an existing case matter.
 */
export async function renameCase(caseId: number, name: string): Promise<void> {
  return callTauri<void>("rename_case", { caseId, name });
}

/**
 * Soft-deletes a case into the 30-day recycle bin.
 */
export async function deleteCase(caseId: number): Promise<void> {
  return callTauri<void>("delete_case", { caseId });
}

/**
 * Lists cases currently sitting in the recycle bin.
 */
export async function listDeletedCases(): Promise<CaseRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<CaseRecord[]>("list_deleted_cases");
}

/**
 * Restores a soft-deleted case from the recycle bin.
 */
export async function restoreCase(caseId: number): Promise<void> {
  return callTauri<void>("restore_case", { caseId });
}

/**
 * Starts or resumes the 7-day guest trial bound to this device.
 */
export async function startGuestTrial(): Promise<{ guest_token: string; subscription: ClientSubscriptionInfo }> {
  return callTauri<{ guest_token: string; subscription: ClientSubscriptionInfo }>("start_guest_trial_cmd");
}

/**
 * Fetches current guest trial usage counters.
 */
export async function getGuestTrial(): Promise<{ subscription: ClientSubscriptionInfo } | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return callTauri<{ subscription: ClientSubscriptionInfo }>("get_guest_trial_cmd").catch(() => null);
}

/**
 * Returns the stored guest trial token, or null when the user uses Google sign-in.
 */
export async function getGuestTrialToken(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return callTauri<string | null>("get_guest_trial_token_cmd").catch(() => null);
}

/**
 * Drops the stored guest trial token when switching to a Google account.
 */
export async function clearGuestTrial(): Promise<void> {
  return callTauri<void>("clear_guest_trial_cmd");
}

/**
 * Reports a saved draft so trial draft-creation caps stay server-authoritative.
 */
export async function reportTrialDraftCreated(): Promise<{ counted: boolean; subscription?: ClientSubscriptionInfo }> {
  if (!isTauriRuntime()) {
    return { counted: false };
  }
  return callTauri<{ counted: boolean; subscription?: ClientSubscriptionInfo }>("report_trial_draft_created_cmd");
}

/**
 * Reports a successful brief synthesis for trial accounting.
 */
export async function reportTrialBriefBuilt(): Promise<{ counted: boolean; subscription?: ClientSubscriptionInfo }> {
  if (!isTauriRuntime()) {
    return { counted: false };
  }
  return callTauri<{ counted: boolean; subscription?: ClientSubscriptionInfo }>("report_trial_brief_built_cmd")
    .catch(() => ({ counted: false }));
}

/**
 * Permanently purges cases deleted more than 30 days ago.
 */
export async function purgeDeletedCases(): Promise<number> {
  return callTauri<number>("purge_deleted_cases");
}

/**
 * Permanently deletes one matter from the recycle bin, bypassing the 30-day retention window.
 */
export async function purgeCasePermanently(caseId: number): Promise<void> {
  return callTauri<void>("purge_case_permanently", { caseId });
}

/**
 * Lists ingested documents for the selected case.
 */
export async function listDocuments(caseId: number | null): Promise<DocumentRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<DocumentRecord[]>("list_documents", { caseId });
}

/**
 * Opens the native file picker and ingests selected docx, pdf, txt, or md files into structured case vault folders.
 */
export async function pickAndIngestFiles(caseId: number): Promise<IngestFilesResult> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    multiple: true,
    title: "Select Case Files to Ingest into Vault",
    filters: [
      {
        name: "Legal Documents",
        extensions: ["docx", "pdf", "txt", "md"],
      },
    ],
  });
  if (!selected) {
    return { doc_ids: [], warnings: [] };
  }
  const paths = Array.isArray(selected) ? selected : [selected];
  return callTauri<IngestFilesResult>("ingest_files", { caseId, paths });
}

/**
 * Reclassifies a document into a different structured litigation folder and moves its vault copy.
 */
export async function moveDocumentFolder(docId: number, folderCategory: string): Promise<void> {
  return callTauri<void>("move_document_folder", { docId, folderCategory });
}

/**
 * Moves a document and its vault copy into a different case matter.
 */
export async function moveDocumentToCase(docId: number, targetCaseId: number): Promise<void> {
  return callTauri<void>("move_document_to_case", { docId, targetCaseId });
}

/**
 * Dismisses an unrelated-case advisory warning on a document confirmed by the user.
 */
export async function dismissDocumentWarning(docId: number): Promise<void> {
  return callTauri<void>("dismiss_document_warning", { docId });
}

/**
 * Fetches all verbatim chunks belonging to an ingested document.
 */
export async function getDocumentChunks(docId: number): Promise<ChunkRecord[]> {
  return callTauri<ChunkRecord[]>("get_document_chunks", { docId });
}

/**
 * Removes an ingested document and its chunks from the local ledger.
 */
export async function deleteDocument(docId: number): Promise<void> {
  return callTauri<void>("delete_document", { docId });
}

/**
 * Retrieves structured extraction ledger entries for a case.
 */
export async function getCaseLedger(caseId: number): Promise<LedgerEntry[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<LedgerEntry[]>("get_case_ledger", { caseId });
}

/**
 * Retrieves the saved brief for a case if previously generated.
 */
export async function getCaseBrief(caseId: number): Promise<CaseBriefRecord | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return callTauri<CaseBriefRecord | null>("get_case_brief", { caseId });
}

/**
 * Generates and verifies a ledger-merged brief across all documents in a case.
 */
export async function generateCaseBrief(caseId: number): Promise<BriefGenerationResult> {
  return callTauri<BriefGenerationResult>("generate_case_brief", { caseId });
}

const PREVIEW_TEMPLATES: TemplateSummary[] = [
  { id: "writ_petition", title: "Writ Petition (Art. 226)", category: "constitutional" },
  { id: "habeas_corpus_writ", title: "Writ of Habeas Corpus (Art. 226 / Art. 32)", category: "constitutional" },
  { id: "mandamus_certiorari_writ", title: "Writ of Mandamus & Certiorari (Art. 226)", category: "constitutional" },
  { id: "public_interest_litigation", title: "Public Interest Litigation (PIL — Art. 226 / 32)", category: "constitutional" },
  { id: "slp_article_136", title: "Special Leave Petition (Art. 136)", category: "constitutional" },
  { id: "review_petition_137", title: "Review Petition (Art. 137 / Order XLVII CPC)", category: "constitutional" },
  { id: "quashing_petition_482", title: "Quashing Petition (Sec 482 CrPC / Sec 528 BNSS)", category: "constitutional" },
  { id: "bail_438", title: "Anticipatory Bail Application (Sec 438 CrPC)", category: "criminal_family" },
  { id: "anticipatory_bail_anticipatory", title: "High Court Anticipatory Bail (Sec 438 CrPC)", category: "criminal_family" },
  { id: "bail_regular_439", title: "Regular Bail Application (Sec 439 CrPC)", category: "criminal_family" },
  { id: "complaint_138", title: "Complaint u/s 138 NI Act", category: "criminal_family" },
  { id: "demand_notice_138", title: "Demand Notice u/s 138 NI Act", category: "criminal_family" },
  { id: "mutual_divorce_13b", title: "Mutual Divorce Petition (Sec 13B HMA)", category: "criminal_family" },
  { id: "contested_divorce_13", title: "Contested Divorce Petition (Sec 13 HMA)", category: "criminal_family" },
  { id: "maintenance_125", title: "Maintenance Application (Sec 125 CrPC)", category: "criminal_family" },
  { id: "domestic_violence_12", title: "Domestic Violence Application (Sec 12 PWDVA)", category: "criminal_family" },
  { id: "injunction_144", title: "Injunction Application (Sec 144(2) CrPC)", category: "criminal_family" },
  { id: "revision_petition", title: "Criminal Revision Petition (Sec 397 / 401 CrPC)", category: "criminal_family" },
  { id: "criminal_appeal", title: "Criminal Appeal", category: "criminal_family" },
  { id: "plaint", title: "Civil Plaint", category: "civil" },
  { id: "written_statement", title: "Written Statement", category: "civil" },
  { id: "execution_petition", title: "Execution Petition (Order XXI CPC)", category: "civil" },
  { id: "caveat_petition_148a", title: "Caveat Petition (Sec 148A CPC)", category: "civil" },
  { id: "consumer_complaint", title: "Consumer Complaint (CPA 2019)", category: "civil" },
  { id: "arbitration_notice_21", title: "Notice Invoking Arbitration (Sec 21)", category: "civil" },
  { id: "legal_notice_general", title: "General Legal Notice", category: "civil" },
  { id: "nda_bilateral", title: "Non-Disclosure Agreement (Mutual)", category: "contracts" },
  { id: "service_agreement", title: "Service Agreement", category: "contracts" },
  { id: "mou_agreement", title: "Memorandum of Understanding (MoU)", category: "contracts" },
  { id: "rental_agreement", title: "Leave and License / Rental Agreement", category: "contracts" },
  { id: "lease_deed", title: "Lease Deed (Transfer of Property Act)", category: "contracts" },
  { id: "employment_contract", title: "Employment Contract", category: "contracts" },
  { id: "partnership_deed", title: "Partnership Deed", category: "contracts" },
  { id: "sale_deed", title: "Sale Deed (Immovable Property)", category: "contracts" },
  { id: "gift_deed", title: "Gift Deed (Sec 122 TPA)", category: "contracts" },
  { id: "will_testament", title: "Last Will and Testament", category: "contracts" },
  { id: "indemnity_bond", title: "Indemnity Bond", category: "contracts" },
  { id: "vakalatnama", title: "Vakalatnama", category: "general" },
  { id: "power_of_attorney", title: "Power of Attorney", category: "general" },
  { id: "memo", title: "Memo of Appearance", category: "general" },
  { id: "affidavit", title: "General Affidavit", category: "general" },
  { id: "consent_letter", title: "Consent Letter", category: "general" },
];

/**
 * Lists all bundled masked legal templates.
 */
export async function listTemplates(): Promise<TemplateSummary[]> {
  if (!isTauriRuntime()) {
    return PREVIEW_TEMPLATES;
  }
  return callTauri<TemplateSummary[]>("list_templates");
}

/**
 * Loads full template body and placeholder field definitions by ID.
 */
export async function getTemplate(id: string): Promise<TemplateDetail> {
  if (!isTauriRuntime()) {
    const found = PREVIEW_TEMPLATES.find((t) => t.id === id) ?? PREVIEW_TEMPLATES[0];
    return {
      id: found.id,
      title: found.title,
      category: found.category,
      fields: [
        { key: "district", label: "district", auto_fill_from: null, required: true },
        { key: "case_no", label: "case no", auto_fill_from: null, required: true },
        { key: "applicant_name", label: "applicant name", auto_fill_from: null, required: true },
        { key: "sections", label: "sections", auto_fill_from: null, required: true },
        { key: "filing_date", label: "filing date", auto_fill_from: null, required: true },
        { key: "place", label: "place", auto_fill_from: null, required: true },
      ],
      body: `IN THE COURT OF THE DISTRICT AND SESSIONS JUDGE AT {{district}}\nAnticipatory Bail Application No. {{case_no}}\nIN THE MATTER OF:\n{{applicant_name}} vs State of West Bengal\nSections Invoked: {{sections}}\n\nThe humble application of the Applicant above named:\n1. That the Applicant bona fide apprehends arrest and seeks relief.\nPRAYER: It is therefore prayed that the Hon'ble Court may be pleased to grant relief.\n\nDate: {{filing_date}}\nPlace: {{place}}`,
    };
  }
  return callTauri<TemplateDetail>("get_template", { id });
}

/**
 * Auto-fills template placeholders from the active case's structured ledger.
 */
export async function autoFillTemplate(caseId: number, templateId: string): Promise<AutoFillResult> {
  if (!isTauriRuntime()) {
    return {
      values: { filing_date: new Date().toLocaleDateString("en-GB").replace(/\//g, ".") },
      matched_fields: ["filing_date"],
    };
  }
  return callTauri<AutoFillResult>("auto_fill_template", { caseId, templateId });
}

/**
 * Opens the native save dialog and exports content as docx, pdf, or txt.
 */
export async function exportWithDialog(
  content: string,
  format: "docx" | "pdf" | "txt",
  suggestedName: string,
  basePt = 12,
): Promise<ExportResult | null> {
  if (!isTauriRuntime()) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${suggestedName}.${format === "txt" ? "txt" : "txt"}`;
    a.click();
    URL.revokeObjectURL(url);
    return { path: `${suggestedName}.txt`, format: "txt" };
  }
  const { save } = await import("@tauri-apps/plugin-dialog");
  const targetPath = await save({
    title: `Export Document as .${format.toUpperCase()}`,
    defaultPath: `${suggestedName}.${format}`,
    filters: [{ name: format.toUpperCase(), extensions: [format] }],
  });
  if (!targetPath) {
    return null;
  }
  return callTauri<ExportResult>("export_document", { content, format, targetPath, basePt });
}

/**
 * Executes a Corrective RAG query with optional automatic anonymized web precedent lookup.
 */
export async function queryCrag(
  query: string,
  caseId: number | null,
  includeWebPrecedents = true,
  searxngUrl?: string,
  tavilyKey?: string,
): Promise<CragResult> {
  return callTauri<CragResult>("query_crag", {
    query,
    caseId,
    includeWebPrecedents,
    searxngUrl: searxngUrl && searxngUrl.trim().length > 0 ? searxngUrl.trim() : null,
    tavilyKey: tavilyKey && tavilyKey.trim().length > 0 ? tavilyKey.trim() : null,
  });
}

export type LegalResearchEngine =
  | "duckduckgo"
  | "indiankanoon"
  | "indiacode"
  | "supremecourt"
  | "highcourts"
  | "districtcourts"
  | "ecourts";

export type SearchScope =
  | "all"
  | "supremecourt"
  | "highcourts"
  | "districtcourts"
  | "ecourts"
  | "indiankanoon"
  | "indiacode";

export type ResearchWindowMode = "webview" | "browser";

/**
 * Searches the bundled offline Indian Bare Acts and 2023 criminal law crosswalk index.
 */
export async function searchBareActs(
  query: string,
  actFilter?: string,
): Promise<BareActEntry[]> {
  if (!isTauriRuntime()) {
    return [
      {
        act_code: "BNSS",
        act_name: "Bharatiya Nagarik Suraksha Sanhita, 2023",
        section: "Section 482",
        legacy_equivalent: "Sec 438 CrPC",
        title: "Direction for grant of bail to person apprehending arrest (Anticipatory Bail)",
        summary:
          "Empowers High Court or Court of Session to grant pre-arrest bail considering gravity of accusation, antecedents, and flight risk.",
        india_code_url: "https://www.indiacode.nic.in/simple-search?query=Bharatiya+Nagarik+Suraksha+Sanhita+482",
      },
      {
        act_code: "NI_ACT",
        act_name: "Negotiable Instruments Act, 1881",
        section: "Section 138",
        legacy_equivalent: "",
        title: "Dishonour of cheque for insufficiency of funds",
        summary:
          "Cheque presented within 3 months, demand notice within 30 days of memo, 15-day cure window, complaint within 30 days under Sec 142.",
        india_code_url: "https://www.indiacode.nic.in/simple-search?query=Negotiable+Instruments+Act+138",
      },
    ];
  }
  return callTauri<BareActEntry[]>("search_bare_acts_cmd", {
    query,
    actFilter: actFilter && actFilter !== "ALL" ? actFilter : null,
  });
}

/**
 * Runs a PII-free legal web search via SearXNG or DuckDuckGo, with optional domain scope and Tavily fallback.
 */
export async function webSearch(
  query: string,
  scope: SearchScope = "all",
  searxngUrl?: string,
  tavilyKey?: string,
): Promise<SearchOutcome> {
  return callTauri<SearchOutcome>("web_search_cmd", {
    query,
    scope,
    searxngUrl: searxngUrl && searxngUrl.trim().length > 0 ? searxngUrl.trim() : null,
    tavilyKey: tavilyKey && tavilyKey.trim().length > 0 ? tavilyKey.trim() : null,
  });
}

/**
 * Automatically finds and relevance-ranks historical Supreme Court, High Court, and District judgments for the active case.
 */
export async function findCasePrecedents(
  caseId: number | null,
  courtScope: SearchScope = "all",
  courtHint?: string,
  yearHint?: string,
  customQuery?: string,
  searxngUrl?: string,
  tavilyKey?: string,
): Promise<FindPrecedentsResult> {
  return callTauri<FindPrecedentsResult>("find_case_precedents", {
    caseId,
    courtScope,
    courtHint: courtHint?.trim() ? courtHint.trim() : null,
    yearHint: yearHint?.trim() ? yearHint.trim() : null,
    customQuery: customQuery?.trim() ? customQuery.trim() : null,
    searxngUrl: searxngUrl?.trim() ? searxngUrl.trim() : null,
    tavilyKey: tavilyKey?.trim() ? tavilyKey.trim() : null,
  });
}

/**
 * Fetches a public judgment HTML or PDF URL (without bypassing CAPTCHAs) to extract its holding ratio and case relevance.
 */
export async function inspectPrecedentUrl(
  url: string,
  title: string,
  snippet: string,
  caseId: number | null,
): Promise<PrecedentAnalysis> {
  return callTauri<PrecedentAnalysis>("inspect_precedent_url_cmd", {
    url,
    title,
    snippet,
    caseId,
  });
}

/**
 * Lists all pinned judicial precedents stored for a case matter.
 */
export async function listCasePrecedents(caseId: number): Promise<CasePrecedentRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<CasePrecedentRecord[]>("list_case_precedents_cmd", { caseId });
}

/**
 * Saves or updates a pinned judicial precedent on a case matter for Argument Prep grounding.
 */
export async function pinCasePrecedent(input: SavePrecedentInput): Promise<CasePrecedentRecord> {
  return callTauri<CasePrecedentRecord>("pin_case_precedent", { input });
}

/**
 * Soft-deletes a pinned precedent from a case matter.
 */
export async function deleteCasePrecedent(precedentId: number): Promise<void> {
  return callTauri<void>("delete_case_precedent_cmd", { precedentId });
}

/**
 * Lists saved Argument Prep briefs stored inside a case matter.
 */
export async function listCaseArguments(caseId: number): Promise<CaseArgumentRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<CaseArgumentRecord[]>("list_case_arguments_cmd", { caseId });
}

/**
 * Saves a generated Argument Prep brief inside a case matter for local persistence and Drive sync.
 */
export async function saveCaseArgument(input: SaveArgumentInput): Promise<CaseArgumentRecord> {
  return callTauri<CaseArgumentRecord>("save_case_argument", { input });
}

/**
 * Lists every saved version of a draft, newest first, for rollback.
 */
export async function listDraftVersions(draftId: number): Promise<DraftVersionRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<DraftVersionRecord[]>("list_draft_versions_cmd", { draftId });
}

/**
 * Restores a draft to a stored version, snapshotting the current state first.
 */
export async function restoreDraftVersion(versionId: number): Promise<CaseDraftRecord | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return callTauri<CaseDraftRecord | null>("restore_draft_version_cmd", { versionId });
}

/**
 * Lists a case's persisted chat history for one surface in chronological order.
 */
export async function listChatMessages(
  caseId: number,
  surface: string,
): Promise<CaseChatMessageRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<CaseChatMessageRecord[]>("list_chat_messages_cmd", { caseId, surface }).catch(
    () => [],
  );
}

/**
 * Persists one chat turn for a case and surface.
 */
export async function saveChatMessage(input: SaveChatMessageInput): Promise<CaseChatMessageRecord> {
  return callTauri<CaseChatMessageRecord>("save_chat_message_cmd", { input });
}

/**
 * Soft-deletes every chat turn for a case and surface.
 */
export async function clearChatMessages(caseId: number, surface: string): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  return callTauri<void>("clear_chat_messages_cmd", { caseId, surface });
}

/**
 * Soft-deletes a saved argument brief from a case matter.
 */
export async function deleteCaseArgument(argumentId: number): Promise<void> {
  return callTauri<void>("delete_case_argument_cmd", { argumentId });
}

/**
 * Opens a visible Tauri WebView window or system browser on desktop, or opens the guarded URL on Android.
 */
export async function openLegalSearchWindow(
  query: string,
  engine: LegalResearchEngine,
  mode: ResearchWindowMode = "webview",
): Promise<void> {
  const fallbackUrl = await callTauri<string | null>("open_legal_search_window", { query, engine, mode });
  if (fallbackUrl) {
    window.open(fallbackUrl, "_blank", "noopener,noreferrer");
  }
}

/**
 * Uploads a user-generated export file to Google Drive using the connected OAuth session.
 */
export async function uploadGeneratedToDrive(
  localPath: string,
  name: string,
  visibleFolder = false,
  accessToken?: string,
  caseName?: string,
): Promise<DriveUpload> {
  return callTauri<DriveUpload>("upload_generated_to_drive", {
    accessToken: accessToken?.trim() ? accessToken.trim() : null,
    localPath,
    name,
    visibleFolder,
    caseName: caseName?.trim() ? caseName.trim() : null,
  });
}

/**
 * Returns the lightweight per-case generated Drive folder tree (Summary, Drafts, Arguments, Search_Results, Hearings) in bytes/KB.
 */
export async function getCaseGeneratedTree(caseId: number): Promise<CaseGeneratedFolderTree> {
  if (!isTauriRuntime()) {
    return {
      case_id: caseId,
      case_name: "Default Chambers Matter",
      root_drive_path: "LawYours/Cases/Default Chambers Matter",
      total_bytes: 0,
      items: [],
    };
  }
  return callTauri<CaseGeneratedFolderTree>("get_case_generated_tree", { caseId });
}

/**
 * Lists saved drafts stored inside a case matter.
 */
export async function listCaseDrafts(caseId: number): Promise<CaseDraftRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<CaseDraftRecord[]>("list_case_drafts", { caseId });
}

/**
 * Saves or updates a draft inside a case matter with version tracking.
 */
export async function saveCaseDraft(input: SaveDraftInput): Promise<CaseDraftRecord> {
  return callTauri<CaseDraftRecord>("save_case_draft", { input });
}

/**
 * Soft-deletes a draft inside a case matter so deletion syncs across devices.
 */
export async function deleteCaseDraft(draftId: number): Promise<void> {
  return callTauri<void>("delete_case_draft", { draftId });
}

/**
 * Exports a draft to .docx, .pdf, or .txt directly inside the case vault and indexes it.
 */
export async function saveDraftExportToVault(
  caseId: number,
  draftId: number | null,
  title: string,
  content: string,
  format: "docx" | "pdf" | "txt",
  basePt = 12,
): Promise<string> {
  return callTauri<string>("save_draft_export_to_vault", {
    caseId,
    draftId,
    title,
    content,
    format,
    basePt,
  });
}

/**
 * Lists hearing, argument, and deadline events, optionally filtered by case ID.
 */
export async function listCaseEvents(caseId: number | null = null): Promise<CaseEventRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<CaseEventRecord[]>("list_case_events", { caseId });
}

/**
 * Creates or updates a scheduled hearing, argument, or deadline event.
 */
export async function saveCaseEvent(input: SaveCaseEventInput): Promise<CaseEventRecord> {
  return callTauri<CaseEventRecord>("save_case_event", { input });
}

/**
 * Soft-deletes a case event so deletion propagates to Google Calendar and synced devices.
 */
export async function deleteCaseEvent(eventId: number): Promise<void> {
  return callTauri<void>("delete_case_event", { eventId });
}

/**
 * Extracts candidate dates from a case's ledger for one-click hearing scheduling.
 */
export async function suggestCaseHearingDates(caseId: number): Promise<SuggestedHearingDate[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<SuggestedHearingDate[]>("suggest_case_hearing_dates", { caseId });
}

/**
 * Loads configured Google Cloud Console OAuth client IDs.
 */
export async function getGoogleOAuthConfig(): Promise<GoogleOAuthConfig> {
  if (!isTauriRuntime()) {
    return { desktop_client_id: "", desktop_client_secret: "", android_client_id: "" };
  }
  return callTauri<GoogleOAuthConfig>("get_google_oauth_config");
}

/**
 * Saves Google Cloud Console OAuth client IDs locally.
 */
export async function saveGoogleOAuthConfig(config: GoogleOAuthConfig): Promise<GoogleOAuthConfig> {
  return callTauri<GoogleOAuthConfig>("save_google_oauth_config", { config });
}

/**
 * Returns the active Google account sign-in status.
 */
export async function getGoogleAuthStatus(): Promise<GoogleAuthStatus> {
  if (!isTauriRuntime()) {
    return {
      connected: false,
      email: "",
      name: "",
      desktop_client_configured: false,
      android_client_configured: false,
      is_android: false,
      scopes: [],
    };
  }
  return callTauri<GoogleAuthStatus>("get_google_auth_status");
}

/**
 * Initiates the system-browser PKCE Google sign-in flow on desktop.
 */
export async function signInGoogleDesktop(): Promise<GoogleAuthStatus> {
  return callTauri<GoogleAuthStatus>("sign_in_google_desktop");
}

/**
 * Begins the Android PKCE Google sign-in flow and returns the authorization URL.
 */
export async function beginMobileGoogleAuth(): Promise<MobileAuthStart> {
  return callTauri<MobileAuthStart>("begin_mobile_google_auth");
}

/**
 * Completes the Android PKCE Google sign-in flow from the deep-link callback URL.
 */
export async function completeMobileGoogleAuth(callbackUrl: string): Promise<GoogleAuthStatus> {
  return callTauri<GoogleAuthStatus>("complete_mobile_google_auth", { callbackUrl });
}

/**
 * Opens the Google authorization URL in the device's external browser on Android (WebView OAuth is blocked by Google).
 */
export function openAuthUrlInBrowser(url: string): void {
  const bridge = (window as unknown as { LawYoursAndroidBrowser?: { openUrl?: (u: string) => void } })
    .LawYoursAndroidBrowser;
  if (bridge?.openUrl) {
    bridge.openUrl(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * Disconnects the Google account and revokes stored OAuth tokens.
 */
export async function disconnectGoogleAccount(): Promise<void> {
  return callTauri<void>("disconnect_google_account");
}

/**
 * Syncs scheduled hearings and deadlines to the user's Google Calendar with reminders.
 */
export async function syncGoogleCalendar(
  caseId: number | null = null,
  piiMinimized?: boolean,
): Promise<CalendarSyncReport> {
  return callTauri<CalendarSyncReport>("sync_google_calendar", {
    caseId,
    piiMinimized: piiMinimized ?? null,
  });
}

/**
 * Retrieves local E2EE sync status, device ID, and sync audit history.
 */
export async function getSyncSettings(): Promise<SyncSettingsStatus> {
  if (!isTauriRuntime()) {
    return {
      has_passphrase: false,
      last_synced_at: null,
      device_id: "preview-device",
      calendar_pii_minimized: true,
      audit_retention_days: 15,
      audit_logs: [],
    };
  }
  return callTauri<SyncSettingsStatus>("get_sync_settings");
}

/**
 * Stores the user's client-side AES-256 sync passphrase locally.
 */
export async function setSyncPassphrase(passphrase: string): Promise<void> {
  return callTauri<void>("set_sync_passphrase", { passphrase });
}

/**
 * Sets the audit log retention window in days and prunes entries older than it.
 */
export async function setAuditRetention(days: number): Promise<void> {
  return callTauri<void>("set_audit_retention", { days });
}

/**
 * Deletes audit log entries older than the given number of days.
 */
export async function deleteAuditLogsOlderThan(days: number): Promise<number> {
  return callTauri<number>("delete_audit_logs_older_than", { days });
}

/**
 * Runs end-to-end encrypted two-way synchronization between this device and Google Drive.
 */
export async function syncNow(passphraseOverride?: string): Promise<SyncReport> {
  return callTauri<SyncReport>("sync_now", {
    passphraseOverride: passphraseOverride?.trim() ? passphraseOverride.trim() : null,
  });
}

/**
 * Permanently deletes all encrypted LawYours sync blobs from Google Drive appDataFolder.
 */
export async function wipeRemoteSyncData(): Promise<number> {
  return callTauri<number>("wipe_remote_sync_data");
}

/**
 * Lists granular DPDP consent states for Drive sync, Calendar reminders, and backups.
 */
export async function listConsentPurposes(): Promise<ConsentPurposeRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return callTauri<ConsentPurposeRecord[]>("list_consent_purposes");
}

/**
 * Records explicit DPDP consent for a specific purpose.
 */
export async function recordConsentPurpose(purpose: string): Promise<ConsentPurposeRecord> {
  return callTauri<ConsentPurposeRecord>("record_consent_purpose", { purpose });
}

/**
 * Withdraws DPDP consent for a specific purpose.
 */
export async function withdrawConsentPurpose(purpose: string): Promise<ConsentPurposeRecord> {
  return callTauri<ConsentPurposeRecord>("withdraw_consent_purpose", { purpose });
}

/**
 * Formats byte sizes into human-readable GB or MB labels.
 */
export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000_000) {
    return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
  }
  if (bytes >= 1_000_000) {
    return `${(bytes / 1_000_000).toFixed(0)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

/**
 * Records explicit user consent for the optional Drive backup feature.
 */
export async function recordDriveConsent(): Promise<void> {
  return callTauri<void>("record_drive_consent", {});
}

/**
 * Withdraws Drive backup consent.
 */
export async function withdrawDriveConsent(): Promise<void> {
  return callTauri<void>("withdraw_drive_consent", {});
}

/**
 * Returns current consent state for the Privacy & Data settings panel.
 */
export async function getConsentStatus(): Promise<ConsentStatus> {
  if (!isTauriRuntime()) {
    return { drive_backup_consented: false, consented_at: null, withdrawn_at: null };
  }
  return callTauri<ConsentStatus>("get_consent_status", {});
}

/**
 * Permanently deletes all locally stored case data, settings, and consent records.
 */
export async function eraseAllData(): Promise<void> {
  if (!isTauriRuntime()) {
    try {
      window.localStorage.removeItem(PREVIEW_CONSENT_KEY);
      window.localStorage.removeItem(PREVIEW_AI_CONFIG_KEY);
    } catch {
      return;
    }
    return;
  }
  return callTauri<void>("erase_all_data", {});
}
