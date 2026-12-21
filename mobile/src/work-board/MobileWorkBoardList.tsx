import { useReduceMotion } from '../platform/accessibility/use-reduced-motion'
import {
  workVersionLabel,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import { workDocUpdates, type DocWatchSnapshot } from '../../../src/shared/work-items/doc-watch'
import { docSources, docUpdateLabel } from '../../../src/shared/work-items/doc-watch-labels'
import {
  type GestureResponderEvent,
  ActivityIndicator,
  FlatList,
  Pressable,
  Text,
  View
} from 'react-native'
import { ChevronDown, ChevronRight, FileDiff, Pin, Info } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiColors } from '../ui/theme/ui-theme'
import { useWorkListStyles } from './work-board-styles'
import { type MobileWorkBoardItem, workBoardStatusLabel, isHistory } from './work-board-model'
import { useReleaseEnabled, itemPrs } from './mobile-cockpit'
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
  first,
  last,
  prs,
  docWatch,
  unreadIds,
  open,
  quickActions,
  details,
  disabled
}: CardActions & { item: MobileWorkBoardItem; tile?: boolean; first?: boolean; last?: boolean }) {
  const releaseEnabled = useReleaseEnabled()
  const t = useMobileTranslation(),
    c = useUiColors(),
    s = useWorkListStyles()
  const versionLabel = releaseEnabled && workVersionLabel(item.group, versionOptions)
  const alerts = tile ? [] : itemPrs(item, prs).filter(({ pr }) => pr.needsAttention)
  const unread = Boolean(unreadIds?.has(item.id))
  const status = workBoardStatusLabel(item.status, t)
  const reduceMotion = useReduceMotion()
  const indicator = item.running ? (
    reduceMotion ? (
      <View style={s.staticSpinner} />
    ) : (
      <ActivityIndicator size={12} color={s.staticSpinner.borderColor} />
    )
  ) : unread ? (
    <View style={[s.dot, { backgroundColor: c.info }]} />
  ) : null
  const signals = [
    item.waiting && t('workBoard.native.waitingReply', 'Awaiting reply'),
    item.autoPilotUntil && t('workBoard.pilot.badge', 'Auto-advancing')
  ]
  const updates = workDocUpdates(item, docWatch)
  const updateLabel = docSources(updates)
  const progress = workStageProgress(item, t, tile)
  const context =
    progress ||
    item.repos.join(' · ') ||
    (item.directDirectory && t('workBoard.direct.label', 'Original directory'))
  const historical = isHistory(item)
  const summary = historical ? status : [...signals, context].filter(Boolean).join(' · ') || status
  return (
    <View style={[s.microCard, tile && s.tile, first && s.groupFirst, last && s.groupLast]}>
      {!tile && !last && <View pointerEvents="none" style={s.separator} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          item.identifier,
          item.title,
          ...(item.running ? [t('workBoard.finish.running', 'Session running')] : []),
          status,
          ...(summary === status ? [] : [summary]),
          ...(updateLabel ? [docUpdateLabel(updates, t)] : [])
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
        style={({ pressed }) => [
          s.cardMain,
          tile && s.tileMain,
          first && s.groupFirst,
          last && s.groupLast,
          pressed && s.rowPressed
        ]}
      >
        <View style={s.cardBody}>
          <View style={s.cardTitleLine}>
            <View style={s.indicator}>{indicator}</View>
            <Text style={[s.rowTitle, tile && s.tileTitle]} numberOfLines={1}>
              {item.title}
            </Text>
            {!tile && <Text style={s.shortId}>{item.identifier}</Text>}
          </View>
          <View style={s.summaryLineInset}>
            <Text numberOfLines={tile ? 1 : progress ? undefined : 2} style={s.microSummary}>
              {tile ? summary : [versionLabel, summary].filter(Boolean).join(' · ')}
            </Text>
          </View>
          {!!(updateLabel || alerts.length) && (
            <View style={s.summaryLineInset}>
              {!!updateLabel && (
                <View style={[s.documentTag, tile && s.documentTile]}>
                  {!tile && (
                    <View style={s.documentIcon}>
                      <FileDiff color={c.warningText} size={13} />
                    </View>
                  )}
                  <Text style={s.documentLabel}>{updateLabel}</Text>
                </View>
              )}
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
            </View>
          )}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.details', 'Details')}
        style={({ pressed }) => [s.infoTarget, pressed && s.rowPressed]}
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
    s = useWorkListStyles()
  const Chevron = pinnedCollapsed ? ChevronRight : ChevronDown
  const visible = entries.filter((i) => !('id' in i && i.summaryOnly))
  return (
    <FlatList
      ListHeaderComponent={waitingList ?? undefined}
      onEndReached={entries.some((i) => 'id' in i && i.summaryOnly) ? more : undefined}
      onEndReachedThreshold={0.3}
      data={visible}
      keyExtractor={(entry) =>
        'tiles' in entry ? 'tiles:' + entry.tiles[0].id : 'id' in entry ? entry.id : entry.group
      }
      refreshing={loading}
      onRefresh={onRefresh}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomInset + 12 }}
      renderItem={({ item, index }) => {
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
          const before = visible[index - 1]
          const after = visible[index + 1]
          return (
            <TaskCard
              item={item}
              first={!before || !('id' in before)}
              last={!after || !('id' in after)}
              {...actions}
            />
          )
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
