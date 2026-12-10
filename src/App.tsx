import { AppearanceControl } from "./appearance";
import { Menu, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArgumentPrepView } from "./components/ArgumentPrepView";
import { CaseLibraryView } from "./components/CaseLibraryView";
import { ChunksModal } from "./components/ChunksModal";
import { ConsentGateModal } from "./components/ConsentGateModal";
import { DraftingStudioView } from "./components/DraftingStudioView";
import { EnginePrivacyView } from "./components/EnginePrivacyView";
import { HearingsCalendarView } from "./components/HearingsCalendarView";
import { LoginGateModal } from "./components/LoginGateModal";
import { NewCaseModal } from "./components/NewCaseModal";
import { PrivacyDataView } from "./components/PrivacyDataView";
import { Sidebar } from "./components/Sidebar";
import {
  AiEngineConfig,
  AppConsentStatus,
  BriefGenerationResult,
  CaseBriefRecord,
  CaseDraftRecord,
  CaseEventRecord,
  CaseRecord,
  ChunkRecord,
  ConsentPurposeRecord,
  DocumentRecord,
  GoogleAuthStatus,
  LedgerEntry,
  Phase,
  SyncSettingsStatus,
  acceptAppConsent,
  completeMobileGoogleAuth,
  createCase,
  deleteCase,
  deleteCaseDraft,
  deleteDocument,
  dismissDocumentWarning,
  generateCaseBrief,
  getAiConfig,
  getAppConsent,
  getGuestTrialToken,
  getCaseBrief,
  getCaseLedger,
  getDocumentChunks,
  getGoogleAuthStatus,
  getSyncSettings,
  getSubscriptionStatus,
  isTauriRuntime,
  beginMobileGoogleAuth,
  clearGuestTrial,
  openAuthUrlInBrowser,
  reportTrialBriefBuilt,
  signInGoogleDesktop,
  startGuestTrial,
  listCaseDrafts,
  listCaseEvents,
  listCases,
  listConsentPurposes,
  listDeletedCases,
  listDocuments,
  moveDocumentFolder,
  moveDocumentToCase,
  pickAndIngestFiles,
  purgeCasePermanently,
  purgeDeletedCases,
  renameCase,
  restoreCase,
  syncGoogleCalendar,
  syncNow,
} from "./lib/tauri";

const PHASE_TITLES: Record<Phase, string> = {
  library: "Case Files",
  ledger: "Extraction Ledger",
  brief: "Case Brief",
  calendar: "Hearings & Calendar",
  draft: "Drafting Studio",
  research: "Argument Prep",
  engine: "Plan & AI Access",
  privacy: "Privacy & Sync",
};

/**
 * Root application shell managing DPDP consent gate, AI engine selection, case state, and workspace phases.
 */
export function App() {
  const [phase, setPhase] = useState<Phase>("library");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [appConsent, setAppConsent] = useState<AppConsentStatus>({ accepted: true, accepted_at: null });
  const [consentChecked, setConsentChecked] = useState(false);
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [aiConfig, setAiConfig] = useState<AiEngineConfig | null>(null);
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<number | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [drafts, setDrafts] = useState<CaseDraftRecord[]>([]);
  const [draftToOpen, setDraftToOpen] = useState<CaseDraftRecord | null>(null);
  const [events, setEvents] = useState<CaseEventRecord[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [brief, setBrief] = useState<CaseBriefRecord | null>(null);
  const [briefResult, setBriefResult] = useState<BriefGenerationResult | null>(null);

  const [googleAuth, setGoogleAuth] = useState<GoogleAuthStatus | null>(null);
  const [consents, setConsents] = useState<ConsentPurposeRecord[]>([]);
  const [syncSettings, setSyncSettings] = useState<SyncSettingsStatus | null>(null);
  const [busySync, setBusySync] = useState(false);
  const [planTier, setPlanTier] = useState<string | null>(null);

  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [chunksDoc, setChunksDoc] = useState<DocumentRecord | null>(null);
  const [chunksList, setChunksList] = useState<ChunkRecord[]>([]);
  const [chunksLoading, setChunksLoading] = useState(false);

  const [busyIngest, setBusyIngest] = useState(false);
  const [busyBrief, setBusyBrief] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [deletedCases, setDeletedCases] = useState<CaseRecord[]>([]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshTier = useCallback(async () => {
    try {
      const ai = await getAiConfig();
      setAiConfig(ai);
    } catch (err) {
      notify(`Engine check failed: ${String(err)}`);
    }
  }, [notify]);

  const refreshConsent = useCallback(async () => {
    try {
      const status = await getAppConsent();
      setAppConsent(status);
    } catch {
      setAppConsent({ accepted: false, accepted_at: null });
    } finally {
      setConsentChecked(true);
    }
  }, []);

  const refreshCases = useCallback(async () => {
    const items = await listCases();
    setCases(items);
    setActiveCaseId((prev) => {
      if (prev && items.some((c) => c.id === prev)) {
        return prev;
      }
      return items[0]?.id ?? null;
    });
    if (isTauriRuntime()) {
      const deleted = await listDeletedCases().catch(() => []);
      setDeletedCases(deleted);
    }
  }, []);

  const refreshSyncState = useCallback(async () => {
    try {
      const [auth, purposeList, settings] = await Promise.all([
        getGoogleAuthStatus(),
        listConsentPurposes(),
        getSyncSettings(),
      ]);
      setGoogleAuth(auth);
      setConsents(purposeList);
      setSyncSettings(settings);
      if (auth?.connected) {
        const overview = await getSubscriptionStatus().catch(() => null);
        const sub = overview?.subscription;
        setPlanTier(sub?.registered && sub.status === "active" ? sub.plan_name ?? null : null);
      } else {
        setPlanTier(null);
      }
    } catch {
      return;
    }
  }, []);

  const refreshEvents = useCallback(async () => {
    const evs = await listCaseEvents(null).catch(() => []);
    setEvents(evs);
  }, []);

  const refreshCaseData = useCallback(async (caseId: number | null) => {
    if (!caseId) {
      setDocuments([]);
      setDrafts([]);
      setLedgerEntries([]);
      setBrief(null);
      setBriefResult(null);
      return;
    }
    const [docs, caseDrafts, ledger, savedBrief] = await Promise.all([
      listDocuments(caseId),
      listCaseDrafts(caseId),
      getCaseLedger(caseId),
      getCaseBrief(caseId),
    ]);
    setDocuments(docs);
    setDrafts(caseDrafts);
    setLedgerEntries(ledger);
    setBrief(savedBrief);
    setBriefResult(null);
  }, []);

  useEffect(() => {
    refreshConsent();
    refreshTier();
    refreshCases();
    refreshSyncState();
    refreshEvents();
    const onOAuthCallback = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (!detail) {
        return;
      }
      completeMobileGoogleAuth(detail)
        .then(async (status) => {
          await clearGuestTrial().catch(() => undefined);
          setGuestToken(null);
          setGoogleAuth(status);
          setLoginError(null);
          await refreshSyncState();
          notify(`Connected Google account: ${status.email || "Signed in"}`);
        })
        .catch((err) => notify(`Google sign-in failed: ${String(err)}`));
    };
    window.addEventListener("lawyours-oauth-callback", onOAuthCallback);
    return () => {
      window.removeEventListener("lawyours-oauth-callback", onOAuthCallback);
    };
  }, [refreshConsent, refreshTier, refreshCases, refreshSyncState, refreshEvents, notify]);

  useEffect(() => {
    refreshCaseData(activeCaseId);
  }, [activeCaseId, refreshCaseData]);

  useEffect(() => {
    if (!isTauriRuntime()) {
      setAuthChecked(true);
      return;
    }
    getGuestTrialToken()
      .then(async (token) => {
        setGuestToken(token);
        if (!token) {
          const auth = await getGoogleAuthStatus().catch(() => null);
          if (auth?.connected) {
            setGoogleAuth(auth);
          }
        }
      })
      .catch(() => setGuestToken(null))
      .finally(() => setAuthChecked(true));
  }, []);

  const activeCase = useMemo(
    () => cases.find((c) => c.id === activeCaseId) ?? null,
    [cases, activeCaseId],
  );

  async function handleLoginWithGoogle() {
    setLoginBusy(true);
    setLoginError(null);
    try {
      const current = await getGoogleAuthStatus().catch(() => null);
      if (current?.is_android) {
        const start = await beginMobileGoogleAuth();
        openAuthUrlInBrowser(start.auth_url);
        notify("Complete Google Sign-In in the browser; you will be returned to LawYours.");
        return;
      }
      const status = await signInGoogleDesktop();
      if (status?.connected) {
        await clearGuestTrial();
        setGuestToken(null);
        await refreshSyncState();
      } else {
        setLoginError("Google sign-in did not complete. Please retry.");
      }
    } catch (err) {
      setLoginError(String(err));
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLoginAsGuest() {
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await startGuestTrial();
      setGuestToken(res.guest_token);
      await refreshSyncState();
      notify("7-day guest trial started. Apply for a plan any time in Plan & AI Access.");
    } catch (err) {
      setLoginError(String(err));
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleAcceptAppConsent() {
    const status = await acceptAppConsent();
    setAppConsent(status);
    notify("Privacy consent recorded.");
  }

  async function handleCreateCase(name: string, notes: string) {
    const created = await createCase(name, notes);
    await refreshCases();
    setActiveCaseId(created.id);
    notify(`Created matter: ${created.name}`);
  }

  async function handleRenameCase(caseId: number, name: string) {
    await renameCase(caseId, name);
    await refreshCases();
    notify("Matter renamed.");
  }

  async function handleDeleteCase(caseId: number) {
    await deleteCase(caseId);
    await refreshCases();
    notify("Moved to Recycle Bin (kept 30 days).");
  }

  async function handleRestoreCase(caseId: number) {
    await restoreCase(caseId);
    await refreshCases();
    notify("Matter restored from Recycle Bin.");
  }

  async function handlePurgeCasePermanently(caseId: number) {
    try {
      await purgeCasePermanently(caseId);
      await refreshCases();
      if (activeCaseId === caseId) {
        setActiveCaseId(null);
      }
      notify("Matter permanently deleted from device.");
    } catch (err) {
      notify(`Permanent delete failed: ${String(err)}`);
    }
  }

  async function handlePurgeBin() {
    const n = await purgeDeletedCases();
    await refreshCases();
    notify(n > 0 ? `Permanently removed ${n} expired matter(s).` : "No expired matters to purge.");
  }

  async function handleIngestFiles() {
    if (!activeCaseId) {
      return;
    }
    setBusyIngest(true);
    try {
      const res = await pickAndIngestFiles(activeCaseId);
      if (res.doc_ids.length > 0) {
        await Promise.all([refreshCases(), refreshCaseData(activeCaseId)]);
        if (res.warnings.length > 0) {
          notify(`Indexed ${res.doc_ids.length} file(s) with ${res.warnings.length} alert(s) to review.`);
        } else {
          notify(`Indexed and filed ${res.doc_ids.length} document(s) into case vault.`);
        }
      }
    } catch (err) {
      notify(`Ingestion failed: ${String(err)}`);
    } finally {
      setBusyIngest(false);
    }
  }

  async function handleMoveDocFolder(docId: number, folderCategory: string) {
    try {
      await moveDocumentFolder(docId, folderCategory);
      await refreshCaseData(activeCaseId);
      notify("Moved document to selected case folder.");
    } catch (err) {
      notify(`Folder update failed: ${String(err)}`);
    }
  }

  async function handleMoveDocToCase(docId: number, targetCaseId: number) {
    try {
      await moveDocumentToCase(docId, targetCaseId);
      await Promise.all([refreshCases(), refreshCaseData(activeCaseId)]);
      notify("Moved document to selected case matter.");
    } catch (err) {
      notify(`Move failed: ${String(err)}`);
    }
  }

  async function handleDismissDocWarning(docId: number) {
    try {
      await dismissDocumentWarning(docId);
      await refreshCaseData(activeCaseId);
      notify("Kept document in current matter.");
    } catch (err) {
      notify(`Update failed: ${String(err)}`);
    }
  }

  async function handleViewChunks(doc: DocumentRecord) {
    setChunksDoc(doc);
    setChunksLoading(true);
    try {
      const rows = await getDocumentChunks(doc.id);
      setChunksList(rows);
    } catch (err) {
      notify(`Failed to load excerpts: ${String(err)}`);
      setChunksList([]);
    } finally {
      setChunksLoading(false);
    }
  }

  async function handleDeleteDoc(docId: number) {
    try {
      await deleteDocument(docId);
      await Promise.all([refreshCases(), refreshCaseData(activeCaseId)]);
      notify("Removed document from local ledger.");
    } catch (err) {
      notify(`Delete failed: ${String(err)}`);
    }
  }

  async function handleGenerateBrief() {
    if (!activeCaseId) {
      return;
    }
    setBusyBrief(true);
    try {
      const res = await generateCaseBrief(activeCaseId);
      setBriefResult(res);
      setBrief({ case_id: res.case_id, brief: res.brief, updated_at: res.updated_at });
      notify(`Generated brief from ${res.chunk_count} indexed section(s).`);
      void reportTrialBriefBuilt();
    } catch (err) {
      notify(`Brief generation failed: ${String(err)}`);
    } finally {
      setBusyBrief(false);
    }
  }

  async function handleOpenDraft(draft: CaseDraftRecord) {
    setDraftToOpen(draft);
    setPhase("draft");
  }

  async function handleDeleteDraft(draftId: number) {
    try {
      await deleteCaseDraft(draftId);
      await Promise.all([refreshCases(), refreshCaseData(activeCaseId)]);
      notify("Draft removed from case.");
    } catch (err) {
      notify(`Delete draft failed: ${String(err)}`);
    }
  }

  async function handleTopbarSync() {
    if (!googleAuth?.connected) {
      setPhase("privacy");
      notify("Sign in with Google and set a Sync Passphrase in Privacy & Sync.");
      return;
    }
    setBusySync(true);
    try {
      const report = await syncNow();
      if (consents.some((c) => c.purpose === "google_calendar" && c.consented)) {
        await syncGoogleCalendar(null, syncSettings?.calendar_pii_minimized ?? true).catch(() => null);
      }
      await Promise.all([refreshCases(), refreshCaseData(activeCaseId), refreshEvents(), refreshSyncState()]);
      const syncKb = Math.max(0.1, report.total_sync_bytes / 1024).toFixed(1);
      notify(
        `Synced (${syncKb} KB): ${report.pushed_cases} pushed, ${report.pulled_cases} pulled, ${report.published_drive_files} Drive file(s) updated${report.conflict_copies > 0 ? `, ${report.conflict_copies} conflict copy` : ""}.`,
      );
    } catch (err) {
      notify(`Sync error: ${String(err)}`);
    } finally {
      setBusySync(false);
    }
  }

  const showConsentGate = consentChecked && !appConsent.accepted;
  const needsSignIn =
    authChecked &&
    isTauriRuntime() &&
    !googleAuth?.connected &&
    !guestToken;

  return (
    <div className="app-shell" data-workspace={phase}>
      <Sidebar
        phase={phase}
        onSelectPhase={setPhase}
        cases={cases}
        activeCaseId={activeCaseId}
        onSelectCase={setActiveCaseId}
        onOpenNewCase={() => setNewCaseOpen(true)}
        googleAuth={googleAuth}
        guestTrialActive={Boolean(guestToken)}
        onRenameCase={handleRenameCase}
        onDeleteCase={handleDeleteCase}
        deletedCases={deletedCases}
        onRestoreCase={handleRestoreCase}
        onPurgeCasePermanently={handlePurgeCasePermanently}
        onPurgeBin={handlePurgeBin}
        planTier={planTier}
        mobileOpen={drawerOpen}
        onCloseMobile={() => setDrawerOpen(false)}
      />

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="hamburger-btn"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={22} />
            </button>
            <div className="topbar-title-group">
              <h2 className="topbar-heading">{PHASE_TITLES[phase]}</h2>
              {activeCase && (
                <span className="topbar-matter-pill">
                  {activeCase.name} · {documents.length} docs
                </span>
              )}
              {!isTauriRuntime() && (
                <span className="badge badge-amber topbar-desktop-badge">Preview</span>
              )}
            </div>
          </div>
          <div className="topbar-actions" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <AppearanceControl />
            {isTauriRuntime() && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "5px 10px", fontSize: "12px" }}
                disabled={busySync}
                onClick={handleTopbarSync}
                title="Sync cases, drafts, documents, and hearings via encrypted Google Drive"
              >
                <RefreshCw size={13} />
                <span>{busySync ? "Syncing..." : googleAuth?.connected ? "Sync Now" : "Setup Sync"}</span>
              </button>
            )}
            {isTauriRuntime() && (
              <span className="badge badge-gold topbar-status-pill">
                <span className="status-dot-gold" />
                <span className="topbar-status-full">LawYours Cloud · ZDR</span>
                <span className="topbar-status-short">ZDR</span>
              </span>
            )}
          </div>
        </header>
        <nav className="mobile-workspace-nav" aria-label="Quick workspace navigation">
          {([["library", "Cases"], ["calendar", "Hearings"], ["draft", "Draft"], ["research", "Research"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-current={phase === id || (id === "library" && (phase === "ledger" || phase === "brief")) ? "page" : undefined} onClick={() => setPhase(id)}>{label}</button>
          ))}
          <button type="button" onClick={() => setDrawerOpen(true)}>More</button>
        </nav>

        <main
          className={
            phase === "draft" || phase === "research"
              ? "workspace-scroll workspace-fixed"
              : "workspace-scroll"
          }
        >
          {(phase === "library" || phase === "ledger" || phase === "brief") && (
            <CaseLibraryView
              viewMode={phase === "ledger" ? "ledger" : phase === "brief" ? "brief" : "files"}
              activeCase={activeCase}
              cases={cases}
              documents={documents}
              drafts={drafts}
              events={events.filter((e) => e.case_id === activeCaseId)}
              ledgerEntries={ledgerEntries}
              brief={brief}
              briefResult={briefResult}
              busyIngest={busyIngest}
              busyBrief={busyBrief}
              onIngestFiles={handleIngestFiles}
              onViewChunks={handleViewChunks}
              onDeleteDoc={handleDeleteDoc}
              onMoveDocFolder={handleMoveDocFolder}
              onMoveDocToCase={handleMoveDocToCase}
              onDismissDocWarning={handleDismissDocWarning}
              onOpenDraft={handleOpenDraft}
              onDeleteDraft={handleDeleteDraft}
              onGenerateBrief={handleGenerateBrief}
              onOpenNewCase={() => setNewCaseOpen(true)}
              onNavigatePhase={setPhase}
            />
          )}

          {phase === "calendar" && (
            <HearingsCalendarView
              activeCase={activeCase}
              cases={cases}
              events={events}
              googleAuth={googleAuth}
              consents={consents}
              onRefreshEvents={async () => {
                await Promise.all([refreshEvents(), refreshCases()]);
              }}
              onNavigatePrivacy={() => setPhase("privacy")}
              onNotify={notify}
            />
          )}

          {phase === "draft" && (
            <DraftingStudioView
              key={activeCase?.id ?? "no-matter"}
              activeCase={activeCase}
              drafts={drafts}
              initialDraft={draftToOpen?.case_id === activeCase?.id ? draftToOpen : null}
              googleAuth={googleAuth}
              planTier={planTier}
              guestTrialActive={Boolean(guestToken)}
              onRefreshDrafts={async () => {
                await Promise.all([refreshCases(), refreshCaseData(activeCaseId)]);
              }}
              onRefreshDocuments={async () => {
                await Promise.all([refreshCases(), refreshCaseData(activeCaseId)]);
              }}
              onNavigatePrivacy={() => setPhase("privacy")}
              onNotify={notify}
            />
          )}

          {phase === "research" && (
            <ArgumentPrepView key={activeCase?.id ?? "no-matter"} activeCase={activeCase} onNotify={notify} />
          )}

          {phase === "engine" && (
            <EnginePrivacyView
              googleAuth={googleAuth}
              onRefreshSyncState={refreshSyncState}
              onNotify={notify}
            />
          )}

          {phase === "privacy" && (
            <PrivacyDataView
              appConsent={appConsent}
              aiConfig={aiConfig}
              googleAuth={googleAuth}
              consents={consents}
              syncSettings={syncSettings}
              onRefreshSyncState={refreshSyncState}
              onRefreshAllData={async () => {
                await Promise.all([refreshCases(), refreshCaseData(activeCaseId), refreshEvents()]);
              }}
              onNotify={notify}
              onDataErased={() => {
                refreshCases();
                refreshTier();
                refreshConsent();
                refreshSyncState();
                refreshEvents();
                notify("All data erased. Please review and re-confirm consent to continue.");
              }}
            />
          )}
        </main>
      </div>

      <ConsentGateModal open={showConsentGate} onAccept={handleAcceptAppConsent} />

      <LoginGateModal
        open={showConsentGate === false && needsSignIn}
        busy={loginBusy}
        error={loginError}
        onContinueWithGoogle={handleLoginWithGoogle}
        onContinueAsGuest={handleLoginAsGuest}
      />

      <NewCaseModal
        open={newCaseOpen}
        onClose={() => setNewCaseOpen(false)}
        onCreate={handleCreateCase}
      />

      <ChunksModal
        doc={chunksDoc}
        chunks={chunksList}
        loading={chunksLoading}
        onClose={() => setChunksDoc(null)}
      />

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
