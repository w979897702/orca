import { useReleaseEnabled } from './mobile-cockpit'
import { workDocUpdates, type DocWatchSnapshot } from '../../../src/shared/work-items/doc-watch'
import { canActOnDocs, useDocAction, type DocWatchAction } from './doc-watch-actions'
import { useState } from 'react'
import {
  Calendar,
  CheckCheck,
  FileDiff,
  Copy,
  ListChecks,
  Pin,
  PinOff,
  Play
} from 'lucide-react-native'
import { workFinishBlockers } from '../../../src/shared/work-items/work-finish-blockers'
import type { WorkPrStatuses } from '../../../src/shared/work-items/pr-status'
import {
  workVersionLabel,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import { ActionSheetModal, type ActionSheetAction } from '../components/sheets/ActionSheetModal'
import { useClipboardWriter } from '../platform/clipboard/clipboard'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { finishLabels } from './mobile-finish-check'
import {
  isHistory,
  WORK_BOARD_STATUSES,
  workBoardStatusLabel,
  type MobileWorkBoardItem
} from './work-board-model'
import type { WorkBoardPatch, WorkBoardWorkflowActions } from './work-board-workflow'

export default function MobileWorkQuickActions({
  item,
  docWatch,
  onDocAction,
  versions,
  pinned,
  pin,
  actions,
  prs,
  start,
  report,
  close
}: {
  item: MobileWorkBoardItem
  docWatch?: DocWatchSnapshot
  onDocAction?: DocWatchAction
  versions: ReleaseVersionEntry[]
  pinned: boolean
  pin?: (id: string) => Promise<void>
  actions?: WorkBoardWorkflowActions
  prs: WorkPrStatuses
  start: () => void
  report: (message: string) => void
  close: () => void
}) {
  const releaseEnabled = useReleaseEnabled()
  const t = useMobileTranslation()
  const clipboard = useClipboardWriter()
  const [page, setPage] = useState<'main' | 'status' | 'version' | 'finish'>('main')
  if (!releaseEnabled && page === 'version') {
    setPage('main')
  }
  const [todos, setTodos] = useState<string[]>()
  const [busy, setBusy] = useState(false)
  const locked = !actions || !item.version || !!item.stageContext?.archived
  const version = item.version
  const current = workVersionLabel(item.group, versions)
  async function save(patch: WorkBoardPatch) {
    if (!actions || busy) {
      return
    }
    setBusy(true)
    try {
      const result = await actions.update(item.id, version, patch)
      if (result.confirmation) {
        setTodos(result.confirmation)
        setPage('finish')
        return
      }
      report(result.contextSyncWarning ?? '')
      close()
    } catch (e) {
      report(String(e))
      close()
    } finally {
      setBusy(false)
    }
  }
  const statusLabel = t('workFirst.changeStatus', 'Change status')
  const versionLabel = t('workFirst.changeVersion', 'Change version')
  const updates = workDocUpdates(item, docWatch)
  const docs = useDocAction(item.id, onDocAction)
  const documentActions: ActionSheetAction[] =
    canActOnDocs(item) && updates.length
      ? [
          {
            icon: FileDiff,
            label: t('workBoard.docWatch.review', 'Ask coordinator to assess impact'),
            skipAutoClose: true,
            ...docs.control({ type: 'review' }, close)
          },
          {
            icon: CheckCheck,
            label: t('workFirst.syncAll', 'Mark all as synced'),
            skipAutoClose: true,
            ...docs.control({ type: 'ackAll', entries: updates }, close)
          }
        ]
      : []
  const main: ActionSheetAction[] = [
    {
      icon: pinned ? PinOff : Pin,
      label: pinned
        ? t('workBoard.cockpit.unpin', 'Unpin')
        : t('workBoard.cockpit.pin', 'Pin to top'),
      disabled: !pin,
      onPress: () => void pin?.(item.id)
    },
    {
      icon: ListChecks,
      label: statusLabel,
      navigates: true,
      disabled: !actions,
      skipAutoClose: true,
      onPress: () => setPage('status')
    },
    ...(releaseEnabled
      ? [
          {
            icon: Calendar,
            label: versionLabel,
            navigates: true,
            disabled: locked || isHistory(item),
            skipAutoClose: true,
            onPress: () => setPage('version')
          }
        ]
      : []),
    {
      icon: Play,
      label: item.coordinator
        ? t('workBoard.continue', 'Continue coordinator')
        : t('workBoard.start', 'Start coordinator'),
      disabled: isHistory(item),
      onPress: start
    },
    ...documentActions,
    {
      icon: Copy,
      label: t('workFirst.copyId', 'Copy Work ID'),
      onPress: () => void clipboard.writeText(item.identifier).catch((e) => report(String(e)))
    }
  ]
  const choices: ActionSheetAction[] =
    page === 'status'
      ? WORK_BOARD_STATUSES.map((status) => ({
          label: workBoardStatusLabel(status, t),
          checked: status === (item.originalStatus ?? item.status),
          skipAutoClose: true,
          onPress: () =>
            status === (item.originalStatus ?? item.status)
              ? close()
              : status === 'done'
                ? setPage('finish')
                : void save({ status })
        }))
      : page === 'version'
        ? [null, ...versions].map((entry) => ({
            label: entry?.label ?? t('workBoard.versionPicker.none', 'No version'),
            checked: (entry?.label ?? null) === current,
            skipAutoClose: true,
            onPress: () => void save({ groupName: entry?.label ?? null })
          }))
        : page === 'finish'
          ? [
              {
                label: t('workBoard.delivery.confirm', 'Confirm delivery (mark done)'),
                skipAutoClose: true,
                onPress: () => void save({ status: 'done', confirmedTodoIds: todos })
              }
            ]
          : main
  const message =
    page === 'finish'
      ? finishLabels(
          t,
          item.workflowPreset ?? 'standard',
          workFinishBlockers({ ...item, todoCount: todos?.length ?? item.todoCount }, prs)
        ).join('\n')
      : item.title
  return (
    <ActionSheetModal
      visible
      title={item.identifier}
      message={page === 'main' && docs.error ? docs.error : message}
      onClose={close}
      cancelLabel={t('common.cancel', 'Cancel')}
      actions={busy || docs.pending ? choices.map((a) => ({ ...a, disabled: true })) : choices}
    />
  )
}
