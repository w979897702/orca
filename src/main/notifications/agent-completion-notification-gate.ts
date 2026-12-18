import { mapPushAgentState } from '../../shared/notifications/mobile-push-alert'
import { notificationAlertState } from '../../shared/notifications/notification-source-gate'
import type { NotificationDispatchRequest } from '../../shared/notifications/notification-settings-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import type {
  MobileNotificationDispatchEvent,
  MobileNotificationEvent
} from '../runtime/push/notifications/runtime-mobile-notification-controller'

const QUIET_MS = 2500
type Request = NotificationDispatchRequest | MobileNotificationDispatchEvent
type Channel = 'mobile' | 'desktop'
type Scope = { key: string; running: boolean }
type Index = Map<
  string,
  { trees: Map<string, Scope>; panes: Map<string, Scope>; sessions: Map<string, Scope> }
>
type Pending = {
  channel: Channel
  request: Request
  due: number
  resolve: (deliver: boolean) => void
  cancel?: boolean
}

async function readScopes(runtime: OrcaRuntimeService): Promise<Index> {
  const { callWorkBoardWorker } = await import('../work-board/work-board-worker-client')
  const result = await callWorkBoardWorker(
    runtime,
    getCanonicalUserDataPath(),
    'notificationScopes',
    []
  )
  if (!(result instanceof Map)) {
    throw new Error('任务中心返回的通知作用域无效')
  }
  return result
}

function hostOf(request: Request): string {
  return (
    request.executionHost ??
    request.workspaceExecutionHostId ??
    request.structuredOrigin?.scope.executionHostId ??
    'local'
  )
}

function scopeOf(hosts: Index, request: Request): Scope | undefined {
  const index = hosts.get(hostOf(request))
  if (!index) {
    return
  }
  const paneKey = request.paneKey ?? ''
  const session =
    request.structuredOrigin?.sessionId ??
    paneKey.split(':')[0].replace(/^structured-agent-session-/, '')
  return (
    index.sessions.get(session) ??
    index.panes.get(paneKey) ??
    index.trees.get(request.worktreeId ?? request.structuredOrigin?.scope.workspaceId ?? '')
  )
}

const gates = new WeakMap<OrcaRuntimeService, AgentCompletionNotificationGate>()

export function completionGate(runtime: OrcaRuntimeService): AgentCompletionNotificationGate {
  let gate = gates.get(runtime)
  if (!gate) {
    gate = new AgentCompletionNotificationGate(runtime)
    gates.set(runtime, gate)
  }
  return gate
}

export class AgentCompletionNotificationGate {
  private readonly pending = new Set<Pending>()
  private timer?: NodeJS.Timeout
  private unsubscribe?: () => void
  private index?: Index
  private checking?: Promise<Index>
  private changedDuringCheck = false

  constructor(private readonly runtime: OrcaRuntimeService) {}

  subscribePush(enqueue: (event: MobileNotificationEvent) => void): () => void {
    let stopped = false
    const stop = this.runtime.onNotificationDispatched((event) => {
      if (event.type === 'dismiss') {
        this.dismiss(event.notificationId)
        enqueue(event)
        return
      }
      this.observeInput('mobile', event)
      const pending = event.desktopAllowed !== false && this.defer('mobile', event)
      if (!pending) {
        enqueue(event)
        return
      }
      void pending.then((deliver) => {
        if (deliver && !stopped) {
          enqueue(event)
        }
      })
    })
    return () => {
      stopped = true
      stop()
      this.dispose('mobile')
    }
  }

  willDefer(request: Request): boolean {
    return (
      Boolean(request.worktreeId || request.structuredOrigin || request.paneKey) &&
      mapPushAgentState(request.source, notificationAlertState(request)) === 'finished'
    )
  }

  observeInput(channel: Channel, request: Request): void {
    if (
      this.pending.size &&
      (request.worktreeId || request.structuredOrigin || request.paneKey) &&
      mapPushAgentState(request.source, notificationAlertState(request)) === 'needs-input'
    ) {
      // 保留到达顺序，跨工作树的提问也能撤销先前的完成消息。
      this.pending.add({ channel, request, due: 0, resolve: () => {}, cancel: true })
      this.apply()
    }
  }

  defer(channel: Channel, request: Request): Promise<boolean> | undefined {
    if (!this.willDefer(request)) {
      return
    }
    return new Promise((resolve) => {
      this.pending.add({ channel, request, resolve, due: Date.now() + QUIET_MS })
      this.subscribe()
      void this.check()
    })
  }

  dismiss(id: string): void {
    for (const entry of this.pending) {
      if (!entry.cancel && entry.request.notificationId === id) {
        this.finish(entry, false)
      }
    }
    this.schedule()
  }

  dispose(channel?: Channel): void {
    for (const entry of this.pending) {
      if (!channel || channel === entry.channel) {
        this.finish(entry, false)
      }
    }
    this.schedule()
  }

  private subscribe(): void {
    if (this.unsubscribe) {
      return
    }
    const stopMoves = this.runtime.agentTransitions.subscribeHostLists((event) => {
      if (event.kind === 'moved') {
        this.changed(
          this.index &&
            scopeOf(this.index, {
              source: 'agent-task-complete',
              worktreeId: event.workspace.worktreeId,
              workspaceExecutionHostId: event.workspace.sshHostId,
              paneKey: event.paneKey
            })
        )
      }
    })
    // 侧栏没有订阅端时不发布 sidebarInputsChanged，终端退出仍会刷新活动数据。
    const activity = this.runtime.sidebarFacts?.workspaceActivityFacts
    const stopActivity = activity?.onWorkspaceRefreshed(() => this.changed())
    const stopChanges = this.runtime.onClientEvent(
      ({ type }) => {
        if (
          type === 'agentListChanged' ||
          type === 'worktreeRowsChanged' ||
          type === 'sidebarInputsChanged' ||
          type === 'agentOrchestrationChanged' ||
          type === 'worktreesChanged' ||
          type === 'reposChanged'
        ) {
          this.changed()
        }
      },
      { consumesTerminalSideEffects: false }
    )
    this.unsubscribe = () => {
      stopMoves()
      stopActivity?.()
      stopChanges()
    }
  }

  private changed(scope?: Scope): void {
    if (this.checking) {
      this.changedDuringCheck = true
    }
    for (const entry of this.pending) {
      // 无工作区标识的广播只唤醒静默等待项，避免其他工作区持续刷新导致饥饿。
      if (
        scope
          ? this.index && scopeOf(this.index, entry.request)?.key === scope.key
          : entry.due === Infinity
      ) {
        entry.due = Date.now() + QUIET_MS
      }
    }
    this.schedule()
  }

  private async check(): Promise<void> {
    if (this.checking) {
      return
    }
    const read = readScopes(this.runtime)
    this.checking = read
    this.changedDuringCheck = false
    const started = Date.now()
    try {
      const index = await read
      if (this.checking === read && !this.changedDuringCheck) {
        this.index = index
      }
    } catch (error) {
      console.warn('[notifications] 读取运行态失败，放行完成通知', error)
      if (this.checking === read) {
        this.apply(Infinity)
      }
    } finally {
      if (this.checking === read) {
        this.checking = undefined
        if (this.changedDuringCheck) {
          // 快照读取期间可能刚派出新工作树，等状态稳定后再判断。
          for (const entry of this.pending) {
            if (entry.due <= started) {
              entry.due = Date.now() + QUIET_MS
            }
          }
          this.schedule()
        } else {
          this.apply(started)
        }
      }
    }
  }

  // 同一轮快照内按抵达顺序合并两个通道。读取期间发生的撤销也必须先于放行生效。
  private apply(checkedAt = 0): void {
    const groups = new Map<string, Map<Channel, Pending>>()
    for (const entry of this.pending) {
      const scope = this.index && scopeOf(this.index, entry.request)
      if (!scope && !checkedAt) {
        continue
      }
      const { worktreeId, structuredOrigin, paneKey } = entry.request
      const key =
        scope?.key ??
        `unknown:${JSON.stringify([hostOf(entry.request), worktreeId ?? structuredOrigin?.scope.workspaceId ?? paneKey])}`
      const group = groups.get(key) ?? new Map<Channel, Pending>()
      groups.set(key, group)
      if (entry.cancel) {
        for (const previous of group.values()) {
          this.finish(previous, false)
        }
        group.clear()
        this.finish(entry, false)
        continue
      }
      const previous = group.get(entry.channel)
      if (previous) {
        this.finish(previous, false)
      }
      group.set(entry.channel, entry)
    }

    for (const group of groups.values()) {
      const entries = [...group.values()]
      const due = Math.max(...entries.map((entry) => (entry.due === Infinity ? 0 : entry.due)))
      for (const entry of entries) {
        const scope = this.index && scopeOf(this.index, entry.request)
        if (!scope || checkedAt === Infinity) {
          this.finish(entry, true)
        } else if (due > checkedAt) {
          entry.due = due
        } else if (due && !scope.running) {
          this.finish(entry, true)
        } else if (due) {
          entry.due = Infinity
        }
      }
    }
    this.schedule()
  }

  private finish(entry: Pending, deliver: boolean): void {
    this.pending.delete(entry)
    entry.resolve(deliver)
  }

  private schedule(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.pending.size) {
      this.checking = undefined
      this.unsubscribe?.()
      this.unsubscribe = undefined
      this.index = undefined
      return
    }
    const due = Math.min(...Array.from(this.pending, (entry) => entry.due))
    if (Number.isFinite(due) && !this.checking) {
      this.timer = setTimeout(() => void this.check(), Math.max(0, due - Date.now()))
      this.timer.unref()
    }
  }
}
