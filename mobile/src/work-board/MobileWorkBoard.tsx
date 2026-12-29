import { MobileBoardTools } from './MobileBoardTools'
import {
  ReleaseManagement,
  useBoardFilters,
  useMobileCockpit,
  sourceWarning,
  usePinnedCollapse,
  EMPTY_PR_STATUSES
} from './mobile-cockpit'
import { MobileWorkBoardAgenda } from './MobileWorkBoardAgenda'
import { normalizeVersionKey } from '../../../src/shared/work-items/release-calendar'
import { MobileWorkBoardCreateSheet } from './MobileWorkBoardCreateSheet'
import { workWaitingRows } from '../../../src/shared/work-items/work-board-session'
import { MobileWaitingList, useOpenWorkSession } from './MobileWaitingList'
import { MobileBoardSyncStatus } from './MobileBoardSyncStatus'
import { useBoardPage } from './use-board-page'
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { Banner } from '../ui/components/Banner'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Inbox } from 'lucide-react-native'
import { MobileWorkBoardFilters } from './MobileWorkBoardFilters'
import {
  MobileLoadErrorState,
  MobileNoMatchState,
  MobileStateView
} from '../components/feedback/MobileStateView'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import { workThemes } from './work-theme'
import { UiThemeContext, useUiStyles } from '../ui/theme/ui-theme'
import { MobileWorkBoardDetailSheet } from './MobileWorkBoardDetailSheet'
import { MobileWorkBoardList } from './MobileWorkBoardList'
import {
  isHistory,
  classifyWorkBoardError,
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
const NO_PINS: string[] = []
const NO_CHANGES: NonNullable<MobileWorkBoardProps['scheduleChanges']> = []

export function MobileWorkBoard(props: MobileWorkBoardProps) {
  const theme = workThemes[useMobileColorScheme()]
  return (
    <UiThemeContext.Provider value={theme}>
      <ReleaseManagement.Provider value={props.releaseManagementEnabled ?? true}>
        <WorkBoardContent {...props} />
      </ReleaseManagement.Provider>
    </UiThemeContext.Provider>
  )
}

function WorkBoardContent({
  releaseManagementEnabled: releaseEnabled = true,
  items: allItems,
  unreadIds,
  calendar,
  myOpenPrs,
  onRefreshPrs,
  prStatuses = EMPTY_PR_STATUSES,
  scheduleUnreadCount = 0,
  scheduleChanges = NO_CHANGES,
  onRepair,
  docWatch,
  sourceHealth,
  onDocAction,
  loading,
  syncing,
  onOpenChanges,
  error,
  onPage,
  onRefresh,
  onChoices,
  onCreate,
  workflowActions,
  dataReviewAcks,
  dataReviewDispatches,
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

  const [menuId, setMenuId] = useState<string>()
  const menuItem = menuId && allItems.find((i) => i.id === menuId)
  const [creating, setCreating] = useState(false)
  const [history, setHistory] = useState(false)
  const [decisionsOnly, setDecisionsOnly] = useState(false)
  const [query, setQuery] = useState('')
  const { version, setVersion, agenda, setAgenda } = useBoardFilters()
  const [pendingPins, setPendingPins] = useState<string[] | null>(null)
  const pins = pendingPins ?? pinnedWorkIds ?? NO_PINS
  const [openError, setOpenError] = useState('')
  const { pinnedCollapsed, togglePinned } = usePinnedCollapse(
    mobilePinnedCollapsed,
    onSetPinnedCollapsed,
    setOpenError,
    disconnected
  )
  const { open, disabled, fallback } = useOpenWorkSession(
    onOpenCoordinator,
    disconnected || syncing,
    setOpenError
  )

  const { selectedItem, loadMore } = useBoardPage({
    items: allItems,
    history,
    query,
    version,
    selectedItemId,
    onPage,
    disconnected
  })
  const sourceError = sourceWarning(sourceHealth)
  const focusChanges = useMemo(
    () =>
      !releaseEnabled
        ? NO_CHANGES
        : scheduleChanges.filter(({ workItemId }) => !workItemId || !pins.includes(workItemId)),
    [scheduleChanges, pins, releaseEnabled]
  )
  const { today, versionOptions, brief, entries, filteredDecisionsCount, historyCount } =
    useMobileCockpit({
      items: allItems,
      calendar: releaseEnabled ? calendar : undefined,
      prStatuses,
      docWatch,
      dataReviewAcks,
      dataReviewDispatches,
      scheduleUnreadCount: !releaseEnabled
        ? 0
        : scheduleChanges.length
          ? focusChanges.length
          : scheduleUnreadCount,
      query,
      pins,
      version,
      decisionsOnly,
      pinnedCollapsed,
      history
    })
  const details = mobileUsageAction(usage, 'detail', (item: MobileWorkBoardItem) =>
    setSelectedItemId(item.id)
  )
  const waitingRows = useMemo(() => workWaitingRows(allItems, pins), [allItems, pins])
  const renderWaitingList = (rows: typeof waitingRows) =>
    rows.length ? (
      <MobileWaitingList
        rows={rows}
        disabled={disabled}
        version={version}
        onOpen={(item, targetSession) => {
          setAgenda(null)
          void open(item, { targetSession })
        }}
      />
    ) : null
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
      {!!allItems.length && (
        <MobileBoardSyncStatus {...{ syncing, loading, error, errorKind, onRefresh }} />
      )}
      <View style={styles.controls}>
        <MobileWorkBoardFilters
          documents={{ count: brief.allDocUpdates.length, open: () => setAgenda('docs') }}
          tools={
            <MobileBoardTools
              {...{ loading, disconnected, onRefresh, setAgenda }}
              create={() => setCreating(true)}
              prCount={myOpenPrs?.issueCount ?? 0}
              focusCount={brief.totalFocusCount}
            />
          }
          showSearch={allItems.length > 0}
          {...{ history, historyCount, query, today, decisionsOnly }}
          toggleHistory={() => {
            setHistory(!history)
            setDecisionsOnly(false)
          }}
          setQuery={trackMobileSearch(query, usage, setQuery)}
          decisionLabel={t('workBoard.decisions', 'Decisions')}
          count={filteredDecisionsCount}
          toggle={mobileUsageAction(usage, 'decisions', () => {
            setDecisionsOnly(!decisionsOnly)
            setHistory(false)
          })}
          versions={versionOptions}
          selectedVersion={version}
          pickVersion={mobileUsageAction(usage, 'version', setVersion)}
        />
        {!!sourceError && (
          <Banner
            tone="warning"
            title={t('workBoard.refreshFailed', 'Refresh failed')}
            message={sourceError}
          />
        )}
        {!!openError && (
          <Banner
            tone="danger"
            title={t('components.nativeScreenRecovery.title', 'Something went wrong')}
            message={openError}
            action={
              fallback && !disabled
                ? { label: t('workBoard.continue', 'Continue coordinator'), onPress: fallback }
                : undefined
            }
          />
        )}
      </View>

      <View style={styles.body}>
        {allItems.length === 0 ? (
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
        ) : !entries.length && !waitingRows.length ? (
          <MobileNoMatchState onClear={clearFilters} bottomInset={insets.bottom} />
        ) : (
          <MobileWorkBoardList
            more={history && !loading ? loadMore : undefined}
            waitingList={renderWaitingList(waitingRows)}
            {...{ entries, pinnedCollapsed, togglePinned, unreadIds, docWatch, versionOptions }}
            prs={prStatuses}
            open={(item) => void open(item)}
            quickActions={disconnected || syncing ? undefined : (i) => setMenuId(i.id)}
            {...{ details, loading, onRefresh }}
            bottomInset={insets.bottom}
            disabled={disabled}
          />
        )}
      </View>

      {agenda && (
        <MobileWorkBoardAgenda
          key={agenda}
          mode={agenda}
          items={allItems}
          onDocAction={disconnected || syncing ? undefined : onDocAction}
          {...{ myOpenPrs, onRefreshPrs }}
          {...{ brief, today, versions: versionOptions, docWatch, sourceError }}
          waitingList={renderWaitingList(waitingRows.filter((row) => !row.pinned))}
          reviewActions={disconnected ? undefined : reviewActions}
          close={() => setAgenda(null)}
          events={calendar?.events ?? []}
          count={brief.scheduleChanges.count}
          changes={focusChanges}
          open={(work, target) => {
            setAgenda(null)
            const item = typeof work === 'string' ? allItems.find((i) => i.id === work) : work
            if (!item) {
              return
            }
            if (
              target === 'details' ||
              disconnected ||
              isHistory(item) ||
              (agenda === 'prs' && !item.coordinator)
            ) {
              details(item)
            } else {
              void open(
                item,
                target === 'session' || agenda === 'prs' ? { focusCoordinator: true } : undefined
              )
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
          versionOptions={versionOptions}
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
        menu={
          menuItem && !disconnected && !syncing
            ? {
                item: menuItem,
                docWatch,
                onDocAction,
                pinned: pins.includes(menuItem.id),
                pin: pinnedWorkIds && !pendingPins ? togglePin : undefined,
                versions: versionOptions,
                actions: workflowActions,
                prs: prStatuses,
                close: () => setMenuId(undefined),
                report: setOpenError,
                start: () => void open(menuItem, { focusCoordinator: true })
              }
            : undefined
        }
        pinned={!!selectedItem && pins.includes(selectedItem.id)}
        togglePin={pendingPins || disconnected || !pinnedWorkIds ? undefined : togglePin}
        {...{ prStatuses, docWatch, versionOptions, onChoices, onOpenChanges }}
        onDocAction={disconnected || syncing ? undefined : onDocAction}
        onRepair={disconnected ? undefined : onRepair}
        workflowActions={disconnected ? undefined : workflowActions}
        onOpenCoordinator={disconnected ? undefined : onOpenCoordinator}
        item={selectedItem}
        onClose={() => setSelectedItemId(null)}
      />
    </View>
  )
}
