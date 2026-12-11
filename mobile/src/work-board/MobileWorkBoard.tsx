import { workDocUpdates } from '../../../src/shared/work-items/doc-watch'
import { pendingDataReviews } from '../../../src/shared/work-items/data-review'
import {
  usePinnedCollapse,
  cockpitEntries,
  EMPTY_PR_STATUSES,
  boardVersions,
  itemPrs,
  searchBoardItems,
  needsDecision
} from './mobile-cockpit'
import { MobileWorkBoardAgenda } from './MobileWorkBoardAgenda'
import {
  normalizeVersionKey,
  releaseCalendarDay,
  releaseCountdown
} from '../../../src/shared/work-items/release-calendar'
import { MobileWorkBoardCreateSheet } from './MobileWorkBoardCreateSheet'
import { useEffect, useRef, useMemo, useState } from 'react'
import { View } from 'react-native'
import { Banner } from '../ui/components/Banner'
import { Badge } from '../ui/components/Badge'
import { IconButton } from '../ui/components/IconButton'
import {
  Add01Icon,
  Refresh01Icon,
  Calendar03Icon,
  CheckmarkCircle02Icon
} from '../ui/icons/icon-set'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Inbox } from 'lucide-react-native'
import { MobileWorkBoardFilters } from './MobileWorkBoardFilters'
import {
  MobileLoadErrorState,
  MobileNoMatchState,
  MobileStateView
} from '../components/feedback/MobileStateView'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiStyles } from '../ui/theme/ui-theme'
import { MobileWorkBoardDetailSheet } from './MobileWorkBoardDetailSheet'
import { MobileWorkBoardList } from './MobileWorkBoardList'
import {
  classifyWorkBoardError,
  collectGroups,
  type MobileWorkBoardProps,
  type MobileWorkBoardItem
} from './work-board-model'
import { workBoardStylesSheet } from './work-board-styles'

export {
  WORK_BOARD_ACTIVE_STATUSES,
  WORK_BOARD_HISTORY_STATUSES,
  WORK_BOARD_STATUSES,
  type MobileWorkBoardItem,
  type MobileWorkBoardPriority,
  type MobileWorkBoardProps,
  type MobileWorkBoardStatus,
  type WorkBoardCounts,
  type WorkBoardErrorKind,
  type WorkBoardGroupSection
} from './work-board-model'

import { useMobileBoardUsage, mobileUsageAction, trackMobileSearch } from './feature-usage'
const NO_CHANGES: NonNullable<MobileWorkBoardProps['scheduleChanges']> = []

export function MobileWorkBoard({
  items: allItems,
  unreadIds,
  calendar,
  prStatuses = EMPTY_PR_STATUSES,
  scheduleUnreadCount = 0,
  scheduleChanges = NO_CHANGES,
  onRepair,
  docWatch,
  onDocAction,
  loading,
  error,
  onRefresh,
  onChoices,
  onCreate,
  workflowActions,
  dataReviewAcks,
  onOpenCoordinator,
  selectedItemId,
  onSelectItem: setSelectedItemId,
  pinnedWorkIds,
  onSetPins,
  disconnected,
  mobilePinnedCollapsed,
  onSetPinnedCollapsed,
  hostName,
  ...reviewActions
}: MobileWorkBoardProps) {
  const usage = useMobileBoardUsage()
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
  const insets = useSafeAreaInsets()

  const [creating, setCreating] = useState(false)
  const [decisionsOnly, setDecisionsOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [version, setVersion] = useState<string | null>(null)
  const [agenda, setAgenda] = useState<'brief' | 'calendar' | null>(null)
  const [pendingPins, setPendingPins] = useState<string[] | null>(null)
  const pins = pendingPins ?? pinnedWorkIds ?? []
  const [openError, setOpenError] = useState('')
  const { pinnedCollapsed, togglePinned } = usePinnedCollapse(
    mobilePinnedCollapsed,
    onSetPinnedCollapsed,
    setOpenError,
    disconnected
  )
  const [opening, setOpening] = useState(false)
  const request = useRef<symbol | null>(null)
  useEffect(
    () => () => {
      request.current = null
    },
    []
  )
  const items = useMemo(
    () => allItems.filter((i) => i.status !== 'done' && i.status !== 'canceled'),
    [allItems]
  )
  const selectedItem = allItems.find((i) => i.id === selectedItemId) ?? null
  const today = releaseCalendarDay(),
    versions = boardVersions(items, calendar?.versions ?? [])
  const unpinnedItems = items.filter((i) => !pins.includes(i.id))
  const decisions = unpinnedItems.filter((i) => needsDecision(i, prStatuses)),
    alerts = unpinnedItems.filter((i) => itemPrs(i, prStatuses).some(({ pr }) => pr.needsAttention))
  const dataReviews = pendingDataReviews(calendar?.versions ?? [], dataReviewAcks ?? {}, today)
  const docItems = items.filter((item) => workDocUpdates(item, docWatch).length)
  const focusCount =
    docItems.length +
    dataReviews.length +
    decisions.length +
    alerts.length +
    scheduleUnreadCount +
    versions.filter((v) => releaseCountdown(v, today)?.urgency === 'urgent').length
  const matching = searchBoardItems(items, query)
  const pinned = pins.flatMap((id) => matching.find((i) => i.id === id) ?? [])
  const regular = matching.filter(
    (i) => !pins.includes(i.id) && (!version || normalizeVersionKey(i.group ?? '') === version)
  )
  const regularDecisionsCount = regular.filter((i) => needsDecision(i, prStatuses)).length
  const entries = cockpitEntries(pinned, pinnedCollapsed, regular, prStatuses, decisionsOnly)
  const details = mobileUsageAction(usage, 'detail', (item: MobileWorkBoardItem) =>
    setSelectedItemId(item.id)
  )
  async function open(item: MobileWorkBoardItem) {
    if (!onOpenCoordinator || disconnected || request.current) {
      return
    }
    const token = Symbol()
    request.current = token
    setOpening(true)
    setOpenError('')
    try {
      await onOpenCoordinator(item, () => request.current === token)
    } catch (e) {
      if (request.current === token) {
        setOpenError(e instanceof Error ? e.message : String(e))
      }
    } finally {
      if (request.current === token) {
        request.current = null
        setOpening(false)
      }
    }
  }
  async function togglePin(id: string) {
    if (pendingPins || !pinnedWorkIds || disconnected) {
      return
    }
    const next = pins.includes(id) ? pins.filter((v) => v !== id) : [id, ...pins]
    setPendingPins(next)
    setOpenError('')
    try {
      await onSetPins(next)
    } catch (error) {
      setOpenError(String(error))
    } finally {
      setPendingPins(null)
    }
  }
  const clearFilters = () => {
    setQuery('')
    setVersion(null)
    setDecisionsOnly(false)
  }
  const host = hostName?.trim() ?? '',
    errorKind = classifyWorkBoardError(error, disconnected)
  return (
    <View style={styles.screen} testID="mobile-work-board">
      {items.length > 0 && errorKind !== null ? (
        <View style={styles.controls} testID="work-board-status-banner">
          <Banner
            tone={errorKind === 'disconnected' ? 'warning' : 'danger'}
            title={
              errorKind === 'disconnected'
                ? t('workBoard.offlineTitle', 'Host disconnected')
                : t('workBoard.refreshFailed', 'Refresh failed')
            }
            message={error?.trim() || t('workBoard.cachedNotice', 'Showing cached data.')}
            action={
              loading
                ? undefined
                : {
                    label:
                      errorKind === 'disconnected'
                        ? t('common.offline.reconnect', 'Reconnect')
                        : t('common.retry', 'Retry'),
                    onPress: onRefresh
                  }
            }
          />
        </View>
      ) : null}

      <View style={styles.controls}>
        <MobileWorkBoardFilters
          tools={
            <View style={styles.statusRow}>
              <View>
                <IconButton
                  compact
                  variant="tonal"
                  icon={CheckmarkCircle02Icon}
                  label={t('workBoard.brief.title', 'Today’s focus')}

                  onPress={mobileUsageAction(usage, 'brief', () => setAgenda('brief'))}
                />
                <View pointerEvents="none" style={styles.badgeAnchor}>
                  <Badge count={focusCount} onIcon />
                </View>
              </View>
              <IconButton
                compact
                variant="tonal"
                icon={Calendar03Icon}
                label={t('workBoard.calendar.title', 'Release calendar')}
                onPress={mobileUsageAction(usage, 'releases', () => setAgenda('calendar'))}
              />
              <IconButton
                compact
                variant="tonal"
                icon={Add01Icon}
                label={t('workBoard.create', 'New Work')}
                disabled={disconnected}
                onPress={() => setCreating(true)}
              />
              <IconButton
                compact
                variant="tonal"
                icon={Refresh01Icon}
                label={t('common.refresh', 'Refresh')}
                onPress={onRefresh}
                disabled={loading}
              />
            </View>
          }
          showSearch={items.length > 0}
          query={query}
          setQuery={trackMobileSearch(query, usage, setQuery)}
          decisionLabel={t('workBoard.decisions', 'Decisions')}
          count={regularDecisionsCount}
          decisionsOnly={decisionsOnly}
          toggle={mobileUsageAction(usage, 'decisions', () => setDecisionsOnly(!decisionsOnly))}
          versions={versions}
          selectedVersion={version}
          pickVersion={mobileUsageAction(usage, 'version', setVersion)}
          today={today}
        />
        {!!openError && (
          <Banner
            tone="danger"
            title={t('components.nativeScreenRecovery.title', 'Something went wrong')}
            message={openError}
          />
        )}
      </View>

      <View style={styles.body}>
        {items.length === 0 ? (
          loading && !errorKind ? (
            <MobileStateView
              loading
              title={t('workBoard.loading', 'Loading board…')}
              bottomInset={insets.bottom}
            />
          ) : errorKind === 'disconnected' ? (
            <View style={styles.controls}>
              <Banner
                tone="warning"
                title={
                  host
                    ? t('common.offline.waitingFor', 'Waiting for {{host}}', { host })
                    : t('common.offline.waiting', 'Waiting for host')
                }
                message={
                  error?.trim() ||
                  t('common.offline.message', 'Check that the host is awake and Orca is running.')
                }
                action={
                  loading
                    ? undefined
                    : { label: t('common.offline.reconnect', 'Reconnect'), onPress: onRefresh }
                }
              />
            </View>
          ) : errorKind === 'error' ? (
            <MobileLoadErrorState error={error} onRetry={onRefresh} bottomInset={insets.bottom} />
          ) : (
            <MobileStateView
              icon={Inbox}
              title={t('workBoard.emptyTitle', 'No tasks yet')}
              secondaryAction={{ label: t('common.refresh', 'Refresh'), onPress: onRefresh }}
              action={{
                label: t('workBoard.create', 'New Work'),
                onPress: () => setCreating(true)
              }}
              bottomInset={insets.bottom}
            />
          )
        ) : !entries.length ? (
          <MobileNoMatchState onClear={clearFilters} bottomInset={insets.bottom} />
        ) : (
          <MobileWorkBoardList
            entries={entries}
            pinnedCollapsed={pinnedCollapsed}
            togglePinned={togglePinned}
            unreadIds={unreadIds}
            docWatch={docWatch}
            prs={prStatuses}
            open={(item) => void open(item)}
            details={details}
            loading={loading}
            onRefresh={onRefresh}
            bottomInset={insets.bottom}
            disabled={Boolean(disconnected || opening || !onOpenCoordinator)}
          />
        )}
      </View>

      {agenda && (
        <MobileWorkBoardAgenda
          mode={agenda}
          dataReviews={dataReviews}
          reviewActions={disconnected ? undefined : reviewActions}
          close={() => setAgenda(null)}
          today={today}
          versions={versions}
          events={calendar?.events ?? []}
          decisions={decisions}
          docItems={docItems}
          alerts={alerts}
          count={scheduleUnreadCount}
          changes={scheduleChanges}
          open={(id) => {
            setAgenda(null)
            const item = allItems.find((i) => i.id === id)
            if (item) {
              if (disconnected || item.status === 'done' || item.status === 'canceled') {
                details(item)
              } else {
                void open(item)
              }
            }
          }}
          filter={(key) => {
            clearFilters()
            setVersion(normalizeVersionKey(key) ?? key)
            setAgenda(null)
          }}
        />
      )}
      {creating && (
        <MobileWorkBoardCreateSheet
          groups={collectGroups(allItems).filter((g): g is string => g !== null)}
          disconnected={Boolean(disconnected)}
          onClose={() => setCreating(false)}
          onCreate={onCreate}
          onCreated={(id) => {
            setCreating(false)
            clearFilters()

            setSelectedItemId(id)
          }}
        />
      )}
      <MobileWorkBoardDetailSheet
        pinned={!!selectedItem && pins.includes(selectedItem.id)}
        togglePin={pendingPins || disconnected || !pinnedWorkIds ? undefined : togglePin}
        prStatuses={prStatuses}
        docWatch={docWatch}
        onDocAction={disconnected ? undefined : onDocAction}
        onRepair={disconnected ? undefined : onRepair}
        workflowActions={disconnected ? undefined : workflowActions}
        onChoices={onChoices}
        onOpenCoordinator={disconnected ? undefined : onOpenCoordinator}
        item={selectedItem}
        onClose={() => setSelectedItemId(null)}
      />
    </View>
  )
}
