import { pendingDataReviews } from '../../../src/shared/work-items/data-review'
import {
  usePinnedCollapse,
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
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  CalendarDays,
  ListChecks,
  CircleAlert,
  Inbox,
  Plus,
  RefreshCw,
  WifiOff
} from 'lucide-react-native'
import { MobileWorkBoardFilters } from './MobileWorkBoardFilters'
import {
  MobileLoadErrorState,
  MobileNoMatchState,
  MobileOfflineState,
  MobileStateView
} from '../components/feedback/MobileStateView'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { pressedStyle } from '../theme/mobile-theme'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { MobileWorkBoardDetailSheet } from './MobileWorkBoardDetailSheet'
import { type CockpitEntry, MobileWorkBoardList } from './MobileWorkBoardList'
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

const NO_CHANGES: NonNullable<MobileWorkBoardProps['scheduleChanges']> = []

export function MobileWorkBoard({
  items: allItems,
  unreadIds,
  calendar,
  prStatuses = EMPTY_PR_STATUSES,
  scheduleUnreadCount = 0,
  scheduleChanges = NO_CHANGES,
  onRepair,
  loading,
  error,
  onRefresh,
  onChoices,
  onCreate,
  workflowActions,
  onRunFactAudit,
  onRunDataReview,
  onAckDataReview,
  dataReviewAcks,
  onOpenCoordinator,
  selectedItemId,
  onSelectItem: setSelectedItemId,
  pinnedWorkIds,
  onSetPins,
  disconnected,
  mobilePinnedCollapsed,
  onSetPinnedCollapsed,
  hostName
}: MobileWorkBoardProps) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(workBoardStylesSheet)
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
  const focusCount =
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
  const entries: CockpitEntry[] = []
  for (const group of ['pinned', 'in_review', 'in_progress', 'todo', 'pending'] as const) {
    const rows =
      group === 'pinned'
        ? pinned
        : regular.filter(
            (i) =>
              (needsDecision(i, prStatuses) ? 'in_review' : i.status) === group &&
              (!decisionsOnly || group === 'in_review')
          )
    if (rows.length) {
      entries.push({ group, count: rows.length })
      if (group !== 'pinned' || !pinnedCollapsed) {
        entries.push(...rows)
      }
    }
  }
  function details(item: MobileWorkBoardItem) {
    setSelectedItemId(item.id)
  }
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
        <View
          style={[
            styles.banner,
            errorKind === 'disconnected' ? styles.bannerOffline : styles.bannerError
          ]}
          testID="work-board-status-banner"
        >
          {errorKind === 'disconnected' ? (
            <WifiOff size={15} color={colors.statusAmber} strokeWidth={2} />
          ) : (
            <CircleAlert size={15} color={colors.statusRed} strokeWidth={2} />
          )}
          <View style={styles.bannerCopy}>
            <Text style={styles.bannerTitle} numberOfLines={1}>
              {errorKind === 'disconnected'
                ? t('workBoard.offlineTitle', 'Host disconnected')
                : t('workBoard.refreshFailed', 'Refresh failed')}
            </Text>
            <Text style={styles.bannerDetail} numberOfLines={2}>
              {error?.trim() || t('workBoard.cachedNotice', 'Showing cached data.')}
            </Text>
          </View>
          <Pressable
            onPress={onRefresh}
            disabled={loading}
            accessibilityRole="button"
            testID="work-board-banner-retry"
            style={({ pressed }) => [
              styles.retryButton,
              pressed && pressedStyle,
              loading && styles.disabled
            ]}
          >
            <Text style={styles.retryText}>
              {errorKind === 'disconnected'
                ? t('common.offline.reconnect', 'Reconnect')
                : t('common.retry', 'Retry')}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.controls}>
        <MobileWorkBoardFilters
          tools={
            <View style={styles.statusRow}>
              <NavBarButton
                icon={ListChecks}
                accessibilityLabel={t('workBoard.brief.title', 'Today’s focus')}
                badge={{ count: focusCount, color: colors.accentBlue }}
                onPress={() => setAgenda('brief')}
              />
              <NavBarButton
                icon={CalendarDays}
                accessibilityLabel={t('workBoard.calendar.title', 'Release calendar')}
                onPress={() => setAgenda('calendar')}
              />
              <NavBarButton
                icon={Plus}
                accessibilityLabel={t('workBoard.create', 'New Work')}
                disabled={disconnected}
                onPress={() => setCreating(true)}
              />
              <NavBarButton
                icon={RefreshCw}
                accessibilityLabel={t('common.refresh', 'Refresh')}
                onPress={onRefresh}
                disabled={loading}
              />
            </View>
          }
          showSearch={items.length > 0}
          query={query}
          setQuery={setQuery}
          decisionLabel={t('workBoard.decisions', 'Decisions')}
          count={regularDecisionsCount}
          decisionsOnly={decisionsOnly}
          toggle={() => setDecisionsOnly(!decisionsOnly)}
          versions={versions}
          selectedVersion={version}
          pickVersion={setVersion}
          today={today}
        />
        {!!openError && (
          <Text accessibilityRole="alert" style={styles.formError}>
            {openError}
          </Text>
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
            <MobileOfflineState
              hostName={host || null}
              message={error?.trim() || undefined}
              onReconnect={onRefresh}
              bottomInset={insets.bottom}
            />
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
            pins={pins}
            unreadIds={unreadIds}
            prs={prStatuses}
            open={(item) => void open(item)}
            details={details}
            togglePin={pendingPins || disconnected || !pinnedWorkIds ? undefined : togglePin}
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
          runDataReview={disconnected ? undefined : onRunDataReview}
          ackDataReview={disconnected ? undefined : onAckDataReview}
          runFactAudit={disconnected ? undefined : onRunFactAudit}
          close={() => setAgenda(null)}
          today={today}
          versions={versions}
          events={calendar?.events ?? []}
          decisions={decisions}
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
        prStatuses={prStatuses}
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
