import { useTranslate } from '@/i18n/use-translate'
import { useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Action, BoardDialog } from './work-board-actions'
import { boardRpc, type Item, type Choice, type Workspace } from './work-board-rpc'
import { openWorkBoardSession } from './work-board-session'
import { readWorkBoardActivity } from './work-board-activity'
import { useAppStore } from '@/store'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { openHeaderCreateComposer } from '../sidebar/worktree-list/rows/header-create-workspace-target'

export function Coordinator({ item, refresh }: { item: Item; refresh: () => Promise<void> }) {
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
        variant={item.waiting ? 'default' : 'outline'}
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
        {item.waiting
          ? t('workBoard.native.reviewRequest', 'Review request')
          : item.orcaCoordinator
            ? t('workBoard.native.resumeCoordinator', 'Resume coordinator')
            : t('workBoard.native.startCoordinator', 'Start coordinator')}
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
          <div className="grid gap-2">
            {choices.map((c) => (
              <Action key={c.key} run={() => open(c.key)}>
                {c.title} · {c.agent}
              </Action>
            ))}
          </div>
        </BoardDialog>
      )}
    </>
  )
}

export function NewWorkSession({ item, workspace }: { item: Item; workspace?: Workspace }) {
  const t = useTranslate()
  return (
    workspace &&
    !workspace.archivedAt && (
      <Action
        run={async () => {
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
              t(
                'workBoard.native.couldNotRegisterTheWorkFolder',
                'Could not register the Work folder'
              )
            )
          }
          openHeaderCreateComposer(repo, {
            pinHost: true,
            workBoard: { workId: item.id, repoId: repo.id }
          })
        }}
      >
        {t('workBoard.native.newLinkedSession', 'New linked session')}
      </Action>
    )
  )
}
type Activity = Awaited<ReturnType<typeof readWorkBoardActivity>>
export function useWorkActivity(item: Item, refresh: () => Promise<void>) {
  const [activity, setActivity] = useState<Awaited<ReturnType<typeof readWorkBoardActivity>>>(),
    [error, setError] = useState('')
  const key = item.orcaCoordinator
  useEffect(() => {
    if (!key) {
      return
    }
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const next = await readWorkBoardActivity(key!)
        if (disposed) {
          return
        }
        setActivity(next)
        setError('')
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
          setError(String(e))
        }
      } finally {
        if (!disposed) {
          timer = setTimeout(() => void read(), 5000)
        }
      }
    }
    void read()
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [item, key, refresh])
  return { activity, error }
}
export function WorkSessions({
  item,
  activity,
  error
}: {
  item: Item
  activity?: Activity
  error: string
}) {
  const t = useTranslate()
  return (
    <section className="grid gap-2">
      <h3 className="font-semibold">
        {t('workBoard.native.coordinatorAndLinkedSessions', 'Coordinator and linked sessions')}
      </h3>

      {!item.orcaSessions?.length && (
        <p className="text-xs text-muted-foreground">
          {t('workBoard.native.noSessions', 'No linked sessions')}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {item.orcaSessions?.map((s) => (
        <Action
          key={s.kind + s.sessionId}
          run={() =>
            openWorkBoardSession({
              ...s,
              dispatchId:
                activity?.workers.find((w) => w.kind === s.kind && w.sessionId === s.sessionId)
                  ?.dispatchId ?? s.dispatchId
            })
          }
        >
          {s.title}
        </Action>
      ))}
    </section>
  )
}
