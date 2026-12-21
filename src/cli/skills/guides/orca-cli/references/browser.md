# Built-in browser commands

Pin one page, snapshot it once, then act on it. Each action reports what it changed, so you rarely need to snapshot again:

```text
ORCA tab current --json
ORCA goto --page <browserPageId> --url https://example.com --json
ORCA snapshot --page <browserPageId> --interactive
ORCA click --page <browserPageId> --element @e3 --json
```

Choosing what to look at, cheapest first:

- `snapshot --interactive` lists only controls and links with their refs, often under half the size of the whole tree. It leaves out page text, including error and status messages.
- `--delta` is the cheap second look, for example after a `wait` with no action in between: it returns only what changed since the last `--delta` snapshot of that page, as "no change" or which lines of that tree to replace and with what. Each page keeps one baseline: a navigation, a large change, or a `--delta` call with different flags returns the whole tree again and replaces it. `--full` asks for the whole tree and restarts the baseline.
- `--selector <css>` limits the tree to one part of the page, `--depth <n>` limits nesting, `--compact` drops empty structure, and `--urls` adds link targets.
- To read page text, run `exec --command "read"` (the page as Markdown) or a plain `snapshot` (the whole tree with its text).
- `screenshot` saves a PNG of the visible page and prints its path; open that file to see the page. In Orca's desktop browser its pixels are CSS pixels, so x/y read off it work with `ORCA mouse click --x <n> --y <n>` (and `mouse move`/`down`/`up`). `full-screenshot` saves the whole page the same way. `--annotate` labels each control with its ref, and `--if-changed` saves nothing when the page looks the same as last time.

截图定位后，可在同一页先执行 `mouse move`，再用 `mouse down --expect-geometry` 校验位置并按下。请把示例中的数值换成截图时的 CSS 像素值。

```sh
orca mouse down --page "$page" --expect-geometry '{"width":1602,"height":949,"scrollX":0,"scrollY":0,"point":{"x":1072,"y":164},"element":{"selector":"#start-media-video","rect":{"x":0,"y":24,"width":1602,"height":901}}}' --json
```

宽高用顶层页面的 `innerWidth` 和 `innerHeight`。`point` 填上一次 `mouse move` 实际使用的视口坐标。需要核对元素时，用 `getBoundingClientRect()` 填写 `element.rect`，否则可省略 `element`。Orca 桌面视口截图已经使用 CSS 像素；若使用设备像素原图，先按该图实际的像素与 CSS 尺寸比例换算。各字段按原值精确比较。几何变化或无法读取时返回 browser_geometry_mismatch，重新截图定位。直接调用 RPC 时，使用 `browser.mouseDownGuarded`，传入 `page` 和 `expectedGeometry`。旧主机不支持时应停止。页面仍可能在读取布局与 Chromium 处理输入之间变化，操作结果须从后续画面确认。

光标移到目标点后，在同一页用 `mouse click` 执行受校验的左键单击或双击。`--mode` 取 `single` 或 `double`，`--expect-geometry` 使用与 `mouse down` 相同的 JSON 格式。

```sh
orca mouse click --page "$page" --expect-url "$url" --expect-geometry "$geometry" --mode double --json
```

直接调用 RPC 时，使用 `browser.mouseClickGuarded`，传入 `{page, expectUrl, expectedGeometry, mode}`。每次按下前都会校验页面 URL 和几何状态。首击前校验失败时，页面不会收到鼠标事件，可重新截图定位。派发开始后中断时，命令返回 `browser_click_incomplete`。第一击可能已经生效，应先观察页面再决定下一步。`completedClicks` 表示已经完成按下和释放的点击次数，单击成功为 1，双击成功为 2。旧主机不支持该方法时应停止操作。

单击需要按住时，传入 `--hold-ms 100`（RPC 字段 `holdMs`，整数范围 0–1000）。省略该参数，收到按下确认后就开始释放。传入后，成功回执中的 `heldMs` 是按下确认到请求释放之间的实测毫秒数。双击显式传入该参数会在派发前报错。连接旧主机时，请检查回执中的 `heldMs` 是否达到请求时长。若缺少该字段，先观察页面，不要重放点击。

如果用户正在同一 Orca 窗口用输入法组字，点击已连接的后台网页也可能打断输入。`mouse click` 会在准备页面前返回 `browser_user_composing`。错误数据中的 `dispatched: false`、`completedClicks: 0`、`released: true`、`buttonMayBeDown: false` 和 `retryable: true` 表示本次没有派发鼠标输入，组字结束后可在原连接上直接重试，无需补发 `mouse up`。如果用户在命令准备期间或两击之间开始组字，命令返回 `browser_click_incomplete`，其 `causeCode` 为 `browser_user_composing`。仅在 `retryable: true` 时整体重试。

双击可传 `--double-timing '{"holdMs":90,"gapMs":90}'`，对应 RPC 字段 `doubleTiming`。两击各自从按下确认起至少按住 `holdMs` 毫秒，第一击释放确认后至少等 `gapMs` 毫秒，再重新校验 URL 和截图几何。两个字段都必须是非负整数，之和须小于 500。派发第二次按下前，若距第一次按下已满 500 毫秒，命令停止，返回 `browser_click_incomplete`。第一击已完成、第二击尚未派发时，错误数据含 `completedClicks: 1`、`released: true` 和 `causeCode`。省略该参数时使用原有快速双击，单击传入该参数会在派发前报错。使用前请确认 CLI 和运行时都已更新。

按下后即使几何状态变化，仍须释放。Orca 仅在原文档和 URL 仍匹配时尝试释放一次。`browser_click_incomplete` 的 `releaseAttempted` 表示当前一击是否尝试过释放，`buttonMayBeDown` 表示按钮可能仍处于按下状态。

Common commands:

```text
ORCA goto --page <browserPageId> --url <url> --json
ORCA back --page <browserPageId> --json
ORCA reload --page <browserPageId> --json
ORCA snapshot --page <browserPageId> --interactive
ORCA snapshot --page <browserPageId> --interactive --delta
ORCA snapshot --page <browserPageId> --selector main --depth 4
ORCA screenshot --page <browserPageId>
ORCA screenshot --page <browserPageId> --annotate
ORCA full-screenshot --page <browserPageId>
ORCA pdf --page <browserPageId> --json
ORCA click --page <browserPageId> --element <ref> --json
ORCA click --page <browserPageId> --selector '<css|xpath=...>' --json
ORCA mouse click --page <browserPageId> --x <n> --y <n> --json
ORCA fill --page <browserPageId> --element <ref> --value <text> --json
<secret reader> | ORCA fill --page <browserPageId> --element <ref> --value-stdin --json
ORCA type --page <browserPageId> --input <text> --json
ORCA select --page <browserPageId> --element <ref> --value <value> --json
ORCA check --page <browserPageId> --element <ref> --json
ORCA scroll --page <browserPageId> --direction down --amount 1000 --json
ORCA hover --page <browserPageId> --element <ref> --json
ORCA focus --page <browserPageId> --element <ref> --json
ORCA keypress --page <browserPageId> --key Enter --json
ORCA upload --page <browserPageId> --element <ref> --files <paths> --json
ORCA wait --page <browserPageId> --text <text> --json
ORCA wait --page <browserPageId> --url <substring> --json
ORCA wait --page <browserPageId> --selector <css> --json
ORCA wait --page <browserPageId> --load load --json
ORCA eval --page <browserPageId> --expression <js> --json
ORCA dialog accept --page <browserPageId> [--text <answer>] --json
ORCA dialog dismiss --page <browserPageId> --json
ORCA set device --page <browserPageId> --name "iPhone 15" --json
ORCA viewport --page <browserPageId> --width 390 --height 844 --scale 3 --mobile --json
ORCA viewport --page <browserPageId> --reset --json
ORCA tab list --json
ORCA tab create --url <url> --json
ORCA tab create --url <url> --split right --json
ORCA tab switch --index <n> --json
ORCA tab close --index <n> --json
ORCA tab profile list --json
ORCA tab profile create --label <name> --scope isolated --json
ORCA tab profile set-default --profile <profileId|default> --json
ORCA tab profile use-default --page <browserPageId> --json
ORCA cookie get --page <browserPageId> --json
ORCA capture start --page <browserPageId> --json
ORCA console --page <browserPageId> --limit 50 --json
ORCA network --page <browserPageId> --limit 50 --json
ORCA exec --page <browserPageId> --command "read" --json
ORCA exec --page <browserPageId> --command "get text @e3" --json
```

Browser rules:

- Actions (`click`, `fill`, `type`, `keypress`, `select`, `check`, `hover`, `scroll`, `goto`, `back`, `reload`, `mouse` and the rest) wait briefly for the page to settle and then report what they caused in `result.effects` (text mode prints it under the action): `url`/`title` when they changed, `httpStatus` when a navigation settled on an HTTP error (`>= 400`), `authNotice` when a navigation landed on a sign-in page or auth-gated error, `newTabs` with their `browserPageId`, blocked or opened `popups`, `downloads` started, `consoleErrors`, a `passkeyRequest` still waiting, `blockedPrint` when Orca refused the page's system print dialog (run `ORCA pdf` to save the page instead), and `page`: `"unchanged"`, or the snapshot lines the action added or replaced, with their refs (`full: true` means the whole new page). `loading: true` means a navigation was still running: `wait --load load`, then `snapshot`. No `page` means the page could not be read: run `snapshot`. `settled: false` means the page was still changing when it was read. An action that opens a JavaScript dialog fails with `browser_dialog_opened` instead. One that opens a file picker fails with `browser_file_chooser_opened`: Orca closes the picker so the system dialog never covers the user's screen; use `ORCA upload` on the file input or its button instead.
- `snapshot` and `result.effects` include `httpStatus` and `authNotice` (`kind`: `http-auth-error` on 401/403, `sign-in-page` on sign-in URLs, or `not-found-sign-in-prompt` when a 404 page shows a sign-in prompt, along with `profileId`, `profileLabel`, and `importedFrom` if imported). On 401 or a `sign-in-page` notice, check the page to confirm whether the named profile needs sign-in; on 403, check whether the profile is signed out, lacks permission, or hit a block; on `not-found-sign-in-prompt`, a private resource may be hidden behind 404 because that profile is signed out (verify before retrying or concluding the resource is missing).
- Snapshot again only when `page.truncated` is true, after `wait`, after a tab switch, on a `browser_stale_ref`, or when a result has no `effects` (older Orca, or a server-hosted page).
- Pass `--expect-url <url>` with `--page` when acting on the wrong resource would matter, such as writing or sending in one conversation of a chat app. Use the exact absolute URL from `result.tab.url` in `ORCA tab current --json`, or `url` from a `snapshot --json` or `goto`. Path, query and fragment must all match, so a page that rewrites its URL while you work refuses until you read the URL again. If the page's URL differs, or a navigation to another URL is under way, the command fails with `browser_expected_url_mismatch`, and `error.data` holds `expectedUrl`, `actualUrl`, `browserPageId` and `mayHaveStarted`. `mayHaveStarted: false` means nothing ran; `true` means a step of a longer command (a typed run, a `select-all`) may have happened, so look at the page before retrying. Success adds `browserPageId` and `checkedUrl`, the URL last checked; the action itself may have navigated since, and `effects.url` says where. The check runs right before the action and again before each later step, but it is not a lock: a route change in the instant after a check can still receive the action. It compares the top-level page only, so it says nothing about an iframe or an app that shows different content at one URL; read the page for those. `exec` refuses the flag, because one raw batch can navigate and retarget. A runtime, client or desktop that cannot check the URL refuses with `incompatible_runtime` or `browser_expect_url_unsupported` rather than acting unguarded.
- Refs like `@e1` are assigned by `snapshot`, scoped to one tab, and invalidated by navigation or tab switch. Element commands (`click`, `dblclick`, `fill`, `select`, `check`, `uncheck`, `focus`, `clear`, `select-all`, `hover`, `upload`, `scrollintoview`, `get`, `is`) also accept `--selector '<css>'` or `--selector 'xpath=//...'` (or in `--element`); pointer actions like `click`, `dblclick`, and `hover` dispatch real trusted browser input (unlike `eval` synthetic clicks). When `snapshot` detects clickable href-less or icon-only DOM items with no accessibility ref, it lists them at the end with ready-to-use `--selector` values (quote selectors with single quotes in POSIX shells).
- For coordinate clicks, use `ORCA mouse click --x <n> --y <n>` (viewport CSS pixels, matching `getBoundingClientRect()` and `screenshot`) rather than separate `mouse down` + `mouse up` calls.
- Pass `--page <browserPageId>` on every command that acts on one page; `ORCA <command> --help` lists `--page` when it does. `tab list`, `tab current`, `tab create` and `open-url` take no `--page`, and `tab switch`/`tab close` pick a tab by `--index` or `--page`, never both, since `--page` wins. Take the ID from `result.tab.browserPageId` in `ORCA tab current --json` or `result.browserPageId` in `ORCA tab create --json` and keep it for the task; `tab current` shows the routed tab, not the one you pin. When the user means a specific tab, find it by URL or title in `ORCA tab list --json`.
- Without `--page`, a command goes to the worktree's current tab. That stays the agent's tab while it has had a command in the last 20 seconds or so, even after the user picks another (`tab current` reports it too), then moves to the user's pick.
- After `ORCA tab switch`, pass the new page's `browserPageId`.
- When the user says they left notes or comments on a page, read them with `ORCA tab annotations --page <browserPageId>` (the current tab without `--page`). It prints the notes they haven't sent, the same text the tab's Copy button gives, and `--json` returns them in `result.annotations`. Notes the user already sent arrive in your chat instead.
- Passkey, fingerprint, Face ID, Windows Hello and security-key prompts can't be completed by you. When `snapshot` or an action's `effects` has `passkeyRequest`, the page is waiting on one from that origin and will wait for minutes. Ask the user to finish the sign-in, or run `ORCA dialog dismiss --page <browserPageId>` to cancel it so the page offers another way to sign in.
- A popup window a page opens (sign-in, payment) is listed in `ORCA tab list --json` as a `popup-<n>` page with `openerBrowserPageId`. If a click seems to do nothing, check `tab list`, then drive the popup with `--page popup-<n>`. When it closes, continue on the opener page.
- Browser commands default to the worktree you are in: your cwd's worktree, else your Orca terminal's. Outside both (a shell or IDE Orca did not open, with a cwd outside any worktree), and on every `--environment` command, always pass `--page <browserPageId>` or `--worktree <selector>` (not `all`); find pages with `ORCA tab list --json`. Without either, a local command acts on the tab the user is looking at, and an `--environment` command is refused. `--page` reaches the page in any worktree unless you also pass `--worktree <selector>`. Use `--worktree all` only intentionally.
- `tab list` shows every tab in the tab bar. Live tabs include `httpStatus` in JSON (and `[HTTP <status>]` in text mode when `>= 400`). After a restart, tabs the user has not opened report `loaded: false` (`(not loaded)` in text mode) with the cached title and URL from before reload and no `httpStatus`; that cached title does not prove the session is still signed in. `tab switch` or any `--page` command loads one in the background without changing the user's visible tab.
- `tab create` and `tab switch` leave the user's visible tab alone. Add `--focus` only when the user asked to see the page: it becomes the visible tab of its worktree, also from an SSH host, and never switches the user's worktree.
- `tab create --split <right|left|down|up>` opens the page in a new pane beside the calling terminal instead of as another tab; focus stays in the terminal. When a browser pane is already open beside it, the page opens as that pane's visible tab instead of adding another pane. On a host with no Orca window, such as a server, the page opens as a plain tab instead.
- Use typed tab commands (`ORCA tab list/create/close/switch`), not `ORCA exec --command "tab ..."`, so Orca keeps UI state synchronized.
- Use `ORCA set device` or `ORCA viewport --mobile`, not `ORCA exec --command "set device ..."`, so the page also gets touch input and `pointer: coarse`. `viewport --mobile` uses Orca's mobile user agent, as the toolbar's sizes do; `set device` keeps the device's own. The size holds across page loads and pane resizes until `ORCA viewport --reset` or the user picks a size in the toolbar. On a page streamed from a remote Orca, the viewer's pane still sets the size while it watches.
- Prefer `wait --text`, `--url`, `--selector`, or `--load` after async page changes instead of bare timeouts. Avoid `--load networkidle` except on pages known to go quiet: polling, websockets and streaming keep it from ever resolving.
- Anything not listed above goes through `ORCA exec --page <browserPageId> --command "<agent-browser command>"`, which takes agent-browser's own command syntax (for example `"get text @e3"` or `"is visible @e3"`) and prints JSON. It has no `help` command. Inside double quotes, `\"` is a literal quote, so put a value ending in a backslash in single quotes (for example, `'C:\my files\'`), double a trailing backslash before a closing double quote on desktop (`\\"`), or use a typed command such as `ORCA fill`.
- `upload` takes the file input itself or the button that opens a file picker, in any frame, including cross-origin iframes; Orca catches the picker and sets the files on its input. Use `ORCA upload`, not `ORCA exec --command "upload ..."`. On server-hosted pages pass the file input's ref.
- `fill` sets a field's whole value in one step, at any size. `type` presses real keys into the focused element, so `minlength`/`maxlength`, key handlers, Enter and Tab act as they would for a person; `ORCA focus` the element first. Use `type` when the page reacts to keystrokes.
- Fill passwords and other secrets with `--value-stdin`, not `--value`: argv is visible to `ps` and shell history. One trailing newline is dropped.
- On server-hosted pages `fill` and `type` still insert text the engine's own way. If either does nothing on a custom input there, try `ORCA focus --page <browserPageId> --element @e1 --json` then `ORCA inserttext --page <browserPageId> --text "text" --json`.
- A client-hosted page renders in the paired desktop's browser engine, so every command against it needs that desktop online and returns `browser_host_unavailable` while it is closed, asleep, or disconnected. Server-hosted pages run with no desktop attached; prefer them for long or unattended automation. On a Linux server, WSL or SSH host, `tab create` fails when no Orca desktop can show the tab; `ORCA tab create --headless` opens it in the host's own headless browser instead, which nobody sees.

Common recoveries:

- `browser_no_tab`: open a tab with `ORCA tab create --url <url> --json`.
- `browser_stale_ref`: run `ORCA snapshot --page <browserPageId> --json` and retry on the same page with fresh refs.
- `browser_element_not_interactable`: the element can't take that command, and the message says why (not a text field, disabled, read-only, not a `<select>`, opened no file picker). Re-snapshot and pick the right ref; for a custom dropdown, click it and then click the option.
- `browser_tab_not_found`: run `ORCA tab list --json` before switching or closing.
- `browser_dialog_open` / `browser_dialog_opened`: the page has a JavaScript alert, confirm or prompt open, and the error quotes it. Answer it with `ORCA dialog accept` (`--text` for a prompt; without it a prompt takes its default) or `ORCA dialog dismiss` before any other command on that page; a command that opened it may already have taken effect, so check before repeating it.
- `browser_focus_guard_unavailable` or `browser_user_composing` (the message starts "Orca could not protect the user's keyboard focus" or "The user is typing with an input method"): the refused step was not sent. Retry a `click`, `fill`, `clear`, `focus` or `select-all` as is. For `type`, `keypress` and other multi-key input, read the field first: keys before the refused one may have landed. A focus refusal naming `missing_page` or `missing_renderer` means no Orca window shows the page, so run `ORCA tab list --json` instead of retrying.
- `browser_host_unavailable`: the desktop hosting the page is offline. Bring it back, or recreate the page with server placement if the work must outlive the desktop session.
