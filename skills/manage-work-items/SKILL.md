---
name: manage-work-items
description: 使用 Orca 读取工作项、准备专属仓库和领取设备。仅在用户明确要求时创建、修改或完成工作项。
---

# Orca 工作项

沿用当前会话的 Orca 可执行文件。优先用 `ORCA_CLI_COMMAND`，开发会话提供了 `ORCA_DEV_REPO_ROOT` 时用 `orca-dev`，Linux 的非 Orca 终端用 `orca-ide`，其余情况用 `orca`。

将下方的 `ORCA` 换成选定的可执行文件，加载与当前版本匹配的工作项指引。

```text
ORCA skills get manage-work-items
```

若命令不可用，报告当前可执行文件和错误。参数用同一可执行文件的 `--help` 核对。
