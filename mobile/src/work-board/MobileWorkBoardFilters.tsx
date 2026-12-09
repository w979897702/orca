import type { ReleaseVersionEntry } from '../../../src/shared/work-items/release-calendar'
import { FilterChip } from '../components/nav-bar/FilterChip'
import { versionLabel } from './mobile-cockpit'
import { Pressable, View, Text, ScrollView } from 'react-native'
import { MobileSearchField } from '../components/controls/MobileSearchField'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { triggerSelection } from '../platform/haptics/haptics'
import { pressedStyle } from '../theme/mobile-theme'
import { useThemedStyles } from '../theme/themed-styles'
import { workBoardStylesSheet } from './work-board-styles'

export function MobileWorkBoardFilters({
  tools,
  query,
  setQuery,
  decisionLabel,
  count,
  decisionsOnly,
  showSearch,
  versions,
  selectedVersion,
  pickVersion,
  today,
  toggle
}: {
  tools: import('react').ReactNode
  query: string
  setQuery: (query: string) => void
  decisionLabel: string
  count: number
  decisionsOnly: boolean
  showSearch: boolean
  today: string
  versions: ReleaseVersionEntry[]
  selectedVersion: string | null
  pickVersion: (key: string | null) => void
  toggle: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(workBoardStylesSheet)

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
      <View style={styles.filterTools}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.groupStrip}
        >
          <FilterChip
            label={t('workBoard.calendar.all', 'All')}
            active={!selectedVersion}
            onPress={() => pickVersion(null)}
          />
          {versions.map((v) => (
            <FilterChip
              key={v.version}
              label={versionLabel(v, today, t)}
              active={selectedVersion === v.version}
              onPress={() => pickVersion(v.version)}
            />
          ))}
        </ScrollView>
        {tools}
      </View>
    </>
  )
}
