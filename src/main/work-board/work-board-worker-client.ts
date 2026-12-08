import type { MessagePort, Worker } from 'node:worker_threads'
import type { RpcContext } from '../runtime/rpc/core'
import type { RoleRoute } from '../../shared/work-items/role-routing'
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
  | { [K in HostOperation]: { operation: K; args: Parameters<Runtime[K]> } }[HostOperation]
  | { operation: 'getSessionRecord'; args: [string] }
)

async function runHostRequest(runtime: Runtime, request: HostRequest) {
  switch (request.operation) {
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
      return runtime.getWorktreePs(...request.args)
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
  worker.once('error', (error) => console.error('[work-board]', error))
  worker.once('exit', () => {
    workers.delete(runtime)
  })
  worker.unref()
  return worker
}

export function callWorkBoardWorker(
  runtime: Runtime,
  userData: string,
  operation: string,
  args: unknown[]
): Promise<unknown> {
  return callWorkBoardPort(workerFor(runtime, userData), operation, args, undefined)
}

export function launchWithWorkBoardWorker(
  runtime: Runtime,
  userData: string,
  id: string,
  selected: string | undefined,
  launch: (worktree: string, route: RoleRoute) => Promise<unknown>
): Promise<unknown> {
  return callWorkBoardPort(workerFor(runtime, userData), 'openCoordinator', [id, selected], launch)
}
