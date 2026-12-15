import type { ReleaseVersionEntry } from '../../../src/shared/work-items/release-calendar'
import { BoardPill } from './WorkBoardControls'
import { versionLabel } from './mobile-cockpit'
import { useState } from 'react'
import { IconButton } from '../ui/components/IconButton'
import { Search01Icon } from '../ui/icons/icon-set'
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
  history,
  historyCount,
  toggleHistory,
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
  history: boolean
  historyCount: number
  toggleHistory: () => void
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

  const [searchOpen, setSearchOpen] = useState(false)
  const expanded = searchOpen || !!query
  const searchLabel = t('workBoard.searchPlaceholder', 'Search ID, title, version, or repo')
  return (
    <>
      <View style={styles.toolbar}>
        {showSearch && (
          <BoardPill
            compact
            label={decisionLabel + ' (' + count + ')'}
            selected={decisionsOnly}
            onPress={() => {
              triggerSelection()
              toggle()
            }}
          />
        )}
        <View style={styles.statusRow}>
          {showSearch && (
            <IconButton
              compact
              label={searchLabel}
              icon={Search01Icon}
              variant="tonal"
              selected={expanded}
              onPress={() => {
                if (expanded) {
                  setQuery('')
                }
                setSearchOpen(!expanded)
              }}
            />
          )}
          {tools}
        </View>
      </View>
      {showSearch && expanded && (
        <SearchField
          compact
          autoFocus
          value={query}
          onChangeText={setQuery}
          placeholder={searchLabel}
          clearLabel={t('components.searchField.clearSearch', 'Clear search')}
          cancelLabel={t('common.cancel', 'Cancel')}
          onCancel={() => setSearchOpen(false)}
        />
      )}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.groupStrip}
      >
        <BoardPill
          compact
          label={t('workBoard.calendar.all', 'All')}
          selected={!selectedVersion}
          onPress={() => pickVersion(null)}
        />
        {historyCount > 0 && (
          <BoardPill
            compact
            label={t('workBoard.native.history', 'History') + ' (' + historyCount + ')'}
            selected={history}
            onPress={() => {
              triggerSelection()
              toggleHistory()
            }}
          />
        )}
        {versions.map((v) => (
          <BoardPill
            compact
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
