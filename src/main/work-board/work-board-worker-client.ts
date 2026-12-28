import { commitWorkspaceSessionRekeys } from '../runtime/session-tabs/chat/migrated-folder-workspace-rekey'
import { retryArchivedSessions } from './archived-session-wake'
import { sameWorkspaceRoot } from './work-board-worktree-id'
import type { ReviewWindow } from '#shared/work-items/data-review'
import type { ConsoleDevice } from '#shared/work-items/device-console'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import { simulatorWindowState } from './simulator-window-state'
import type { MessagePort, Worker } from 'node:worker_threads'
import type { RpcContext } from '../runtime/rpc/core'
import type { WorkBoardSession } from '#shared/work-items/work-board-session'
import type { RoleRoute } from '#shared/work-items/role-routing'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import { answerWorkBoardPort, callWorkBoardPort } from './work-board-worker-port.mjs'

type Runtime = RpcContext['runtime']
const workers = new WeakMap<Runtime, Worker>()
type HostOperation =
  | 'listVisibleRepos'
  | 'deleteProjectHostSetup'
  | 'getWorktreePs'
  | 'addRepo'
  | 'updateProjectHostSetup'
  | 'showManagedWorktree'
  | 'updateManagedWorktreeMeta'

type HostRequest = { reply: MessagePort } & (
  | {
      [K in HostOperation]: {
        operation: K
        args: Parameters<(Runtime & Pick<Runtime['parts']['overview'], 'getWorktreePs'>)[K]>
      }
    }[HostOperation]
  | { operation: 'focusSimulatorWindow'; args: [string, ConsoleDevice[]] }
  | { operation: 'listWorkspaceSessions'; args: [string] }
  | { operation: 'getChatActivityTimes'; args: [WorkBoardSession[]] }
  | { operation: 'listRestartPrompts'; args: [] }
  | { operation: 'getSessionRecord'; args: [string] }
  | { operation: 'rekeyWorkspace'; args: [string, string] }
  | { operation: 'retryArchivedSessions'; args: [string] }
)

async function runHostRequest(runtime: Runtime, request: HostRequest) {
  switch (request.operation) {
    case 'focusSimulatorWindow':
      return simulatorWindowState.focus?.(...request.args) ?? false
    case 'listWorkspaceSessions': {
      const [worktreeId] = request.args
      const [frame, history, records] = await Promise.all([
        runtime.parts.tabs.listMobileSessionTabs(`id:${worktreeId}`),
        runtime.parts.chats.workspaceChatRecords.ofWorkspace(worktreeId),
        runtime.openAgentSessionRecordStore()
      ])
      const sessions = new Map<
        string,
        { kind: 'chat' | 'terminal'; sessionId: string; title: string; worktreeId: string }
      >()
      for (const tab of frame.tabs) {
        if (tab.type !== 'agent-session' && tab.type !== 'terminal') {
          continue
        }
        const kind = tab.type === 'terminal' ? 'terminal' : 'chat'
        const sessionId = tab.type === 'terminal' ? tab.parentTabId : tab.sessionId
        sessions.set(`${kind}:${sessionId}`, { kind, sessionId, title: tab.title, worktreeId })
      }
      for (const sessionId of history.sessionIds) {
        if (sessions.has(`chat:${sessionId}`)) {
          continue
        }
        const record = records.getRecord(sessionId)
        sessions.set(`chat:${sessionId}`, {
          kind: 'chat',
          sessionId,
          title: record?.conversationName || sessionId,
          worktreeId
        })
      }
      return [...sessions.values()]
    }
    case 'listRestartPrompts': {
      // 由恢复服务核对关闭状态、会话身份和新消息，避免看板重读过期的退出快照。
      const offers = await getStructuredAgentSessionHost()?.restartResume.list()
      return (offers ?? []).flatMap(
        ({ executionHostId, workspaceId, sessionId, recordedAt, activity }) => {
          if (
            executionHostId !== 'local' ||
            (activity?.state !== 'waiting' && activity?.state !== 'blocked')
          ) {
            return []
          }
          const label = activity.prompts.find((prompt) => prompt.label.trim())?.label
          return label ? [{ workspaceId, sessionId, recordedAt, state: activity.state, label }] : []
        }
      )
    }
    case 'getChatActivityTimes': {
      const store = await runtime.openAgentSessionRecordStore()
      const times = new Map<string, Map<string, { at: number; agent: string }>>()
      for (const { sessionId, worktreeId } of request.args[0]) {
        const record = store.getRecord(sessionId)
        if (
          record?.location.executionHostId !== 'local' ||
          record.location.workspaceId !== worktreeId
        ) {
          continue
        }
        const workspace = times.get(worktreeId) ?? new Map<string, { at: number; agent: string }>()
        workspace.set(sessionId, {
          at: record.lastTurn?.at ?? record.updatedAt,
          agent: record.provider
        })
        times.set(worktreeId, workspace)
      }
      return times
    }
    case 'retryArchivedSessions':
      return retryArchivedSessions({ workspace: request.args[0] })
    case 'rekeyWorkspace': {
      const [directory, target] = request.args
      const store = await runtime.openAgentSessionRecordStore()
      const previous = new Set<string>()
      for (const { location } of store.listRecords()) {
        if (
          location.executionHostId === 'local' &&
          location.wslDistro === null &&
          location.workspaceId !== target &&
          sameWorkspaceRoot(location.workspaceId, directory)
        ) {
          previous.add(location.workspaceId)
        }
      }
      const { incomplete } = await commitWorkspaceSessionRekeys(
        store,
        Array.from(previous, (key) => [key, target] as const),
        (workspaceId) => ({
          workspaceId,
          workspaceKind: 'git-worktree',
          executionHostId: 'local',
          wslDistro: null
        })
      )
      if (incomplete) {
        throw new Error('聊天记录为只读，无法恢复工作区会话')
      }
      return
    }
    case 'getSessionRecord': {
      const store = await runtime.openAgentSessionRecordStore()
      const record = store.getRecord(request.args[0])
      return record
        ? {
            provider: record.provider,
            location: record.location,
            conversationName: record.conversationName
          }
        : null
    }
    case 'listVisibleRepos':
      return runtime.listVisibleRepos(...request.args)
    case 'deleteProjectHostSetup':
      return runtime.deleteProjectHostSetup(...request.args)
    case 'getWorktreePs':
      return runtime.parts.overview.getWorktreePs(...request.args)
    case 'addRepo':
      return runtime.addRepo(...request.args)
    case 'updateProjectHostSetup':
      return runtime.updateProjectHostSetup(...request.args)
    case 'showManagedWorktree':
      return runtime.showManagedWorktree(...request.args)
    case 'updateManagedWorktreeMeta':
      return runtime.updateManagedWorktreeMeta(...request.args)
  }
  throw new Error('任务中心请求了未知的主机操作')
}

function workerFor(runtime: Runtime, userData: string): Worker {
  const existing = workers.get(runtime)
  if (existing) {
    return existing
  }
  const worker = spawnWorkerThread(
    resolveWorkerThreadEntryPath(currentWorkerEntryLayout(__dirname), 'work-board-worker-entry.js'),
    { name: 'orca-work-board', workerData: { userData } }
  )
  workers.set(runtime, worker)
  worker.on('message', (request: HostRequest) => {
    void answerWorkBoardPort(request, () => runHostRequest(runtime, request))
  })
  const changed = (kind: 'worktrees' | 'activity' | 'git') =>
    worker.postMessage({ operation: 'boardChanged', kind })
  const stopActivity = runtime.agentTransitions.subscribeHostLists((event) => {
    if (event.kind === 'moved') {
      changed('activity')
    }
  })
  const stopChanges = runtime.onClientEvent(
    ({ type }) => {
      if (type === 'worktreesChanged' || type === 'reposChanged') {
        changed('worktrees')
      } else if (
        type === 'agentListChanged' ||
        type === 'worktreeRowsChanged' ||
        type === 'agentOrchestrationChanged'
      ) {
        changed('activity')
      } else if (type === 'gitStatusChanged') {
        changed('git')
      }
    },
    { consumesTerminalSideEffects: false }
  )
  worker.once('error', (error) => console.error('[work-board]', error))
  worker.once('exit', () => {
    stopActivity()
    stopChanges()
    workers.delete(runtime)
  })
  worker.unref()
  return worker
}

export async function readArchivedWorkspaces(
  runtime: Runtime,
  sessionId: string,
  tree: string
): Promise<string[] | null> {
  const result = await callWorkBoardWorker(
    runtime,
    getCanonicalUserDataPath(),
    'readArchivedWorkspaces',
    [sessionId, tree]
  )
  return Array.isArray(result) && result.every((id) => typeof id === 'string') ? result : null
}

export function callWorkBoardWorker(
  runtime: Runtime,
  userData: string,
  operation: string,
  args: unknown[]
): Promise<unknown> {
  return callWorkBoardPort(workerFor(runtime, userData), operation, args, undefined)
}

export function auditWithWorkBoardWorker(
  runtime: Runtime,
  userData: string,
  operation: 'runFactAudit' | 'runDataReview' | 'runPreReviewRegression',
  input: { version?: string; window?: ReviewWindow; workId?: string },
  actor: { actorType: string; threadId?: string },
  dispatch: (id: string, instruction: string) => Promise<WorkBoardSession>
): Promise<unknown> {
  return callWorkBoardPort(workerFor(runtime, userData), operation, [input, actor], dispatch)
}

export function launchWithWorkBoardWorker(
  runtime: Runtime,
  userData: string,
  id: string,
  selected: string | undefined,
  launch: (worktree: string, route: RoleRoute) => Promise<unknown>,
  reviewCompletedWork = false
): Promise<unknown> {
  return callWorkBoardPort(
    workerFor(runtime, userData),
    'openCoordinator',
    [id, selected, reviewCompletedWork],
    launch
  )
}

export async function flushWorkBoardUsage(runtime: Runtime) {
  const worker = workers.get(runtime)
  if (worker) {
    await callWorkBoardPort(worker, 'usage.flush', [], undefined)
  }
}
