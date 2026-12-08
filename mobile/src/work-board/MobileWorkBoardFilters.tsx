import {
  statusDotColor,
  workBoardStatusLabel,
  type MobileWorkBoardStatus,
  type WorkBoardCounts
} from './work-board-model'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { Pressable, View, Text } from 'react-native'
import { MobileSearchField } from '../components/controls/MobileSearchField'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { triggerSelection } from '../platform/haptics/haptics'
import { pressedStyle } from '../theme/mobile-theme'
import { useThemedStyles } from '../theme/themed-styles'
import { workBoardStylesSheet } from './work-board-styles'

const STATUS_ROWS: readonly (readonly MobileWorkBoardStatus[])[] = [
  ['todo', 'in_progress'],
  ['in_review', 'pending']
]

export function MobileWorkBoardFilters({
  query,
  setQuery,
  decisionLabel,
  count,
  decisionsOnly,
  showSearch,
  selectedStatus,
  selectStatus,
  counts,
  toggle
}: {
  query: string
  setQuery: (query: string) => void
  decisionLabel: string
  count: number
  decisionsOnly: boolean
  showSearch: boolean
  selectedStatus: MobileWorkBoardStatus
  selectStatus: (s: MobileWorkBoardStatus) => void
  counts: WorkBoardCounts
  toggle: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(workBoardStylesSheet)
  const colors = useMobileColors()
  return (
    <>
      {showSearch && (
        <View style={styles.searchWrap}>
          <MobileSearchField
            style={styles.searchField}
            value={query}
            onChangeText={setQuery}
            placeholder={t('workBoard.searchPlaceholder', 'Search ID, title, group, or repo')}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: decisionsOnly }}
            style={({ pressed }) => [styles.pillTouch, pressed && pressedStyle]}
            onPress={() => {
              triggerSelection()
              toggle()
            }}
          >
            <View
              style={[
                styles.pill,
                decisionsOnly && styles.pillActive,
                count > 0 && styles.decisionPill
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  decisionsOnly && styles.pillTextActive,
                  count > 0 && styles.decisionText
                ]}
              >
                {`${decisionLabel} (${count})`}
              </Text>
            </View>
          </Pressable>
        </View>
      )}
      <View style={styles.statusGrid} accessibilityRole="tablist">
        {STATUS_ROWS.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.statusRow}>
            {row.map((status) => {
              const selected = !decisionsOnly && status === selectedStatus
              const count = counts[status]
              const dot = statusDotColor(status, colors)
              const label = workBoardStatusLabel(status, t)
              return (
                <Pressable
                  key={status}
                  onPress={() => selectStatus(status)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${label} ${count}`}
                  testID={`work-board-status-${status}`}
                  style={({ pressed }) => [
                    styles.statusTile,
                    selected && [styles.statusTileActive, { borderColor: dot }],
                    pressed && !selected && pressedStyle
                  ]}
                >
                  <View style={styles.statusTileHead}>
                    <View style={[styles.dot, { backgroundColor: dot }]} />
                    <Text
                      style={[styles.statusLabel, selected && styles.statusLabelActive]}
                      numberOfLines={1}
                    >
                      {label}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.statusCount,
                      selected && styles.statusCountActive,
                      count === 0 && !selected && styles.statusCountZero
                    ]}
                  >
                    {count}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        ))}
      </View>
    </>
  )
}
