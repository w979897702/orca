import { cleanup } from './work-cleanup-command'
import { RuntimeClientError } from '../runtime/connection/types'
import type { RepositoryBase } from '../../shared/work-items/repository-base'
import { simulator } from './work-simulator-command'
import { withWorkUsage } from './work-feature-usage'
import { randomUUID } from 'node:crypto'
import { mobileWorkBoardItem } from '../../shared/work-items/mobile-work-board'
import type { HandlerContext } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { resolveRepoPathArgument } from '../projects/repo-path-arguments'
import {
  details,
  flag,
  handoffWork,
  invalid,
  required,
  todoUpdateFields,
  setWorkStage,
  setWorkDelivery,
  setAutoPilot,
  versionFlag,
  workItemChanges
} from './work-command-io'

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
  repositories: { repositoryId: string; baseBranch: string }[]
  baseResolutions?: RepositoryBase[]
}
type Detail = { item: Item; workspace: Workspace | null }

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
  const changes = workItemChanges(ctx, create)
  if (create && changes.workflowPreset === 'release' && !changes.group) {
    invalid('版本总控需要用 --group 指定版本号')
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

async function resources(ctx: HandlerContext, action: 'list' | 'add') {
  const id = required(ctx, 'id')
  const params =
    action === 'add' ? { id, name: required(ctx, 'name'), url: required(ctx, 'url') } : { id }
  const response = await ctx.client.call<{
    location: 'workspace' | 'description'
    resources: { name: string; url: string }[]
  }>(`workBoard.resource.${action}`, params)
  printResult(response, ctx.json, ({ location, resources }) => {
    const lines = resources.map(({ name, url }) => `${name}\t${url}`)
    if (action === 'add') {
      lines.unshift(location === 'workspace' ? '已保存到工作区' : '已保存到需求正文')
    }
    return lines.join('\n') || '暂无资料链接'
  })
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
      ? (
          await ctx.client.call<{ id: string; defaultBranch: string }[]>(
            'workBoard.repositories.list'
          )
        ).result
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
  const repository = { repositoryId, baseBranch, branchName }
  try {
    const response = workspace
      ? await ctx.client.call<Workspace>('workBoard.workspace.repository.add', {
          id: workspace.id,
          ...repository
        })
      : await ctx.client
          .call<Detail>('workBoard.workspace.prepare', {
            id,
            ifVersion: result.item.version,
            repositories: [repository]
          })
          .then((prepared) => ({ ...prepared, result: prepared.result.workspace }))
    const added = response.result
    const linked = added?.repositories.find((repo) => repo.repositoryId === repositoryId)
    if (!linked) {
      invalid('返回的工作区中未找到目标仓库，请用 work repo list 核对')
    }
    const resolution = added?.baseResolutions?.find((entry) => entry.repositoryId === repositoryId)
    printResult(
      { ...response, result: { ...added, baseBranch: linked.baseBranch } },
      ctx.json,
      (value) =>
        resolution
          ? `${resolution.name} · 基准分支 ${linked.baseBranch} · ${resolution.message}\n${details(value)}`
          : details(value)
    )
  } catch (error) {
    if (
      error instanceof RuntimeClientError &&
      error.data &&
      typeof error.data === 'object' &&
      'blockedRepositories' in error.data
    ) {
      throw new RuntimeClientError(
        error.code,
        `${error.message} 用 --base-branch <branch> 明确指定基准分支（可指定 main）。`,
        error.data
      )
    }
    throw error
  }
}

export const WORK_HANDLERS = withWorkUsage({
  'work list': list,
  'work cleanup preview': (ctx) => cleanup(ctx, false),
  'work cleanup prune-cache': (ctx) => cleanup(ctx, true),
  'work get': (ctx) => read(ctx, 'get'),
  'work context': (ctx) => read(ctx, 'context'),
  'work resource add': (ctx) => resources(ctx, 'add'),
  'work resource list': (ctx) => resources(ctx, 'list'),
  'work create': (ctx) => write(ctx, true),
  'work handoff': handoffWork,
  'work update': (ctx) => write(ctx, false),
  'work autopilot set': setAutoPilot,
  'work delivery set': setWorkDelivery,
  'work stage run': (ctx) => setWorkStage(ctx, true),
  'work stage set': setWorkStage,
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
  'work simulator start': (ctx) => simulator(ctx, 'start'),
  'work simulator stop': (ctx) => simulator(ctx, 'stop'),
  'work simulator release': (ctx) => simulator(ctx, 'release'),
  'work simulator acquire': (ctx) => simulator(ctx, 'acquire'),
  'work simulator reclaim': (ctx) => simulator(ctx, 'reclaim')
})
