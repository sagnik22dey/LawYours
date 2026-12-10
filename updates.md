# LawYours Updates & Verification Log (2026-12-10)

Base commit tested: `91121a89c1fa1e244785601dcb1faf2a9d253912` (`Redesign legal workspaces, mobile navigation and web screens with Liquid Glass`)

---

## Session Queries & Outcomes

### Query 1
> "test the latest commit's changes and rebuild the desktop and mobile apk and put the latest changes in releases folder"

#### Findings & Code Fixes
- **`src/components/DraftingStudioView.tsx`**
  - `npm run build` (`tsc && vite build`) initially failed with 9 TypeScript unused-import errors (`TS6133` for `Bold`, `Eye`, `Highlighter`, `Italic`, `Maximize2`, `Minimize2`, `Plus`, `Underline`; `TS6192` for `../lib/richtext`) left over from commit `48d87cafe`.
  - Removed the 9 unused imports so `tsc && vite build` passes cleanly.
- **`src/styles/theme.css`**
  - Headless Playwright visual inspection of the Liquid Glass redesign revealed two UI issues:
    1. `.toast-banner` used `background: var(--navy); color: #ffffff;` (pale blue `#b6caff` with white text in dark mode) and stretched vertically across mobile screens because `@media (max-width:700px)` set `bottom: 74px;` without resetting `top: auto;`.
    2. `.card-header` retained a bright white top gradient in dark mode.
  - Updated `.card-header, .drafting-pane-head` (`background: transparent;`), styled `.toast-banner` with `var(--bg-vellum)` / `var(--ink)` and `var(--accent)` border, and set `top: auto; bottom: max(76px, calc(env(safe-area-inset-bottom) + 68px));` on mobile (`toast_height: 38`).

#### Rebuilt Release Artifacts (`releases/`, gitignored)
- `releases/lawyours.exe` (`16,660,480` bytes)
- `releases/lawyours-setup.exe` (`4,905,856` bytes)
- `releases/lawyours-setup.msi` (`7,614,464` bytes)
- `releases/lawyours.apk` (`59,624,685` bytes, `zipalign`ed and signed with Android Debug keystore `SHA-256: 9af4252c866a08400f70d80e79e01cdc7b9fbe3b96afa2c6ef0f209f5473324a`)
- `releases/lawyours.apk.idsig` (`472,451` bytes)

---

### Query 2
> "let me know when both the build is completed and you can install in my mobile which is connected via wireless debugging"

- Desktop (`npx tauri build`) and Android (`npx tauri android build --apk` with `JAVA_HOME=C:\Program Files\Java\jdk-21.0.12` and NDK `28.2.13676358`) both completed cleanly.
- Installed `releases/lawyours.apk` onto the wirelessly connected Android device (`192.168.0.104:42661`, `23049PCD8I`) via `adb -s 192.168.0.104:42661 install -r` (`Success`, `com.lawyours.app`, `versionName=0.1.0`, `versionCode=1000`).

---

### Query 3
> "test the apps both desktop in my pc and mobile in my mobile"

- **Desktop (`releases/lawyours.exe`):**
  - Launched cleanly on Windows with WebView2 (`msedgewebview2.exe`), `MainWindowTitle: "LawYours"`, `Responding: True`, and zero crash events in the Windows Application Event Log.
  - Verified live Liquid Glass dark-mode rendering, active matter (`State vs Kundan Kumar`), sidebar navigation, topbar (`Appearance`, `Sync`), `Structured Case Vault`, `Active Docket`, and `.matter-metrics`.
- **Mobile (`com.lawyours.app` on `192.168.0.104:42661`):**
  - Cold-launched `com.lawyours.app/.MainActivity` (`Status: ok`, `TotalTime: 509ms`, PID `22445`) with zero `AndroidRuntime`, `RustStdoutStderr`, or `chromium` fatal/crash errors in `logcat`.
  - Verified live UI via `uiautomator dump` and `screencap`: active matter workspace, `Argument Prep` (`AI Argument Chat` / `Case Law Search`, updated `var(--accent)` / `var(--bg-vellum)` chat bubbles), and bottom `.mobile-workspace-nav` (`Cases`, `Hearings`, `Draft`, `Research`, `More`).

---

### Query 4
> "test the desktop app do a full regtression test"

- **Rust Backend (`cargo test` in `src-tauri/`):** `36/36` tests in `lawyours_lib` passed (`0 failed`, `0 ignored`), covering `bare_acts`, `ingest`, `ledger`, `export` (`.docx`/`.pdf`/`.txt`), `grammar_lint_tests`, `crag_pipeline`, `search`, `sync_engine`, `templates`, and `oauth_google`.
- **TypeScript & Production Builds:** Both root `npm run build` (`tsc && vite build`) and `web/` `npm run build` passed cleanly.
- **Playwright Desktop UI Regression (`30/30` checks passed, `0` console/page errors):**
  - `ConsentGateModal` checkbox gating, `Dark` / `Light` appearance persistence across reload.
  - `New Case` modal open/cancel, inline matter rename, `.matter-metrics` navigation to `Extraction Ledger`, tab navigation to `Case Brief Summary`.
  - `Hearings & Calendar`, `Plan & AI Access`, `Privacy & Sync` (`Right to Erasure` phrase guard `"ERASE MY DATA"` + cancel), `Argument Prep` dual panes (`AI Argument Chat` + `DPDP Privacy Shield`).
  - `Drafting Studio`: 42 templates loaded, template search filter (`"Bail"`), `Blank` draft mode, `Free edit` to `Preview` sync, `Hide Lines` / `Show Lines` toggle, `Draft Assistant` panel open/close.
  - Responsive desktop viewports (`1280×800`, `900×700`, `720×540`): zero horizontal overflow across all 6 workspaces.
- **Live Desktop Binary UI Automation (`releases/lawyours.exe`):**
  - Walked all 6 sidebar sections (`Case Files & Ingestion`, `Hearings & Calendar`, `Drafting Studio`, `Argument Prep`, `Plan & AI Access`, `Privacy & Sync`), `Responding: True`, zero crash events.
- **Visual Polish Notes Observed in Live `1200×800` `Drafting Studio` Capture (not yet modified):**
  1. Top `.studio-bar-row` squeezes the `Draft title` input and clips the template tag behind `Save Draft` at `1200×800`.
  2. Default pane widths (`256px` sidebar + `270px` Templates + `330px` Fields) leave ~250px for `Preview & Export` at `1200px`.
  3. `.floating-assistant-fab` uses white text on `--accent` (`#729bff`) instead of `var(--accent-ink)` in dark mode, and `.preview-line-banner` inherits dark `--bg-parchment` inside the white `.draft-paper` sheet.

---

### Query 5
> "create a updates.md file and push the changes and make sure to add all the queries"

- Created `updates.md` documenting all session queries, fixes, builds, device verification, and full regression results.
- Committed and pushed `src/components/DraftingStudioView.tsx`, `src/styles/theme.css`, and `updates.md` to `origin/main`.


---

## Follow-up UI and interaction fixes (2026-12-10)

Based on the three visual polish findings in Query 4 and the subsequent mobile, scrolling, chat and colour feedback:

- Reworked the drafting toolbar, constrained pane widths and corrected the fields resizer track index. At widths up to 1350px the drafting workspace uses selectable Templates / Fields / Preview panes instead of squeezing three panes together.
- Revised viewport and scroll ownership, mobile navigation placement, case file layouts and document search; fixed competing quick-jump bars and assistant overlay positioning.
- Updated Argument Prep and Draft Assistant chat contrast, bounded scroll areas, automatic thread scrolling, busy state handling and IME-safe submission. Isolated matter-specific views and made clearing argument history use the existing persistent clear command. Case-law result inspection now matches the URL rather than a changing result index.
- Replaced the previous sapphire palette with a restrained mineral teal, graphite and mist palette in native and web clients, preserving system/light/dark modes and white document pages.
- Verification status: source-level review only. No new desktop/Android build, live screenshots or full regression tests were performed for these changes. The results above refer to the earlier tested commit. Recheck at 320/360/390/430px mobile widths and 720/900/1200/1440px desktop widths, including keyboard open, long chat messages, switching matters, clearing persisted history, resizing panes, template selection, free edit, preview, export and both colour modes.
