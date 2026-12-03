---
name: manage-work-items
description: 使用 Orca 读取工作项、准备专属仓库和领取设备。仅在用户明确要求时创建、修改或完成工作项。
---

# 执行 Orca 工作项

以下命令中的 `ORCA` 代表当前会话的 Orca 可执行文件。优先用 `ORCA_CLI_COMMAND`，开发会话提供了 `ORCA_DEV_REPO_ROOT` 时用 `orca-dev`，Linux 的非 Orca 终端用 `orca-ide`，其余情况用 `orca`。将示例中的 Work 编号、平台、路径和分支换成实际值。

## 读取需求和环境

复用当前会话已提供的需求、环境和授权。缺少工作项或 Workspace 信息时运行 `ORCA work get WORK-12 --json`。需要补读需求或执行状态时运行 `ORCA work context WORK-12 --json`。

## 准备仓库

1. 首次写入前，用 `ORCA work repo list WORK-12 --json` 核对专属 Workspace 中的仓库、状态和路径。
2. 缺少目标仓库时，加 `--full` 查询全局目录。尚未登记时运行 `ORCA work repo register --local-path <源仓库绝对路径> --json`，从回执读取仓库 ID。需要时加 `--name` 或 `--default-branch`。
3. 运行 `ORCA work repo add WORK-12 --repository-id <ID> --json`。可用 `--base-branch` 指定基准，用 `--branch-name` 指定工作分支。首次添加会创建专属 Workspace。用同一条 repo list 查询准备结果。仓库为 `ready` 且 Workspace 可用时，仅在返回的 `worktreePath` 修改，并遵循该目录的规则。准备失败时查看仓库的错误信息。
4. 用户要求更改后续新分支的基准时，运行 `ORCA work repo base WORK-12 --repository-id <ID> --base-branch <分支> --json`。

## 领取和归还设备

- 实际操作设备的会话用自己的身份执行 `ORCA work simulator acquire WORK-12 --platform android --json`。iOS 使用 `ios`。返回 `waiting` 时稍后重试，返回 `acquired` 后使用指定设备并保存本轮 `leaseId`。
- Android 优先按 Work 绑定领取黑鲨，未绑定时按登记顺序优先选在线且空闲的黑鲨。真机用返回的 `selector` 作为 adb serial，AVD 按名称核对 serial，每条 adb 命令都指定该设备。iOS 指定返回的 UDID。复用已开机设备。遇到登录页拦截、登录态失效或鉴权失败时暂停，请用户在当前设备完成登录。
- 有代码改动或验收的任务，必须在本次代码 push 成功后才能归还租约并关闭自己启动的模拟器。阶段验收、交付截图或录屏后等待用户确认，以及复验期间，都要保留租约并保持设备运行。用户明确要求提前释放时，或无代码改动的纯只读调研任务已确认结束时，可以直接归还。
- 归还时保持真机运行，只关闭自己启动的模拟器，执行 `ORCA work simulator release WORK-12 --platform android --lease-id <本轮租约> --json`。断连或结果未知时，先用 `ORCA work simulator status WORK-12 --platform android --json` 核对。
- 绑定主控确认原执行会话已停止，可自行代还。先用 status 核对原持有人、平台、设备和本轮租约，再以主控身份运行 `ORCA work simulator reclaim WORK-12 --platform android --owner <原会话> --selector <设备> --lease-id <本轮租约> --owner-stopped --json`。仅断连或暂时无响应时继续保留租约。

## 按用户要求管理工作项

用 `ORCA work list --json` 查看活动工作项，查重或查历史时加 `--include-history`。待办由用户在界面维护。用户要求查看待办或标记工作项完成时，用 `ORCA work todos WORK-12 --json` 核对未完成项与未决新增。

仅在用户明确要求时，用 `ORCA work create --title <标题> --json` 创建工作项，或用 `ORCA work update WORK-12 --if-version <已读版本> --status <状态> --json` 更新。标记完成使用 `done`。有未决待办时先请用户处理。版本冲突或写入结果未知时，重新读取工作项并核对变化。任务执行结果直接回复当前会话。
