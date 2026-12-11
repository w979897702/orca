import type { ReleaseVersionEntry } from '../../../src/shared/work-items/release-calendar'
import { BoardPill } from './WorkBoardControls'
import { versionLabel } from './mobile-cockpit'
import { View, ScrollView } from 'react-native'
import { SearchField } from '../ui/components/SearchField'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { triggerSelection } from '../platform/haptics/haptics'

import { useUiStyles } from '../ui/theme/ui-theme'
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
  const styles = useUiStyles(workBoardStylesSheet)

  return (
    <>
      {showSearch && (
        <SearchField
          value={query}
          onChangeText={setQuery}
          clearLabel={t('components.searchField.clearSearch', 'Clear search')}
          cancelLabel={t('common.cancel', 'Cancel')}
          placeholder={t('workBoard.searchPlaceholder', 'Search ID, title, group, or repo')}
        />
      )}
      <View style={styles.toolbar}>
        {showSearch && (
          <BoardPill
            label={decisionLabel + ' (' + count + ')'}
            selected={decisionsOnly}
            onPress={() => {
              triggerSelection()
              toggle()
            }}
          />
        )}
        {tools}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.groupStrip}
      >
        <BoardPill
          label={t('workBoard.calendar.all', 'All')}
          selected={!selectedVersion}
          onPress={() => pickVersion(null)}
        />
        {versions.map((v) => (
          <BoardPill
            key={v.version}
            label={versionLabel(v, today, t)}
            selected={selectedVersion === v.version}
            onPress={() => pickVersion(v.version)}
          />
        ))}
      </ScrollView>
    </>
  )
}
