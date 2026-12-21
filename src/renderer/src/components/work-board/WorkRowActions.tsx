import { createContext, useMemo, useContext, useState, type ReactNode } from 'react'
import { CheckCheck, Copy, Link2, ListFilter, MessagesSquare, Tag, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'
import { workPrUrls, type WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { workVersionLabel } from '../../../../shared/work-items/release-calendar'
import { workSessionKey } from './work-board-session'
import { useReleaseEnabled, WorkVersions } from './work-board-release-calendar'
import { workDocUpdates } from '../../../../shared/work-items/doc-watch'
import { acknowledgeUpdates, reviewDocumentUpdates } from './WorkBoardDocWatchBanner'
import { readWorkUnread, useWorkUnread } from './work-board-unread'
import { boardRpc, trackBoardUsage, type Item, type Workspace } from './work-board-rpc'
import { useBoardLabels } from './work-board-labels'
import { WorkBoardDeleteDialog } from './WorkBoardDeleteDialog'
import { reportWorkError as report, updateBoardItem } from './work-board-actions'
import type { useCockpitSession } from './use-cockpit-session'

const statusOrder = ['todo', 'in_progress', 'in_review', 'pending', 'done', 'canceled'] as const
type Actions = {
  spaces: Workspace[]
  refresh: () => Promise<void>
  focusSession: ReturnType<typeof useCockpitSession>['focusSession']
}
const RowActions = createContext<(Actions & { remove: (item: Item) => void }) | null>(null)

export function WorkRowActionsProvider({
  children,
  spaces,
  refresh,
  focusSession
}: Actions & { children: ReactNode }) {
  const [deleting, remove] = useState<Item>()
  const actions = useMemo(
    () => ({ refresh, focusSession, remove, spaces }),
    [refresh, focusSession, spaces]
  )
  return (
    <RowActions.Provider value={actions}>
      {children}
      {deleting && (
        <WorkBoardDeleteDialog
          item={deleting}
          refresh={refresh}
          cancel={() => remove(undefined)}
          close={() => {
            remove(undefined)
            void refresh()
          }}
        />
      )}
    </RowActions.Provider>
  )
}

export function WorkRowActions({ item, prs }: { item: Item; prs: WorkPrStatuses }) {
  const t = useTranslate()
  const actions = useContext(RowActions)!
  const releaseEnabled = useReleaseEnabled()
  const versions = useContext(WorkVersions)
  const selected = workVersionLabel(item.groupName, versions)
  const { statuses } = useBoardLabels()
  const confirm = useConfirmationDialog()
  const unread = useWorkUnread(item)
  const updates = workDocUpdates(item, item.docWatch)
  const urls = workPrUrls(item)
  const coordinator = item.orcaSessions?.find((s) => workSessionKey(s) === item.orcaCoordinator)
  function save(patch: Pick<Item, 'status'> | Pick<Item, 'groupName'>) {
    void updateBoardItem(item, patch, t, actions.refresh, prs, confirm).catch(report)
  }
  async function start() {
    trackBoardUsage('coordinator')
    if (coordinator) {
      actions.focusSession(item.id, workSessionKey(coordinator), coordinator)
      return
    }
    const { key, session } = await boardRpc('openCoordinator', {
      id: item.id,
      presentation: 'background'
    })
    await actions.refresh()
    actions.focusSession(item.id, key, session)
  }
  async function copy(text: string) {
    await window.api.ui.writeClipboardText(text)
    toast.success(t('workBoard.calendar.copied', 'Copied'))
  }
  return (
    <>
      {unread && (
        <ContextMenuItem onSelect={() => readWorkUnread(item)}>
          <CheckCheck />
          {t('activityInbox.markRead', 'Mark as read')}
        </ContextMenuItem>
      )}
      {updates.length > 0 && (
        <>
          <ContextMenuItem
            onSelect={() =>
              void reviewDocumentUpdates(
                item,
                actions.refresh,
                actions.spaces.find((s) => s.id === item.workspaceId)
              ).catch(report)
            }
          >
            <MessagesSquare />
            {t('workFirst.reviewUpdates', 'Ask coordinator to review updates')}
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => void acknowledgeUpdates(updates, actions.refresh).catch(report)}
          >
            <CheckCheck />
            {t('workFirst.syncAll', 'Mark all as synced')}
          </ContextMenuItem>
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <ListFilter />
          {t('workFirst.changeStatus', 'Change status')}
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {statusOrder.map((status) => (
            <ContextMenuItem
              key={status}
              disabled={status === item.status}
              onSelect={() => save({ status })}
            >
              {statuses[status]}
            </ContextMenuItem>
          ))}
        </ContextMenuSubContent>
      </ContextMenuSub>
      {releaseEnabled && !item.directDirectory && (
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <Tag />
            {t('workFirst.changeVersion', 'Change version')}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <div className="scrollbar-sleek max-h-72 overflow-y-auto">
              <ContextMenuItem
                disabled={!item.groupName}
                onSelect={() => save({ groupName: null })}
              >
                {t('workBoard.versionPicker.none', 'No version')}
              </ContextMenuItem>
              {versions.map(({ label, version }) => (
                <ContextMenuItem
                  key={version}
                  disabled={label === selected}
                  onSelect={() => save({ groupName: label })}
                >
                  {label}
                </ContextMenuItem>
              ))}
            </div>
          </ContextMenuSubContent>
        </ContextMenuSub>
      )}
      <ContextMenuItem
        disabled={!coordinator && ['done', 'canceled'].includes(item.status)}
        onSelect={() => void start().catch(report)}
      >
        <MessagesSquare />
        {coordinator
          ? t('workFirst.focusCoordinator', 'Focus coordinator')
          : t('workBoard.native.startCoordinator', 'Start coordinator')}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => void copy(item.identifier).catch(report)}>
        <Copy />
        {t('workFirst.copyId', 'Copy Work ID')}
      </ContextMenuItem>
      {urls.length > 0 && (
        <ContextMenuItem onSelect={() => void copy(urls.join('\n')).catch(report)}>
          <Link2 />
          {t('workFirst.copyPr', 'Copy PR links')}
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" onSelect={() => actions.remove(item)}>
        <Trash2 />
        {t('workBoard.native.deleteWork', 'Delete Work')}
      </ContextMenuItem>
    </>
  )
}
