# Automated verification

GitHub Actions runs on pushes to main, pull requests and manual dispatch. Open the repository's Actions tab and choose **LawYours CI**.

Jobs:
- Automated review: changed-line whitespace/conflict checks, both npm security audits, Rust formatting (advisory), and Rust dependency security audit. Windows job also runs Clippy static analysis. Findings appear in Actions logs and the job summary; these are automated diagnostics, not an AI or human code review.
- Frontend: locked npm installs and production builds for desktop frontend and web; Playwright Chromium browser-preview checks at eight viewport sizes in light and dark, plus system theme and web/admin login checks.
- Windows: Rust tests with Cargo.lock and Tauri release installers (unsigned unless project signing is separately configured).
- Android: ARM64 debug APK using JDK 21, Android SDK 36 and NDK 28.2.13676358. Debug signing uses the runner's key, not the existing local device key.

Download the UI HTML report, screenshots/traces, Windows installers and Android APK from the run's Artifacts section. Artifacts expire after 14 days. No releases are published or existing assets overwritten.

Local UI check (optional): run npm ci and npm run build in the root, npm ci --prefix web and npm run build --prefix web, npm install --no-save --package-lock=false @playwright/test@1.56.1, npx playwright install chromium, then npx playwright test --config=ci/playwright.config.mjs.

Limitations: browser preview uses synthetic/non-native data and does not execute actual Tauri AI calls, file ingestion, sync, or authenticated admin operations. Android build is not an emulator or device test. Screen captures support review but do not automatically prove visual quality. No production secrets or user case data should be used in CI. A debug APK built on GitHub may require uninstalling an existing differently signed APK; do not uninstall without backing up local data first. First CI results must be checked before declaring success.

The review and build jobs run independently so build artifacts may be available even if a security or style check reports findings. Review failed checks before using artifacts as a release. Existing Rust formatting findings are advisory; other command failures fail the corresponding job. No branch-protection rules are changed.
