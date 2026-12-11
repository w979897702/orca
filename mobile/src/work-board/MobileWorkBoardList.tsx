import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native'
import { ChevronDown, ChevronRight, Pin } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiColors, useUiStyles } from '../ui/theme/ui-theme'
import { statusTones, workBoardStylesSheet } from './work-board-styles'
import { type MobileWorkBoardItem, workBoardStatusLabel } from './work-board-model'
import { IconButton } from '../ui/components/IconButton'
import { StatusLabel } from '../ui/components/Badge'
import { PinIcon, InformationCircleIcon } from '../ui/icons/icon-set'
import { itemPrs } from './mobile-cockpit'
import type { WorkPrStatuses } from '../../../src/shared/work-items/pr-status'
export type CockpitGroup = 'pinned' | 'todo' | 'in_progress' | 'in_review' | 'pending'
export type CockpitEntry = { group: CockpitGroup; count: number } | MobileWorkBoardItem
export function MobileWorkBoardList({
  entries,
  pinnedCollapsed,
  togglePinned,
  pins,
  unreadIds,
  prs,
  open,
  details,
  togglePin,
  loading,
  onRefresh,
  bottomInset,
  disabled
}: {
  pinnedCollapsed: boolean
  togglePinned?: () => void
  entries: CockpitEntry[]
  pins: string[]
  unreadIds?: ReadonlySet<string>
  prs: WorkPrStatuses
  open: (item: MobileWorkBoardItem) => void
  details: (item: MobileWorkBoardItem) => void
  togglePin?: (id: string) => void
  loading: boolean
  onRefresh: () => void
  bottomInset: number
  disabled: boolean
}) {
  const t = useMobileTranslation(),
    colors = useUiColors(),
    s = useUiStyles(workBoardStylesSheet)
  const PinChevron = pinnedCollapsed ? ChevronRight : ChevronDown
  return (
    <FlatList
      data={entries}
      keyExtractor={(e) => ('id' in e ? e.id : e.group)}
      refreshing={loading}
      onRefresh={onRefresh}
      contentContainerStyle={{ paddingBottom: bottomInset + 12 }}
      renderItem={({ item }) => {
        if (!('id' in item)) {
          const color = colors.mutedForeground
          const label =
            item.group === 'pinned'
              ? t('workBoard.cockpit.pinned', 'Pinned')
              : item.group === 'in_review'
                ? t('workBoard.decisions', 'Decisions')
                : workBoardStatusLabel(item.group, t)
          const title = (
            <Text style={[s.deliveryLabel, { color }]}>
              {label} {item.count}
            </Text>
          )
          return (
            <View style={s.groupHeader}>
              {item.group === 'pinned' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: !pinnedCollapsed }}
                  aria-expanded={!pinnedCollapsed}
                  disabled={!togglePinned}
                  onPress={togglePinned}
                  hitSlop={4}
                  style={s.tag}
                >
                  <Pin size={12} color={color} />
                  {title}
                  <PinChevron size={12} color={color} />
                </Pressable>
              ) : (
                <View style={s.tag}>{title}</View>
              )}
            </View>
          )
        }
        const alerts = itemPrs(item, prs).filter(({ pr }) => pr.needsAttention)
        const unread = unreadIds?.has(item.id)
        const pinned = pins.includes(item.id)
        const subtitle = [
          item.directDirectory ? t('workBoard.direct.label', 'Original directory') : item.group,
          item.liveSummary || item.repos.join(' · ')
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <View style={s.card}>
            <Pressable
              accessibilityRole="button"
              testID={'work-board-card-' + item.id}
              disabled={disabled}
              onPress={() => open(item)}
              style={s.cardMain}
            >
              <View style={s.formChips}>
                <Text style={s.identifier}>{item.identifier}</Text>
                <StatusLabel
                  label={workBoardStatusLabel(item.status, t)}
                  tone={statusTones[item.status]}
                />
                {item.status === 'in_progress' ? (
                  <ActivityIndicator size={14} color={colors.brand} />
                ) : unread || item.waiting || item.hasPendingQuestions || alerts.length > 0 ? (
                  <View style={[s.dot, { backgroundColor: colors.brand }]} />
                ) : null}
              </View>
              <View style={s.deliveryRow}>
                <Text numberOfLines={2} style={s.cardTitle}>
                  {item.title}
                </Text>
                {!!subtitle && (
                  <Text numberOfLines={1} style={s.summaryLine}>
                    {subtitle}
                  </Text>
                )}
                {(item.waiting || item.autoPilotUntil) && (
                  <View style={s.formChips}>
                    {item.waiting && (
                      <StatusLabel
                        tone="warning"
                        label={t('workBoard.native.waitingReply', 'Awaiting reply')}
                      />
                    )}
                    {!!item.autoPilotUntil && (
                      <StatusLabel
                        tone="brand"
                        label={t('workBoard.pilot.badge', 'Auto-advancing')}
                      />
                    )}
                  </View>
                )}
                {!!alerts.length && (
                  <View style={s.formChips}>
                    {alerts.some(({ pr }) => pr.ciState === 'failing') && (
                      <StatusLabel
                        tone="danger"
                        label={t('workBoard.sentinel.ciFailed', 'CI failed')}
                      />
                    )}
                    {alerts.some(({ pr }) => pr.reviewState === 'changes_requested') && (
                      <StatusLabel
                        tone="warning"
                        label={t('workBoard.sentinel.reviewChanges', 'Review changes requested')}
                      />
                    )}
                  </View>
                )}
              </View>
            </Pressable>
            <View style={s.statusRow}>
              <IconButton
                selected={pinned}
                icon={PinIcon}
                label={
                  pinned
                    ? t('workBoard.cockpit.unpin', 'Unpin')
                    : t('workBoard.cockpit.pin', 'Pin to top')
                }
                disabled={!togglePin}
                onPress={() => togglePin?.(item.id)}
              />
              <IconButton
                icon={InformationCircleIcon}
                label={t('common.details', 'Details')}
                onPress={() => details(item)}
              />
            </View>
          </View>
        )
      }}
    />
  )
}
