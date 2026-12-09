import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native'
import { ChevronDown, ChevronRight, Pin, PinOff } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useThemedStyles } from '../theme/themed-styles'
import { workBoardStylesSheet } from './work-board-styles'
import { type MobileWorkBoardItem, workBoardStatusLabel } from './work-board-model'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { itemPrs, resultSignature } from './mobile-cockpit'
import type { WorkPrStatuses } from '../../../src/shared/work-items/pr-status'
export type CockpitGroup = 'pinned' | 'todo' | 'in_progress' | 'in_review' | 'pending'
export type CockpitEntry = { group: CockpitGroup; count: number } | MobileWorkBoardItem
export function MobileWorkBoardList({
  entries,
  pinnedCollapsed,
  togglePinned,
  pins,
  read,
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
  togglePinned: () => void
  entries: CockpitEntry[]
  pins: string[]
  read: Record<string, string>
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
    colors = useMobileColors(),
    s = useThemedStyles(workBoardStylesSheet)
  const PinChevron = pinnedCollapsed ? ChevronRight : ChevronDown
  const tones = {
    pinned: [colors.bgRaised, colors.textSecondary],
    in_review: [colors.agentQuestionTint, colors.statusAmberText],
    in_progress: [colors.diffAddedBg, colors.statusGreen],
    todo: [colors.translucentFill, colors.statusPurple],
    pending: [colors.bgRaised, colors.textSecondary]
  }
  return (
    <FlatList
      data={entries}
      keyExtractor={(e) => ('id' in e ? e.id : e.group)}
      refreshing={loading}
      onRefresh={onRefresh}
      contentContainerStyle={{ paddingBottom: bottomInset + 12 }}
      renderItem={({ item }) => {
        if (!('id' in item)) {
          const [backgroundColor, color] = tones[item.group]
          const label =
            item.group === 'pinned'
              ? t('workBoard.cockpit.pinned', 'Pinned')
              : item.group === 'in_review'
                ? t('workBoard.decisions', 'Decisions')
                : workBoardStatusLabel(item.group, t)
          const title = (
            <Text style={[s.statusLabel, { color }]}>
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
                  onPress={togglePinned}
                  hitSlop={4}
                  style={[s.tag, { backgroundColor }]}
                >
                  <Pin size={12} color={color} />
                  {title}
                  <PinChevron size={12} color={color} />
                </Pressable>
              ) : (
                <View style={[s.tag, { backgroundColor }]}>{title}</View>
              )}
              <View style={[s.rule, { backgroundColor: colors.borderSubtle }]} />
            </View>
          )
        }
        const alerts = itemPrs(item, prs).filter(({ pr }) => pr.needsAttention)
        const unread =
          Boolean(item.liveSummary || item.deliverySummary?.updatedAt) &&
          read[item.id] !== resultSignature(item)
        const pinned = pins.includes(item.id)
        const subtitle = [
          item.directDirectory ? t('workBoard.direct.label', 'Original directory') : item.group,
          item.liveSummary || item.repos.join(' · ')
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <View style={[s.card, s.cockpitCard]}>
            <Pressable
              accessibilityRole="button"
              testID={'work-board-card-' + item.id}
              disabled={disabled}
              onPress={() => open(item)}
              style={s.cardMain}
            >
              <View style={s.indicator}>
                {item.status === 'in_progress' ? (
                  <ActivityIndicator size={14} color={colors.accentBlue} />
                ) : unread || item.waiting || item.hasPendingQuestions || alerts.length > 0 ? (
                  <View style={[s.dot, { backgroundColor: colors.accentBlue }]} />
                ) : null}
              </View>
              <View style={s.deliveryValue}>
                <Text style={s.identifier}>{item.identifier}</Text>
                <Text numberOfLines={2} style={s.cardTitle}>
                  {item.title}
                </Text>
                {!!subtitle && (
                  <Text numberOfLines={1} style={s.summaryLine}>
                    {subtitle}
                  </Text>
                )}
                {(item.waiting || item.autoPilotUntil) && (
                  <View style={s.repoRow}>
                    {item.waiting && (
                      <Text style={[s.signal, s.waitingSignal]}>
                        {t('workBoard.native.waitingReply', 'Awaiting reply')}
                      </Text>
                    )}
                    {!!item.autoPilotUntil && (
                      <Text style={[s.signal, s.pilotSignal]}>
                        {t('workBoard.pilot.badge', 'Auto-advancing')}
                      </Text>
                    )}
                  </View>
                )}
                {!!alerts.length && (
                  <View style={s.repoRow}>
                    {alerts.some(({ pr }) => pr.ciState === 'failing') && (
                      <Text
                        style={[
                          s.signal,
                          { color: colors.statusRed, backgroundColor: colors.diffDeletedBg }
                        ]}
                      >
                        {t('workBoard.sentinel.ciFailed', 'CI failed')}
                      </Text>
                    )}
                    {alerts.some(({ pr }) => pr.reviewState === 'changes_requested') && (
                      <Text style={[s.signal, s.waitingSignal]}>
                        {t('workBoard.sentinel.reviewChanges', 'Review changes requested')}
                      </Text>
                    )}
                  </View>
                )}
              </View>
            </Pressable>
            <View style={s.cardActions}>
              <NavBarButton
                size={28}
                icon={pinned ? PinOff : Pin}
                accessibilityLabel={
                  pinned
                    ? t('workBoard.cockpit.unpin', 'Unpin')
                    : t('workBoard.cockpit.pin', 'Pin to top')
                }
                disabled={!togglePin}
                onPress={() => togglePin?.(item.id)}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => details(item)}
                style={s.detailAction}
              >
                <Text style={s.toolbarActionText}>{t('common.details', 'Details')}</Text>
              </Pressable>
            </View>
          </View>
        )
      }}
    />
  )
}
