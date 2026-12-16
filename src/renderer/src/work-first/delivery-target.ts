import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { displayedBoardWorkspace } from '@/lib/workspace/activation/work-board-host'
import {
  gitOperationExecutionHostId,
  resolveGitOperationTarget
} from '@/store/slices/editor/git/git-operation-target'
import { getRuntimeGitStatus } from '@/runtime/source-control/git/runtime-git-status-client'
import { getRepoExecutionHostId } from '../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { locateWork } from './work-tab-memory'

export const changed = () =>
  translate('workFirst.changed', 'Delivery target changed. Refresh and try again.')
function resolve(work: string, id: string) {
  const state = useAppStore.getState()
  const { host } = locateWork(work, id)
  if (
    !host ||
    displayedBoardWorkspace(state) !== id ||
    host !== state.activeWorkspaceExecutionHostId
  ) {
    throw new Error(changed())
  }
  const tree = state.getKnownWorktreeById(id, host)
  const repo = state.repos.find((r) => r.id === tree?.repoId && getRepoExecutionHostId(r) === host)
  const target = resolveGitOperationTarget(state, id)
  if (
    !tree ||
    !repo ||
    isFolderRepo(repo) ||
    gitOperationExecutionHostId(target, repo.connectionId) !== host
  ) {
    throw new Error(changed())
  }
  const context = {
    worktreeId: id,
    worktreePath: tree.path,
    target,
    connectionId: repo.connectionId ?? undefined
  }
  return { work, host, repo: repo.id, name: repo.displayName, context, pushTarget: tree.pushTarget }
}

export async function readDelivery(work: string, id: string) {
  const target = resolve(work, id)
  const status = await getRuntimeGitStatus(target.context, {
    admissionTier: 'interactive',
    includeLineStats: true,
    bypassEffectiveUpstreamNegativeCache: true
  })
  const branch = status.branch?.replace(/^refs\/heads\//, '')
  if (!branch || !status.head || JSON.stringify(resolve(work, id)) !== JSON.stringify(target)) {
    throw new Error(changed())
  }
  return {
    ...target,
    branch,
    head: status.head,
    entries: status.entries,
    key: JSON.stringify([target, branch, status.head])
  }
}
export type Target = Awaited<ReturnType<typeof readDelivery>>
export async function recheck(target: Target) {
  const next = await readDelivery(target.work, target.context.worktreeId)
  if (next.key !== target.key) {
    throw new Error(changed())
  }
  return next
}

type Intent = { target: Target; kind: 'commit' | 'pr'; onCreated: (url: string) => void }
let active: Intent | undefined
const listeners = new Set<() => void>()
function watch(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}
export function selectDelivery(intent?: Intent) {
  active = intent
  for (const notify of listeners) {
    notify()
  }
}
export function useCommitDraft(id?: string | null) {
  return useSyncExternalStore(
    watch,
    () => !!active && active.kind === 'commit' && active.target.context.worktreeId === id,
    () => false
  )
}
export function deliveryFor(id: string) {
  return active?.target.context.worktreeId === id ? active : undefined
}
export async function verifyIntent(intent: Intent, path: string, branch?: string) {
  try {
    const next = await recheck(intent.target)
    if (
      active !== intent ||
      next.context.worktreePath !== path ||
      (branch && branch !== next.branch)
    ) {
      throw new Error(changed())
    }
    return true
  } catch {
    toast.error(changed())
    return false
  }
}
const pendingUrls = new Map<string, string>()
export function suggestDeliveryPr(work: string, url: string) {
  if (/^https?:\/\//i.test(url) && URL.canParse(url)) {
    pendingUrls.set(work, url)
  }
}
export function proposedUrls(work: string, existing: string) {
  const url = pendingUrls.get(work)
  return url && !existing.split('\n').includes(url)
    ? [existing, url].filter(Boolean).join('\n')
    : existing
}
export function finishDelivery(work: string) {
  pendingUrls.delete(work)
}

export function completeDelivery(intent: Intent | undefined, url: string) {
  if (intent && active === intent) {
    intent.onCreated(url)
    selectDelivery()
  }
}
