# Fork 开发与上游同步

- 每次开始开发前，先看 `git status --short --branch`，确认当前是长期开发分支 `feat/guihuajiu` 或其隔离工作树。官方源码从 `upstream`（`stablyai/orca`）读取，开发成果推到 `origin/feat/guihuajiu`（`w979897702/orca`）。
- 显式运行 `git fetch --no-tags upstream refs/heads/main:refs/remotes/upstream/main`。本仓库曾只跟踪上游的一个标签，普通 `git fetch upstream` 可能漏掉主线更新。先用 `git merge-base HEAD upstream/main` 确认共同祖先；浅克隆缺少历史时先补齐。然后用 `git log --oneline HEAD..upstream/main` 查看待同步提交。获取失败时说明原因，不能把旧引用当作上游最新状态。
- 有上游更新时，先在从当前 fork 提交创建的干净工作树中用 `git merge upstream/main` 整合，保留现有未提交改动。对照共同祖先分别检查双方修改，并检查合并结果相对合并前 fork 的差异。按功能解决冲突，禁止整批选用一方、rebase 或强推。上游改写同一功能时，复用能保留原有行为的实现；确实无法兼容时，列出具体冲突和取舍，由用户决定。
- 同步验收覆盖受影响的 fork 功能，包括任务中心看板与入口、本地网页 WebRTC 直连、侧栏状态点、Gemini 优先通过 Orca 派发，以及禁用官方应用更新且保留本机技能更新。以后按 fork 的实际提交补充。即使 Git 自动合并成功，也要从受影响功能的正常入口验证，并以合并前的 fork 提交为基线运行 `pnpm check:changed --base=<合并前提交>`。通过后再将已验证的合并提交整合回 `feat/guihuajiu`；报告同步到的上游提交及验证结果。

# macOS 本机覆盖安装 Orca

- 安装脚本退出 Orca 前，先校验候选包与已安装包的代码签名，再比较 `CDHash`。两者相同就跳过安装和重启。会话恢复后先查该构建的安装任务和运行版本。任务仍在执行时，等待其结果。
- 需要在 Orca 退出后继续安装时，用 `launchctl bootstrap` 加载一次性 plist，设置 `RunAtLoad=true`、`KeepAlive=false`，按候选包的 `CDHash` 生成固定 `Label`。同一任务已注册时读取其状态。禁止用 `launchctl submit` 安装或重启 Orca，它会在脚本成功退出后再次启动脚本。

# iOS SideStore 私有源发布

- 本机通过 LaunchAgent `local.orca-sidestore-source.https`（本地 HTTPS 服务）与 `local.orca-sidestore-source.ssh`（腾讯云反向隧道）托管个人 SideStore 私有源，根目录位于 `~/.local/share/orca-sidestore-source/public/`（包含 `source.json` 和 `Orca-Local.ipa`，Bundle ID 为 `local.guihuajiu.orca.mobile`）。
- 仅改动 Mobile Web 页面逻辑时，桌面端重新构建并覆盖安装即可由手机端热加载；改动 `mobile/` 原生壳子或桥接代码时，需打包未签名 Release 版 `Orca-Local.ipa`（从 `mobile/ios/Orca.xcworkspace` 的 `Orca` scheme 归档，`CODE_SIGNING_ALLOWED=NO`，并确保包内 `Info.plist` 的 `CFBundleShortVersionString`、`CFBundleVersion`、`CFBundleDisplayName` 与 `source.json` 一致且递增），原子替换 `public/Orca-Local.ipa` 并更新 `public/source.json` 的版本条目与 `size`，供用户在手机 SideStore 一键更新与续签。

# 列表与卡片状态圆点规则

- 桌面端与移动端的工作区列表、任务中心（含已固定宫格与列表卡片）中，**只有「未读」（蓝点）和「运行中」（转圈）才允许展示状态圆点/指示器**（运行中优先于未读）。
- **「运行中」口径**：只要项目或 Work 关联的工作区（含原目录直连与被侧栏隐藏的工作区）、由其派发出的子工作树、跨工作树 orchestration worker / 已关联会话、同工作区独立终端或活跃 subagent 中有**任意一个会话正在运行**，双端列表项与已固定磁贴就必须展示「运行中」转圈（排除无活跃证据的残留状态与 `restoredUnconfirmed`）。
- 禁止为任何其他状态（如待确认/待拍板、待处理、搁置、已完成、常驻在线/空闲绿点等）添加状态圆点；需要表达状态时使用分组标题或文字/告警标签，不得在列表项或磁贴上重新引入状态圆点。

# Never steal focus

- Run tests and agent-launched apps with `ORCA_BACKGROUND_LAUNCH=1`. Never show, focus or activate windows on the user's desktop; use CDP screenshots of hidden renderers.

# Checks

CI runs everything on every push, and this machine is shared with other agents. Local checks only catch what you'd be embarrassed to push.

- **Your own scripts count too.** Fuzzers, simulators, benchmarks and before/after comparisons use at most 2 workers and the smallest sample that answers the question. Never one worker per core.
- `/tmp` is RAM on many Linux machines. Put checkouts, builds, installs and captures in `~/.cache/<task>`, and delete them when you finish.
- Run them under `timeout`, not detached (`nohup`, `setsid`), and stop every app, emulator, container and server you started before you finish.

- Run `pnpm check:changed` once, right before pushing. Never `--no-verify`. It queues behind other agents' runs, so give it time and don't wrap it in your own lock.
- While iterating, run only what you touched: `pnpm test <file> --maxWorkers=2`, `pnpm tc:node|tc:web|tc:cli`, `oxlint --threads=2`/`oxfmt --threads=2` on your files. Never run the full suite or tests for code you didn't change. That's CI's job ([details](.github/CONTRIBUTING.md#targeting-local-tests)).
- If a check fails, fix the cause before re-running. If it fails twice, stop and report.
- **Never run raw `tsc`** (`tsc`, `npx tsc`, `node_modules/.bin/tsc`, `pnpm exec tsc`). Use `pnpm tc:node|tc:web|tc:cli` (or `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=...` when avoiding `pnpm`), which runs incremental `bun check`.
- **Never run raw `vitest`** (`npx vitest`, `node_modules/.bin/vitest`, `node node_modules/vitest/vitest.mjs`, `pnpm exec vitest`): it skips the shared transform cache and costs twice the CPU, so the config refuses it. Use `pnpm test <file>` (or `node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts <file>` when avoiding `pnpm`), which uses the pinned Bun and the transform cache.

# Architecture

[`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) maps the processes, what each owns, and where new code goes.

# Repo Rules

- **Do not add tests by default, including for bug fixes.** Prove the change by running it (app via CDP screenshot, CLI, script).
  - Write one only if you can name the data loss, security hole, race, wire/parser break or cross-platform path bug it catches. Can't name it? Don't write it.
  - Add a case to the existing test that owns the behavior before creating a file. Call real code with minimal mocks, hardcode expectations, and make sure it fails if the fix is reverted.
  - Never create a `.test.tsx`. Never test UI, wiring/IPC glue, mock calls, copy, constants or timing. Critical user flows go in `tests/e2e/golden-journeys`.
  - Delete low-value tests you touch instead of updating them. Read the [checklist](./docs/agents-md-refs/test-antipatterns.md) before adding any test; [perf contracts](./docs/agents-md-refs/test-antipatterns.md#perf-contracts) go only in `*.performance.test.*`.

# Renderer store

Use `useAppStoreKey`, `useAppStoreEntry` or `useAppStoreFields` from `@/store/use-app-store-keys` for reactive reads and `appStoreActions` for commands. See [store guidance](src/renderer/src/store/AGENTS.md) when editing a store reader or writer, including in components.

# Design System

All UI work — layout, color, typography, spacing, component selection, UX behavior — must follow [`docs/STYLEGUIDE.md`](./docs/STYLEGUIDE.md). Use the tokens defined in `src/renderer/src/assets/main.css` (the canonical source) and the shadcn primitives in `src/renderer/src/components/ui/`. Don't invent new color values, font sizes, or shadow tiers when a documented one already covers the role.

# Electron UI Validation

- Always run tests and agent-launched apps in the background with `ORCA_BACKGROUND_LAUNCH=1`.
- Never steal monitor focus or reveal test windows: no `show()`, `showInactive()`, `bringToFront()`, `app.focus()`, or OS activation. Use CDP screenshots of hidden renderers.
- Keep native-focus and visible-window tests paused on the user's desktop; run them on an isolated display or CI.
- Rebuild modified launch-policy code before running an app (stale build wrappers are not safe).
- Use the `$electron` skill and Playwright CDP for rendered Orca UI checks. Do not use computer-use for Orca UI validation.
- Rendered UI E2E checks need an explicit, reproducible viewport and state.
- Screenshot presentational components without Electron: `pnpm fixtures:shot <id>` ([fixtures](docs/agents-md-refs/component-fixtures.md)).
- Screenshots/GIFs: dev build with seeded data, fixtures or mockups only; never real data.

# Code Style

## Avoid Comments

- Only use when code does not describe
- BE CONCISE. 1 LINE if possible (why not how)

# First Class Citizens

Every change must consider these areas:

1. Cross-Platform Support (mac/linux/windows)
   - Guard platform-specific behavior at runtime; use platform-aware shortcuts, paths, and existing process wrappers. Before changing platform-specific code, processes, shells, shortcuts, paths, or native modules, read [`docs/agents-md-refs/cross-platform-support.md`](./docs/agents-md-refs/cross-platform-support.md).
2. Remote hosts
   - Features should work locally and on remote hosts
3. Mobile
4. Folder Workspaces
   - Don't assume every workspace is a git worktree.

# Footguns

## Git / GitHub

If changing code around `git`, `gh`, source-control, or review behavior read [`docs/agents-md-refs/git-workflow.md`](./docs/agents-md-refs/git-workflow.md).
