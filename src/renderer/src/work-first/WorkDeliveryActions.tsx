import { useLayoutEffect, useRef, useState } from 'react'
import { GitPullRequestArrow } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogFooter,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { useWorktreeById } from '@/store/workspaces/selection/use-selected-worktree'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { openPullRequestTab } from '@/lib/source-control/review/pull-request-tab'
import { fillDeliveryDraft } from '@/components/native-chat/composer/editor/use-chat-assist'
import type { Item } from '@/components/work-board/work-board-rpc'
import { workSessionKey } from '../../../shared/work-items/work-board-session'
import { workPrStatus, workPrUrls, type WorkPrStatuses } from '../../../shared/work-items/pr-status'
import type { DeliveryPush } from '../../../shared/git/remotes/delivery-push'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { openChanges } from './code-sidebar-adapter'
import { useWorkPreference } from './work-preferences'
import { locateWork, type WorkLocation } from './work-tab-memory'
import {
  readDelivery,
  recheck,
  changed,
  selectDelivery,
  suggestDeliveryPr,
  type Target
} from './delivery-target'

type Props = {
  item: Item
  workspace: string | null
  primary: string | null
  prs: WorkPrStatuses
  focusLocation: (location: WorkLocation) => void
  openDelivery: () => void
}
function Repository({ id, choose }: { id: string; choose: () => void }) {
  const tree = useWorktreeById(id)
  const repo = useRepoById(tree?.repoId ?? null)
  if (!tree || !repo || isFolderRepo(repo)) {
    return null
  }
  return (
    <DropdownMenuItem onSelect={choose}>
      {repo.displayName} · {tree.branch.replace(/^refs\/heads\//, '')} · {tree.path}
    </DropdownMenuItem>
  )
}
export function WorkDeliveryActions(props: Props) {
  const enabled = useWorkPreference('delivery')
  if (!enabled) {
    return null
  }
  return (
    <Actions
      key={JSON.stringify([props.item.id, props.workspace, props.item.orcaCoordinator])}
      {...props}
    />
  )
}
function Actions({ item, workspace, primary, focusLocation, prs, openDelivery }: Props) {
  const t = useTranslate()
  const [pending, setPending] = useState<{ target: Target; push: DeliveryPush } | null>(null)
  const tree = useWorktreeById(workspace)
  const repo = useRepoById(tree?.repoId ?? null)
  const current = useRef(0)
  const code = useAppStoreFields(
    ['workDrawerOpen', 'workDrawerSection', 'rightSidebarTab'],
    (s) =>
      s.workDrawerOpen && s.workDrawerSection === 'code' && s.rightSidebarTab === 'source-control'
  )
  useLayoutEffect(
    () => () => {
      current.current++
      selectDelivery()
    },
    []
  )
  useLayoutEffect(() => {
    if (!code) {
      selectDelivery()
    }
  }, [code])
  const sessions = item.orcaSessions ?? []
  const coordinator = sessions.find(
    (s) => s.kind === 'chat' && workSessionKey(s) === item.orcaCoordinator
  )
  const other = [
    ...new Set([primary, ...(item.orcaWorktreeIds ?? []), ...sessions.map((s) => s.worktreeId)])
  ].filter((id): id is string => !!id && id !== workspace)
  const valid = workspace && tree && repo && !isFolderRepo(repo)
  if (!valid && !other.length) {
    return null
  }
  const label = t('workFirst.actions', 'Delivery actions')
  const pushLabel = t('workFirst.push', 'Push')
  const urls = workPrUrls(item)
  const title = valid
    ? `${repo.displayName} · ${tree.branch.replace(/^refs\/heads\//, '')} · ${tree.path}`
    : label
  function run(
    action: (target: Target, live: () => boolean) => void | Promise<void>,
    expected?: Target
  ) {
    if (!workspace) {
      return
    }
    const seq = ++current.current
    const live = () => current.current === seq
    void (async () => {
      const original = expected ?? (await readDelivery(item.id, workspace))
      const next = await recheck(original)
      if (live()) {
        await action(next, live)
      }
    })().catch((error) => {
      if (live()) {
        toast.error(String(error).includes('DELIVERY_TARGET_CHANGED') ? changed() : String(error))
        openChanges(workspace)
      }
    })
  }
  function composer(kind: 'commit' | 'pr') {
    run((target, live) => {
      openChanges(target.context.worktreeId)
      selectDelivery({
        kind,
        target,
        onCreated: (url) => {
          if (live()) {
            suggestDeliveryPr(item.id, url)
            openDelivery()
          }
        }
      })
      const focus = () => {
        if (!live()) {
          return
        }
        const id = CSS.escape(target.context.worktreeId)
        const input = document.querySelector<HTMLElement>(
          kind === 'commit'
            ? `[data-work-commit="${id}"] textarea:enabled`
            : `[data-work-pr="${id}"] input:enabled`
        )
        if (input) {
          input.focus()
          return
        }
        if (performance.now() < until) {
          requestAnimationFrame(focus)
        }
      }
      const until = performance.now() + 3000
      requestAnimationFrame(focus)
    })
  }
  function draft(target: Target) {
    if (!coordinator) {
      return
    }
    const checks = urls.map((url) => {
      const pr = workPrStatus(url, prs)
      return [url, pr?.state, pr?.ciState, pr?.reviewState, ...(pr?.failedChecks ?? [])]
        .filter(Boolean)
        .join(' · ')
    })
    const text = [
      `${item.identifier} · ${item.title}`,
      `${target.name} · ${target.branch} · ${target.head}`,
      ...checks,
      item.deliverySummary?.reviewSummary,
      ...(item.deliverySummary?.risks ?? []),
      ...(item.waitingPrompts ?? []).map(
        (p) => p.summary || t('workBoard.native.waitingReply', 'Awaiting reply')
      ),
      item.waiting && !item.waitingPrompts?.length
        ? t('workBoard.calendar.awaitingDecision', 'Awaiting decision')
        : null
    ]
      .filter(Boolean)
      .join('\n')
    if (!fillDeliveryDraft(coordinator.sessionId, coordinator.worktreeId, text)) {
      toast.info(t('workFirst.empty', 'Open the coordinator chat with an empty draft.'))
    }
  }
  function confirm() {
    if (!pending) {
      return
    }
    setPending(null)
    run(async (target) => {
      const { context, pushTarget } = target
      await appStoreActions.pushBranch(
        context.worktreeId,
        context.worktreePath,
        pending.push.publish,
        context.connectionId,
        pushTarget,
        { runtimeTarget: context.target, deliveryProof: pending.push.proof }
      )
    }, pending.target)
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-sm"
            variant="ghost"
            className="shrink-0"
            aria-label={label}
            title={title}
          >
            <GitPullRequestArrow />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent data-work-popup="" align="end" className="max-w-sm">
          {valid && (
            <>
              <DropdownMenuLabel className="break-all">{title}</DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={() =>
                  run(({ context, entries, host }) =>
                    appStoreActions.openAllDiffs(
                      context.worktreeId,
                      context.worktreePath,
                      undefined,
                      undefined,
                      entries,
                      { executionHostId: host }
                    )
                  )
                }
              >
                {t('workFirst.diff', 'Combined diff')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  run(({ context, entries, host }) => {
                    const conflicts = entries.flatMap((e) =>
                      e.conflictStatus === 'unresolved' && e.conflictKind
                        ? [{ path: e.path, conflictKind: e.conflictKind }]
                        : []
                    )
                    if (conflicts.length) {
                      appStoreActions.openConflictReview(
                        context.worktreeId,
                        context.worktreePath,
                        conflicts,
                        'live-summary',
                        { executionHostId: host }
                      )
                    } else {
                      openChanges(context.worktreeId)
                    }
                  })
                }
              >
                {t('workFirst.conflicts', 'Review conflicts')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => composer('commit')}>
                {t(
                  'auto.components.right.sidebar.source.control.primary.action.ed93b4f14f',
                  'Commit'
                )}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  run(async (target, live) => {
                    if (target.host !== 'local' || !window.api.git.deliveryPush) {
                      openChanges(target.context.worktreeId)
                      return
                    }
                    const push = await window.api.git.deliveryPush({
                      worktreePath: target.context.worktreePath,
                      pushTarget: target.pushTarget
                    })
                    if (push.head !== target.head || push.branch !== target.branch) {
                      throw new Error(changed())
                    }
                    if (live()) {
                      setPending({ target, push })
                    }
                  })
                }
              >
                {pushLabel}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => composer('pr')}>
                {t('workFirst.create', 'Create PR')}
              </DropdownMenuItem>
              {!!urls.length && (
                <DropdownMenuItem
                  onSelect={() =>
                    run(({ context }) => {
                      if (!openPullRequestTab(context.worktreeId)) {
                        openDelivery()
                      }
                    })
                  }
                >
                  {t('workFirst.review', 'Open PR for review')}
                </DropdownMenuItem>
              )}
              {coordinator && (
                <DropdownMenuItem onSelect={() => run(draft)}>
                  {t('workFirst.draft', 'Draft delivery summary for {{name}}', {
                    name: coordinator.title
                  })}
                </DropdownMenuItem>
              )}
            </>
          )}
          {!!other.length && (
            <>
              <DropdownMenuSeparator />
              {other.map((id) => (
                <Repository
                  key={id}
                  id={id}
                  choose={() => focusLocation(locateWork(item.id, id))}
                />
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={!!pending}
        onOpenChange={(v) => {
          if (!v) {
            setPending(null)
          }
        }}
      >
        {pending && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {pending.push.publish ? t('workFirst.publish', 'Publish branch') : pushLabel}
              </DialogTitle>
              <DialogDescription className="break-all">
                {item.identifier} · {pending.target.name} · {pending.target.host} ·{' '}
                {pending.target.context.worktreePath}
                <br />
                {pending.push.branch} @ {pending.push.head} → {pending.push.remote}/
                {pending.push.destination}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setPending(null)}>
                {t(
                  'auto.components.right.sidebar.source.control.discard.dialog.3bc61dc989',
                  'Cancel'
                )}
              </Button>
              <Button onClick={confirm}>{pushLabel}</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
