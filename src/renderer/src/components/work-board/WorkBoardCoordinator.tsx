import { useTranslate } from '@/i18n/use-translate'
import { useState, useEffect, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { withBoardActionCleanup, Action, BoardDialog } from './work-board-actions'
import { boardRpc, type Item, type Choice, type Workspace } from './work-board-rpc'
import { openWorkBoardSession } from './work-board-session'
import { readWorkBoardActivity } from './work-board-activity'
import { useAppStore } from '@/store'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { openHeaderCreateComposer } from '../sidebar/worktree-list/rows/header-create-workspace-target'

export function Coordinator({
  item,
  refresh,
  compact,
  label
}: {
  item: Item
  refresh: () => Promise<void>
  compact?: boolean
  label?: string
}) {
  const t = useTranslate()

  const [choices, setChoices] = useState<Choice[]>()
  async function open(selected?: string) {
    const result = await boardRpc('openCoordinator', { id: item.id, selected })
    setChoices(undefined)
    await refresh()
    if (!result.session) {
      throw new Error(
        t('workBoard.native.coordinatorSessionIsUnavailable', 'Coordinator session is unavailable')
      )
    }
    await openWorkBoardSession(result.session)
  }
  if (item.status === 'done' || item.status === 'canceled') {
    return null
  }
  return (
    <>
      <Action
        size={compact ? 'xs' : 'toolbar'}
        variant={!compact || item.waiting ? 'default' : 'secondary'}
        run={async () => {
          if (!item.orcaCoordinator && item.orcaSessions?.length) {
            const rows = await boardRpc('coordinatorChoices', { id: item.id })
            if (rows.length) {
              setChoices(rows)
              return
            }
          }
          await open()
        }}
      >
        {label ??
          (item.waiting
            ? t('workBoard.native.reviewRequest', 'Review request')
            : item.orcaCoordinator
              ? t('workBoard.native.resumeCoordinator', 'Resume coordinator')
              : t('workBoard.native.startCoordinator', 'Start coordinator'))}
      </Action>
      {choices && (
        <BoardDialog
          title={t('workBoard.native.chooseACoordinatorSession', 'Choose a coordinator session')}
          description={t(
            'workBoard.native.coordinatorHint',
            'Choose a linked session or start a new coordinator.'
          )}
          footer={
            <>
              <Button variant="outline" onClick={() => setChoices(undefined)}>
                {t('workBoard.native.cancelDialog', 'Cancel')}
              </Button>{' '}
              <Action variant="default" run={() => open()}>
                {t('workBoard.native.startANewGeminiCoordinator', 'Start a new Gemini coordinator')}
              </Action>
            </>
          }
          close={() => setChoices(undefined)}
        >
          <div className="grid min-w-0 gap-2">
            {choices.map((c) => (
              <Action
                key={c.key}
                className="w-full min-w-0 justify-start overflow-hidden"
                title={`${c.title} · ${c.agent}`}
                run={() => open(c.key)}
              >
                <span className="min-w-0 truncate text-left">{c.title}</span>
                <span className="shrink-0">· {c.agent}</span>
              </Action>
            ))}
          </div>
        </BoardDialog>
      )}
    </>
  )
}

export async function newWorkSession(
  item: Item,
  workspace: Workspace,
  t: ReturnType<typeof useTranslate>
) {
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
}
type Activity = Awaited<ReturnType<typeof readWorkBoardActivity>>
export function useWorkActivity(item: Item, refresh: () => Promise<void>) {
  const [activity, setActivity] = useState<{ key: string; value: Activity }>(),
    [error, setError] = useState<{ key: string; message: string }>()
  const key = item.orcaCoordinator
  useEffect(() => {
    if (!key) {
      return
    }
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
            const missing = next.workers.filter(
              (w) =>
                w.sessionId &&
                w.worktreeId &&
                !item.orcaSessions?.some((s) => s.kind === w.kind && s.sessionId === w.sessionId)
            )
            for (const w of missing) {
              await boardRpc('sessions.link', {
                id: item.id,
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
  }, [item, key, refresh])
  return {
    activity: activity && activity.key === key ? activity.value : undefined,
    error: error && error.key === key ? error.message : ''
  }
}
export function WorkSessions({
  item,
  activity,
  error,
  refresh,
  create
}: {
  item: Item
  activity?: Activity
  error: string
  refresh: () => Promise<void>
  create: ReactNode
}) {
  const t = useTranslate()
  const [agents, setAgents] = useState<Choice[]>([])
  const [readError, setReadError] = useState('')
  const sessions = item.orcaSessions ?? []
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
  const coordinator = sessions.find((s) => `orca:${s.kind}:${s.sessionId}` === item.orcaCoordinator)
  const workers = sessions.filter((s) => s !== coordinator)
  const agentFor = (key: string) => agents.find((a) => a.key === key)?.agent
  const agentName = (agent?: string) =>
    agent === 'antigravity' ? 'Gemini' : agent === 'codex' ? 'Codex' : agent
  const coordinatorAgent = item.orcaCoordinator && agentName(agentFor(item.orcaCoordinator))
  return (
    <section className="min-w-0">
      <div className="mb-5 flex items-center justify-between gap-4 rounded-xl border bg-muted/40 px-4 py-3.5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <span
              className={`size-[7px] rounded-full ${item.waiting ? 'bg-status-warning' : 'bg-muted-foreground'}`}
            />
            {coordinatorAgent} {t('workBoard.native.coordinator', 'Coordinator')}
            {item.orcaCoordinator && (
              <>
                {' '}
                ·{' '}
                {item.waiting
                  ? t('workBoard.native.question', 'Awaiting an answer')
                  : t('workBoard.native.linked', 'Linked')}
              </>
            )}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {coordinator?.title ||
              (item.orcaCoordinator
                ? item.orcaCoordinator
                : ['done', 'canceled'].includes(item.status)
                  ? t('workBoard.native.noSessions', 'No linked sessions')
                  : t(
                      'workBoard.native.startCoordinatorHint',
                      'Start a coordinator to manage this work.'
                    ))}
          </p>
        </div>
        {coordinator && ['done', 'canceled'].includes(item.status) ? (
          <Action run={() => openWorkBoardSession(coordinator)}>
            {t('workBoard.native.enterCoordinator', 'Open coordinator')} ↗
          </Action>
        ) : (
          <Coordinator
            item={item}
            refresh={refresh}
            label={
              item.orcaCoordinator
                ? `${t('workBoard.native.enterCoordinator', 'Open coordinator')} ↗`
                : undefined
            }
          />
        )}
      </div>
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-xs font-semibold text-muted-foreground">
          {t('workBoard.native.linkedSessions', 'Linked execution sessions')}
        </h2>
        {create}
      </div>
      {(error || readError) && (
        <p role="alert" className="text-xs text-destructive">
          {error || readError}
        </p>
      )}
      {!workers.length && (
        <p className="py-3 text-xs text-muted-foreground">
          {t('workBoard.native.noSessions', 'No linked sessions')}
        </p>
      )}
      {workers.map((s) => {
        const worker = activity?.workers.find(
          (w) => w.kind === s.kind && w.sessionId === s.sessionId
        )
        const agent = agentName(worker?.agent ?? agentFor(`orca:${s.kind}:${s.sessionId}`))
        return (
          <div key={s.kind + s.sessionId} className="border-b">
            <Action
              variant="ghost"
              className="h-auto min-h-10 w-full justify-start"
              run={() =>
                openWorkBoardSession({ ...s, dispatchId: worker?.dispatchId ?? s.dispatchId })
              }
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
                {t('workBoard.native.open', 'Open')} ↗
              </span>
            </Action>
          </div>
        )
      })}
    </section>
  )
}
