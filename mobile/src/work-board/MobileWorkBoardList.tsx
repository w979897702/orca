import {
  workVersionLabel,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import { workDocUpdates, type DocWatchSnapshot } from '../../../src/shared/work-items/doc-watch'
import { docKindLabel } from '../../../src/shared/work-items/doc-watch-labels'
import {
  type GestureResponderEvent,
  ActivityIndicator,
  FlatList,
  Pressable,
  Text,
  View
} from 'react-native'
import { ChevronDown, ChevronRight, Pin, Info } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiColors, useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import { type MobileWorkBoardItem, workBoardStatusLabel, isHistory } from './work-board-model'
import { itemPrs } from './mobile-cockpit'
import { workStageProgress } from './work-board-workflow'
import type { WorkPrStatuses } from '../../../src/shared/work-items/pr-status'
import type { CockpitEntry } from './mobile-cockpit'
const emptyVersions: ReleaseVersionEntry[] = []
type CardActions = {
  versionOptions?: ReleaseVersionEntry[]
  docWatch?: DocWatchSnapshot
  prs: WorkPrStatuses
  unreadIds?: ReadonlySet<string>
  open: (item: MobileWorkBoardItem) => void
  quickActions?: (item: MobileWorkBoardItem) => void
  details: (item: MobileWorkBoardItem) => void
  disabled: boolean
}

function suppressTouchClick(event: GestureResponderEvent) {
  // Web 触摸松手时的合成点击会落在刚打开的菜单遮罩上。
  const target: unknown = event.nativeEvent.target
  if (
    event.nativeEvent.touches?.length &&
    typeof Element !== 'undefined' &&
    target instanceof Element
  ) {
    const stop = new AbortController()
    target.addEventListener(
      'touchend',
      (e) => {
        e.preventDefault()
        stop.abort()
      },
      { signal: stop.signal, passive: false }
    )
    target.addEventListener('touchcancel', () => stop.abort(), {
      signal: stop.signal
    })
  }
}

function TaskCard({
  item,
  versionOptions = emptyVersions,
  tile = false,
  prs,
  docWatch,
  unreadIds,
  open,
  quickActions,
  details,
  disabled
}: CardActions & { item: MobileWorkBoardItem; tile?: boolean }) {
  const t = useMobileTranslation(),
    c = useUiColors(),
    s = useUiStyles(workBoardStylesSheet)
  const versionLabel = workVersionLabel(item.group, versionOptions)
  const alerts = itemPrs(item, prs).filter(({ pr }) => pr.needsAttention)
  const unread = Boolean(unreadIds?.has(item.id))
  const status = workBoardStatusLabel(item.status, t)
  const indicator = item.running ? (
    <ActivityIndicator size={12} color={c.brand} />
  ) : unread ? (
    <View style={[s.dot, { backgroundColor: c.brand }]} />
  ) : null
  const signals = [
    item.waiting && t('workBoard.native.waitingReply', 'Awaiting reply'),
    item.autoPilotUntil && t('workBoard.pilot.badge', 'Auto-advancing')
  ]
  const progress = workStageProgress(item, t, tile)
  const context =
    progress ||
    item.repos.join(' · ') ||
    (item.directDirectory && t('workBoard.direct.label', 'Original directory'))
  const historical = isHistory(item)
  const summary = historical ? status : [...signals, context].filter(Boolean).join(' · ') || status
  return (
    <View style={[s.microCard, tile && s.tile]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          item.identifier,
          item.title,
          status,
          ...(summary === status ? [] : [summary])
        ].join(' · ')}
        disabled={disabled && !historical}
        onLongPress={
          quickActions
            ? (event) => {
                suppressTouchClick(event)
                quickActions(item)
              }
            : undefined
        }
        onPress={() => (historical ? details(item) : open(item))}
        testID={'work-board-card-' + item.id}
        style={[s.cardMain, tile && s.tileMain]}
      >
        <View style={s.cardBody}>
          <View style={s.metaLine}>
            {indicator}
            <Text style={[s.rowTitle, tile && s.tileTitle]} numberOfLines={1}>
              {item.title}
            </Text>
            {!tile && <Text style={s.shortId}>{item.identifier}</Text>}
          </View>
          <View style={s.metaLine}>
            {tile && <Text style={s.shortId}>{item.identifier.replace(/^WORK-/, '#')}</Text>}
            {!tile && !!versionLabel && (
              <Text numberOfLines={1} style={[s.miniTag, s.groupTag]}>
                {versionLabel}
              </Text>
            )}
            {[...new Set(workDocUpdates(item, docWatch).map((e) => e.kind))].map((kind) => (
              <Text key={kind} style={[s.miniTag, s.warningTag]}>
                {docKindLabel(kind, t)}
              </Text>
            ))}
            {alerts.some(({ pr }) => pr.ciState === 'failing') && (
              <Text numberOfLines={1} style={[s.miniTag, s.dangerTag]}>
                {t('workBoard.sentinel.ciFailed', 'CI failed')}
              </Text>
            )}
            {alerts.some(({ pr }) => pr.reviewState === 'changes_requested') && (
              <Text numberOfLines={1} style={[s.miniTag, s.warningTag]}>
                {t('workBoard.sentinel.reviewChanges', 'Review changes requested')}
              </Text>
            )}
            <Text
              numberOfLines={progress && item.workflowPreset === 'standard' ? undefined : 1}
              style={[s.microSummary, tile && s.tileSummary]}
            >
              {summary}
            </Text>
          </View>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.details', 'Details')}
        hitSlop={8}
        style={[s.infoTarget, tile && s.tileInfo]}
        onPress={() => details(item)}
      >
        <Info size={tile ? 15 : 17} color={c.mutedForeground} />
      </Pressable>
    </View>
  )
}
export function MobileWorkBoardList({
  more,
  waitingList,
  entries,
  pinnedCollapsed,
  togglePinned,
  loading,
  onRefresh,
  bottomInset,
  ...actions
}: CardActions & {
  more?: () => void
  waitingList?: React.ReactElement | null
  pinnedCollapsed: boolean
  togglePinned?: () => void
  entries: CockpitEntry[]
  loading: boolean
  onRefresh: () => void
  bottomInset: number
}) {
  const t = useMobileTranslation(),
    c = useUiColors(),
    s = useUiStyles(workBoardStylesSheet)
  const Chevron = pinnedCollapsed ? ChevronRight : ChevronDown
  return (
    <FlatList
      ListHeaderComponent={waitingList ?? undefined}
      onEndReached={entries.some((i) => 'id' in i && i.summaryOnly) ? more : undefined}
      onEndReachedThreshold={0.3}
      data={entries.filter((i) => !('id' in i && i.summaryOnly))}
      keyExtractor={(entry) =>
        'tiles' in entry ? 'tiles:' + entry.tiles[0].id : 'id' in entry ? entry.id : entry.group
      }
      refreshing={loading}
      onRefresh={onRefresh}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomInset + 12 }}
      renderItem={({ item }) => {
        if ('tiles' in item) {
          return (
            <View style={s.tileRow}>
              {item.tiles.map((tile) => (
                <TaskCard key={tile.id} item={tile} tile {...actions} />
              ))}
              {item.tiles.length === 1 && <View style={s.flex} />}
            </View>
          )
        }
        if ('id' in item) {
          return <TaskCard item={item} {...actions} />
        }
        if (item.group === 'pinned') {
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: !pinnedCollapsed }}
              disabled={!togglePinned}
              onPress={togglePinned}
              style={s.groupHeader}
            >
              <View style={s.metaLine}>
                <Pin size={12} color={c.mutedForeground} />
                <Text style={s.eyebrow}>
                  {t('workBoard.cockpit.pinned', 'Pinned')} · {item.count}
                </Text>
              </View>
              <View style={s.metaLine}>
                <Text style={s.eyebrow}>
                  {pinnedCollapsed
                    ? t('chat.promptStrip.expand', 'Expand')
                    : t('chat.nativeChatUserMessageFold.showLess', 'Show less')}
                </Text>
                <Chevron size={12} color={c.mutedForeground} />
              </View>
            </Pressable>
          )
        }
        return (
          <View style={s.groupHeader}>
            <Text style={s.eyebrow}>
              {item.group === 'history'
                ? t('workBoard.native.history', 'History')
                : item.group === 'in_review'
                  ? t('workBoard.decisions', 'Decisions')
                  : workBoardStatusLabel(item.group, t)}{' '}
              · {item.count}
            </Text>
          </View>
        )
      }}
    />
  )
}
