import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const WORK_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['work', 'list'],
    summary: '列出 Work，默认隐藏已完成和已取消项',
    usage: 'orca work list [--status <status>] [--group <group>] [--include-history] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'status', 'group', 'include-history'],
    booleanFlags: ['include-history']
  },
  {
    path: ['work', 'get'],
    aliases: [['work', 'show']],
    summary: '查看 Work、待办和工作区',
    usage: 'orca work get <id-or-identifier> [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'resource', 'add'],
    summary: '登记 Work 资料链接，工作区已有同一链接时更新名称',
    usage: 'orca work resource add <WORK-ID> --name "<文档标题>" --url "<URL>" [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'name', 'url'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'resource', 'list'],
    summary: '列出 Work 正文和工作区中的资料链接',
    usage: 'orca work resource list <WORK-ID> [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'create'],
    summary: '创建 Work',
    usage:
      'orca work create --title <title> [--group <group>] [--priority <priority>] [--description <desc>] [--preset <standard|quick_fix|release>] [--delivery-scope <client|fullstack|server|custom>] [--cross-review <auto|required|off>] [--json]',
    allowedFlags: [
      ...CLI_GLOBAL_FLAGS,
      'title',
      'group',
      'priority',
      'description',
      'preset',
      'delivery-scope',
      'cross-review'
    ]
  },
  {
    path: ['work', 'handoff'],
    summary: '后台启动或复用目标 Work 主控，交接简报或启动阶段',
    usage:
      'orca work handoff <id> [--prompt <text> | --prompt-file <path|->] [--stage <stage>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'prompt', 'prompt-file', 'stage'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'update'],
    summary: '按版本更新 Work',
    usage:
      'orca work update <id-or-identifier> [--status <status>] [--title <title>] [--group <group>] [--priority <priority>] [--description <desc>] [--assignee <user|agent>] [--preset <standard|quick_fix|release>] [--delivery-scope <client|fullstack|server|custom>] [--cross-review <auto|required|off>] [--if-version <version>] [--json]',
    allowedFlags: [
      ...CLI_GLOBAL_FLAGS,
      'id',
      'status',
      'title',
      'group',
      'priority',
      'description',
      'assignee',
      'preset',
      'delivery-scope',
      'cross-review',
      'if-version'
    ],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'autopilot', 'set'],
    summary: '设置自动驾驶截止阶段或关闭自动驾驶',
    usage: 'orca work autopilot set <id> <stage|off> [--json]',
    positionalArgs: ['id', 'stage'],
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'stage']
  },
  {
    path: ['work', 'delivery', 'set'],
    summary: '回填交付单与验收摘要',
    usage:
      'orca work delivery set <id> [--pr <url>] [--review-status <pending|passed|changes_requested|skipped>] [--review <text>] [--ui <text>] [--ui-image <path[|caption]> ... | --clear-ui-images] [--tracking <text>] [--risk <text>] [--json]',
    positionalArgs: ['id'],
    allowedFlags: [
      ...CLI_GLOBAL_FLAGS,
      'id',
      'pr',
      'review-status',
      'review',
      'ui',
      'ui-image',
      'clear-ui-images',
      'tracking',
      'risk'
    ],
    repeatableFlags: ['pr', 'risk', 'ui-image'],
    booleanFlags: ['clear-ui-images']
  },
  {
    path: ['work', 'stage', 'run'],
    summary:
      '在目标 Work 内启动阶段并返回指令。外部会话用 work handoff，版本总控走桌面或手机专用入口',
    usage: 'orca work stage run <id> <stage> [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'stage'],
    positionalArgs: ['id', 'stage']
  },
  {
    path: ['work', 'stage', 'set'],
    summary: '更新当前预设中一个阶段的进度',
    usage: 'orca work stage set <id> <stage> <idle|in_progress|done|skipped> [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'stage', 'status'],
    positionalArgs: ['id', 'stage', 'status']
  },
  {
    path: ['work', 'context'],
    summary: '读取需求、待办和执行状态',
    usage: 'orca work context <id-or-identifier> [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'todos'],
    summary: '查看 Work 的待办',
    usage: 'orca work todos <id-or-identifier> [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'todo', 'add'],
    summary: '新增指定待办（仅限用户明确要求时使用）',
    usage:
      'orca work todo add <id-or-identifier> --title <title> [--description <desc>] [--request-id <uuid>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'title', 'description', 'request-id'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'todo', 'update'],
    summary: '修改指定待办（仅限用户明确要求时使用）',
    usage:
      'orca work todo update <id-or-identifier> --todo-id <todoId> [--title <title>] [--description <desc>] [--if-revision <revision>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'todo-id', 'title', 'description', 'if-revision'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'todo', 'complete'],
    summary: '完成指定待办（仅限用户明确要求时使用）',
    usage:
      'orca work todo complete <id-or-identifier> --todo-id <todoId> [--if-revision <revision>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'todo-id', 'if-revision'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'todo', 'reopen'],
    summary: '重开指定待办（仅限用户明确要求时使用）',
    usage:
      'orca work todo reopen <id-or-identifier> --todo-id <todoId> [--if-revision <revision>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'todo-id', 'if-revision'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'todo', 'delete'],
    destructive: true,
    summary: '删除指定待办（仅限用户明确要求时使用）',
    usage:
      'orca work todo delete <id-or-identifier> --todo-id <todoId> [--if-revision <revision>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'todo-id', 'if-revision'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'cleanup', 'preview'],
    summary: '预览工作区占用、可清构建产物和历史空壳目录',
    usage: 'orca work cleanup preview [--work <id>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'work']
  },
  {
    path: ['work', 'cleanup', 'prune-cache'],
    destructive: true,
    summary: '仅清理指定 Work 的构建产物，默认只预览',
    usage: 'orca work cleanup prune-cache --work <id> [--yes] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'work', 'yes'],
    booleanFlags: ['yes']
  },
  {
    path: ['work', 'repo', 'list'],
    summary: '查看专属 Workspace 仓库，--full 同时列出全局目录',
    usage: 'orca work repo list <id-or-identifier> [--full] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'full'],
    positionalArgs: ['id'],
    booleanFlags: ['full']
  },
  {
    path: ['work', 'repo', 'register'],
    summary: '登记本地 Git 仓库',
    usage:
      'orca work repo register --local-path <path> [--name <name>] [--default-branch <branch>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'local-path', 'name', 'default-branch']
  },
  {
    path: ['work', 'repo', 'add'],
    summary: '在专属 Workspace 中准备仓库工作树',
    usage:
      'orca work repo add <id-or-identifier> --repository-id <id> [--base-branch <branch>] [--branch-name <branch>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'repository-id', 'base-branch', 'branch-name'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'repo', 'base'],
    summary: '更新专属 Workspace 中仓库的基准分支',
    usage:
      'orca work repo base <id-or-identifier> --repository-id <id> --base-branch <branch> [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'repository-id', 'base-branch'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'simulator', 'status'],
    summary: '查看全局或指定 Work 的设备租约',
    usage:
      'orca work simulator status [<id-or-identifier>] [--platform <android|ios>] [--include-coordinator] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'platform', 'include-coordinator'],
    positionalArgs: ['id'],
    booleanFlags: ['include-coordinator']
  },
  {
    path: ['work', 'simulator', 'acquire'],
    summary: '领取模拟器',
    usage: 'orca work simulator acquire <id-or-identifier> --platform <android|ios> [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'platform'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'simulator', 'start'],
    summary: '后台启动本轮租约的模拟器，或检查真机连接',
    usage:
      'orca work simulator start <id-or-identifier> --platform <android|ios> --lease-id <id> [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'platform', 'lease-id'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'simulator', 'stop'],
    summary: '关闭本轮租约的模拟器，保留租约',
    usage:
      'orca work simulator stop <id-or-identifier> --platform <android|ios> --lease-id <id> [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'platform', 'lease-id'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'simulator', 'release'],
    summary: '归还当前会话的租约',
    usage:
      'orca work simulator release <id-or-identifier> --platform <android|ios> [--lease-id <id>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'id', 'platform', 'lease-id'],
    positionalArgs: ['id']
  },
  {
    path: ['work', 'simulator', 'reclaim'],
    summary: '主控确认原会话已停止后回收指定租约',
    usage:
      'orca work simulator reclaim <id-or-identifier> --platform <android|ios> --owner <session> --selector <device> --lease-id <id> --owner-stopped [--json]',
    allowedFlags: [
      ...CLI_GLOBAL_FLAGS,
      'id',
      'platform',
      'owner',
      'selector',
      'lease-id',
      'owner-stopped'
    ],
    positionalArgs: ['id'],
    booleanFlags: ['owner-stopped']
  }
]
