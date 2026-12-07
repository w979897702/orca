import { randomUUID } from 'node:crypto'
import { readInjectedAgentSessionId } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { mobileWorkBoardItem } from '../../shared/work-items/mobile-work-board'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { resolveRepoPathArgument } from '../projects/repo-path-arguments'
import { details, flag, invalid, required, todoUpdateFields, versionFlag } from './work-command-io'

type Item = {
  identifier: string
  title: string
  status: string
  groupName: string | null
  version: number
  workspaceBinding: string
  orcaCoordinator?: string
}
type Workspace = {
  id: string
  workspaceAvailable: boolean
  repositories: { repositoryId: string }[]
}
type Detail = { item: Item; workspace: Workspace | null }
type Repository = { id: string; defaultBranch: string }
type Lease = { owner: string; selector: string; leaseId: string }

function summary(item: Item) {
  return [item.identifier, item.status, item.groupName || '未分组', item.title].join('\t')
}

async function list(ctx: HandlerContext) {
  const status = flag(ctx, 'status', mobileWorkBoardItem.shape.status.options)
  const group = flag(ctx, 'group')
  const response = await ctx.client.call<{ items: Item[] }>('workBoard.list')
  const items = response.result.items.filter(
    (item) =>
      (status
        ? item.status === status
        : ctx.flags.get('include-history') === true ||
          !['done', 'canceled'].includes(item.status)) &&
      (group === undefined || group === item.groupName)
  )
  printResult(
    { ...response, result: { items } },
    ctx.json,
    (result) => result.items.map(summary).join('\n') || '没有符合条件的 Work'
  )
}

async function read(ctx: HandlerContext, method: 'get' | 'context') {
  const id = required(ctx, 'id')
  const response = await ctx.client.call<Record<string, unknown>>(`workBoard.${method}`, { id })
  if (method === 'context' && response.result.archived) {
    printResult(response, ctx.json, details)
    return
  }
  const todos = await ctx.client.call<Record<string, unknown>>('workBoard.todos.list', { id })
  printResult({ ...response, result: { ...response.result, ...todos.result } }, ctx.json, details)
}

async function write(ctx: HandlerContext, create: boolean) {
  const changes: Record<string, unknown> = {}
  for (const key of ['title', 'group', 'priority', 'description', 'status', 'assignee']) {
    const choices =
      key === 'priority'
        ? mobileWorkBoardItem.shape.priority.options
        : key === 'status'
          ? mobileWorkBoardItem.shape.status.options
          : key === 'assignee'
            ? ['user', 'agent']
            : undefined
    const value = flag(ctx, key, choices)
    if (value !== undefined) {
      changes[key === 'group' && !create ? 'groupName' : key] = value
    }
  }
  if (create || ctx.flags.has('title')) {
    required(ctx, 'title')
  }
  if (!create) {
    if (!Object.keys(changes).length) {
      invalid('请指定要更新的字段')
    }
    changes.id = required(ctx, 'id')
    changes.ifVersion =
      versionFlag(ctx, 'if-version') ??
      (await ctx.client.call<Detail>('workBoard.get', { id: changes.id })).result.item.version
  }
  printResult(
    await ctx.client.call<Item>(create ? 'workBoard.create' : 'workBoard.update', changes),
    ctx.json,
    details
  )
}

async function addTodo(ctx: HandlerContext) {
  const id = required(ctx, 'id')
  const title = required(ctx, 'title')
  const description = flag(ctx, 'description') ?? ''
  const requestId = flag(ctx, 'request-id') ?? randomUUID()
  const draft = { id, requestId, title, description }
  await ctx.client.call('workBoard.todos.changeDraft', { ...draft, action: 'save' })
  const response = await ctx.client.call<{ creationStatus: string }>('workBoard.todos.change', {
    ...draft,
    action: 'create'
  })
  if (response.result.creationStatus !== 'canceled') {
    await ctx.client.call('workBoard.todos.changeDraft', { id, requestId, action: 'acknowledge' })
  }
  printResult(response, ctx.json, details)
}

async function changeTodo(
  ctx: HandlerContext,
  action: 'update' | 'complete' | 'reopen' | 'delete'
) {
  const id = required(ctx, 'id')
  const todoId = required(ctx, 'todo-id')
  const fields = action === 'update' ? todoUpdateFields(ctx) : {}
  let ifRevision = versionFlag(ctx, 'if-revision')
  if (ifRevision === undefined) {
    const { result } = await ctx.client.call<{ todos: { id: string; revision: number }[] }>(
      'workBoard.todos.list',
      { id }
    )
    ifRevision =
      result.todos.find((todo) => todo.id === todoId)?.revision ??
      invalid('未找到指定待办，请核对 --todo-id')
  }
  const response = await ctx.client.call('workBoard.todos.change', {
    id,
    todoId,
    action,
    ifRevision,
    ...fields
  })
  printResult(response, ctx.json, details)
}

function exclusiveWorkspace({ item, workspace }: Detail) {
  if (item.workspaceBinding !== 'exclusive') {
    return null
  }
  return workspace ?? invalid('专属 Workspace 已失联，请核对工作项环境')
}

async function repoList(ctx: HandlerContext) {
  const response = await ctx.client.call<Detail>('workBoard.get', { id: required(ctx, 'id') })
  const workspace = exclusiveWorkspace(response.result)
  const catalog =
    ctx.flags.get('full') === true
      ? (await ctx.client.call<Repository[]>('workBoard.repositories.list')).result
      : undefined
  printResult(
    {
      ...response,
      result: {
        workspaceId: workspace?.id ?? null,
        workspaceAvailable: workspace?.workspaceAvailable ?? false,
        repositories: workspace?.repositories ?? [],
        catalog
      }
    },
    ctx.json,
    details
  )
}

async function repoRegister(ctx: HandlerContext) {
  const response = await ctx.client.call('workBoard.repositories.import', {
    localPath: resolveRepoPathArgument(
      required(ctx, 'local-path'),
      ctx.cwd,
      ctx.client.isRemote,
      'work repo register',
      '--local-path'
    ),
    name: flag(ctx, 'name'),
    defaultBranch: flag(ctx, 'default-branch')
  })
  printResult(response, ctx.json, details)
}

async function repoBase(ctx: HandlerContext) {
  const id = required(ctx, 'id')
  const repositoryId = required(ctx, 'repository-id')
  const baseBranch = required(ctx, 'base-branch')
  const { result } = await ctx.client.call<Detail>('workBoard.get', { id })
  const workspace = exclusiveWorkspace(result)
  if (!workspace?.repositories.some((repo) => repo.repositoryId === repositoryId)) {
    invalid('仓库尚未加入当前 Work 的专属 Workspace')
  }
  const response = await ctx.client.call('workBoard.workspace.repository.base', {
    id: workspace.id,
    repositoryId,
    baseBranch
  })
  printResult(response, ctx.json, details)
}

async function repoAdd(ctx: HandlerContext) {
  const id = required(ctx, 'id')
  const repositoryId = required(ctx, 'repository-id')
  const baseBranch = flag(ctx, 'base-branch')
  const branchName = flag(ctx, 'branch-name')
  const { result } = await ctx.client.call<Detail>('workBoard.get', { id })
  const workspace = exclusiveWorkspace(result)
  if (workspace) {
    const response = await ctx.client.call('workBoard.workspace.repository.add', {
      id: workspace.id,
      repositoryId,
      baseBranch,
      branchName
    })
    printResult(response, ctx.json, details)
    return
  }
  const base =
    baseBranch ??
    (await ctx.client.call<Repository[]>('workBoard.repositories.list')).result.find(
      (repo) => repo.id === repositoryId
    )?.defaultBranch
  if (!base) {
    invalid('未找到已登记仓库的默认分支，请核对仓库目录')
  }
  const prepared = await ctx.client.call<Detail>('workBoard.workspace.prepare', {
    id,
    ifVersion: result.item.version,
    repositories: [{ repositoryId, baseBranch: base, branchName }]
  })
  printResult({ ...prepared, result: prepared.result.workspace }, ctx.json, details)
}

async function simulator(
  ctx: HandlerContext,
  action: 'status' | 'acquire' | 'release' | 'reclaim'
) {
  const id = required(ctx, 'id')
  const platform = flag(ctx, 'platform', ['ios', 'android'])
  if (action === 'status') {
    const platforms = platform ? [platform] : ['android', 'ios']
    const rows = await Promise.all(
      platforms.map((platform) =>
        ctx.client.call<{ leases: Lease[] }>('workBoard.simulator.status', { id, platform })
      )
    )
    const leases = rows.flatMap((row, i) =>
      row.result.leases.map((lease) => ({ ...lease, platform: platforms[i] }))
    )
    const coordinator =
      ctx.flags.get('include-coordinator') === true
        ? ((await ctx.client.call<Detail>('workBoard.get', { id })).result.item.orcaCoordinator ??
          null)
        : undefined
    printResult({ ...rows[0], result: { leases, coordinator } }, ctx.json, details)
    return
  }
  if (!platform) {
    invalid('缺少 --platform')
  }
  const params: Record<string, unknown> = { id, platform }
  if (action === 'release') {
    let leaseId = flag(ctx, 'lease-id')
    if (!leaseId) {
      const owner = readInjectedAgentSessionId()
      const response = await ctx.client.call<{ leases: Lease[] }>('workBoard.simulator.status', {
        id,
        platform
      })
      leaseId = response.result.leases.find((lease) => lease.owner === owner)?.leaseId
      if (!leaseId) {
        invalid('未找到当前会话的租约，请指定领取时返回的 --lease-id')
      }
    }
    params.leaseId = leaseId
  }
  if (action === 'reclaim') {
    if (ctx.flags.get('owner-stopped') !== true) {
      invalid('核实原会话已停止后传入 --owner-stopped')
    }
    Object.assign(params, {
      leaseId: required(ctx, 'lease-id'),
      owner: required(ctx, 'owner'),
      selector: required(ctx, 'selector'),
      ownerStopped: true
    })
  }
  printResult(await ctx.client.call(`workBoard.simulator.${action}`, params), ctx.json, details)
}
export const WORK_HANDLERS: Record<string, CommandHandler> = {
  'work list': list,
  'work get': (ctx) => read(ctx, 'get'),
  'work context': (ctx) => read(ctx, 'context'),
  'work create': (ctx) => write(ctx, true),
  'work update': (ctx) => write(ctx, false),
  'work todos': async (ctx) => {
    const response = await ctx.client.call('workBoard.todos.list', { id: required(ctx, 'id') })
    printResult(response, ctx.json, details)
  },
  'work todo add': addTodo,
  'work todo update': (ctx) => changeTodo(ctx, 'update'),
  'work todo complete': (ctx) => changeTodo(ctx, 'complete'),
  'work todo reopen': (ctx) => changeTodo(ctx, 'reopen'),
  'work todo delete': (ctx) => changeTodo(ctx, 'delete'),
  'work repo list': repoList,
  'work repo register': repoRegister,
  'work repo add': repoAdd,
  'work repo base': repoBase,
  'work simulator status': (ctx) => simulator(ctx, 'status'),
  'work simulator release': (ctx) => simulator(ctx, 'release'),
  'work simulator acquire': (ctx) => simulator(ctx, 'acquire'),
  'work simulator reclaim': (ctx) => simulator(ctx, 'reclaim')
}
