import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSearch,
  FileText,
  Globe,
  Landmark,
  MessageSquare,
  Mic,
  MicOff,
  RotateCcw,
  Save,
  Scale,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  BareActEntry,
  CaseArgumentRecord,
  CasePrecedentRecord,
  CaseRecord,
  CragResult,
  LegalResearchEngine,
  RankedPrecedentHit,
  ResearchWindowMode,
  SearchHit,
  SearchOutcome,
  SearchScope,
  clearChatMessages,
  deleteCaseArgument,
  deleteCasePrecedent,
  exportWithDialog,
  findCasePrecedents,
  inspectPrecedentUrl,
  isTauriRuntime,
  listCaseArguments,
  listCasePrecedents,
  listChatMessages,
  openLegalSearchWindow,
  pinCasePrecedent,
  queryCrag,
  saveCaseArgument,
  saveChatMessage,
  searchBareActs,
  webSearch,
} from "../lib/tauri";
import {
  VOICE_LANGUAGES,
  VoiceSessionHandle,
  startHybridVoiceCapture,
} from "../lib/voice";
import { RichLegalText } from "./RichLegalText";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  prompt?: string;
  crag?: CragResult;
  error?: string;
}

const STARTER_CHAT_PROMPTS = [
  "Prepare a structured argument with supporting Supreme Court precedents and fact-check against the case record",
  "Identify contradictions, procedural delays, or weak points in this matter",
  "List applicable statutory sections, bail/relief grounds, and landmark rulings",
];

const SEARXNG_STORAGE_KEY = "lawyours.searxngUrl";

function loadStoredSearxngUrl(): string {
  try {
    return window.localStorage.getItem(SEARXNG_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

interface ArgumentPrepViewProps {
  activeCase: CaseRecord | null;
  onNotify: (msg: string) => void;
}

const ACT_FILTERS = [
  { id: "ALL", label: "All Indian Bare Acts" },
  { id: "BNSS", label: "BNSS 2023 (CrPC)" },
  { id: "BNS", label: "BNS 2023 (IPC)" },
  { id: "BSA", label: "BSA 2023 (Evidence)" },
  { id: "CONST", label: "Constitution of India" },
  { id: "CPC", label: "Code of Civil Procedure" },
  { id: "NI_ACT", label: "NI Act, 1881" },
  { id: "HMA", label: "Hindu Marriage Act" },
  { id: "PWDVA", label: "Domestic Violence Act" },
  { id: "CPA_2019", label: "Consumer Protection 2019" },
  { id: "ARB", label: "Arbitration Act, 1996" },
  { id: "ICA", label: "Contract Act, 1872" },
  { id: "LIM", label: "Limitation Act, 1963" },
];

const QUICK_LEGAL_QUERIES = [
  "anticipatory bail 438 CrPC 482 BNSS Supreme Court",
  "Section 138 NI Act legally enforceable debt statutory notice limitation",
  "Section 125 CrPC 144 BNSS maintenance interim guidelines Rajnesh v Neha",
  "Article 226 writ petition alternative remedy exception Supreme Court",
];

function detectClientPii(query: string): string | null {
  const lower = query.toLowerCase();
  const flags = ["advocate", "petitioner vs", "vs.", "s/o", "w/o", "c/o", "@ "];
  for (const f of flags) {
    if (lower.includes(f)) {
      return `Blocked locally: query contains party-identifying marker ('${f}'). Use generic statutory terms only.`;
    }
  }
  const digitCount = (query.match(/\d/g) ?? []).length;
  if (digitCount > 8) {
    return "Blocked locally: query contains >8 digits (resembles a case, FIR, or phone number).";
  }
  return null;
}

function buildDownloadableArgumentDoc(msg: ChatMessage, caseName: string): string {
  const lines: string[] = [];
  lines.push(`IN THE MATTER OF: ${caseName}`);
  lines.push("ARGUMENT BRIEF & PRECEDENT COMPILATION");
  lines.push("");
  lines.push(msg.content.replace(/\*\*/g, ""));
  if (msg.crag && msg.crag.pinned_precedents.length > 0) {
    lines.push("");
    lines.push("PINNED CASE PRECEDENTS & AUTHORITIES:");
    msg.crag.pinned_precedents.forEach((p, idx) => {
      lines.push(
        `${idx + 1}. ${p.title} [${p.court_level}${p.judgment_year ? `, ${p.judgment_year}` : ""}]${p.citation ? ` (${p.citation})` : ""}`,
      );
      lines.push(`   Ratio: ${p.ratio_excerpt || p.snippet}`);
      lines.push(`   Source: ${p.url}`);
    });
  }
  if (msg.crag && msg.crag.web_precedents.length > 0) {
    lines.push("");
    lines.push("CITED WEB PRECEDENTS & AUTHORITIES:");
    msg.crag.web_precedents.forEach((p, idx) => {
      lines.push(`${idx + 1}. ${p.title}`);
      lines.push(`   Source: ${p.url}`);
      if (p.snippet) {
        lines.push(`   Summary: ${p.snippet}`);
      }
    });
  }
  lines.push("");
  lines.push(`Generated on: ${new Date().toLocaleDateString("en-GB").replace(/\//g, ".")}`);
  return lines.join("\n");
}

/**
 * Redesigned equal-height Argument Prep workspace with automatic PII-free precedent lookup, fact-checking, and downloadable argument export.
 */
export function ArgumentPrepView({ activeCase, onNotify }: ArgumentPrepViewProps) {
  const [cragQuery, setCragQuery] = useState("");
  const [scopeToCase, setScopeToCase] = useState(true);
  const [autoWebPrecedents, setAutoWebPrecedents] = useState(true);
  const [cragBusy, setCragBusy] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(Boolean(activeCase?.id && isTauriRuntime()));
  const [searchHistoryLoading, setSearchHistoryLoading] = useState(Boolean(activeCase?.id && isTauriRuntime()));
  const [clearingChat, setClearingChat] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [exportPreviewDoc, setExportPreviewDoc] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [webQuery, setWebQuery] = useState("");
  const [searchScope, setSearchScope] = useState<SearchScope>("all");
  const [courtHint, setCourtHint] = useState("");
  const [yearHint, setYearHint] = useState("");
  const [rightMode, setRightMode] = useState<"web" | "bare" | "pinned" | "saved">("web");
  const [bareQuery, setBareQuery] = useState("");
  const [actFilter, setActFilter] = useState("ALL");
  const [bareHits, setBareHits] = useState<BareActEntry[]>([]);
  const [searxngUrl, setSearxngUrl] = useState(loadStoredSearxngUrl);
  const [tavilyKey, setTavilyKey] = useState("");
  const [webBusy, setWebBusy] = useState(false);
  const [showSearchExtras, setShowSearchExtras] = useState(false);
  const [matchingBusy, setMatchingBusy] = useState(false);
  const [inspectingUrl, setInspectingUrl] = useState<string | null>(null);
  const [webBackend, setWebBackend] = useState<string | null>(null);
  const [webHits, setWebHits] = useState<RankedPrecedentHit[]>([]);
  const [pinnedPrecedents, setPinnedPrecedents] = useState<CasePrecedentRecord[]>([]);
  const [savedArguments, setSavedArguments] = useState<CaseArgumentRecord[]>([]);
  const [savingArgMsgId, setSavingArgMsgId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [translatingVoice, setTranslatingVoice] = useState(false);
  const [voiceLang, setVoiceLang] = useState("en-IN");
  const [interimSpeech, setInterimSpeech] = useState("");
  const voiceSessionRef = useRef<VoiceSessionHandle | null>(null);
  const [webError, setWebError] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [mobileTab, setMobileTab] = useState<"chat" | "search">("chat");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const localPiiError = detectClientPii(webQuery) || detectClientPii(courtHint) || detectClientPii(yearHint);

  async function refreshPinnedPrecedents(caseId: number | null | undefined) {
    if (!caseId) {
      setPinnedPrecedents([]);
      setSavedArguments([]);
      return;
    }
    try {
      const [items, args] = await Promise.all([
        listCasePrecedents(caseId),
        listCaseArguments(caseId),
      ]);
      setPinnedPrecedents(items);
      setSavedArguments(args);
    } catch {
      setPinnedPrecedents([]);
      setSavedArguments([]);
    }
  }

  useEffect(() => {
    void refreshPinnedPrecedents(activeCase?.id);
  }, [activeCase?.id]);

  useEffect(() => {
    if (!activeCase?.id || !isTauriRuntime()) {
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    listChatMessages(activeCase.id, "argument")
      .then((rows) => {
        if (cancelled) return;
        if (rows.length === 0) {
          return;
        }
        setChatMessages(
          rows.map((r) => {
            let crag: CragResult | undefined;
            if (r.payload_json && r.payload_json.trim() !== "{}") {
              try {
                crag = JSON.parse(r.payload_json) as CragResult;
              } catch {
                crag = undefined;
              }
            }
            return {
              id: r.sync_id,
              role: r.role === "user" ? "user" : "assistant",
              content: r.content,
              prompt: r.prompt || undefined,
              crag,
              error: r.error ?? undefined,
            };
          }),
        );
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [activeCase?.id]);

  useEffect(() => {
    if (!activeCase?.id || !isTauriRuntime()) {
      setWebHits([]);
      setWebBackend(null);
      return;
    }
    let cancelled = false;
    setSearchHistoryLoading(true);
    listChatMessages(activeCase.id, "case_law")
      .then((rows) => {
        if (cancelled) return;
        const lastAssistant = [...rows].reverse().find((r) => r.role === "assistant");
        if (!lastAssistant) {
          setWebHits([]);
          setWebBackend(null);
          return;
        }
        try {
          const parsed = JSON.parse(lastAssistant.payload_json || "{}") as SearchOutcome;
          if (Array.isArray(parsed.hits)) {
            setWebHits(
              parsed.hits.map((h) => ({
                title: h.title,
                url: h.url,
                snippet: h.snippet,
                court_level: h.title.toLowerCase().includes("supreme")
                  ? "Supreme Court of India"
                  : h.title.toLowerCase().includes("high court")
                    ? "High Court"
                    : "Indian Case Law",
                judgment_year: "",
                citation: "",
                ratio_excerpt: h.snippet,
                relevance_score: 0,
                matched_terms: [],
                fetch_status: "snippet_only",
              })),
            );
          }
          setWebBackend(parsed.backend ?? lastAssistant.engine_label ?? null);
        } catch {
          setWebHits([]);
        }
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setSearchHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [activeCase?.id]);

  useEffect(() => {
    const thread = chatEndRef.current?.parentElement;
    if (thread && mobileTab === "chat") thread.scrollTop = thread.scrollHeight;
  }, [chatMessages, cragBusy, mobileTab]);

  useEffect(() => {
    searchBareActs(bareQuery, actFilter)
      .then(setBareHits)
      .catch(() => setBareHits([]));
  }, [bareQuery, actFilter]);

  async function sendChatPrompt(rawPrompt: string) {
    const prompt = rawPrompt.trim();
    if (!prompt || cragBusy || historyLoading || clearingChat) {
      return;
    }
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: "user",
      content: prompt,
    };
    setChatMessages((prev) => [...prev, userMsg]);
    setCragQuery("");
    if (activeCase?.id && isTauriRuntime()) {
      void saveChatMessage({
        sync_id: userMsg.id,
        case_id: activeCase.id,
        surface: "argument",
        role: "user",
        content: prompt,
      }).catch(() => undefined);
    }

    if (!isTauriRuntime()) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: "",
          error: "Launch inside the LawYours desktop app to run local RAG + automatic precedent search.",
        },
      ]);
      return;
    }

    setCragBusy(true);
    try {
      const res = await queryCrag(
        prompt,
        scopeToCase ? (activeCase?.id ?? null) : null,
        autoWebPrecedents,
        searxngUrl,
        tavilyKey,
      );
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "assistant",
          content: res.answer,
          prompt,
          crag: res,
        },
      ]);
      if (activeCase?.id && isTauriRuntime()) {
        void saveChatMessage({
          case_id: activeCase.id,
          surface: "argument",
          role: "assistant",
          content: res.answer,
          prompt,
          engine_label: res.engine_label ?? "",
          payload_json: JSON.stringify(res),
        }).catch(() => undefined);
      }
      if (res.web_precedents.length > 0) {
        setWebHits(
          res.web_precedents.map((h) => ({
            title: h.title,
            url: h.url,
            snippet: h.snippet,
            court_level: "Indian Case Law",
            judgment_year: "",
            citation: "",
            ratio_excerpt: h.snippet,
            relevance_score: 0,
            matched_terms: [],
            fetch_status: "snippet_only",
          })),
        );
        setWebBackend(res.web_backend);
        if (res.web_query_used) {
          setWebQuery(res.web_query_used);
        }
        setWebError(null);
      }
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "assistant",
          content: "",
          error: String(err),
        },
      ]);
    } finally {
      setCragBusy(false);
    }
  }

  async function handleClearConversation() {
    if (cragBusy || historyLoading || clearingChat) return;
    setClearingChat(true);
    try {
      if (activeCase?.id && isTauriRuntime()) await clearChatMessages(activeCase.id, "argument");
      setChatMessages([]);
    } catch (err) { onNotify(`Unable to clear conversation: ${String(err)}`); }
    finally { setClearingChat(false); }
  }

  async function handleRunCrag(e: React.FormEvent) {
    e.preventDefault();
    await sendChatPrompt(cragQuery);
  }

  function handleChatKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void sendChatPrompt(cragQuery);
    }
  }

  function toggleArgumentVoice() {
    if (listening && voiceSessionRef.current) {
      voiceSessionRef.current.stop();
      voiceSessionRef.current = null;
      setListening(false);
      setInterimSpeech("");
      return;
    }
    setInterimSpeech("");
    const session = startHybridVoiceCapture({
      langCode: voiceLang,
      onInterim: (partial) => setInterimSpeech(partial),
      onFinal: (englishText, originalText, translated) => {
        setInterimSpeech("");
        setCragQuery((prev) => (prev ? `${prev} ${englishText}` : englishText));
        if (translated) {
          onNotify(`Translated spoken argument ("${originalText.slice(0, 32)}") to English.`);
        }
      },
      onError: (msg) => {
        setInterimSpeech("");
        onNotify(msg);
      },
      onStateChange: (isListening, isTranslating) => {
        setListening(isListening);
        setTranslatingVoice(Boolean(isTranslating));
      },
    });
    if (session) {
      voiceSessionRef.current = session;
    }
  }

  async function handleSaveArgumentMsg(msg: ChatMessage) {
    if (!activeCase) {
      onNotify("Select an active case matter first to save arguments.");
      return;
    }
    if (!isTauriRuntime() || !msg.content.trim()) {
      return;
    }
    setSavingArgMsgId(msg.id);
    try {
      const promptHint = (msg.prompt || "Court Argument Brief").slice(0, 64);
      const saved = await saveCaseArgument({
        case_id: activeCase.id,
        title: promptHint,
        prompt: msg.prompt || "",
        content: buildDownloadableArgumentDoc(msg, activeCase.name),
        engine_label: msg.crag?.engine_label || "Argument Synthesis",
      });
      await refreshPinnedPrecedents(activeCase.id);
      onNotify(`Saved argument "${saved.title}" inside ${activeCase.name}.`);
    } catch (err) {
      onNotify(`Failed saving argument: ${String(err)}`);
    } finally {
      setSavingArgMsgId(null);
    }
  }

  async function handleDeleteSavedArgument(argId: number) {
    if (!activeCase) {
      return;
    }
    try {
      await deleteCaseArgument(argId);
      await refreshPinnedPrecedents(activeCase.id);
      onNotify("Deleted saved argument.");
    } catch (err) {
      onNotify(`Delete failed: ${String(err)}`);
    }
  }

  async function copyChatAnswer(msg: ChatMessage) {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMsgId(msg.id);
      onNotify("Copied argument to clipboard.");
      setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      onNotify("Clipboard copy unavailable.");
    }
  }

  async function handleExportArgument(format: "docx" | "pdf" | "txt") {
    if (!exportPreviewDoc) {
      return;
    }
    try {
      const slug = (activeCase?.name ?? "argument_brief")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
      const res = await exportWithDialog(exportPreviewDoc, format, `${slug || "argument"}_brief`);
      if (res) {
        onNotify(`Exported argument as ${res.format.toUpperCase()} to ${res.path}`);
      }
    } catch (err) {
      onNotify(`Export failed: ${String(err)}`);
    }
  }

  function handleSearxngChange(value: string) {
    setSearxngUrl(value);
    try {
      if (value.trim()) {
        window.localStorage.setItem(SEARXNG_STORAGE_KEY, value.trim());
      } else {
        window.localStorage.removeItem(SEARXNG_STORAGE_KEY);
      }
    } catch {
      return;
    }
  }

  async function handleRunWebSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!webQuery.trim() || localPiiError || webBusy || matchingBusy || searchHistoryLoading) {
      return;
    }
    if (!isTauriRuntime()) {
      setWebError("Launch inside the LawYours app to execute PII-screened SearXNG / DuckDuckGo / Tavily requests.");
      return;
    }
    setWebBusy(true);
    setWebError(null);
    try {
      const combinedQuery = [webQuery.trim(), courtHint.trim(), yearHint.trim()]
        .filter(Boolean)
        .join(" ");
      const res = await webSearch(combinedQuery, searchScope, searxngUrl, tavilyKey);
      setWebBackend(res.backend);
      setShowSearchExtras(false);
      setWebHits(
        res.hits.map((h) => ({
          title: h.title,
          url: h.url,
          snippet: h.snippet,
          court_level: h.title.toLowerCase().includes("supreme")
            ? "Supreme Court of India"
            : h.title.toLowerCase().includes("high court")
              ? "High Court"
              : "Indian Case Law",
          judgment_year: "",
          citation: "",
          ratio_excerpt: h.snippet,
          relevance_score: 0,
          matched_terms: [],
          fetch_status: "snippet_only",
        })),
      );
      if (activeCase?.id && isTauriRuntime()) {
        const summary =
          res.hits.length > 0
            ? res.hits
                .slice(0, 8)
                .map((h, i) => `${i + 1}. ${h.title} — ${h.url}`)
                .join("\n")
            : "No case law results were returned for this query.";
        void saveChatMessage({
          case_id: activeCase.id,
          surface: "case_law",
          role: "user",
          content: combinedQuery,
          prompt: combinedQuery,
        }).catch(() => undefined);
        void saveChatMessage({
          case_id: activeCase.id,
          surface: "case_law",
          role: "assistant",
          content: summary,
          prompt: combinedQuery,
          engine_label: res.backend ?? "",
          payload_json: JSON.stringify(res),
        }).catch(() => undefined);
      }
    } catch (err) {
      setWebError(String(err));
      setWebBackend(null);
      setWebHits([]);
    } finally {
      setWebBusy(false);
    }
  }

  async function handleMatchCasePrecedents() {
    if (localPiiError || matchingBusy || webBusy || searchHistoryLoading) {
      return;
    }
    if (!isTauriRuntime()) {
      setWebError("Launch inside the LawYours app to match Supreme Court, High Court, and District judgments against your case.");
      return;
    }
    setMatchingBusy(true);
    setWebError(null);
    try {
      const res = await findCasePrecedents(
        activeCase?.id ?? null,
        searchScope,
        courtHint,
        yearHint,
        webQuery,
        searxngUrl,
        tavilyKey,
      );
      setWebBackend(`${res.backend} · Case Ranked`);
      setShowSearchExtras(false);
      setWebQuery(res.query_used);
      setWebHits(res.hits);
      onNotify(`Ranked ${res.hits.length} court judgments against active case criteria.`);
    } catch (err) {
      setWebError(String(err));
    } finally {
      setMatchingBusy(false);
    }
  }

  async function handleInspectPrecedent(hit: RankedPrecedentHit) {
    if (!isTauriRuntime()) {
      return;
    }
    setInspectingUrl(hit.url);
    try {
      const analysis = await inspectPrecedentUrl(
        hit.url,
        hit.title,
        hit.snippet,
        activeCase?.id ?? null,
      );
      setWebHits((prev) =>
        prev.map((item) =>
          item.url === hit.url
            ? {
              ...item,
              court_level: analysis.court_level,
              judgment_year: analysis.judgment_year,
              citation: analysis.citation,
              ratio_excerpt: analysis.ratio_excerpt,
              relevance_score: analysis.relevance_score,
              matched_terms: analysis.matched_terms,
              fetch_status: analysis.fetch_status,
            }
            : item,
        ),
      );
      if (analysis.fetch_status === "captcha_or_blocked") {
        onNotify("Judgment page requires CAPTCHA or blocks automated fetch. Use Open WebView instead.");
      } else {
        onNotify("Extracted judgment ratio & relevance score.");
      }
    } catch (err) {
      onNotify(`Could not inspect precedent: ${String(err)}`);
    } finally {
      setInspectingUrl(null);
    }
  }

  async function handlePinPrecedent(hit: RankedPrecedentHit) {
    if (!activeCase) {
      onNotify("Select an active case matter first to pin precedents.");
      return;
    }
    if (!isTauriRuntime()) {
      return;
    }
    try {
      await pinCasePrecedent({
        case_id: activeCase.id,
        title: hit.title,
        court_level: hit.court_level,
        judgment_year: hit.judgment_year,
        citation: hit.citation,
        url: hit.url,
        snippet: hit.snippet,
        ratio_excerpt: hit.ratio_excerpt || hit.snippet,
        relevance_score: hit.relevance_score,
        matched_terms: hit.matched_terms,
      });
      await refreshPinnedPrecedents(activeCase.id);
      onNotify(`Pinned "${hit.title.slice(0, 42)}" to ${activeCase.name}.`);
    } catch (err) {
      onNotify(`Failed to pin precedent: ${String(err)}`);
    }
  }

  async function handleUnpinPrecedent(id: number) {
    if (!activeCase) {
      return;
    }
    try {
      await deleteCasePrecedent(id);
      await refreshPinnedPrecedents(activeCase.id);
      onNotify("Removed pinned precedent from case.");
    } catch (err) {
      onNotify(`Failed to remove precedent: ${String(err)}`);
    }
  }

  async function handleOpenResearchWindow(engine: LegalResearchEngine, mode: ResearchWindowMode = "webview") {
    if (!webQuery.trim() || localPiiError) {
      return;
    }
    if (!isTauriRuntime()) {
      setWebError("Launch inside the LawYours app to open the guarded WebView research window.");
      return;
    }
    try {
      await openLegalSearchWindow(webQuery.trim(), engine, mode);
    } catch (err) {
      setWebError(String(err));
    }
  }

  async function copyHitCitation(hit: SearchHit, idx: number) {
    const text = `${hit.title} (${hit.url})\n${hit.snippet}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      onNotify("Copied precedent citation to clipboard.");
      setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      onNotify("Clipboard copy unavailable.");
    }
  }

  return (
    <div className="prep-root research-workspace">
      <div className="mobile-segmented-tabs" role="tablist" aria-label="Argument Prep sections">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "chat"}
          className={`mobile-seg-btn ${mobileTab === "chat" ? "active" : ""}`}
          onClick={() => setMobileTab("chat")}
        >
          AI Argument Chat
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "search"}
          className={`mobile-seg-btn ${mobileTab === "search" ? "active" : ""}`}
          onClick={() => setMobileTab("search")}
        >
          Case Law Search
        </button>
      </div>

      <div className="argument-grid-equal">
        <section className={`card argument-card ${mobileTab === "chat" ? "mobile-pane-active" : "mobile-pane-hidden"}`}>
          <div className="card-header">
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <MessageSquare size={18} color="var(--navy)" />
                <h3 className="card-title">Argument Prep</h3>
              </div>
              <div style={{ fontSize: "12px", color: "var(--ink-subtle)", marginTop: "2px" }}>
                Grounded in local matter records + automatic PII-free Supreme Court &amp; High Court precedent lookup
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              {chatMessages.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ fontSize: "11.5px", padding: "4px 8px" }}
                  onClick={() => void handleClearConversation()}
                  disabled={cragBusy || historyLoading || clearingChat}
                  title="Clear conversation"
                >
                  <RotateCcw size={13} />
                  <span>Clear</span>
                </button>
              )}
              <span className="badge badge-emerald">Fact-Checked</span>
            </div>
          </div>

          <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px", flex: 1, minHeight: 0 }}>
            <div className="chat-thread-box" role="log" aria-label="Argument conversation">
              {chatMessages.length === 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px", margin: "auto 0", padding: "12px" }}>
                  <div style={{ textAlign: "center" }}>
                    <Sparkles size={22} color="var(--gold-dark)" style={{ marginBottom: "6px" }} />
                    <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--navy)" }}>
                      Prepare Court Arguments for {scopeToCase && activeCase ? activeCase.name : "Your Matter"}
                    </div>
                    <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", marginTop: "4px" }}>
                      Automatically cross-checks your case files with anonymized Supreme Court &amp; High Court precedents.
                    </div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    {STARTER_CHAT_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        className="btn btn-secondary"
                        style={{ fontSize: "12px", padding: "8px 12px", whiteSpace: "normal", textAlign: "left", justifyContent: "flex-start" }}
                        onClick={() => void sendChatPrompt(prompt)}
                        disabled={cragBusy || historyLoading || clearingChat}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    style={{
                      alignSelf: msg.role === "user" ? "flex-end" : "flex-start",
                      maxWidth: msg.role === "user" ? "85%" : "100%",
                      width: msg.role === "assistant" ? "100%" : undefined,
                      background: msg.role === "user" ? "var(--accent)" : "var(--bg-vellum)",
                      color: msg.role === "user" ? "var(--accent-ink)" : "var(--ink)",
                      border: msg.role === "user" ? "none" : "1px solid var(--border)",
                      borderRadius: "10px",
                      padding: "12px 16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      boxShadow: msg.role === "assistant" ? "var(--shadow-card)" : undefined,
                    }}
                  >
                    {msg.role === "user" ? (
                      <div style={{ fontSize: "13.5px", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{msg.content}</div>
                    ) : msg.error ? (
                      <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", fontSize: "12.5px", color: "var(--crimson)" }}>
                        <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: "2px" }} />
                        <span>{msg.error}</span>
                      </div>
                    ) : (
                      <>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", borderBottom: "1px solid var(--border)", paddingBottom: "6px" }}>
                          <span className="badge badge-navy">{msg.crag?.engine_label ?? "Argument Synthesis"}</span>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            {activeCase && isTauriRuntime() && (
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ padding: "3px 8px", fontSize: "11px" }}
                                disabled={savingArgMsgId === msg.id}
                                onClick={() => void handleSaveArgumentMsg(msg)}
                              >
                                <Save size={12} />
                                <span>{savingArgMsgId === msg.id ? "Saving..." : "Save to Case"}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: "3px 8px", fontSize: "11px" }}
                              onClick={() => setExportPreviewDoc(buildDownloadableArgumentDoc(msg, activeCase?.name ?? "Matter"))}
                            >
                              <Download size={12} />
                              <span>Preview &amp; Download</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ padding: "3px 8px", fontSize: "11px" }}
                              onClick={() => void copyChatAnswer(msg)}
                            >
                              {copiedMsgId === msg.id ? <Check size={12} color="var(--emerald)" /> : <Copy size={12} />}
                              <span>{copiedMsgId === msg.id ? "Copied" : "Copy"}</span>
                            </button>
                          </div>
                        </div>

                        {msg.crag && msg.crag.flagged_unsupported.length > 0 && (
                          <div className="warning-callout" style={{ padding: "8px 10px" }}>
                            <AlertTriangle size={15} color="#d97706" style={{ flexShrink: 0 }} />
                            <div style={{ fontSize: "12px" }}>
                              <strong>Fact-Check Advisory:</strong> {msg.crag.flagged_unsupported.length} statement(s) had limited direct keyword overlap with retrieved excerpts.
                            </div>
                          </div>
                        )}

                        <RichLegalText text={msg.content} compact />

                        {msg.crag?.web_query_used && (
                          <div style={{ padding: "8px 10px", borderRadius: "6px", background: "var(--bg-parchment)", border: "1px solid var(--border)", fontSize: "11.5px", color: "var(--ink-muted)" }}>
                            <strong>Anonymized Web Precedent Query:</strong> {msg.crag.web_query_used}
                            {msg.crag.web_notice && (
                              <div style={{ marginTop: "4px", color: "var(--amber)" }}>{msg.crag.web_notice}</div>
                            )}
                          </div>
                        )}

                        {msg.crag && msg.crag.bare_acts.length > 0 && (
                          <details open style={{ fontSize: "12px" }}>
                            <summary style={{ cursor: "pointer", fontWeight: 700, color: "var(--navy)" }}>
                              Verified Bare Acts &amp; Crosswalk ({msg.crag.bare_acts.length})
                            </summary>
                            <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "8px" }}>
                              {msg.crag.bare_acts.map((b) => (
                                <div key={`${b.act_code}-${b.section}`} style={{ border: "1px solid var(--border)", borderRadius: "6px", padding: "8px 10px", background: "var(--emerald-tint)" }}>
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                                    <strong style={{ color: "var(--navy)" }}>
                                      {b.act_name} — {b.section}
                                    </strong>
                                    {b.legacy_equivalent && (
                                      <span className="badge badge-gold">formerly {b.legacy_equivalent}</span>
                                    )}
                                  </div>
                                  <div style={{ fontSize: "12px", fontWeight: 600, marginTop: "2px" }}>{b.title}</div>
                                  <div style={{ fontSize: "12px", color: "var(--ink-muted)", marginTop: "3px" }}>{b.summary}</div>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}

                        {msg.crag && msg.crag.web_precedents.length > 0 && (
                          <details open style={{ fontSize: "12px" }}>
                            <summary style={{ cursor: "pointer", fontWeight: 700, color: "var(--navy)" }}>
                              Web Precedents Found ({msg.crag.web_precedents.length})
                            </summary>
                            <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "8px" }}>
                              {msg.crag.web_precedents.map((hit, idx) => (
                                <div key={`${hit.url}-${idx}`} style={{ border: "1px solid var(--border)", borderRadius: "6px", padding: "8px 10px", background: "var(--bg-parchment)" }}>
                                  <div style={{ fontWeight: 600, color: "var(--navy)" }}>{hit.title}</div>
                                  <div style={{ fontSize: "11px", color: "var(--gold-dark)", wordBreak: "break-all" }}>{hit.url}</div>
                                  <div style={{ fontSize: "12px", color: "var(--ink-muted)", marginTop: "3px" }}>{hit.snippet}</div>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}

                        {msg.crag && msg.crag.sources.length > 0 && (
                          <details style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                            <summary style={{ cursor: "pointer", fontWeight: 600, color: "var(--navy)" }}>
                              Case File Excerpts Referenced ({msg.crag.sources.length})
                            </summary>
                            <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "8px" }}>
                              {msg.crag.sources.map((src, sIdx) => (
                                <div
                                  key={src.chunk_id}
                                  style={{
                                    border: "1px solid var(--border)",
                                    borderRadius: "6px",
                                    padding: "8px 10px",
                                    background: "var(--bg-parchment)",
                                  }}
                                >
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px", gap: "6px" }}>
                                    <strong style={{ fontSize: "12px", color: "var(--navy)" }}>{src.title}</strong>
                                    <span className="badge badge-navy">Excerpt #{sIdx + 1}</span>
                                  </div>
                                  <div style={{ fontFamily: "var(--font-serif)", fontSize: "13px", lineHeight: 1.45, color: "var(--ink)" }}>
                                    {src.text}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </>
                    )}
                  </div>
                ))
              )}
              {cragBusy && (
                <div style={{ alignSelf: "flex-start", fontSize: "12.5px", color: "var(--ink-muted)", padding: "8px 12px", background: "var(--bg-vellum)", border: "1px solid var(--border)", borderRadius: "8px" }}>
                  Analyzing case records and searching anonymized legal precedents...
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <form className="argument-composer" onSubmit={handleRunCrag} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <textarea
                className="textarea-field"
                aria-label="Argument message"
                rows={2}
                placeholder="Describe or dictate the argument to prepare (English or Indian regional language -> English)..."
                value={cragQuery}
                onChange={(e) => setCragQuery(e.target.value)}
                onKeyDown={handleChatKeyDown}
              />
              {interimSpeech && (
                <div style={{ fontSize: "11.5px", color: "var(--navy)", background: "var(--bg-parchment)", padding: "5px 8px", borderRadius: "4px", border: "1px solid var(--border)" }}>
                  Listening: &ldquo;{interimSpeech}&rdquo;
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                  <select
                    aria-label="Argument voice language"
                    className="select-field"
                    style={{ width: "auto", padding: "4px 8px", fontSize: "11.5px", minHeight: "32px" }}
                    value={voiceLang}
                    onChange={(e) => setVoiceLang(e.target.value)}
                  >
                    {VOICE_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={listening ? "btn btn-danger" : "btn btn-secondary"}
                    style={{ fontSize: "12px", padding: "5px 10px" }}
                    onClick={toggleArgumentVoice}
                    disabled={translatingVoice}
                  >
                    {listening ? <MicOff size={13} /> : <Mic size={13} />}
                    <span>{translatingVoice ? "Translating..." : listening ? "Stop Mic" : "Speak"}</span>
                  </button>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "var(--ink-muted)", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={scopeToCase}
                      onChange={(e) => setScopeToCase(e.target.checked)}
                    />
                    <span>Scope to {activeCase?.name ?? "active matter"}</span>
                  </label>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "var(--navy)", fontWeight: 600, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={autoWebPrecedents}
                      onChange={(e) => setAutoWebPrecedents(e.target.checked)}
                    />
                    <span>Auto-search precedents</span>
                  </label>
                </div>
                <button type="submit" className="btn btn-primary" disabled={cragBusy || historyLoading || clearingChat || !cragQuery.trim()}>
                  <Send size={15} />
                  <span>{cragBusy ? "Preparing..." : "Prepare Argument"}</span>
                </button>
              </div>
            </form>
          </div>
        </section>

        <section className={`card argument-card search-workspace ${mobileTab === "search" ? "mobile-pane-active" : "mobile-pane-hidden"}`}>
          <div className="card-header" style={{ flexWrap: "wrap", gap: "8px" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Globe size={18} color="var(--navy)" />
                <h3 className="card-title">India Code, Bare Acts &amp; Case Law</h3>
              </div>
              <div style={{ fontSize: "12px", color: "var(--ink-subtle)", marginTop: "2px" }}>
                Offline Bare Acts + Historical SC, High Court &amp; District Precedents (Zero-Key)
              </div>
            </div>
              <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                {webBackend && rightMode === "web" && <span className="badge badge-navy desktop-only">{webBackend}</span>}
                <button
                  type="button"
                  className="btn btn-secondary mobile-only"
                  style={{ fontSize: "11.5px", padding: "5px 9px" }}
                  onClick={() => setMobileFiltersOpen(true)}
                  aria-label="Open search filters and sources"
                >
                  <SlidersHorizontal size={13} />
                  <span>Filters</span>
                </button>
                <div className="filter-pills-row desktop-only">
                <button
                  type="button"
                  className={`filter-pill ${rightMode === "web" ? "active" : ""}`}
                  onClick={() => setRightMode("web")}
                >
                  <Globe size={12} />
                  <span>Case Law</span>
                </button>
                <button
                  type="button"
                  className={`filter-pill ${rightMode === "pinned" ? "active" : ""}`}
                  onClick={() => setRightMode("pinned")}
                >
                  <Bookmark size={12} />
                  <span>Pinned ({pinnedPrecedents.length})</span>
                </button>
                <button
                  type="button"
                  className={`filter-pill ${rightMode === "saved" ? "active" : ""}`}
                  onClick={() => setRightMode("saved")}
                >
                  <FileText size={12} />
                  <span>Saved ({savedArguments.length})</span>
                </button>
                <button
                  type="button"
                  className={`filter-pill ${rightMode === "bare" ? "active" : ""}`}
                  onClick={() => setRightMode("bare")}
                >
                  <BookOpen size={12} />
                  <span>Bare Acts ({bareHits.length})</span>
                </button>
                </div>
              </div>
            </div>

            <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px", flex: 1, minHeight: 0 }}>
                { rightMode === "saved" ? (
                  <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "10px", minHeight: 0 }}>
                    {savedArguments.length === 0 ? (
                      <div style={{ padding: "24px 16px", textAlign: "center", background: "var(--bg-parchment)", border: "1px dashed var(--border-strong)", borderRadius: "8px", color: "var(--ink-muted)", fontSize: "13px" }}>
                        No saved argument briefs for {activeCase?.name ?? "this case"} yet. Click &ldquo;Save to Case&rdquo; on any prepared argument to store it locally and sync to your Drive Arguments folder.
                      </div>
                    ) : (
                      savedArguments.map((arg) => (
                        <div
                          key={arg.id}
                          style={{
                            border: "1px solid var(--border)",
                            borderRadius: "8px",
                            padding: "12px 14px",
                            background: "var(--bg-parchment)",
                            display: "flex",
                            flexDirection: "column",
                            gap: "6px",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px", flexWrap: "wrap" }}>
                            <div>
                              <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap", marginBottom: "3px" }}>
                                <span className="badge badge-navy">{arg.engine_label || "Argument"}</span>
                                <span className="badge badge-gold">v{arg.version}</span>
                                <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>{arg.updated_at}</span>
                              </div>
                              <strong style={{ fontSize: "13.5px", color: "var(--navy)" }}>{arg.title}</strong>
                            </div>
                            <div style={{ display: "flex", gap: "6px" }}>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: "4px 8px", fontSize: "11px" }}
                                onClick={() => setExportPreviewDoc(arg.content)}
                              >
                                <Download size={11} />
                                <span>Preview &amp; Export</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ padding: "4px", color: "var(--crimson)" }}
                                title="Delete saved argument"
                                onClick={() => void handleDeleteSavedArgument(arg.id)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                          <div style={{ fontSize: "12px", color: "var(--ink-muted)", lineHeight: 1.45, maxHeight: "96px", overflow: "hidden", whiteSpace: "pre-line" }}>
                            {arg.content.slice(0, 320)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                ) : rightMode === "pinned" ? (
                  <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "10px", minHeight: 0 }}>
                    {pinnedPrecedents.length === 0 ? (
                      <div style={{ padding: "24px 16px", textAlign: "center", background: "var(--bg-parchment)", border: "1px dashed var(--border-strong)", borderRadius: "8px", color: "var(--ink-muted)", fontSize: "13px" }}>
                        No precedents pinned to {activeCase?.name ?? "this case"} yet. Search or click &ldquo;Match for Case&rdquo; under Case Law and pin relevant Supreme Court, High Court, or District Court judgments to ground every AI argument.
                      </div>
                    ) : (
                      pinnedPrecedents.map((p, idx) => (
                        <div
                          key={p.id}
                          style={{
                            border: "1px solid var(--border)",
                            borderRadius: "8px",
                            padding: "12px 14px",
                            background: "var(--bg-parchment)",
                            display: "flex",
                            flexDirection: "column",
                            gap: "6px",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px", flexWrap: "wrap" }}>
                            <div style={{ display: "flex", flexDirection: "column", gap: "4px", flex: 1 }}>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                                <span className="badge badge-navy">{p.court_level}</span>
                                {p.judgment_year && <span className="badge badge-gold">{p.judgment_year}</span>}
                                {p.citation && <span className="badge badge-emerald">{p.citation}</span>}
                                {p.relevance_score > 0 && (
                                  <span className="badge badge-emerald">{p.relevance_score}% Case Match</span>
                                )}
                              </div>
                              <strong style={{ fontSize: "13.5px", color: "var(--navy)" }}>{p.title}</strong>
                            </div>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ padding: "4px 8px", fontSize: "11px" }}
                                onClick={() => {
                                  setMobileTab("chat");
                                  void sendChatPrompt(
                                    `Apply the ratio of "${p.title}" (${p.court_level}${p.judgment_year ? `, ${p.judgment_year}` : ""}) to the facts and ledger of this matter.`,
                                  );
                                }}
                              >
                                <Sparkles size={11} />
                                <span>Apply in Argument</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: "4px 8px", fontSize: "11px" }}
                                onClick={() => copyHitCitation({ title: p.title, url: p.url, snippet: p.ratio_excerpt || p.snippet }, idx)}
                              >
                                <Copy size={11} />
                                <span>Cite</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ padding: "4px", color: "var(--crimson)" }}
                                title="Unpin precedent"
                                onClick={() => void handleUnpinPrecedent(p.id)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                          <div style={{ fontSize: "12.5px", color: "var(--ink)", lineHeight: 1.5, whiteSpace: "pre-line" }}>
                            {p.ratio_excerpt || p.snippet}
                          </div>
                          <div style={{ fontSize: "11px", color: "var(--gold-dark)", wordBreak: "break-all" }}>
                            {p.url}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                ) : rightMode === "bare" ? (
                  <>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <select
                        aria-label="Filter by Indian Act"
                        className="select-field desktop-only"
                        style={{ width: "auto", minWidth: "180px" }}
                        value={actFilter}
                        onChange={(e) => setActFilter(e.target.value)}
                      >
                        {ACT_FILTERS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                      <input
                        className="input-field"
                        style={{ flex: 1, minWidth: "180px" }}
                        placeholder="Search section or keyword (e.g. 438, 482 BNSS, 138, 63 BSA, Order 7 Rule 11)..."
                        value={bareQuery}
                        onChange={(e) => setBareQuery(e.target.value)}
                      />
                    </div>

                    <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "10px", minHeight: 0 }}>
                      {bareHits.length === 0 ? (
                        <div style={{ padding: "24px 16px", textAlign: "center", background: "var(--bg-parchment)", border: "1px dashed var(--border-strong)", borderRadius: "8px", color: "var(--ink-muted)", fontSize: "13px" }}>
                          No matching Bare Act provisions in offline index. Try searching India Code directly under Case Law.
                        </div>
                      ) : (
                        bareHits.map((b) => (
                          <div
                            key={`${b.act_code}-${b.section}`}
                            style={{
                              border: "1px solid var(--border)",
                              borderRadius: "8px",
                              padding: "12px 14px",
                              background: "var(--bg-parchment)",
                              display: "flex",
                              flexDirection: "column",
                              gap: "6px",
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px", flexWrap: "wrap" }}>
                              <div>
                                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginBottom: "2px" }}>
                                  <span className="badge badge-navy">{b.act_code}</span>
                                  <span className="badge badge-emerald">{b.section}</span>
                                  {b.legacy_equivalent && (
                                    <span className="badge badge-gold">formerly {b.legacy_equivalent}</span>
                                  )}
                                </div>
                                <strong style={{ fontSize: "13.5px", color: "var(--navy)" }}>
                                  {b.act_name}: {b.title}
                                </strong>
                              </div>
                              <div style={{ display: "flex", gap: "6px" }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ padding: "4px 8px", fontSize: "11px" }}
                                  onClick={() => {
                                    const cite = `${b.act_name}, ${b.section}${b.legacy_equivalent ? ` (formerly ${b.legacy_equivalent})` : ""}: ${b.title} — ${b.summary}`;
                                    void navigator.clipboard.writeText(cite);
                                    onNotify(`Copied ${b.section} citation.`);
                                  }}
                                >
                                  <Copy size={11} />
                                  <span>Cite</span>
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  style={{ padding: "4px 8px", fontSize: "11px" }}
                                  onClick={() => {
                                    const q = `${b.act_name} ${b.section}`;
                                    setWebQuery(q);
                                    void openLegalSearchWindow(q, "indiacode", "webview").catch(() => {
                                      window.open(b.india_code_url, "_blank", "noopener,noreferrer");
                                    });
                                  }}
                                >
                                  <Landmark size={11} />
                                  <span>India Code</span>
                                </button>
                              </div>
                            </div>
                            <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>{b.summary}</div>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="danger-callout" style={{ padding: "10px 12px" }}>
                      <ShieldAlert size={17} color="var(--crimson)" style={{ flexShrink: 0, marginTop: "2px" }} />
                      <div style={{ fontSize: "12px", color: "var(--crimson)" }}>
                        <strong>DPDP Privacy Shield:</strong> Party names, FIR numbers, and contact details are blocked locally before any search leaves your machine.
                      </div>
                    </div>

                    <form className="case-search-composer" onSubmit={handleRunWebSearch} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        <select
                          aria-label="Court tier scope"
                          className="select-field desktop-only"
                          style={{ width: "auto", minWidth: "165px" }}
                          value={searchScope}
                          onChange={(e) => setSearchScope(e.target.value as SearchScope)}
                        >
                          <option value="all">All Indian Courts</option>
                          <option value="supremecourt">Supreme Court (1950+)</option>
                          <option value="highcourts">High Courts (All States)</option>
                          <option value="districtcourts">District Courts &amp; Tribunals</option>
                          <option value="ecourts">eCourts Judgments Portal</option>
                          <option value="indiankanoon">Indian Kanoon</option>
                          <option value="indiacode">India Code (Bare Acts)</option>
                        </select>
                        <input
                          className="input-field"
                          style={{ flex: 1, minWidth: "180px" }}
                          placeholder="Generic statutory or precedent query (e.g., Section 438 CrPC anticipatory bail guidelines)..."
                          value={webQuery}
                          onChange={(e) => setWebQuery(e.target.value)}
                        />
                        <button
                          type="submit"
                          className="btn btn-primary"
                          disabled={searchHistoryLoading || webBusy || matchingBusy || !webQuery.trim() || Boolean(localPiiError)}
                        >
                          {webBusy ? "Searching..." : "Search"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ borderColor: "var(--gold-dark)", color: "var(--navy)" }}
                          disabled={searchHistoryLoading || matchingBusy || webBusy || Boolean(localPiiError)}
                          onClick={() => void handleMatchCasePrecedents()}
                          title="Extract case statutes and rank historical SC, High Court, and District Court judgments by relevance"
                        >
                          <Sparkles size={13} color="var(--gold-dark)" />
                          <span>{matchingBusy ? "Matching..." : "Match for Case"}</span>
                        </button>
                      </div>

                      {(webHits.length > 0 || webError) && (
                        <div className="desktop-only" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", fontSize: "12px", padding: "4px 2px" }}>
                          <span style={{ color: "var(--navy)", fontWeight: 600 }}>
                            {webBusy || matchingBusy ? "Searching…" : `${webHits.length} result${webHits.length === 1 ? "" : "s"}${webBackend ? ` · ${webBackend}` : ""}`}
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{ fontSize: "11px", padding: "4px 8px", border: "1px solid var(--border)" }}
                            onClick={() => setShowSearchExtras((v) => !v)}
                          >
                            {showSearchExtras ? "Hide filters & sources ▴" : "Filters & sources ▾"}
                          </button>
                        </div>
                      )}

                      {localPiiError && <div className="badge badge-crimson">{localPiiError}</div>}

                      {showSearchExtras && (
                      <>
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        <input
                          className="input-field"
                          style={{ flex: 1, minWidth: "160px", fontSize: "12px", padding: "6px 10px" }}
                          placeholder="Optional court filter (e.g., Delhi High Court, Bombay High Court, NCLAT)..."
                          value={courtHint}
                          onChange={(e) => setCourtHint(e.target.value)}
                        />
                        <input
                          className="input-field"
                          style={{ width: "145px", fontSize: "12px", padding: "6px 10px" }}
                          placeholder="Year / Era (e.g. 1998)"
                          value={yearHint}
                          onChange={(e) => setYearHint(e.target.value)}
                        />
                      </div>

                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                        {QUICK_LEGAL_QUERIES.map((q) => (
                          <button
                            key={q}
                            type="button"
                            className="btn btn-ghost"
                            style={{
                              fontSize: "11px",
                              padding: "4px 8px",
                              border: "1px solid var(--border)",
                              background: "var(--bg-parchment)",
                            }}
                            onClick={() => setWebQuery(q)}
                          >
                            {q.slice(0, 36)}...
                          </button>
                        ))}
                      </div>

                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ fontSize: "12px", padding: "6px 10px" }}
                          disabled={!webQuery.trim() || Boolean(localPiiError)}
                          onClick={() => handleOpenResearchWindow("indiacode", "webview")}
                        >
                          <Landmark size={13} />
                          <span>India Code</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ fontSize: "12px", padding: "6px 10px" }}
                          disabled={!webQuery.trim() || Boolean(localPiiError)}
                          onClick={() => handleOpenResearchWindow("supremecourt", "webview")}
                        >
                          <Scale size={13} />
                          <span>Supreme Court</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ fontSize: "12px", padding: "6px 10px" }}
                          disabled={!webQuery.trim() || Boolean(localPiiError)}
                          onClick={() => handleOpenResearchWindow("highcourts", "webview")}
                        >
                          <Scale size={13} />
                          <span>High Courts</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ fontSize: "12px", padding: "6px 10px" }}
                          disabled={!webQuery.trim() || Boolean(localPiiError)}
                          onClick={() => handleOpenResearchWindow("ecourts", "webview")}
                        >
                          <Landmark size={13} />
                          <span>eCourts</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ fontSize: "12px", padding: "6px 10px" }}
                          disabled={!webQuery.trim() || Boolean(localPiiError)}
                          onClick={() => handleOpenResearchWindow("indiankanoon", "webview")}
                        >
                          <Scale size={13} />
                          <span>Indian Kanoon</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ fontSize: "12px", padding: "6px 10px" }}
                          disabled={!webQuery.trim() || Boolean(localPiiError)}
                          onClick={() => handleOpenResearchWindow("duckduckgo", "webview")}
                        >
                          <Globe size={13} />
                          <span>DuckDuckGo</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ fontSize: "12px", padding: "6px 10px", border: "1px solid var(--border)" }}
                          disabled={!webQuery.trim() || Boolean(localPiiError)}
                          onClick={() => handleOpenResearchWindow("indiacode", "browser")}
                        >
                          <ExternalLink size={13} />
                          <span>Browser</span>
                        </button>
                      </div>

                      <details style={{ fontSize: "12px", color: "var(--ink-muted)" }} open={Boolean(searxngUrl)}>
                        <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                          SearXNG &amp; Optional Tavily Search Settings
                        </summary>
                        <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "8px" }}>
                          <input
                            type="url"
                            className="input-field"
                            placeholder="SearXNG Base URL (optional, e.g. http://127.0.0.1:8080)"
                            value={searxngUrl}
                            onChange={(e) => handleSearxngChange(e.target.value)}
                          />
                          <input
                            type="password"
                            className="input-field"
                            placeholder="Optional Tavily API Key (tvly-...)"
                            value={tavilyKey}
                            onChange={(e) => setTavilyKey(e.target.value)}
                          />
                        </div>
                      </details>
                      </>
                      )}
                    </form>

                    {webError && (
                      <div className="warning-callout" style={{ flexDirection: "column", gap: "8px", padding: "10px 12px" }}>
                        <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", fontSize: "12.5px", color: "var(--crimson)" }}>
                          <AlertTriangle size={16} color="var(--crimson)" style={{ flexShrink: 0, marginTop: "2px" }} />
                          <span>{webError}</span>
                        </div>
                      </div>
                    )}

                    <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "10px", minHeight: 0 }}>
                      {webHits.length === 0 && !webError ? (
                        <div style={{ padding: "24px 16px", textAlign: "center", background: "var(--bg-parchment)", border: "1px dashed var(--border-strong)", borderRadius: "8px", color: "var(--ink-muted)", fontSize: "13px" }}>
                          Precedent matches from your Argument Prep queries or manual searches appear here for quick citation copying.
                        </div>
                      ) : (
                webHits.map((hit, idx) => {
                  const alreadyPinned = pinnedPrecedents.some((p) => p.url === hit.url);
                              const inspecting = inspectingUrl === hit.url;
                              return (
                              <div
                                key={`${hit.url}-${idx}`}
                                style={{
                                  border: "1px solid var(--border)",
                                  borderRadius: "8px",
                                  padding: "12px 14px",
                                  background: "var(--bg-parchment)",
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: "7px",
                                }}
                              >
                                <div style={{ display: "flex", flexWrap: "wrap", gap: "5px", alignItems: "center" }}>
                                  <span className="badge badge-navy">{hit.court_level}</span>
                                  {hit.judgment_year && <span className="badge badge-gold">{hit.judgment_year}</span>}
                                  {hit.citation && <span className="badge badge-emerald">{hit.citation}</span>}
                                  {hit.relevance_score > 0 && (
                                    <span className="badge badge-emerald">{hit.relevance_score}% Relevance</span>
                                  )}
                                  {hit.fetch_status === "full_text_extracted" && (
                                    <span className="badge badge-gold">Ratio Extracted</span>
                                  )}
                                </div>

                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px", flexWrap: "wrap" }}>
                                  <strong style={{ fontSize: "13.5px", color: "var(--navy)", flex: 1 }}>{hit.title}</strong>
                                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                                    <button
                                      type="button"
                                      className="btn btn-secondary"
                                      style={{ padding: "3px 8px", fontSize: "11px" }}
                                      disabled={inspecting || !isTauriRuntime()}
                                      onClick={() => void handleInspectPrecedent(hit)}
                                    >
                                      <FileSearch size={12} />
                                      <span>{inspecting ? "Reading..." : "Read Ratio"}</span>
                                    </button>
                                    <button
                                      type="button"
                                      className={alreadyPinned ? "btn btn-secondary" : "btn btn-primary"}
                                      style={{ padding: "3px 8px", fontSize: "11px" }}
                                      disabled={!activeCase || alreadyPinned || !isTauriRuntime()}
                                      onClick={() => void handlePinPrecedent(hit)}
                                    >
                                      {alreadyPinned ? <BookmarkCheck size={12} color="var(--emerald)" /> : <Bookmark size={12} />}
                                      <span>{alreadyPinned ? "Pinned" : "Pin to Case"}</span>
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-secondary"
                                      style={{ padding: "3px 8px", fontSize: "11px", flexShrink: 0 }}
                                      onClick={() => copyHitCitation(hit, idx)}
                                    >
                                      {copiedIdx === idx ? <Check size={12} color="var(--emerald)" /> : <Copy size={12} />}
                                      <span>{copiedIdx === idx ? "Copied" : "Cite"}</span>
                                    </button>
                                  </div>
                                </div>

                                {hit.matched_terms.length > 0 && (
                                  <div style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>
                                    Matched statutory/case terms: <strong>{hit.matched_terms.join(", ")}</strong>
                                  </div>
                                )}

                                {hit.fetch_status === "captcha_or_blocked" && (
                                  <div style={{ fontSize: "11.5px", color: "var(--crimson)" }}>
                                    Full text blocked or gated by CAPTCHA on source portal — open via the visible eCourts/WebView button to read manually.
                                  </div>
                                )}

                                <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5, whiteSpace: "pre-line" }}>
                                  {hit.ratio_excerpt || hit.snippet}
                                </div>

                                <div style={{ fontSize: "11px", color: "var(--gold-dark)", wordBreak: "break-all" }}>
                                  {hit.url}
                                </div>
                              </div>
                            );
                })
              )}
                          </div>
              </>
            )}
                  </div>
            </section>
          </div>

          {mobileFiltersOpen && (
            <div
              className="filter-sheet-scrim"
              role="dialog"
              aria-modal="true"
              aria-label="Search filters and sources"
              onClick={() => setMobileFiltersOpen(false)}
            >
              <div className="filter-sheet-panel" onClick={(e) => e.stopPropagation()}>
                <div className="card-header" style={{ padding: "12px 14px" }}>
                  <h3 className="card-title" style={{ fontSize: "14px" }}>Filters &amp; Sources</h3>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setMobileFiltersOpen(false)}
                    aria-label="Close filters"
                  >
                    <X size={18} />
                  </button>
                </div>
                <div className="filter-sheet-body">
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    <span style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--ink-muted)" }}>VIEW</span>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      {([
                        { id: "web", label: "Case Law", icon: <Globe size={12} /> },
                        { id: "pinned", label: `Pinned (${pinnedPrecedents.length})`, icon: <Bookmark size={12} /> },
                        { id: "saved", label: `Saved (${savedArguments.length})`, icon: <FileText size={12} /> },
                        { id: "bare", label: `Bare Acts (${bareHits.length})`, icon: <BookOpen size={12} /> },
                      ] as const).map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          className={`filter-pill ${rightMode === v.id ? "active" : ""}`}
                          onClick={() => {
                            setRightMode(v.id);
                            setMobileFiltersOpen(false);
                          }}
                        >
                          {v.icon}
                          <span>{v.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {rightMode === "web" && (
                    <>
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        <label htmlFor="mobile-court-scope" style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--ink-muted)" }}>
                          COURT SCOPE
                        </label>
                        <select
                          id="mobile-court-scope"
                          className="select-field"
                          value={searchScope}
                          onChange={(e) => setSearchScope(e.target.value as SearchScope)}
                        >
                          <option value="all">All Indian Courts</option>
                          <option value="supremecourt">Supreme Court (1950+)</option>
                          <option value="highcourts">High Courts (All States)</option>
                          <option value="districtcourts">District Courts &amp; Tribunals</option>
                          <option value="ecourts">eCourts Judgments Portal</option>
                          <option value="indiankanoon">Indian Kanoon</option>
                          <option value="indiacode">India Code (Bare Acts)</option>
                        </select>
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        <label htmlFor="mobile-court-hint" style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--ink-muted)" }}>
                          OPTIONAL COURT FILTER
                        </label>
                        <input
                          id="mobile-court-hint"
                          className="input-field"
                          placeholder="e.g. Delhi High Court, NCLAT"
                          value={courtHint}
                          onChange={(e) => setCourtHint(e.target.value)}
                        />
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        <label htmlFor="mobile-year-hint" style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--ink-muted)" }}>
                          YEAR / ERA
                        </label>
                        <input
                          id="mobile-year-hint"
                          className="input-field"
                          placeholder="e.g. 1998"
                          value={yearHint}
                          onChange={(e) => setYearHint(e.target.value)}
                        />
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        <span style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--ink-muted)" }}>SOURCES</span>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                          {([
                            { id: "indiacode", label: "India Code", icon: <Landmark size={13} /> },
                            { id: "supremecourt", label: "Supreme Court", icon: <Scale size={13} /> },
                            { id: "highcourts", label: "High Courts", icon: <Scale size={13} /> },
                            { id: "ecourts", label: "eCourts", icon: <Landmark size={13} /> },
                            { id: "indiankanoon", label: "Indian Kanoon", icon: <Scale size={13} /> },
                            { id: "duckduckgo", label: "DuckDuckGo", icon: <Globe size={13} /> },
                          ] as const).map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              className="btn btn-secondary"
                              style={{ fontSize: "12px", padding: "6px 10px" }}
                              disabled={!webQuery.trim() || Boolean(localPiiError)}
                              onClick={() => handleOpenResearchWindow(s.id, "webview")}
                            >
                              {s.icon}
                              <span>{s.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <details style={{ fontSize: "12px", color: "var(--ink-muted)" }} open={Boolean(searxngUrl)}>
                        <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                          SearXNG &amp; Optional Tavily Search Settings
                        </summary>
                        <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "8px" }}>
                          <input
                            type="url"
                            className="input-field"
                            placeholder="SearXNG Base URL (optional, e.g. http://127.0.0.1:8080)"
                            value={searxngUrl}
                            onChange={(e) => handleSearxngChange(e.target.value)}
                          />
                          <input
                            type="password"
                            className="input-field"
                            placeholder="Optional Tavily API Key (tvly-...)"
                            value={tavilyKey}
                            onChange={(e) => setTavilyKey(e.target.value)}
                          />
                        </div>
                      </details>
                    </>
                  )}

                  {rightMode === "bare" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <label htmlFor="mobile-act-filter" style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--ink-muted)" }}>
                        ACT
                      </label>
                      <select
                        id="mobile-act-filter"
                        className="select-field"
                        value={actFilter}
                        onChange={(e) => setActFilter(e.target.value)}
                      >
                        {ACT_FILTERS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ marginTop: "4px" }}
                    onClick={() => setMobileFiltersOpen(false)}
                  >
                    <Check size={14} />
                    <span>Done</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {exportPreviewDoc !== null && (
            <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="Downloadable Argument Preview">
              <div className="modal-panel" style={{ maxWidth: "780px" }}>
                <div className="card-header">
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <FileText size={18} color="var(--navy)" />
                    <h3 className="card-title">Argument Brief Preview &amp; Export</h3>
                  </div>
                  <button type="button" className="btn btn-ghost" onClick={() => setExportPreviewDoc(null)} aria-label="Close preview">
                    <X size={18} />
                  </button>
                </div>
                <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px", overflowY: "auto" }}>
                  <textarea
                    aria-label="Editable argument document"
                    className="paper-sheet legal-doc-preview"
                    style={{ width: "100%", minHeight: "360px", resize: "vertical" }}
                    value={exportPreviewDoc}
                    onChange={(e) => setExportPreviewDoc(e.target.value)}
                  />
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", flexWrap: "wrap" }}>
                    <button type="button" className="btn btn-primary" onClick={() => void handleExportArgument("docx")}>
                      <Download size={14} />
                      <span>Download .DOCX</span>
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => void handleExportArgument("pdf")}>
                      <Download size={14} />
                      <span>Download .PDF</span>
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => void handleExportArgument("txt")}>
                      <Download size={14} />
                      <span>Download .TXT</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
      </div>
      );
}
