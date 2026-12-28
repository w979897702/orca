---
name: manage-work-items
description: 使用 Orca 读取工作项、准备专属仓库和领取设备。仅在用户明确要求时创建、修改或完成工作项。
---

# 执行 Orca 工作项

以下命令中的 `ORCA` 代表当前会话的 Orca 可执行文件。优先用 `ORCA_CLI_COMMAND`，开发会话提供了 `ORCA_DEV_REPO_ROOT` 时用 `orca-dev`，Linux 的非 Orca 终端用 `orca-ide`，其余情况用 `orca`。将示例中的 Work 编号、平台、路径和分支换成实际值。

## 读取需求和环境

复用当前会话已提供的需求、环境和授权。缺少工作项或 Workspace 信息时运行 `ORCA work get WORK-12 --json`。需要补读需求或执行状态时运行 `ORCA work context WORK-12 --json`。

评审 PRD 或设计技术方案前，按需用 `work-wiki` 只读核对历史决策和避坑点。

## 外部会话建单后必须立即交接

**在 code 工作区、其他 Work 或任何非目标 Work 工作区执行 `ORCA work create` 后，必须立即把任务交给目标 Work 自己的主控。** 交接前最多按需补充描述、资料链接、关联版本，或用 `ORCA work repo add` 提前领仓。严禁留在原工作区跨区开工、用 `work stage run` 或手动 `work stage set` 推进阶段、派 worker 修改目标 Work 目录。切换终端目录也不改变原会话归属。

1. 把用户要求、授权范围、已登记的资料和下一步写入交接简报，执行 `ORCA work handoff <WORK-ID> --prompt-file <交接简报> [--stage <阶段>] --json`。用 `--prompt-file -` 从标准输入读取，简短内容可改用 `--prompt <文本>`，两者互斥。
2. 命令在后台启动或复用目标主控。指定阶段时，主控会同时收到标准阶段指令。版本总控只交接简报，版本阶段走专用入口。省略简报和阶段只会绑定主控，不能代替建单后的交接。
3. **确认回执中 `delivered` 为 `true` 后，原会话立即停手，向用户汇报 Work 编号、主控会话和专属工作区路径。** 交接受阻时汇报原因，投递结果未知时先核对主控对话，禁止盲目重发或在原会话接着做。

## 登记和查询资料

- 创建或更新飞书技术方案后，立即运行 `ORCA work resource add WORK-12 --name "<文档标题>" --url "<飞书链接>" --json`。全栈需求的客户端、服务端方案分别登记。
- 已绑定 Workspace 时，资料保存在 Workspace，同一链接再次登记会更新名称。未绑定时，命令只在需求正文末尾追加尚未出现的链接。
- 运行 `ORCA work resource list WORK-12 --json` 核对正文和 Workspace 合并去重后的资料。功能测试前先读关联的 PRD 和技术方案，用实际构建逐条执行方案中已确认的「验收与走查清单」。按所选仓库交付时使用各仓库的真实运行环境，其他范围使用真实 PPE。记录构建版本或 commit、每条的通过证据和未通过项。服务端改动须补齐并跑通测试用例，客户端和前端不新增单测。
- 同版本需求默认共用一个 PPE，通常按 `ppe-<去点版本号>` 命名，如 `2.2.5` 对应 `ppe-225`。部署、联调或验收前先核对集群，复用该版本已有的 PPE，仅专项隔离时才另建。只操作本需求涉及的服务，覆盖前确认不影响其他需求。严禁擅自执行 `deploy-man env delete` 或不带 `--selector` 重启或删除整个 namespace 的 Pod。

## 准备仓库

源仓库原目录（如 `~/Desktop/code/<repo>`）和其他 Work 只读，严禁在这些目录切分支或改代码。需要修改未领取的仓库时，先用 `ORCA work repo add` 在当前 Work 领取专属工作树。

1. 首次写入前，用 `ORCA work repo list WORK-12 --json` 核对专属 Workspace 中的仓库、状态和路径。
2. 缺少目标仓库时，用 `ORCA work repo list WORK-12 --full --json` 查询全局目录。尚未登记时运行 `ORCA work repo register --local-path <源仓库绝对路径> --json`，从回执读取仓库 ID。需要时加 `--name` 或 `--default-branch`。
3. 运行 `ORCA work repo add WORK-12 --repository-id <ID> --json`。可用 `--base-branch` 指定基准，用 `--branch-name` 指定工作分支。首次添加会创建专属 Workspace。用同一条 repo list 查询准备结果。仓库为 `ready` 且 Workspace 可用时，仅在返回的 `worktreePath` 修改，并遵循该目录的规则。准备失败时查看仓库的错误信息。
4. 用户要求更改后续新分支的基准时，运行 `ORCA work repo base WORK-12 --repository-id <ID> --base-branch <分支> --json`。

领取仓库时，`--base-branch` 优先，其次沿用当前 Work 已保存的仓库基准。两者都未指定时，按 Work 版本选择。下面用 `2.2.5`（或 `225`）说明各仓库的规则。

- `mobile` 和 `mobile-*` 优先用 `release/2.2.5`，其次用 `feature/2.2.5`。两个分支都找不到或 Work 没有版本时，领取会中止。核对提示里的候选分支，再用 `--base-branch <分支>` 明确指定，不要自行改用 `main`。
- `idl`、`platform` 和 `ominichannel`（含 `omini`）优先用 `release/225`。找不到时暂用仓库默认分支，并在结果中提示。无版本时直接用仓库默认分支。
- 其他仓库使用各自的默认分支。仓库别名也会按远端地址和源目录识别。远端查询失败时以本地 `origin` 引用为准，领取后仍须确认仓库已就绪。

创建分支和提交 PR 前，逐仓核对工作区 `AGENTS.md` 清单中的基准分支。普通需求和修复禁止将 `mobile` 相关仓库的改动直合 `main`。

## 预览占用和清理构建产物

- 多工作树构建复用主仓与本机共享缓存。禁止把 `GRADLE_USER_HOME` 或 `PARAMIA_IOS_*_DIR` 指向当前工作树，禁止设置 `PARAMIA_IOS_SKIP_TMP_PRUNE=1`。
- 用户可用 `ORCA work cleanup preview [--work WORK-12] [--json]` 查看环境占用、可清构建产物、跳过原因和历史空壳目录。
- `ORCA work cleanup prune-cache --work WORK-12 [--yes] [--json]` 默认只预览。用户核对后自行加 `--yes` 清理构建产物，保留代码和工作树。清理沿用用户身份限制，Agent 不得绕过。
- 完成超过 3 天的 Work 每日检查一次。只有会话和终端空闲、所有仓库干净且已推送才自动回收。含用户补充的 AGENTS.md 会保留。

## 领取和归还设备

- 验收派工记录可续派的原会话 ID。保留设备时回报原因和模拟器启动者。续派写清本次目标、上次验证的 commit、此后改动和未获准操作，只复验受影响部分。

- 实际操作设备的会话用自己的身份执行 `ORCA work simulator acquire WORK-12 --platform android --json`。iOS 使用 `ios`。返回 `waiting` 时稍后重试，返回 `acquired` 后使用指定设备并保存本轮 `leaseId`。
- Android 优先按 Work 绑定领取黑鲨，未绑定时按登记顺序优先选在线且空闲的黑鲨。每条 adb 命令都指定本轮设备，真机用 `selector`，AVD 用 `runtimeSerial`。iOS 指定返回的 UDID。
- 复用已开机设备。领取到未开机的模拟器时，统一用 `ORCA work simulator start <WORK> --platform android|ios --lease-id <本轮租约> --json` 后台启动，记录是否由本次启动（`changed`）和返回的 `runtimeSerial`。禁止用 `launchctl submit` 启动模拟器，禁止传 `-no-snapshot-save`。
- 真机或模拟器遇到登录页拦截、登录态失效或鉴权失败时，先尝试用当前设备已有的账号直接登录，如已登录的 Google 或 Apple 账号，不自行换设备。仅当没有可用账号，或需要人工输入验证码、密码或扫码等操作时，才暂停并请用户在当前设备协助登录。
- 有代码改动或验收的任务，本次代码 push 成功后才能归还租约并关闭自己启动的模拟器。等待用户确认截图、录屏或验收结果，以及复验期间，保留租约并保持设备运行，不得截完图就 `release`。用户明确要求提前释放，或确认无代码改动的纯只读调研已结束时，可直接归还。
- 截图或取证完成后，立即用 `orbit mock rule disable <rule-id>` 停用本次创建的临时 Orbit Mock，避免影响其他设备或后续联调。需要重截时可用 `enable` 恢复，等用户确认收尾或提 PR 时再按 UUID 删除本次创建的规则。
- 收尾时只用 `ORCA work simulator stop <WORK> --platform android|ios --lease-id <本轮租约> --json` 关闭自己启动的模拟器，保持真机和复用的模拟器运行。再执行 `ORCA work simulator release WORK-12 --platform android --lease-id <本轮租约> --json` 归还租约。断连或结果未知时，先用 `ORCA work simulator status WORK-12 --platform android --json` 核对。
- 主控确认本轮代码已 push、无需等待确认或复验后，优先续派给原持有人执行 `release`。一次 `ORCA work simulator status WORK-12 --json` 可查双端。仅在确认原会话已停止且满足归还条件时，绑定主控才能精确代还。先用 status 核对原持有人、平台、设备和本轮租约，再以主控身份运行 `ORCA work simulator reclaim WORK-12 --platform android --owner <原会话> --selector <设备> --lease-id <本轮租约> --owner-stopped --json`。仅断连或暂时无响应时继续保留租约。

## 按用户要求管理工作项

用 `ORCA work list --json` 查看活动工作项，查重或查历史时加 `--include-history`。用户要求查看待办或标记工作项完成时，用 `ORCA work todos WORK-12 --json` 核对未完成项与未决新增。

**待办默认由用户在界面维护，严禁 AI 自行新增、修改、完成、重开或删除待办。** 仅在用户明确要求补充或变更待办时，才可对用户指定的条目执行对应操作。不得自行拆解任务或顺手补充其他待办。

- 新增用 `ORCA work todo add WORK-12 --title <标题> [--description <说明>] --json`。新增结果未知时，先查询待办。确认需要重试时，在同一会话用原 `--request-id` 和相同内容重试。
- 修改用 `ORCA work todo update WORK-12 --todo-id <待办ID> --description <说明> --json`，也可用 `--title` 修改标题。完成、重开、删除分别用 `ORCA work todo complete`、`ORCA work todo reopen`、`ORCA work todo delete`，都要传入工作项编号和 `--todo-id`。按查询时的版本操作可加 `--if-revision <已读版本>`。

仅在用户明确要求时，用 `ORCA work create --title <标题> --json` 创建工作项，或用 `ORCA work update WORK-12 --if-version <已读版本> --status <状态> --json` 更新。标记完成使用 `done`。有未决待办时先请用户处理。版本冲突或写入结果未知时，重新读取工作项并核对变化。任务执行结果直接回复当前会话。

每个版本共用一个版本总控 Work 和主控对话。先用 `orca work list --group 2.2.0 --include-history --json` 核对已有总控。版本阶段请从桌面或手机的版本专用入口发起，以便汇总版本改动。`work stage run` 仅支持标准需求和日常小改。手动创建时用 `orca work create --title "2.2.0 版本总控" --group 2.2.0 --preset release`。五个阶段可独立运行、完成或跳过。

- `fact_audit` 用 mobile-fact-audit 只读核对，输出体检表。
- `pre_review_regression` 用 release-pre-review-regression 汇总改动并领取设备，用 Android 和 iOS Release 包实机回归留证。仅在构建或获准修改代码、FACT 时，按需用 `orca work repo add` 领入对应版本的 mobile 仓。
- `data_review_t1`、`data_review_t3`、`data_review_t7` 用 release-data-review 依次关注次日异常、三日留存与转化、七日效果。无需领仓或设备。

创建和更新都支持 `--preset standard|quick_fix|release` 和 `--cross-review auto|required|off`。复核模式只控制提 PR 前的独立预审。新建时默认使用标准需求，按需预审。日常小改和版本总控默认关闭预审。创建和更新还支持 `--delivery-scope client|fullstack|server|custom`，分别对应仅客户端（默认）、客户端 + 服务端、仅服务端、按所选仓库。仅客户端时禁止修改 platform。选择 `custom` 时仅改当前 Work 关联的仓库，按各仓规范验证和交付。无需补齐 mobile 或 platform，只有明确关联 mobile 才启用移动流程。数据库变更须在编写代码或迁移脚本前单独取得用户确认。更新时各属性独立保存。主控按专属工作区根目录 `AGENTS.md` 中的当前预设和复核规则执行。

派工时从工作区 `AGENTS.md` 的角色表读取 agent、模型、推理档位和任务标题。任务中心数据目录的 `config.json` 可按角色覆盖默认路由，例如 `{"roleRouting":{"code":{"agent":"codex","model":"gpt-6.2-sol","effort":"high"}}}`。修改配置后重新启动 Orca。

版本日历默认按月展示飞书排期和手动维护的里程碑。点击带版本号的日程可查看完成进度，也可切到「清单」按版本倒序浏览。「封板总览」列出该版本各 Work 的阶段、PR、复核和风险。「复制发版进度」生成可粘贴到飞书的中文摘要。

在桌面工作台点击顶栏阶段，可运行推荐阶段、标记当前阶段完成、切换自动驾驶或打开右侧完整阶段面板。已完成和已取消的 Work 只能查看。点击右侧阶段可查看资料和进度，再点一次收起。运行或重新执行阶段时才会向主控发送指令。主控完成指定阶段后，用 `ORCA work stage set WORK-12 implement done` 回写进度。状态可选 `idle`、`in_progress`、`done`、`skipped`。用 `ORCA work get WORK-12 --json` 查看当前预设和 `workflowStages`。日常小改使用 `implement`、`verify`、`review_deliver`。

标准需求分两条轨道推进。

- 功能主轨按 `prd_design_review` → `tech_design` → `implement` → `feature_test` → `ui_acceptance` → `fact_audit` → `review_deliver` 推进。自动驾驶只沿主轨执行。
- 仅客户端和全栈需求默认核对 FACT。按所选仓库交付时，关联 mobile 或已有核对进度才显示。仅服务端及已经进入交付且没有 FACT 记录的老单不增加这一步。
- 功能开发完成，且埋点开发已完成或整条埋点轨已跳过，就能与功能测试和 UI 验收并行核对。按所选仓库交付且未开展埋点时，只要求功能开发完成。自动驾驶到此步时用 `ORCA work stage run WORK-12 fact_audit --json` 启动并执行返回的阶段指令。缺前置时暂停，说明缺项。手动跳过用 `ORCA work stage set WORK-12 fact_audit skipped`。
- 在当前 mobile 工作树按 mobile-fact-audit 做单需求核对。先跑 `collect_fact_scope.py --mode work`，再按专题并行派只读子代理核对 Android↔iOS、Android→FACT、iOS→FACT、FACT→代码及 `docs/releases/<x.y.z>.md`。无阻断就标记 `done` 并继续。发现 A 类文档或版本记录缺口、B 类双端实现差异时，输出分层体检表并暂停。用户确认后才能派 Codex 修复，复跑预检无告警、复核通过后再标记完成。复核与交付时确认 FACT 已完成或跳过，检查此后的 mobile 改动是否影响结论。
- 客户端和全栈需求的埋点子轨按 `tracking_review` → `tracking_implement` → `tracking_verify` 推进。提 PR 后保持评审进行中，须等 DA review、PR 合入且用户明确确认后才能完成评审。定稿 YAML 和对应页面或入口就绪后，可按 `code` 路由派发埋点开发，遵守同一工作树的并行限制。无埋点时将三步都标为 `skipped`。
- 仅服务端和按所选仓库的需求按需执行埋点，未开始也可收口。客户端和全栈需求进入复核与交付前，若埋点三步既未全部完成，也未全部跳过，自动驾驶须暂停。先补齐埋点，或由用户明确确认先交付功能、后补埋点。

## 派工与阶段内返工

每个 Work 的主控只负责理解目标、派工和最终决策汇总。用 5–15 行要点在几秒内派工，立即交还对话。主控最多用 1–2 步核查单个文件或判断状态。主控不亲自写长篇 Spec 或方案，也不批量复核文件或截图。这些工作和超过 10 秒的命令（含 git commit、push、构建、打包和排查）一律交给子会话或子代理在后台完成，只回传结论和证据位置。

派工写清目标工作树、可改目录、共享文件和契约归属、验证证据，以及是否允许提交或推进阶段。独立只读调研和排查默认可并行。同一工作树不按平台默认并行写入，只有契约已定、目录严格互斥，且指定唯一一人负责共享文件、暂存和提交时才可并行写入。

主控读完复核和验收结论再放行，`worker_done succeeded` 只代表任务执行完毕。验收和复验要注明 commit、工作树状态或实际构建版本。代码或需求变化后，用最新版本复验受影响的部分，不复用过期构建证据。

已获当前阶段写入授权、验收依据明确且修复不扩大范围时，主控可带复现条件、期望值、证据和对应版本交回原实现者修改，由原评审或验收方复验。每阶段最多 2 轮，每轮包含修改和复验，任务记录写明轮次、版本、复验结论和未解决项。仅获验收授权时只报告。两轮仍未通过、同一问题重复出现且无新证据，或遇到方案歧义、关键取舍、范围变化、数据库变更、git merge 或 PR 合入时，立即暂停，等用户决定。当前设备没有可用账号或需人工验证时，同样立即暂停，请用户协助登录，等用户决定。

## 自动驾驶与交付单

在任务中心点「快速开工」，粘贴资料或填写需求，检查标题、场景和仓库后即可创建 Work。勾选「创建后立即启动主控并开跑第 1 步」再点「立即开工」，工作台会启动主控并执行第一阶段。

用 `ORCA work autopilot set WORK-12 review_deliver` 将自动推进的终点设为复核与交付，用 `ORCA work autopilot set WORK-12 off` 关闭。自动驾驶遵守上述返工和暂停条件。主控每完成一阶段并通过检查就回写进度，再按最新设置执行下一未跳过的阶段。

每次创建 PR（含埋点 YAML）或向 PR 推送实质修复后，主控须并行新开 Gemini 和 Codex 两个独立只读会话交叉复核该 PR 最新 diff，禁止原编码会话自审，待主控汇总结论、确认阻断项已修复复验且双方均无阻断后，才能在交付单写入 `--review-status passed`、交付或合入。

收尾时用 `ORCA work delivery set WORK-12 --pr <URL> --review-status passed --review <复核结论> --ui <UI验收摘要> --tracking <埋点验收摘要> --risk <未决风险>` 回填交付单。复核状态可选 `pending`、`passed`、`changes_requested`、`skipped`。`--pr` 和 `--risk` 可重复，分别替换对应列表。回填前先用 `ORCA work get WORK-12 --json` 读取最新交付单，合并仍需保留的记录，避免覆盖。用可重复的 `--ui-image "/本机绝对路径/验收图.png|说明"` 替换 UI 验收图列表，说明可省略。每份交付单最多登记 12 张 PNG、JPEG、WebP 或 GIF，每张不超过 15 MiB。用 `--clear-ui-images` 清空图片。省略的字段保留原值。用户在工作台「交付单」核对阶段、仓库和摘要后，可确认交付或打回执行中。
