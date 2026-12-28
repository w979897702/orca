// Electron is unavailable in main-process worker threads too (verified Electron 43); scan their graphs rather than trusting entry comments.
export const WORKER_THREAD_ENTRY_NAMES = [
  'runtime-environment-store-worker-entry',
  'warp-theme-parser-worker',
  'foreign-sqlite-reader-entry',
  'agent-identity-worker-entry',
  'work-board-worker-entry',
  'imessage-worker-entry',
  'bots-db-worker-entry',
  'orchestration-reader-entry',
  'session-search-worker-entry',
  'journal-sql-worker-entry',
  'journal-sql-reader-entry',
  'main-thread-hang-watchdog-entry',
  'page-metadata-worker-entry',
  'port-scan-command-worker-entry',
  'command-path-directory-worker-entry',
  'worker-thread-child-process-entry',
  ...(['usage-scan', 'workspace-space-scan', 'worktree-stat'] as const).map(
    (n) => `${n}-worker-entry` as const
  ),
  'codex-history-disk-usage-worker-entry',
  'github-cache-writer-worker-entry',
  'codex-account-copies-worker-entry',
  'codex-rollout-history-references-worker-entry',
  'codex-project-trust-worker-entry',
  'claude-conversation-fork-worker-entry',
  'speech-migration-worker-entry',
  'claude-profile-setup-worker-entry',
  'google-pdf-text-worker-entry',
  'cdp-screenshot-stitch-worker-entry',
  'browser-cookie-source-sites-worker-entry',
  ...(['backup', 'writer'] as const).map((kind) => `profile-state-${kind}-worker-entry` as const),
  'plugin-source-transpile-worker-entry',
  'worktree-catalog-worker-entry'
] as const

// Explicit non-CLI entries unpacked in config/electron-builder.config.cjs.
export const UNPACKED_MAIN_WORKER_ENTRY_NAMES = [
  'daemon-entry',
  'daemon-relay-entry',
  'session-scanner-service-entry',
  'wsl-transcript-fs-process-entry',
  'foreign-sqlite-reader-entry',
  'agent-identity-worker-entry',
  'work-board-worker-entry',
  'imessage-worker-entry',
  'bots-db-worker-entry',
  'orchestration-reader-entry',
  'session-search-worker-entry',
  'journal-sql-worker-entry',
  'journal-sql-reader-entry',
  'plugin-host-entry',
  'browser-extension-native-host-supervisor-entry',
  'computer-sidecar',
  'parcel-watcher-process-entry',
  'orcad/orcad-local-serve-selection-entry'
] as const
