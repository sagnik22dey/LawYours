import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCheck,
  CloudUpload,
  Copy,
  Download,
  FilePlus2,
  FileText,
  FolderCheck,
  Hash,
  History,
  Lock,
  MessageCircle,
  Mic,
  MicOff,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  SpellCheck2,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  CaseDraftRecord,
  CaseRecord,
  ConsentStatus,
  DraftVersionRecord,
  GoogleAuthStatus,
  GrammarCheckResult,
  GrammarIssue,
  TemplateDetail,
  TemplateSummary,
  assistDraft,
  autoFillTemplate,
  checkDraftGrammar,
  deleteCaseDraft,
  exportWithDialog,
  getConsentStatus,
  getTemplate,
  isTauriRuntime,
  listDraftVersions,
  listTemplates,
  restoreDraftVersion,
  saveCaseDraft,
  reportTrialDraftCreated,
  saveDraftExportToVault,
  uploadGeneratedToDrive,
} from "../lib/tauri";
import {
  VOICE_LANGUAGES,
  VoiceSessionHandle,
  startHybridVoiceCapture,
} from "../lib/voice";

interface DraftingStudioViewProps {
  activeCase: CaseRecord | null;
  drafts: CaseDraftRecord[];
  initialDraft: CaseDraftRecord | null;
  googleAuth: GoogleAuthStatus | null;
  planTier?: string | null;
  guestTrialActive?: boolean;
  onRefreshDrafts: () => Promise<void>;
  onRefreshDocuments: () => Promise<void>;
  onNavigatePrivacy: () => void;
  onNotify: (msg: string) => void;
}

interface AssistantTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  engine?: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  constitutional: "Constitutional & Writs",
  criminal_family: "Criminal & Family",
  civil: "Civil, Consumer & Arbitration",
  contracts: "Contracts, Deeds & Wills",
  general: "General Chamber & Affidavits",
};

/** Templates a guest trial may use; every other template is locked behind a paid plan. */
const TRIAL_TEMPLATE_IDS = ["bail_438", "affidavit"];

const DEFAULT_TEMPLATE_ID = "bail_438";

interface DraftLine {
  lineNo: number;
  text: string;
  isBlank: boolean;
  center: boolean;
  isTitle: boolean;
  isHeading: boolean;
  isBold: boolean;
  isJustify: boolean;
  isPrayer: boolean;
  section: string;
}

const COURT_HEADER_RE = /^(IN THE|(?:BEFORE|BEFORE:)|(?:HON'?BLE|HONORABLE)\s|SUPREME COURT|HIGH COURT|DISTRICT COURT|SESSIONS COURT|FAMILY COURT|CONSUMER DISPUTES|NATIONAL\s+HUMAN|ARBITRATION|LABOUR|TRIBUTAL)/i;
const SECTION_HEADING_RE = /^(SECTION\s+[A-Z0-9]+|PART\s+[IVXLCDM0-9]+|CHAPTER\s+[A-Z0-9]+|RECITALS?[:.]?|CONSIDERED\s+IN|WHEREAS\s+IT\s+IS|GROUNDS?[:.]?|PRAYER[:.]?|VERIFICATION[:.]?|AFFIDAVIT[:.]?|SCHEDULE(?:\s+OF\s+PROPERTY)?[:.]?|TERMS\s+AND\s+CONDITIONS[:.]?|IN\s+WITNESS\s+WHEREOF|UNDERTAKING[:.]?|DECLARATION[:.]?|NOTICE\s+TO|MEMORANDUM\s+OF\s+APPEARANCE|INTERPLEADER)/i;
const CASE_NUMBER_RE = /^(?:ANTICIPATORY\s+BAIL|BAIL|CRIMINAL\s+MISC(?:ELLANEOUS)?|CRIMINAL\s+REVISION|CRIMINAL\s+APPEAL|COMPLAINT|MATRIMONIAL\s+SUIT|MISC\.?|MAINTENANCE|WRIT\s+PETITION|SPECIAL\s+LEAVE|TITLE\s+SUIT|EXECUTION|CONSUMER|CAVEAT|ORIGINAL|O\.?M\.?|S\.?C\.?|L\.?A\.?|I\.?A\.?|C\.?C\.?|CMP|CS|SS|OA|WP)\b[^:\n]*\s*(NO\.?|NUMBER|No\.?)\b/i;
const PARTY_LINE_RE = /^(?:IN\s+THE\s+MATTER\s+OF|BETWEEN\s+AND|AND\s+VERSUS|VERSUS|VS\.?|V\.?|APPELLANT|RESPONDENT|PETITIONER|ACCUSED|COMPLAINANT|DEFENDANT|PLAINTIFF|JUDGMENT\s+DEBTOR|DECREE\s+HOLDER)/i;
const LABEL_FIELD_RE = /^(?:Date|Place|To,|Through,|From,|Address|Correspondence|S\.?No\.?|Name(?:s)?)\s*[:.)]/i;
const NUMBERED_PARA_RE = /^\s*(?:\d+[.)]|[ivxlcdm]+[.)]|[a-z][.)]|(?:\(\d+\)))\s+/i;

/** Classifies each draft line into a typographic role so the preview renders real document structure. */
function classifyDraftLines(text: string): DraftLine[] {
  const raw = text.split("\n");
  let currentSection = "";
  return raw.map((line, idx) => {
    const lineNo = idx + 1;
    const trimmed = line.trim();
    if (!trimmed) {
      return {
        lineNo, text: "", isBlank: true, center: false, isTitle: false, isHeading: false,
        isBold: false, isJustify: false, isPrayer: false, section: currentSection,
      };
    }

    const upper = trimmed.toUpperCase();
    const sectionMatch = trimmed.match(SECTION_HEADING_RE);
    if (sectionMatch) {
      currentSection = sectionMatch[1].replace(/[:.]$/, "").toUpperCase();
    }

    const isCourtHeader = lineNo <= 12 && COURT_HEADER_RE.test(upper);
    const isVersus = ["versus", "vs.", "vs", "v."].includes(upper.replace(/[.:/]/g, "").toLowerCase()) || upper === "VERSUS";
    const isCaseNumber = CASE_NUMBER_RE.test(trimmed);
    const isPartyLine = PARTY_LINE_RE.test(trimmed);
    const isHeading = Boolean(sectionMatch) && trimmed.length <= 90;
    const isPrayer = /^PRAYER\b/i.test(trimmed);
    const isLabelField = LABEL_FIELD_RE.test(trimmed);
    const isAllCapsShort = upper === trimmed && trimmed.length <= 64 && /[A-Z]{3}/.test(trimmed);
    const center = isCourtHeader || isVersus || isAllCapsShort && lineNo <= 14;
    const isTitle = center && (isCourtHeader || isAllCapsShort) && lineNo <= 8 && !isCaseNumber;
    const isBold = isHeading || isCaseNumber || isPartyLine || isTitle || isLabelField || (isAllCapsShort && !center);
    const isJustify = !center && !isHeading && !isCaseNumber && !isPartyLine && !isLabelField
      && !NUMBERED_PARA_RE.test(line) && trimmed.length > 70;

    return {
      lineNo, text: line, isBlank: false, center, isTitle, isHeading, isBold, isJustify, isPrayer,
      section: currentSection,
    };
  });
}

function renderTokensInLine(line: string) {
  return line.split(/(\{\{[a-zA-Z0-9_]+\}\})/g).map((part, i) => {
    if (part.startsWith("{{") && part.endsWith("}}")) {
      return (
        <span key={i} className="draft-token">
          {part}
        </span>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

/**
 * Provides a 3-pane drafting studio with built-in masked Indian legal templates, line-numbered preview, hybrid voice assistant, and spelling & grammar checking.
 */
export function DraftingStudioView({
  activeCase,
  drafts,
  initialDraft,
  googleAuth,
  planTier = null,
  guestTrialActive = false,
  onRefreshDrafts,
  onRefreshDocuments,
  onNavigatePrivacy,
  onNotify,
}: DraftingStudioViewProps) {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(DEFAULT_TEMPLATE_ID);
  const [isBlankDraft, setIsBlankDraft] = useState(false);
  const [templateFilter, setTemplateFilter] = useState("");
  const [detail, setDetail] = useState<TemplateDetail | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [matchedFields, setMatchedFields] = useState<string[]>([]);
  const [customBody, setCustomBody] = useState<string | null>(null);
  const [bodyEdited, setBodyEdited] = useState(false);
  const [previousBody, setPreviousBody] = useState<string | null>(null);
  const [studioView, setStudioView] = useState<"preview" | "edit">("preview");
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [selectedLineNumber, setSelectedLineNumber] = useState<number | null>(null);
  const [lastExportPath, setLastExportPath] = useState<string | null>(null);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [visibleDriveFolder, setVisibleDriveFolder] = useState(true);
  const [driveBusy, setDriveBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [driveConsentGranted, setDriveConsentGranted] = useState<boolean | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<DraftVersionRecord[]>([]);
  const [versionsBusy, setVersionsBusy] = useState(false);

  const [activeDraftId, setActiveDraftId] = useState<number | null>(null);
  const [activeDraftSyncId, setActiveDraftSyncId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftStatus, setDraftStatus] = useState<"draft" | "finalized" | "filed">("draft");
  const [savingDraft, setSavingDraft] = useState(false);
  const [pendingLoadDraft, setPendingLoadDraft] = useState<CaseDraftRecord | null>(null);

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantInput, setAssistantInput] = useState("");
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantTurns, setAssistantTurns] = useState<AssistantTurn[]>([]);
  const assistantThreadRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const thread = assistantThreadRef.current;
    if (assistantOpen && thread) thread.scrollTop = thread.scrollHeight;
  }, [assistantOpen, assistantTurns, assistantBusy]);
  const [listening, setListening] = useState(false);
  const [translatingVoice, setTranslatingVoice] = useState(false);
  const [voiceLang, setVoiceLang] = useState("en-IN");
  const [interimSpeech, setInterimSpeech] = useState("");
  const [grammarBusy, setGrammarBusy] = useState(false);
  const [grammarResult, setGrammarResult] = useState<GrammarCheckResult | null>(null);
  const [grammarPanelOpen, setGrammarPanelOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<"templates" | "fields" | "preview">("templates");
  const voiceSessionRef = useRef<VoiceSessionHandle | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ which: "templates" | "fields"; startX: number; startW: number } | null>(null);
  const [paneWidths, setPaneWidths] = useState<{ templates: number; fields: number } | null>(null);
  const [activeResizer, setActiveResizer] = useState<"templates" | "fields" | null>(null);

  function beginResize(e: React.PointerEvent<HTMLDivElement>, which: "templates" | "fields") {
    const grid = gridRef.current;
    if (!grid) {
      return;
    }
    const tracks = getComputedStyle(grid).gridTemplateColumns.split(" ").map((v) => parseFloat(v) || 0);
    dragRef.current = { which, startX: e.clientX, startW: tracks[which === "templates" ? 0 : 2] };
    setActiveResizer(which);
    document.body.classList.add("pane-resizing");
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function moveResize(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    const limit = Math.max(180, Math.floor((gridRef.current?.clientWidth ?? 1000) * 0.24));
    const next = Math.min(limit, Math.max(180, Math.round(drag.startW + (e.clientX - drag.startX))));
    setPaneWidths((prev) => {
      const base = prev ?? { templates: 200, fields: 220 };
      return drag.which === "templates"
        ? { ...base, templates: next }
        : { ...base, fields: next };
    });
  }

  function endResize(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) {
      return;
    }
    dragRef.current = null;
    setActiveResizer(null);
    document.body.classList.remove("pane-resizing");
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  function nudgeResize(which: "templates" | "fields", delta: number) {
    setPaneWidths((prev) => {
      const base = prev ?? { templates: 200, fields: 220 };
      const limit = Math.max(180, Math.floor((gridRef.current?.clientWidth ?? 1000) * 0.24));
      const next = Math.min(limit, Math.max(180, base[which] + delta));
      return { ...base, [which]: next };
    });
  }

  const isTrialPlan = guestTrialActive || !planTier || planTier.toLowerCase() === "trial";

  useEffect(() => {
    setActiveDraftId(null);
    setActiveDraftSyncId(null);
    setDraftTitle("");
    setDraftStatus("draft");
  }, [activeCase?.id]);

  useEffect(() => {
    if (initialDraft) {
      loadSavedDraft(initialDraft);
    }
  }, [initialDraft?.id]);

  useEffect(() => {
    getConsentStatus()
      .then((s: ConsentStatus) => setDriveConsentGranted(s.drive_backup_consented))
      .catch(() => setDriveConsentGranted(false));
  }, [driveModalOpen]);

  useEffect(() => {
    let cancelled = false;
    listTemplates().then((items) => {
      if (cancelled) {
        return;
      }
      setTemplates(items);
      if (items.length > 0 && selectedId !== null && !items.some((t) => t.id === selectedId)) {
        setSelectedId(items[0].id);
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setMatchedFields([]);
      return;
    }
    if (!pendingLoadDraft || pendingLoadDraft.template_id !== selectedId) {
      setCustomBody(null);
      setPreviousBody(null);
    }
    let cancelled = false;
    getTemplate(selectedId).then((tpl) => {
      if (cancelled) {
        return;
      }
      setDetail(tpl);
      if (pendingLoadDraft && pendingLoadDraft.template_id === selectedId) {
        try {
          const parsed = JSON.parse(pendingLoadDraft.field_values_json || "{}") as Record<string, string>;
          setValues(parsed);
        } catch {
          setValues({});
        }
        setCustomBody(pendingLoadDraft.content);
        setPendingLoadDraft(null);
        return;
      }
      setDraftTitle((prev) => (activeDraftId ? prev : tpl.title));
      setValues((prev) => {
        const next: Record<string, string> = {};
        for (const f of tpl.fields) {
          next[f.key] = prev[f.key] ?? "";
        }
        return next;
      });
      setMatchedFields([]);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, pendingLoadDraft]);

  function loadSavedDraft(dr: CaseDraftRecord) {
    setActiveDraftId(dr.id);
    setActiveDraftSyncId(dr.sync_id);
    setDraftTitle(dr.title);
    setDraftStatus((dr.status as "draft" | "finalized" | "filed") || "draft");
    if (!dr.template_id) {
      setIsBlankDraft(true);
      setSelectedId(null);
      setValues({});
      setMatchedFields([]);
      setCustomBody(dr.content);
    } else if (dr.template_id !== selectedId) {
      setPendingLoadDraft(dr);
      setSelectedId(dr.template_id);
      setIsBlankDraft(false);
    } else {
      try {
        const parsed = JSON.parse(dr.field_values_json || "{}") as Record<string, string>;
        setValues(parsed);
      } catch {
        setValues({});
      }
      setCustomBody(dr.content);
      setIsBlankDraft(false);
    }
    setStudioView("preview");
    setMobileTab("preview");
    onNotify(`Loaded saved draft: ${dr.title} (v${dr.version})`);
  }

  function startNewDraft() {
    setActiveDraftId(null);
    setActiveDraftSyncId(null);
    setPendingLoadDraft(null);
    setIsBlankDraft(true);
    setSelectedId(null);
    setDetail(null);
    setCustomBody("");
    setPreviousBody(null);
    setGrammarResult(null);
    setGrammarPanelOpen(false);
    setSelectedLineNumber(null);
    setMatchedFields([]);
    setValues({});
    setTemplateFilter("");
    setDraftTitle("");
    setDraftStatus("draft");
    setStudioView("edit");
    setShowLineNumbers(true);
    setVersionsOpen(false);
    setVersions([]);
    setLastExportPath(null);
    setCopied(false);
    setAssistantTurns([]);
    setAssistantInput("");
    setMobileTab("preview");
    onNotify("Started a blank draft. Type it yourself, or use the Draft Assistant to write it.");
  }

  function startNewDraftFromTemplate(tplId: string) {
    setActiveDraftId(null);
    setActiveDraftSyncId(null);
    setPendingLoadDraft(null);
    setIsBlankDraft(false);
    setCustomBody(null);
    setPreviousBody(null);
    setGrammarResult(null);
    setGrammarPanelOpen(false);
    setSelectedLineNumber(null);
    setMatchedFields([]);
    setValues({});
    setDraftTitle("");
    setDraftStatus("draft");
    setStudioView("preview");
    setVersionsOpen(false);
    setVersions([]);
    setLastExportPath(null);
    setAssistantTurns([]);
    setMobileTab("fields");
    setSelectedId(tplId);
    onNotify("Loaded a fresh masked template. Fill the placeholder fields to build the draft.");
  }

  const filteredTemplates = useMemo(() => {
    const q = templateFilter.trim().toLowerCase();
    if (!q) {
      return templates;
    }
    return templates.filter(
      (t) => t.title.toLowerCase().includes(q) || t.category.toLowerCase().includes(q),
    );
  }, [templates, templateFilter]);

  const groupedTemplates = useMemo(() => {
    const groups: Record<string, TemplateSummary[]> = {};
    for (const t of filteredTemplates) {
      if (!groups[t.category]) {
        groups[t.category] = [];
      }
      groups[t.category].push(t);
    }
    return groups;
  }, [filteredTemplates]);

  const derivedFromFields = useMemo(() => {
    if (!detail) {
      return "";
    }
    let out = detail.body;
    for (const f of detail.fields) {
      const val = values[f.key]?.trim();
      const token = `{{${f.key}}}`;
      out = out.split(token).join(val ? val : token);
    }
    return out;
  }, [detail, values]);

  const renderedText = useMemo(() => {
    if (isBlankDraft || bodyEdited) {
      return customBody ?? "";
    }
    return derivedFromFields;
  }, [isBlankDraft, bodyEdited, customBody, derivedFromFields]);

  const draftLines = useMemo(() => classifyDraftLines(renderedText), [renderedText]);

  function updateBody(text: string) {
    setCustomBody(text);
    setBodyEdited(true);
  }

  function reapplyFields() {
    setCustomBody(null);
    setBodyEdited(false);
    setPreviousBody(null);
    onNotify("Re-applied placeholder fields to the draft body.");
  }

  async function handleAutoFill() {
    if (!activeCase || !detail) {
      return;
    }
    try {
      const res = await autoFillTemplate(activeCase.id, detail.id);
      setValues((prev) => ({ ...prev, ...res.values }));
      setMatchedFields(res.matched_fields);
      setCustomBody(null);
      setBodyEdited(false);
      onNotify(`Auto-filled ${res.matched_fields.length} field(s) from case ledger.`);
    } catch (err) {
      onNotify(`Auto-fill failed: ${String(err)}`);
    }
  }

  async function persistDraft(opts?: { status?: string; quiet?: boolean }): Promise<CaseDraftRecord | null> {
    if (!activeCase || !isTauriRuntime()) {
      return null;
    }
    if (!renderedText.trim()) {
      if (!opts?.quiet) {
        onNotify("Draft content cannot be empty — write or generate some text first.");
      }
      return null;
    }
    try {
      const capError = await enforceTrialDraftCap();
      if (capError) {
        if (!opts?.quiet) {
          onNotify(capError);
        }
        return null;
      }
      const effectiveTitle = draftTitle.trim() || detail?.title || "Untitled Draft";
      const saved = await saveCaseDraft({
        id: activeDraftId,
        sync_id: activeDraftSyncId,
        case_id: activeCase.id,
        template_id: isBlankDraft ? "" : selectedId ?? "",
        title: effectiveTitle,
        content: renderedText,
        field_values_json: JSON.stringify(values),
        status: opts?.status ?? draftStatus,
      });
      setActiveDraftId(saved.id);
      setActiveDraftSyncId(saved.sync_id);
      if (opts?.status) {
        setDraftStatus(opts?.status as "draft" | "finalized" | "filed");
      }
      await onRefreshDrafts();
      return saved;
    } catch (err) {
      if (!opts?.quiet) {
        onNotify(`Failed saving draft: ${String(err)}`);
      }
      return null;
    }
  }

  async function handleSaveDraftToCase() {
    if (!activeCase) {
      onNotify("Select or create a case matter first.");
      return;
    }
    setSavingDraft(true);
    try {
      const saved = await persistDraft();
      if (saved) {
        onNotify(`Saved "${saved.title}" (v${saved.version}) inside ${activeCase.name}.`);
      }
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleExport(format: "docx" | "pdf" | "txt") {
    if (!renderedText.trim()) {
      onNotify("Draft is empty — nothing to export yet.");
      return;
    }
    try {
      if (activeCase && isTauriRuntime()) {
        await persistDraft({ quiet: true });
      }
      const baseName = (draftTitle.trim() || detail?.title || selectedId || "lawyours-draft")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 60);
      const res = await exportWithDialog(renderedText, format, baseName);
      if (res) {
        setLastExportPath(res.path);
        onNotify(`Exported ${res.format.toUpperCase()} to ${res.path}${activeCase ? " · draft auto-saved" : ""}`);
      }
    } catch (err) {
      onNotify(`Export failed: ${String(err)}`);
    }
  }

  async function handleCopyText() {
    try {
      await navigator.clipboard.writeText(renderedText);
      setCopied(true);
      onNotify("Copied e-filing plain text to clipboard.");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify("Clipboard copy unavailable in this environment.");
    }
  }

  async function enforceTrialDraftCap(): Promise<string | null> {
    if (activeDraftId !== null) {
      return null;
    }
    try {
      const res = await reportTrialDraftCreated();
      if (res.counted) {
        return null;
      }
      return "7-day trial draft creation limit reached. Sign in and apply for a plan to keep drafting.";
    } catch (err) {
      return String(err);
    }
  }

  async function handleFileToCaseVault(format: "docx" | "pdf") {
    if (!activeCase) {
      onNotify("Select or create a case matter first.");
      return;
    }
    if (!renderedText.trim()) {
      onNotify("Draft content cannot be empty — write or generate some text first.");
      return;
    }
    setSavingDraft(true);
    try {
      const saved = await persistDraft({ status: "finalized" });
      if (!saved) {
        return;
      }
      const vaultPath = await saveDraftExportToVault(
        activeCase.id,
        saved.id,
        saved.title,
        renderedText,
        format,
      );
      setLastExportPath(vaultPath);
      await onRefreshDocuments();
      onNotify(`Saved & indexed ${format.toUpperCase()} inside ${activeCase.name} vault.`);
    } catch (err) {
      onNotify(`Failed filing draft into vault: ${String(err)}`);
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleDeleteSavedDraft(draftId: number) {
    try {
      await deleteCaseDraft(draftId);
      if (activeDraftId === draftId) {
        startNewDraft();
      }
      await onRefreshDrafts();
      onNotify("Draft deleted from case.");
    } catch (err) {
      onNotify(`Delete draft failed: ${String(err)}`);
    }
  }

  async function handleDriveUpload() {
    if (!lastExportPath) {
      onNotify("Save to Case Vault or export a .docx / .pdf file first before backing up to Drive.");
      return;
    }
    if (!googleAuth?.connected) {
      onNotify("Connect your Google account in Privacy & Sync first.");
      setDriveModalOpen(false);
      onNavigatePrivacy();
      return;
    }
    if (!driveConsentGranted) {
      onNotify(
        "Drive backup requires your explicit consent. Open Privacy & Sync in the sidebar and grant consent first.",
      );
      setDriveModalOpen(false);
      return;
    }
    setDriveBusy(true);
    try {
      const baseName = (draftTitle.trim() || detail?.title || selectedId || "lawyours-draft").replace(/[^a-zA-Z0-9_-]+/g, "_");
      const ext = lastExportPath.toLowerCase().endsWith(".pdf") ? "pdf" : "docx";
      const res = await uploadGeneratedToDrive(
        lastExportPath,
        `${baseName}_${Date.now()}.${ext}`,
        visibleDriveFolder,
        undefined,
        activeCase?.name,
      );
      setDriveModalOpen(false);
      onNotify(
        visibleDriveFolder
          ? `Saved "${res.name}" to Google Drive under LawYours/Cases/${activeCase?.name || "Drafts"}.`
          : `Uploaded "${res.name}" to private Drive appDataFolder.`,
      );
    } catch (err) {
      onNotify(`Drive backup error: ${String(err)}`);
    } finally {
      setDriveBusy(false);
    }
  }

  async function handleAssistantSend(e: React.FormEvent) {
    e.preventDefault();
    const prompt = assistantInput.trim();
    if (!prompt || assistantBusy) {
      return;
    }
    setAssistantTurns((prev) => [
      ...prev,
      { id: `du-${Date.now()}`, role: "user", text: prompt },
    ]);
    setAssistantInput("");
    setAssistantBusy(true);
    try {
      const res = await assistDraft(
        renderedText,
        prompt,
        detail?.title ?? selectedId ?? "Blank Draft",
        activeCase?.id ?? null,
      );
      setPreviousBody(renderedText);
      updateBody(res.updated_draft);
      setAssistantTurns((prev) => [
        ...prev,
        {
          id: `da-${Date.now()}`,
          role: "assistant",
          text: res.assistant_reply,
          engine: res.engine_label,
        },
      ]);
      onNotify("Draft updated by Draft Assistant.");
    } catch (err) {
      setAssistantTurns((prev) => [
        ...prev,
        {
          id: `de-${Date.now()}`,
          role: "assistant",
          text: `Unable to apply edit: ${String(err)}`,
        },
      ]);
    } finally {
      setAssistantBusy(false);
    }
  }

  function handleUndoAssistant() {
    if (previousBody === null) {
      return;
    }
    updateBody(previousBody);
    setPreviousBody(null);
    onNotify("Reverted last edit.");
  }

  async function toggleVersionsPanel() {
    if (versionsOpen) {
      setVersionsOpen(false);
      return;
    }
    if (activeDraftId === null || !isTauriRuntime()) {
      onNotify("Save this draft to the case first to keep version history.");
      return;
    }
    setVersionsBusy(true);
    try {
      const rows = await listDraftVersions(activeDraftId);
      setVersions(rows);
      setVersionsOpen(true);
    } catch (err) {
      onNotify(`Could not load version history: ${String(err)}`);
    } finally {
      setVersionsBusy(false);
    }
  }

  async function handleRestoreVersion(versionId: number) {
    setVersionsBusy(true);
    try {
      const restored = await restoreDraftVersion(versionId);
      if (!restored) {
        onNotify("That version is no longer available.");
        return;
      }
      setActiveDraftId(restored.id);
      setActiveDraftSyncId(restored.sync_id);
      setDraftTitle(restored.title);
      setDraftStatus((restored.status as "draft" | "finalized" | "filed") || "draft");
      updateBody(restored.content);
      setPreviousBody(null);
      setGrammarResult(null);
      setGrammarPanelOpen(false);
      setStudioView("preview");
      setVersions(await listDraftVersions(restored.id));
      await onRefreshDrafts();
      onNotify(`Restored version v${restored.version - 1}. A snapshot of your previous copy was kept.`);
    } catch (err) {
      onNotify(`Restore failed: ${String(err)}`);
    } finally {
      setVersionsBusy(false);
    }
  }

  function stripLineEditPrefix(text: string): string {
    let out = text;
    for (let i = 0; i < 8; i += 1) {
      const next = out.replace(/^\s*(?:Replace\s+line\s+\d+\s+with\s*:?|Line\s+\d+\s*:)\s*/i, "");
      if (next === out) {
        break;
      }
      out = next;
    }
    return out.trimStart();
  }

  function handleSelectLineForEdit(lineNo: number) {
    setSelectedLineNumber(lineNo);
    setAssistantOpen(true);
    setAssistantInput((prev) => `Replace line ${lineNo} with: ${stripLineEditPrefix(prev)}`);
  }

  async function handleRunGrammarCheck() {
    if (!renderedText.trim() || grammarBusy) {
      return;
    }
    setGrammarBusy(true);
    setGrammarPanelOpen(true);
    try {
      const res = await checkDraftGrammar(renderedText, detail?.title ?? draftTitle ?? "Legal Draft", true);
      setGrammarResult(res);
      onNotify(res.summary);
    } catch (err) {
      onNotify(`Grammar check failed: ${String(err)}`);
    } finally {
      setGrammarBusy(false);
    }
  }

  function handleApplySingleGrammarFix(issue: GrammarIssue) {
    const markOnly =
      issue.category === "Placeholder" ||
      issue.category === "Unknown Term" ||
      issue.category === "Punctuation" ||
      issue.category === "Formatting";
    if (!issue.suggestion || markOnly) {
      setSelectedLineNumber(issue.line_number);
      setStudioView("preview");
      setAssistantOpen(true);
      setAssistantInput(`Replace line ${issue.line_number} with: `);
      return;
    }
    const lines = renderedText.split("\n");
    const idx = issue.line_number - 1;
    if (idx < 0 || idx >= lines.length) {
      return;
    }
    const targetLine = lines[idx];
    const nextLine = targetLine.includes(issue.original_text)
      ? targetLine.replace(issue.original_text, issue.suggestion)
      : issue.suggestion;
    lines[idx] = nextLine;
    setPreviousBody(renderedText);
    updateBody(lines.join("\n"));
    setGrammarResult((prev) =>
      prev
        ? {
            ...prev,
            issues: prev.issues.filter(
              (item) => !(item.line_number === issue.line_number && item.original_text === issue.original_text),
            ),
          }
        : null,
    );
    onNotify(`Fixed Line ${issue.line_number}.`);
  }

  function handleApplyAllGrammarFixes() {
    if (!grammarResult?.corrected_draft) {
      return;
    }
    setPreviousBody(renderedText);
    updateBody(grammarResult.corrected_draft);
    setGrammarResult((prev) => (prev ? { ...prev, issues: [] } : null));
    onNotify("Applied proofread spelling & grammar corrections to draft.");
  }

  function toggleVoiceCapture() {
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
        setAssistantInput((prev) => (prev ? `${prev} ${englishText}` : englishText));
        if (translated) {
          onNotify(`Translated speech ("${originalText.slice(0, 32)}") to English.`);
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

  return (
    <div className="studio-root drafting-workspace">
      <section className="card studio-bar">
        <div className="card-body" style={{ gap: "var(--sp-3)", padding: "var(--sp-3) var(--sp-4)" }}>
          <div className="studio-bar-row">
          <div className="studio-draft-identity">
            <input
              className="input-field"
              aria-label="Draft title"
              placeholder={isBlankDraft ? "Untitled blank draft..." : "Draft title inside case..."}
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              style={{ minWidth: 0 }}
            />
            <select
              className="select-field"
              aria-label="Draft status"
              value={draftStatus}
              onChange={(e) => setDraftStatus(e.target.value as "draft" | "finalized" | "filed")}
              style={{ width: "auto", flexShrink: 0 }}
            >
              <option value="draft">Draft</option>
              <option value="finalized">Finalized</option>
              <option value="filed">Filed in Court</option>
            </select>
            <span className={`studio-section-tag ${isBlankDraft ? "gold" : ""}`} title={isBlankDraft ? "Blank draft" : detail?.title}>
              {isBlankDraft ? "Blank draft" : detail?.title ?? "Loading template..."}
            </span>
          </div>
          <div className="studio-draft-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleSaveDraftToCase()}
              disabled={savingDraft || !activeCase || !isTauriRuntime() || !renderedText.trim()}
              title={activeCase ? "" : "Select or create a case matter first"}
            >
              <Save size={14} />
              <span>{savingDraft ? "Saving..." : "Save Draft"}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleFileToCaseVault("docx")}
              disabled={savingDraft || !activeCase || !isTauriRuntime() || !renderedText.trim()}
              title="Save, write a .DOCX into the case Vault and index it for search"
            >
              <FolderCheck size={14} />
              <span>File to Vault</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={startNewDraft}
              title="Start a totally blank draft — type it yourself or dictate it"
            >
              <FilePlus2 size={14} />
              <span>New Blank</span>
            </button>
            <button
              type="button"
              className={`btn ${versionsOpen ? "btn-primary" : "btn-ghost"}`}
              onClick={() => void toggleVersionsPanel()}
              disabled={versionsBusy || !activeCase || !isTauriRuntime()}
              title="View and restore previous saved copies of this draft"
            >
              <History size={14} />
              <span>{versionsBusy ? "Loading..." : "History"}</span>
            </button>
          </div>
          </div>

          {versionsOpen && (
            <div className="draft-versions-panel">
              <div className="draft-versions-head">
                <span>Saved Versions</span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ padding: "3px" }}
                  onClick={() => setVersionsOpen(false)}
                  aria-label="Close version history"
                >
                  <X size={14} />
                </button>
              </div>
              {versions.length === 0 ? (
                <div className="draft-versions-empty">
                  No earlier copies yet. Each save keeps the previous copy here for rollback.
                </div>
              ) : (
                versions.map((v) => (
                  <div key={v.id} className="draft-version-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="draft-version-title">
                        v{v.version} · {v.title}
                      </div>
                      <div className="draft-version-meta">
                        {v.status} · {v.created_at} · {v.content.length} chars
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: "11.5px", padding: "4px 9px" }}
                      onClick={() => void handleRestoreVersion(v.id)}
                      disabled={versionsBusy}
                    >
                      <RotateCcw size={12} />
                      <span>Restore</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {drafts.length > 0 && (
            <div className="filter-pills-row" style={{ margin: 0 }}>
              {drafts.map((dr) => {
                const isActive = dr.id === activeDraftId;
                return (
                  <div key={dr.id} style={{ display: "inline-flex", alignItems: "center", gap: "2px" }}>
                    <button
                      type="button"
                      className={`filter-pill ${isActive ? "active" : ""}`}
                      onClick={() => loadSavedDraft(dr)}
                    >
                      <span>{dr.title}</span>
                      <span className="filter-pill-count">
                        {dr.conflict_of ? "Conflict" : `v${dr.version}`}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ padding: "3px", color: "var(--crimson)" }}
                      onClick={() => handleDeleteSavedDraft(dr.id)}
                      aria-label={`Delete ${dr.title}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <div className="mobile-segmented-tabs" role="tablist" aria-label="Drafting Studio sections">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "templates"}
          className={`mobile-seg-btn ${mobileTab === "templates" ? "active" : ""}`}
          onClick={() => setMobileTab("templates")}
        >
          1. Templates ({templates.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "fields"}
          className={`mobile-seg-btn ${mobileTab === "fields" ? "active" : ""}`}
          onClick={() => setMobileTab("fields")}
        >
          2. Fields ({detail?.fields.length ?? 0})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "preview"}
          className={`mobile-seg-btn ${mobileTab === "preview" ? "active" : ""}`}
          onClick={() => setMobileTab("preview")}
        >
          3. Preview
        </button>
      </div>

      <div
        className="drafting-grid drafting-stage"
        ref={gridRef}
        style={
          {
            "--pane-templates": `${paneWidths?.templates ?? 200}px`,
            "--pane-fields": `${paneWidths?.fields ?? 220}px`,
          } as React.CSSProperties
        }
      >
      <aside className={`drafting-pane ${mobileTab === "templates" ? "mobile-pane-active" : "mobile-pane-hidden"}`}>
        <div className="drafting-pane-head">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "var(--sp-2)" }}>
            <h3 className="drafting-pane-title">
              <span className="drafting-pane-step">1</span>
              Masked Templates
            </h3>
            <span className="badge badge-gold">{templates.length}</span>
          </div>
          <div style={{ display: "flex", gap: "var(--sp-2)" }}>
            <button
              type="button"
              className={`btn ${isBlankDraft ? "btn-primary" : "btn-secondary"}`}
              onClick={startNewDraft}
              title="Start a totally blank draft"
              style={{ flex: 1 }}
            >
              <FilePlus2 size={13} />
              <span>Blank</span>
            </button>
            <button
              type="button"
              className={`btn ${!isBlankDraft && selectedId ? "btn-primary" : "btn-secondary"}`}
              onClick={() => startNewDraftFromTemplate(selectedId ?? DEFAULT_TEMPLATE_ID)}
              title="Start from the selected masked template"
              style={{ flex: 1 }}
            >
              <FileText size={13} />
              <span>From template</span>
            </button>
          </div>
          <input
            className="input-field"
            placeholder={`Filter ${templates.length} legal templates...`}
            value={templateFilter}
            onChange={(e) => setTemplateFilter(e.target.value)}
            aria-label="Filter legal templates"
          />
        </div>
        <div className="drafting-pane-body" style={{ gap: "var(--sp-3)" }}>
          {Object.entries(groupedTemplates).map(([cat, items]) => (
            <div key={cat} style={{ display: "flex", flexDirection: "column", gap: "var(--sp-1)" }}>
              <div
                style={{
                  fontSize: "10.5px",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  color: "var(--ink-subtle)",
                  padding: "0 6px 4px",
                }}
              >
                {CATEGORY_LABELS[cat] ?? cat}
              </div>
              {items.map((tpl) => {
                const active = !isBlankDraft && tpl.id === selectedId;
                const locked = isTrialPlan && !TRIAL_TEMPLATE_IDS.includes(tpl.id);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    className={`drafting-template-item ${active ? "active" : ""} ${locked ? "locked" : ""}`}
                    onClick={() => {
                      if (locked) {
                        onNotify("Sign in and apply for a plan to use this template.");
                        return;
                      }
                      setSelectedId(tpl.id);
                    }}
                    aria-disabled={locked}
                    aria-pressed={active}
                    title={locked ? "Sign in and apply for a plan to keep using" : tpl.title}
                  >
                    <FileText
                      size={14}
                      color={active ? "var(--gold-dark)" : "var(--ink-subtle)"}
                      style={{ flexShrink: 0 }}
                    />
                    <span style={{ flex: 1, minWidth: 0 }}>{tpl.title}</span>
                    {locked && <Lock size={12} color="var(--ink-subtle)" style={{ flexShrink: 0 }} />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </aside>

      <div
        className={`pane-resizer ${activeResizer === "templates" ? "dragging" : ""}`}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize template list pane"
        tabIndex={0}
        onPointerDown={(e) => beginResize(e, "templates")}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") { e.preventDefault(); nudgeResize("templates", -16); }
          if (e.key === "ArrowRight") { e.preventDefault(); nudgeResize("templates", 16); }
        }}
      />

      <section className={`drafting-pane ${mobileTab === "fields" ? "mobile-pane-active" : "mobile-pane-hidden"}`}>
        <div className="drafting-pane-head">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "var(--sp-2)" }}>
            <h3 className="drafting-pane-title">
              <span className="drafting-pane-step">2</span>
              Placeholder Fields
            </h3>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleAutoFill()}
              disabled={!activeCase || isBlankDraft || !detail}
              title={isBlankDraft ? "Blank drafts have no placeholder fields — pick a template to use Auto-Fill" : "Fill fields from the case ledger"}
            >
              <Sparkles size={14} color="var(--gold-dark)" />
              <span>Auto-Fill</span>
            </button>
          </div>
          <div style={{ fontSize: "11.5px", color: "var(--ink-subtle)" }}>
            {isBlankDraft
              ? "Blank draft — write it yourself or ask the Draft Assistant. Pick a template in section 1 for structured fields."
              : "Zero real client PII bundled in templates"}
          </div>
        </div>

        <div className="drafting-pane-body" style={{ gap: "var(--sp-3)" }}>
          {bodyEdited && !isBlankDraft && (
            <div className="field-conflict-note">
              <AlertTriangle size={14} color="var(--amber)" style={{ flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                You have hand-edited the draft body, so field changes no longer rewrite it.
              </div>
              <button type="button" className="btn btn-secondary" onClick={reapplyFields}>
                Re-apply fields
              </button>
            </div>
          )}

          {matchedFields.length > 0 && (
            <div className="badge badge-emerald" style={{ justifyContent: "center", padding: "6px 10px" }}>
              Auto-filled {matchedFields.length} field(s) from {activeCase?.name}
            </div>
          )}

          {isBlankDraft ? (
            <div className="draft-empty">
              <FilePlus2 size={26} color="var(--ink-subtle)" />
              <div>This draft is blank — there are no placeholder fields to fill.</div>
            </div>
          ) : (
            detail?.fields.map((f) => {
              const isMatched = matchedFields.includes(f.key);
              return (
                <div key={f.key} className="drafting-field-row">
                  <div className="drafting-field-label">
                    <label htmlFor={`field-${f.key}`}>{f.label}</label>
                    <span className={isMatched ? "badge badge-emerald" : "badge badge-navy"} style={{ fontSize: "10px" }}>
                      {isMatched ? "From Ledger" : "Manual"}
                    </span>
                  </div>
                  <input
                    id={`field-${f.key}`}
                    className="drafting-field-input"
                    placeholder={`Enter ${f.label}...`}
                    value={values[f.key] ?? ""}
                    onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                  />
                </div>
              );
            })
          )}
        </div>
      </section>

      <div
        className={`pane-resizer ${activeResizer === "fields" ? "dragging" : ""}`}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize placeholder fields pane"
        tabIndex={0}
        onPointerDown={(e) => beginResize(e, "fields")}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") { e.preventDefault(); nudgeResize("fields", -16); }
          if (e.key === "ArrowRight") { e.preventDefault(); nudgeResize("fields", 16); }
        }}
      />

      <section className={`drafting-pane ${mobileTab === "preview" ? "mobile-pane-active" : "mobile-pane-hidden"}`}>
        <div className="drafting-pane-head">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <h3 className="drafting-pane-title">
              <span className="drafting-pane-step">3</span>
              Preview &amp; Export
            </h3>
            <span className="badge badge-navy" style={{ fontSize: "10.5px" }}>
              {renderedText.split("\n").length} lines
            </span>
          </div>
          <div className="drafting-toolbar">
            <button type="button" className="btn btn-primary" onClick={() => handleExport("docx")}>
              <Download size={15} />
              <span>Export .DOCX</span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => handleExport("pdf")}>
              <Download size={15} />
              <span>Export .PDF</span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => handleExport("txt")}>
              <Download size={15} />
              <span>Export .TXT</span>
            </button>
            <button type="button" className="btn btn-ghost" onClick={handleCopyText}>
              {copied ? <Check size={15} color="var(--emerald)" /> : <Copy size={15} />}
              <span>{copied ? "Copied" : "Copy e-Filing"}</span>
            </button>
          </div>

          <div className="drafting-toolbar">
            <div className="studio-view-toggle" role="group" aria-label="Draft view">
              <button
                type="button"
                className={studioView === "preview" ? "active" : ""}
                aria-pressed={studioView === "preview"}
                onClick={() => setStudioView("preview")}
              >
                Preview
              </button>
              <button
                type="button"
                className={studioView === "edit" ? "active" : ""}
                aria-pressed={studioView === "edit"}
                onClick={() => setStudioView("edit")}
              >
                Free edit
              </button>
            </div>
            <button
              type="button"
              className={`btn ${grammarPanelOpen ? "btn-primary" : "btn-secondary"}`}
              onClick={() => void handleRunGrammarCheck()}
              disabled={grammarBusy || !renderedText.trim()}
            >
              <SpellCheck2 size={14} />
              <span>{grammarBusy ? "Checking..." : "Spell & Grammar"}</span>
            </button>
            {studioView === "preview" && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowLineNumbers((v) => !v)}
                title="Line numbers appear in preview only and are excluded from print and exported files"
              >
                <Hash size={13} />
                <span>{showLineNumbers ? "Hide Lines" : "Show Lines"}</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setDriveModalOpen(true)}
              disabled={!isTauriRuntime()}
            >
              <CloudUpload size={14} />
              <span>Drive Backup</span>
            </button>
          </div>
        </div>

        <div className="drafting-pane-body paper-well" style={{ gap: "var(--sp-3)", padding: "var(--sp-4)" }}>
          {grammarPanelOpen && (
            <div className="grammar-panel no-print">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <SpellCheck2 size={16} color="var(--navy)" />
                  <strong style={{ fontSize: "13px", color: "var(--navy)" }}>
                    Spelling, Grammar &amp; Legal Polish
                  </strong>
                  {grammarResult && (
                    <span className={`badge ${grammarResult.issues.length === 0 ? "badge-emerald" : "badge-amber"}`}>
                      {grammarResult.issues.length} issue(s)
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  {grammarResult?.corrected_draft && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ fontSize: "11.5px", padding: "4px 10px" }}
                      onClick={handleApplyAllGrammarFixes}
                    >
                      <CheckCheck size={13} />
                      <span>Apply All AI Corrections</span>
                    </button>
                  )}
                  {previousBody !== null && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: "11.5px", padding: "4px 9px" }}
                      onClick={handleUndoAssistant}
                    >
                      <Undo2 size={12} />
                      <span>Undo</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: "3px" }}
                    onClick={() => setGrammarPanelOpen(false)}
                    aria-label="Close grammar checker"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              {grammarBusy ? (
                <div style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>
                  Running spelling, punctuation, and Indian legal drafting checks...
                </div>
              ) : grammarResult ? (
                <>
                  <div style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                    {grammarResult.summary} · <span>{grammarResult.engine_label}</span>
                  </div>
                   {grammarResult.issues.length > 0 && (
                     <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "200px", overflowY: "auto" }}>
                       {grammarResult.issues.map((issue, i) => {
                         const isMark = issue.category === "Unknown Term";
                         const isInfo = issue.severity === "info" || isMark;
                         return (
                         <div key={`${issue.line_number}-${i}`} className="grammar-issue-row">
                           <div style={{ flex: 1, minWidth: 0 }}>
                             <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                               <span className="badge badge-navy">L{issue.line_number}</span>
                               <span className={`badge ${isMark ? "badge-navy" : "badge-gold"}`}>{issue.category}</span>
                               {isMark ? (
                                 <span style={{ fontSize: "12px", color: "var(--ink)", fontWeight: 600 }}>
                                   {issue.original_text.slice(0, 60)}
                                 </span>
                               ) : (
                                 <>
                                   <span style={{ fontSize: "12px", color: isInfo ? "var(--ink-muted)" : "var(--crimson)", textDecoration: isInfo ? "none" : "line-through" }}>
                                     {issue.original_text.slice(0, 60)}
                                   </span>
                                   <span style={{ fontSize: "12px", color: "var(--emerald)", fontWeight: 600 }}>
                                     → {issue.suggestion.slice(0, 60)}
                                   </span>
                                 </>
                               )}
                             </div>
                             <div style={{ fontSize: "11.5px", color: "var(--ink-muted)", marginTop: "2px" }}>
                               {issue.explanation}
                             </div>
                           </div>
                           <button
                             type="button"
                             className="btn btn-secondary"
                             style={{ fontSize: "11px", padding: "4px 8px", flexShrink: 0 }}
                             onClick={() => handleApplySingleGrammarFix(issue)}
                           >
                             {isMark || issue.category === "Placeholder" || issue.category === "Punctuation" || issue.category === "Formatting" ? "Go to Line" : "Fix Line"}
                           </button>
                         </div>
                         );
                       })}
                     </div>
                   )}
                </>
              ) : null}
            </div>
          )}

          {studioView === "preview" ? (
            renderedText.trim() ? (
              <div className="draft-paper">
                {showLineNumbers && (
                  <div className="preview-line-banner no-print">
                    Line numbers are preview-only aids for targeting Draft Assistant edits — they are excluded from print, .DOCX, .PDF and .TXT output. Tap any line to edit it.
                  </div>
                )}
                {draftLines.map((row) => {
                  if (row.isBlank) {
                    return <div key={row.lineNo} className="draft-paper-gap" aria-hidden="true" />;
                  }
                  const classes = [
                    "draft-paper-text",
                    row.center ? "is-center" : "",
                    row.isTitle ? "is-title" : "",
                    row.isHeading ? "is-heading" : "",
                    row.isBold ? "is-bold" : "",
                    row.isJustify ? "is-justify" : "",
                    row.isPrayer ? "is-prayer" : "",
                  ].filter(Boolean).join(" ");
                  return (
                    <div
                      key={row.lineNo}
                      className={`draft-paper-line clickable ${selectedLineNumber === row.lineNo ? "selected" : ""}`}
                      onClick={() => handleSelectLineForEdit(row.lineNo)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSelectLineForEdit(row.lineNo);
                        }
                      }}
                      title={row.section ? `${row.section} · Line ${row.lineNo}` : `Line ${row.lineNo}`}
                    >
                      {showLineNumbers && (
                        <span className="draft-paper-num no-print" aria-hidden="true">
                          {row.lineNo}
                        </span>
                      )}
                      <div className={classes}>{renderTokensInLine(row.text)}</div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="draft-paper">
                <div className="draft-empty">
                  <FilePlus2 size={30} color="var(--ink-subtle)" />
                  <div>
                    {isBlankDraft
                      ? "This blank draft has no content yet. Switch to Free edit to type it, or ask the Draft Assistant to write it for you."
                      : "Fill the placeholder fields in section 2, or switch to Free edit to write the draft yourself."}
                  </div>
                  <button type="button" className="btn btn-secondary" onClick={() => setStudioView("edit")}>
                    Start writing
                  </button>
                </div>
              </div>
            )
          ) : (
            <textarea
              aria-label="Editable draft document"
              className="draft-editor"
              spellCheck={false}
              placeholder={isBlankDraft ? "Type your draft here, or dictate it with the Draft Assistant..." : ""}
              value={renderedText}
              onChange={(e) => updateBody(e.target.value)}
            />
          )}
        </div>
      </section>
      </div>

      <button
        type="button"
        className="floating-assistant-fab"
        onClick={() => setAssistantOpen((v) => !v)}
        aria-label="Toggle Draft Assistant"
        aria-expanded={assistantOpen}
        title="Open Draft Assistant"
      >
        {assistantOpen ? <X size={18} /> : <MessageCircle size={18} />}
        <span>Draft Assistant</span>
      </button>

      {assistantOpen && (
        <div className="floating-assistant-panel" role="dialog" aria-label="Draft Assistant">
          <div
            className="card-header"
            style={{
              background: "var(--bg-vellum)",
              color: "var(--ink)",
              borderBottom: "2px solid var(--gold)",
              padding: "12px 14px",
            }}
          >
            <div>
              <div style={{ fontFamily: "var(--font-serif)", fontSize: "15px", fontWeight: 700 }}>
                Draft Assistant
              </div>
              <div style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                Instruct edits, add paragraphs, or dictate revisions
              </div>
            </div>
            <div style={{ display: "flex", gap: "6px" }}>
              {assistantTurns.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ color: "var(--ink)", padding: "4px 8px", fontSize: "11px" }}
                  onClick={() => setAssistantTurns([])}
                  title="Clear conversation"
                >
                  <RotateCcw size={13} />
                  <span>Clear</span>
                </button>
              )}
              {previousBody !== null && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ color: "var(--gold-dark)", padding: "4px 8px", fontSize: "11px" }}
                  onClick={handleUndoAssistant}
                >
                  <Undo2 size={13} />
                  <span>Undo</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: "var(--ink)", padding: "4px" }}
                onClick={() => setAssistantOpen(false)}
                aria-label="Close Draft Assistant"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div
            ref={assistantThreadRef}
            className="assistant-thread"
            role="log"
            aria-label="Draft Assistant conversation"
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              background: "var(--bg-parchment)",
            }}
          >
            {assistantTurns.length === 0 ? (
              <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5, padding: "6px" }}>
                Ask me to add grounds, refine the prayer clause, insert party facts, or rewrite any paragraph in <strong>{detail?.title ?? "this draft"}</strong>.
              </div>
            ) : (
              assistantTurns.map((t) => (
                <div
                  key={t.id}
                  style={{
                    alignSelf: t.role === "user" ? "flex-end" : "flex-start",
                    maxWidth: "88%",
                    padding: "8px 11px",
                    borderRadius: "8px",
                    fontSize: "12.5px",
                    lineHeight: 1.45,
                    background: t.role === "user" ? "var(--accent)" : "var(--bg-vellum)",
                    color: t.role === "user" ? "var(--accent-ink)" : "var(--ink)",
                    border: t.role === "assistant" ? "1px solid var(--border)" : "none",
                  }}
                >
                  <div>{t.text}</div>
                  {t.engine && (
                    <div style={{ fontSize: "10px", color: "var(--ink-subtle)", marginTop: "4px" }}>
                      {t.engine}
                    </div>
                  )}
                </div>
              ))
            )}
            {assistantBusy && <div className="chat-progress" role="status">Preparing draft changes…</div>}
          </div>

          <form
            className="assistant-composer"
            onSubmit={handleAssistantSend}
            style={{
              padding: "10px 12px",
              borderTop: "1px solid var(--border)",
              background: "var(--bg-vellum)",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            <textarea
              className="textarea-field"
              rows={2}
              placeholder="e.g., Replace line 7 with: The Applicant has deep roots in Kolkata... or speak in English / regional language"
              aria-label="Draft Assistant message"
              value={assistantInput}
              onChange={(e) => setAssistantInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            {interimSpeech && (
              <div style={{ fontSize: "11.5px", color: "var(--navy)", background: "var(--bg-parchment)", padding: "4px 8px", borderRadius: "4px" }}>
                Listening: &ldquo;{interimSpeech}&rdquo;
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <select
                  aria-label="Dictation language"
                  className="select-field"
                  style={{ width: "auto", padding: "4px 8px", fontSize: "11.5px", minHeight: "30px" }}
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
                  style={{ fontSize: "11.5px", padding: "5px 10px" }}
                  onClick={toggleVoiceCapture}
                  disabled={translatingVoice}
                >
                  {listening ? <MicOff size={13} /> : <Mic size={13} />}
                  <span>{translatingVoice ? "Translating..." : listening ? "Stop Mic" : "Voice Input"}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ fontSize: "11.5px", padding: "5px 10px", border: "1px solid var(--border)" }}
                  onClick={() => {
                    setAssistantInput("");
                    setSelectedLineNumber(null);
                    setInterimSpeech("");
                  }}
                  disabled={!assistantInput && selectedLineNumber === null}
                  title="Clear the message box and line selection"
                >
                  <RotateCcw size={13} />
                  <span>Clear</span>
                </button>
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ fontSize: "12px", padding: "6px 12px" }}
                disabled={assistantBusy || !assistantInput.trim()}
              >
                <Send size={13} />
                <span>{assistantBusy ? "Applying..." : "Apply Edit"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {driveModalOpen && (
        <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="Google Drive Backup Warning">
          <div className="modal-panel">
            <div className="card-header">
              <h3 className="card-title">Save Draft to Your Google Drive</h3>
            </div>
            <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div className="warning-callout">
                <AlertTriangle size={18} color="#d97706" style={{ flexShrink: 0 }} />
                <div style={{ fontSize: "13px" }}>
                  <strong>PII Upload Notice:</strong> Generated drafts may contain client names, FIR details, or addresses. Data goes directly from your device to your own Google Drive — LawYours developers never have access.
                </div>
              </div>
              <div style={{ padding: "10px 12px", borderRadius: "8px", background: "var(--bg-parchment)", border: "1px solid var(--border)", fontSize: "13px" }}>
                {googleAuth?.connected ? (
                  <span>
                    Signed in as <strong>{googleAuth.email || googleAuth.name || "Google Account"}</strong>
                  </span>
                ) : (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                    <span>No Google account connected yet.</span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: "12px" }}
                      onClick={() => {
                        setDriveModalOpen(false);
                        onNavigatePrivacy();
                      }}
                    >
                      Sign in with Google
                    </button>
                  </div>
                )}
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={visibleDriveFolder}
                  onChange={(e) => setVisibleDriveFolder(e.target.checked)}
                />
                <span>Save to visible &ldquo;LawYours Drafts&rdquo; Drive folder (uncheck for hidden appDataFolder)</span>
              </label>
              <div style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                Target file: {lastExportPath ?? "Click 'File .DOCX to Vault' or 'Export .DOCX / .PDF' first"}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setDriveModalOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={driveBusy || !googleAuth?.connected || !lastExportPath}
                  onClick={handleDriveUpload}
                >
                  {driveBusy ? "Uploading..." : "Confirm & Upload"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
