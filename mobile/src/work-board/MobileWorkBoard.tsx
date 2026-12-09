import {
  readReceipts,
  readStoredPins,
  saveStored,
  EMPTY_PR_STATUSES,
  boardVersions,
  itemPrs,
  needsDecision,
  resultSignature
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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  CalendarDays,
  ListChecks,
  ChevronLeft,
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
import { NavBar } from '../components/nav-bar/NavBar'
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
  onOpenCoordinator,
  onBack,
  disconnected,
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
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [pins, setPins] = useState<string[]>(() => readStoredPins())
  const [read, setRead] = useState<Record<string, string>>(() => readReceipts())
  const [openError, setOpenError] = useState('')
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
  const decisions = items.filter((i) => needsDecision(i, prStatuses)),
    alerts = items.filter((i) => itemPrs(i, prStatuses).some(({ pr }) => pr.needsAttention))
  const focusCount =
    decisions.length +
    alerts.length +
    scheduleUnreadCount +
    versions.filter((v) => releaseCountdown(v, today)?.urgency === 'urgent').length
  const needle = query.trim().toLowerCase()
  const matching = items.filter((i) =>
    [i.title, i.identifier, i.group, i.liveSummary, ...i.repos]
      .join(' ')
      .toLowerCase()
      .includes(needle)
  )
  const pinned = pins.flatMap((id) => matching.find((i) => i.id === id) ?? [])
  const regular = matching.filter(
    (i) => !pins.includes(i.id) && (!version || normalizeVersionKey(i.group ?? '') === version)
  )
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
      entries.push({ group, count: rows.length }, ...rows)
    }
  }
  function markRead(item: MobileWorkBoardItem) {
    const next = { ...read, [item.id]: resultSignature(item) }
    setRead(next)
    saveStored('mobileWorkBoard.readResults', next)
  }
  function details(item: MobileWorkBoardItem) {
    markRead(item)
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
      markRead(item)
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
  function togglePin(id: string) {
    const next = pins.includes(id) ? pins.filter((v) => v !== id) : [id, ...pins]
    setPins(next)
    saveStored('mobileWorkBoard.pinnedWorkIds', next)
  }
  const clearFilters = () => {
    setQuery('')
    setVersion(null)
    setDecisionsOnly(false)
  }
  const host = hostName?.trim() ?? '',
    errorKind = classifyWorkBoardError(error, disconnected)
  const subtitle = [
    host,
    t('workBoard.subtitleActive', '{{count}} active', { count: items.length })
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <SafeAreaView style={styles.screen} edges={['top']} testID="mobile-work-board">
      <NavBar
        leading={
          <View style={styles.statusRow}>
            <NavBarButton
              icon={ChevronLeft}
              accessibilityLabel={t('common.back', 'Back')}
              onPress={onBack}
            />
            <NavBarButton
              icon={ListChecks}
              accessibilityLabel={t('workBoard.brief.title', 'Today’s focus')}
              badge={{ count: focusCount, color: colors.accentBlue }}
              onPress={() => setAgenda('brief')}
            />
          </View>
        }
        title={t('workBoard.title', 'Task Center')}
        subtitle={subtitle}
        trailing={
          <>
            <NavBarButton
              icon={Plus}
              accessibilityLabel={t('workBoard.create', 'New Work')}
              disabled={disconnected}
              onPress={() => setCreating(true)}
            />
            <NavBarButton
              icon={CalendarDays}
              accessibilityLabel={t('workBoard.calendar.title', 'Release calendar')}
              onPress={() => setAgenda('calendar')}
            />
          </>
        }
        refreshing={loading && items.length > 0}
      />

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
            <NavBarButton
              icon={RefreshCw}
              accessibilityLabel={t('common.refresh', 'Refresh')}
              onPress={onRefresh}
              disabled={loading}
            />
          }
          showSearch={items.length > 0}
          query={query}
          setQuery={setQuery}
          decisionLabel={t('workBoard.decisions', 'Decisions')}
          count={decisions.length}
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
            pins={pins}
            read={read}
            prs={prStatuses}
            open={(item) => void open(item)}
            details={details}
            togglePin={togglePin}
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
    </SafeAreaView>
  )
}
