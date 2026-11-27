# LawYours — Project Plan

An all-in-one, offline-first legal assistant for advocates. Tauri v2 + Rust backend, React + TypeScript frontend. Targets Android 11+ (sideloaded APK, min 4 GB RAM) and Windows 10/11 (min 4 GB RAM, 1 GB storage).

## 1. Confirmed Product Decisions

- **Primary jobs (all in v1):**
  1. Case-file summarization — map-reduce brief with facts/dates/parties/claims
  2. Precedent search (RAG) over the `back up law/` corpus
  3. Drafting from templates (applications/notices/contracts)
  4. Argument-prep assistant (issue spotting, points to argue)
- **Web search:** online search for argument-prep / fact-checks only (DuckDuckGo primary, Tavily fallback). Sends generic legal queries ONLY — never case facts or PII.
- **Generation is 100% local, always.** No client text or PII is ever sent to an online LLM (GDPR / IT Act compliance is a hard constraint).
- **Optional Google Drive sync:** user-activated backup of GENERATED outputs only (drafts/briefs/summaries), via restricted `appDataFolder` scope. Never ingested case files. Upload warning shown since user drafts may contain PII.
- **Exports:** .docx (editable source of truth), .pdf (rendered copy), .txt (e-filing portal paste). All exports remain user-editable; app keeps the .docx source so PDFs regenerate after edits.

## 2. Architecture

### Platform backends (src-tauri/Cargo.toml)
Single codebase, per-target dependencies:

```toml
[target.'cfg(target_os = "android")'.dependencies]
llama-cpp-2 = { version = "0.1", default-features = false }   # CPU/NEON

[target.'cfg(target_os = "windows")'.dependencies]
llama-cpp-2 = { version = "0.1", features = ["vulkan"] }      # CPU fallback required
```

Shared: tauri 2 (protocol-asset), tokio, reqwest (rustls-tls, stream, json), rusqlite (bundled), sqlite-vec, sha2, serde/serde_json, sysinfo (tier detection).

### Model tiers (corrected for real device minimums)

| Device | Model | Download | Context | Offload |
|---|---|---|---|---|
| Android 4–6 GB | Qwen2.5 0.5B Instruct Q4_K_M | ~398 MB | 2048 | CPU NEON + mmap |
| Android 8 GB+ (optional) | Qwen3 1.7B Q4_K_M | ~1.1 GB | 4096 | CPU |
| Windows 4 GB | Qwen2.5 0.5B Q4_K_M | ~398 MB | 4096 | CPU fallback |
| Windows 8 GB | Qwen3 4B Q4_K_M | ~2.5 GB | 8192 | Vulkan, VRAM-checked |
| Windows 16 GB+ | Qwen3 8B Q4_K_M | ~4.9 GB | 16384 | Vulkan only if free VRAM ≥ ~7 GB, else 4B |

- Every download gated on free-disk-space check (1 GB Windows minimum makes this mandatory).
- Windows: graceful CPU fallback when Vulkan drivers are absent/ancient.
- Embedder: small GGUF (bge-small, ~110 MB) on ALL platforms — approved.

### Model lifecycle
- Android: lazy load on first query; unload after **5 minutes** idle or `Focused(false)` + idle (NOT 60 s — reload stalls are visible). `Arc<Mutex<Option<LlamaModel>>>`.
- Windows: keep loaded while window is open.
- Inference runs on `spawn_blocking`, never the main thread.
- Storage via `app.path().app_local_data_dir()`:
  - Android: `/data/user/0/<pkg>/files/models/` (scoped storage, no popups)
  - Windows: `%LOCALAPPDATA%\<pkg>\models\`

### Cross-compilation realities (production risks)
- llama-cpp-2 has no prebuilt Android artifacts — NDK cross-compile of llama.cpp via cmake; CI build (GitHub Actions + NDK) planned.
- Windows Vulkan feature needs Vulkan SDK in the build environment.

## 3. Ingestion — "Process then Drop" (confirmed)

1. File picker → app reads original **in place** (no copy into app storage).
2. One-time extraction: plain text, parties, sections, dates, key facts, orders, doc type → compact SQLite ledger.
3. Chunking + embeddings → sqlite-vec index (bge-small).
4. App stores source-path reference only; original never copied.
5. Re-request original via picker only for verbatim quotes / re-extraction.

**Accuracy guarantees (small-model safety):**
- Full verbatim chunk text retained in SQLite (~1–3 MB per 500 pages — heavy part is the container, not the words).
- Structured extraction ledger: nothing thrown away, nothing lossy-compressed.
- Per-chunk summaries carry `doc_id + chunk_id` anchors; UI links every claim to its source paragraph.
- Case-level brief merges LEDGERS (union of dates/parties/claims), not summary-of-summaries — ledgers can't hallucinate.
- Verification pass flags summary sentences with no matching source chunk instead of showing them.
- Filename metadata (section/party/year) ingested as trusted metadata; ledger fixes inconsistent names (`1NPDPRO5.DOC`, `2018.docx`).

**Corpus handling:**
- Legacy OLE `.doc` files: user converts to .docx once via provided conversion script (LibreOffice headless batch or equivalent).
- `back up law/draft/` PDFs → indexed as RAG precedent exemplars (separate from templates).

## 4. Template System (confirmed)

Template-first authoring. Sources:
- `back up law/drafting/` module PDFs (Writ Petition, Written Statement, Plaint, Bail Application/Formats, Power of Attorney, memo, contentions, issues & arguments) — structures extracted into editable placeholders.
- `back up law/New folder/` .docx files (Affidavite, Consent Letter, etc.) — **contain real client data; PII-masked before bundling.**
- Pattern library from `BACUP 1/` real files.

**Pipeline:** extract structure → MASK all PII into placeholders (`{{applicant_name}}`, `{{case_no}}`, `{{sections}}`, `{{court}}`, `{{relief_sought}}`…) → bundle masked templates only. Originals never leave the corpus folder.

v1 template list: Bail Application (438), Demand Notice + Complaint (138), 13B Mutual Divorce Application, 144(2) Injunction, Application u/s 125 & 127, Writ Petition, Written Statement, Plaint, Power of Attorney, Memo, Affidavit, Consent Letter.

Placeholders auto-fill from the case's ingested ledger where data exists; remaining fields are manual.

## 5. Folder Structure (to scaffold)

```
LawYours/
├── plan.md
├── src/                      # React + TS frontend
│   ├── components/           # chat, brief viewer, template picker, doc editor
│   ├── pages/
│   └── lib/                  # tauri invoke wrappers
├── src-tauri/
│   ├── Cargo.toml            # per-target deps
│   ├── tauri.conf.json       # mobile + desktop config
│   └── src/
│       ├── main.rs           # run events, window focus handling
│       ├── model_manager.rs  # tier detect, resumable download, SHA-256 verify, load/unload
│       ├── crag_pipeline.rs  # async Corrective RAG loop (llama-cpp-2 + sqlite-vec)
│       ├── ingest.rs         # docx/pdf parsing, chunking, ledger extraction
│       ├── ledger.rs         # SQLite schema + structured extraction store
│       ├── templates.rs      # masked template registry + placeholder fill
│       ├── export.rs         # docx/pdf/txt writers
│       ├── search.rs         # DuckDuckGo/Tavily (PII-free queries only)
│       └── drive_sync.rs     # optional appDataFolder backup
└── scripts/
    └── convert_doc.py        # legacy .doc → .docx one-time conversion
```

## 6. Build Order

1. Scaffold Tauri v2 workspace (desktop first), `ledger.rs` schema
2. `model_manager.rs`: tier detection, resumable Wi-Fi download, SHA-256 verify, lazy load/unload
3. `ingest.rs` + chunking + bge-small embedding into sqlite-vec
4. `crag_pipeline.rs`: retrieval → draft answer → correctness check loop
5. Map-reduce summarizer + ledger-merge case brief + verification pass
6. Template extraction/masking script → masked template library
7. Drafting UI + export (.docx/.pdf/.txt)
8. Argument-prep + PII-free web search
9. Android config + NDK cross-compile CI
10. Optional Drive sync (last)

## 7. Privacy Invariants (non-negotiable)

- PII / case text never leaves device for generation or embeddings.
- Web search: generic legal queries only.
- Drive upload: generated docs only, user-activated, warning before each upload.
- Bundled templates: masked, zero real client data.
- All local data in app-private storage, encrypted at rest where supported.

## 8. Build Status (as of latest session)

### Completed — backend modules (src-tauri/src/)
- `tier.rs` — `ModelTier` enum + `TierConfig`; `detect_tier(ram, is_android)` picks Tiny/Medium/Large with per-tier model URL, SHA-256, context size, GPU layers, embedder (bge-small GGUF on all platforms).
- `model_manager.rs` — `ModelState` (model + embedder paths, loaded flag); resumable download, SHA-256 verification, load/unload lifecycle.
- `ledger.rs` — SQLite schema (cases, documents, chunks, structured ledger entries, FTS5, embeddings, case_briefs) with WAL + FK and full CRUD helpers.
- `ingest.rs` — `file_hash`, `extract_text` (docx/pdf/txt/md), `extract_docx`, `extract_pdf`, `chunk_text`, `parse_filename_metadata`, date & section extraction.
- `crag_pipeline.rs` — `RetrievedChunk`, `CragResult`, `BriefGenerationResult`; FTS5 BM25 retrieval + vector retrieval + reciprocal rank fusion + `build_ledger_merged_brief` with `verify_answer` pass.
- `templates.rs` — `Template`/`TemplateField` registry (13 masked templates) with placeholder fill.
- `export.rs` — txt, docx (`docx_rs`), and multi-page PDF 1.4 writers (`ExportResult`).
- `search.rs` — PII-free web search (DuckDuckGo primary, Tavily fallback).
- `drive_sync.rs` — optional Drive upload via `appDataFolder` scope.
- `lib.rs` — full Tauri v2 command wiring (`get_tier`, `download_model`, `load_model`, `unload_model`, `list_cases`, `create_case`, `list_documents`, `ingest_files`, `get_document_chunks`, `delete_document`, `get_case_ledger`, `get_case_brief`, `generate_case_brief`, `list_templates`, `get_template`, `auto_fill_template`, `fill_template_cmd`, `export_document`, `query_crag`, `web_search_cmd`, `upload_generated_to_drive`), `tauri_plugin_dialog`, `tauri_plugin_fs`, and Android focus-unload lifecycle.
- `capabilities/default.json` — Tauri v2 default + dialog + fs permissions.
- `templates/masked.yaml` — 13 masked Indian legal templates.

### Completed — frontend application (src/) & brand assets
- `Stitch Design System`: *Judicial Chambers Technical* + 3 designed screens in Stitch project `4743897431183404626`.
- Brand images generated and converted to transparent PNG/ICO: `src-tauri/icons/icon.png` (+ `32x32.png`, `128x128.png`, `icon.ico`), `src/assets/lawyours-logo.png`, and `src/assets/privacy-shield.png`.
- `tsconfig.json`, `src/types/assets.d.ts`, `index.html`, `src/styles/theme.css` (Judicial Chambers Technical palette & Newsreader/Inter typography).
- `src/lib/tauri.ts` — typed Tauri v2 IPC wrappers + browser preview fallback.
- `src/components/`: `Sidebar.tsx`, `CaseLibraryView.tsx`, `DraftingStudioView.tsx`, `ArgumentPrepView.tsx`, `EnginePrivacyView.tsx`, `NewCaseModal.tsx`, `ChunksModal.tsx`.
- `scripts/convert_doc.py` — legacy `.doc` → `.docx` batch conversion script via LibreOffice headless.

### Not yet built
- Native `llama-cpp-2` inference + `bge-small` embedding generation + `sqlite-vec` extension registration (pending Windows SDK / CMake / Vulkan SDK install to compile `llama-cpp-2`).
- Template PII-masking automation script for `back up law/` corpus.
- Android config + NDK cross-compile CI.

### Current build blocker
`cargo check` fails to link on Windows because:
1. **Windows 10/11 SDK import libraries (`kernel32.lib`, etc.) are missing** (`C:\Program Files (x86)\Windows Kits\10` has no `Lib\` folder).
2. **`link.exe` is not on default PATH** unless run from a VS Developer PowerShell (MSVC 14.44 is installed at `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC\14.44.35207\bin\Hostx64\x64\link.exe`).
3. **`cmake`** (and `VulkanSDK` for the `vulkan` feature of `llama-cpp-2`) are not yet installed.

**Windows install commands (run in Administrator PowerShell):**
```powershell
winget install --id Microsoft.WindowsSDK.10.0.26100 --accept-package-agreements --accept-source-agreements; winget install --id Kitware.CMake --accept-package-agreements --accept-source-agreements; winget install --id KhronosGroup.VulkanSDK --accept-package-agreements --accept-source-agreements
```
