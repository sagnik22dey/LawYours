# Preserved: Offline Fallback Model build

`EnginePrivacyView.offline.tsx` is a frozen copy of the "Plan & AI Access" screen as it existed
**before** the offline fallback model was withdrawn from the shipped UI.

## What is preserved

- The Managed Cloud / Offline Fallback execution-mode selector.
- The full "Offline Fallback Weights" card: RAM + free-storage readout, active model summary,
  model catalog with Select/Delete per entry, download progress bar, Download / Load / Unload buttons.
- The "Offline Chambers Fallback" privacy bullet.

## Why it is archived rather than deleted

The Rust backend that powers it is untouched and still working: `get_tier`, `download_model`,
`load_model`, `unload_model`, `select_model`, `delete_model`, `save_ai_config`, and the
`AiEngineConfig` store in `src-tauri/src/llm.rs`. Restoring the offline UI is a matter of
re-introducing the controls, not rebuilding the engine.

## How to restore it as the shipped experience

1. Copy this file back over `src/components/EnginePrivacyView.tsx`.
2. In `src/components/Sidebar.tsx`, restore the offline wording in the engine mini-card and the
   `ondevice-pill` label (search for the `isManagedCloud` branches).
3. In `src/App.tsx`, restore the offline branch of the top-right status pill in `topbar-actions`.
4. Re-add the "Offline Chambers Fallback" bullet to `PRIVACY_INVARIANTS` if it was removed.

Keep `PRIVACY_INVARIANTS` free of the offline bullet in the shipped build so the withdrawn
capability is not advertised to users.