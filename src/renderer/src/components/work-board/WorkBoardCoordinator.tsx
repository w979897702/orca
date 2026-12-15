import { trackBoardUsage, boardRpc, type Item, type Choice, type Workspace } from './work-board-rpc'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useTranslate } from '@/i18n/use-translate'
import { useState, useEffect, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { withBoardActionCleanup } from './work-board-actions'
import {
  byRecentSessionActivity,
  type WorkBoardSession
} from '../../../../shared/work-items/work-board-session'
import { workSessionKey } from './work-board-session'
import { readWorkBoardActivity } from './work-board-activity'
import { useAppStore } from '@/store'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { openHeaderCreateComposer } from '../sidebar/worktree-list/rows/header-create-workspace-target'

export async function newWorkSession(
  item: Item,
  workspace: Workspace,
  t: ReturnType<typeof useTranslate>
) {
  if (item.directDirectory) {
    if (!item.orcaCoordinator || !item.orcaSessions?.length) {
      return (await boardRpc('openCoordinator', { id: item.id, presentation: 'background' })).key
    }
    const worktreeId = (
      item.orcaSessions.find(
        (session) => `orca:${session.kind}:${session.sessionId}` === item.orcaCoordinator
      ) ?? item.orcaSessions[0]
    ).worktreeId
    const result = await callRuntimeRpc<{ outcome: { kind: string; sessionId: string } }>(
      { kind: 'local' },
      'agent.launch',
      {
        agent: 'antigravity',
        target: { kind: 'existing', worktree: `id:${worktreeId}` },
        surface: 'chat',
        presentation: 'background'
      }
    )
    if (result.outcome.kind !== 'structured') {
      throw new Error(
        t('workBoard.native.coordinatorSessionIsUnavailable', 'Coordinator session is unavailable')
      )
    }
    trackBoardUsage('session')
    return `orca:chat:${result.outcome.sessionId}`
  }
  const state = useAppStore.getState()
  await state.fetchRepos({ runtimeEnvironmentId: null, throwOnError: true })
  let repo = useAppStore
    .getState()
    .repos.find(
      (r) =>
        r.kind === 'folder' &&
        r.path === workspace.workspacePath &&
        getRepoExecutionHostId(r) === 'local'
    )
  repo ??=
    (await state.addNonGitFolder(workspace.workspacePath, {
      runtimeEnvironmentId: null,
      displayName: workspace.name
    })) ?? undefined
  if (!repo) {
    throw new Error(
      t('workBoard.native.couldNotRegisterTheWorkFolder', 'Could not register the Work folder')
    )
  }
  openHeaderCreateComposer(repo, {
    pinHost: true,
    workBoard: { workId: item.id, repoId: repo.id }
  })
  return undefined
}
export type WorkActivity = Awaited<ReturnType<typeof readWorkBoardActivity>>
export function useWorkActivity(item: Item, refresh: () => Promise<void>) {
  const [activity, setActivity] = useState<{ key: string; value: WorkActivity }>(),
    [error, setError] = useState<{ key: string; message: string }>()
  const key = item.orcaCoordinator
  const id = item.id
  const ended = item.status === 'done' || item.status === 'canceled'
  const ownedTrees = JSON.stringify(item.orcaWorktreeIds ?? [])
  const linked = JSON.stringify(item.orcaSessions?.map(workSessionKey).sort() ?? [])
  useEffect(() => {
    if (!key) {
      return
    }
    const owned = new Set<string>(JSON.parse(ownedTrees))
    const sessions = new Set<string>(JSON.parse(linked))
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      await withBoardActionCleanup(
        async () => {
          try {
            const next = await readWorkBoardActivity(key!)
            if (disposed) {
              return
            }
            setActivity({ key: key!, value: next })
            setError(undefined)
            if (ended) {
              return
            }
            const missing = next.workers.filter(
              (w) =>
                w.sessionId &&
                w.worktreeId &&
                owned.has(w.worktreeId) &&
                !sessions.has(`orca:${w.kind}:${w.sessionId}`)
            )
            for (const w of missing) {
              await boardRpc('sessions.link', {
                id,
                kind: w.kind === 'chat' ? 'chat' : 'terminal',
                sessionId: w.sessionId!,
                worktreeId: w.worktreeId!,
                title: w.title
              })
            }
            if (missing.length && !disposed) {
              await refresh()
            }
          } catch (e) {
            if (!disposed) {
              setError({ key: key!, message: String(e) })
            }
          }
        },
        async () => {
          if (!disposed) {
            timer = setTimeout(() => void read(), 5000)
          }
        }
      )
    }
    void read()
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [id, key, ended, linked, refresh, ownedTrees])
  return {
    activity: activity && activity.key === key ? activity.value : undefined,
    error: error && error.key === key ? error.message : ''
  }
}
export function useSessionAgents(item: Item) {
  const [agents, setAgents] = useState<Choice[]>([])
  const [readError, setReadError] = useState('')
  useEffect(() => {
    if (!item.orcaSessions?.length) {
      return
    }
    let active = true
    void boardRpc('get', { id: item.id })
      .then((result) => {
        if (active) {
          setAgents(result.sessionAgents)
          setReadError('')
        }
      })
      .catch((e) => {
        if (active) {
          setReadError(String(e))
        }
      })
    return () => {
      active = false
    }
  }, [item.id, item.version, item.orcaSessions?.length, item.orcaCoordinator])
  return { agents, readError }
}

export function workAgentName(agent?: string | null) {
  return agent === 'antigravity' ? 'Gemini' : agent === 'codex' ? 'Codex' : agent
}

export function WorkSessions({
  item,
  activity,
  agents,
  error,
  select,
  create
}: {
  item: Item
  activity?: WorkActivity
  agents: Choice[]
  error: string
  select: (session: WorkBoardSession) => void
  create: ReactNode
}) {
  const t = useTranslate()
  const sessions = item.orcaSessions?.toSorted(byRecentSessionActivity) ?? []
  return (
    <section className="min-w-0">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-xs font-semibold text-muted-foreground">
          {t('workBoard.native.linkedSessions', 'Linked execution sessions')}
        </h2>
        {create}
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {!sessions.length && (
        <p className="py-3 text-xs text-muted-foreground">
          {t('workBoard.native.noSessions', 'No linked sessions')}
        </p>
      )}
      {sessions.map((s) => {
        const worker = activity?.workers.find(
          (w) => w.kind === s.kind && w.sessionId === s.sessionId
        )
        const agent = workAgentName(
          worker?.agent ?? agents.find((a) => a.key === workSessionKey(s))?.agent
        )
        return (
          <div key={JSON.stringify([s.worktreeId, s.kind, s.sessionId])} className="border-b">
            <Button
              variant="ghost"
              className="h-auto min-h-10 w-full justify-start"
              onClick={() => select(s)}
            >
              <span
                className={`rounded px-1.5 py-0.5 text-2xs ${agent === 'Gemini' ? 'bg-callout-note/10 text-callout-note' : agent === 'Codex' ? 'bg-status-success/10 text-status-success' : 'bg-muted text-muted-foreground'}`}
              >
                {agent ||
                  (s.kind === 'terminal'
                    ? t('workBoard.native.terminal', 'Terminal')
                    : t('workBoard.native.session', 'Session'))}
              </span>
              <span className="min-w-0 flex-1 text-left whitespace-normal [overflow-wrap:anywhere]">
                {s.title}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {workSessionKey(s) === item.orcaCoordinator
                  ? t('workBoard.native.coordinator', 'Coordinator')
                  : t('workBoard.native.open', 'Open')}
              </span>
            </Button>
          </div>
        )
      })}
    </section>
  )
}
