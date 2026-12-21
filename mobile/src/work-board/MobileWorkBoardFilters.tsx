import type { ReleaseVersionEntry } from '../../../src/shared/work-items/release-calendar'
import { BoardPill } from './WorkBoardControls'
import { useReleaseEnabled, versionLabel } from './mobile-cockpit'
import { useState } from 'react'
import { IconButton } from '../ui/components/IconButton'
import { Search01Icon } from '../ui/icons/icon-set'
import { ChevronRight, FileDiff } from 'lucide-react-native'
import { Pressable, Text, View, ScrollView } from 'react-native'
import { SearchField } from '../ui/components/SearchField'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { triggerSelection } from '../platform/haptics/haptics'

import { useUiColors, useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'

export function MobileWorkBoardFilters({
  documents,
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
  documents: { count: number; open: () => void }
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
  const releaseEnabled = useReleaseEnabled()
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
  const colors = useUiColors()

  const [searchOpen, setSearchOpen] = useState(false)
  const expanded = searchOpen || !!query
  const searchLabel = releaseEnabled
    ? t('workBoard.searchPlaceholder', 'Search ID, title, version, or repo')
    : t('workBoard.searchWithoutVersion', 'Search ID, title, or repo')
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
              label={searchLabel}
              icon={Search01Icon}
              variant="plain"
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
      {(releaseEnabled || historyCount > 0) && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.groupStrip}
        >
          <BoardPill
            compact
            label={t('workBoard.calendar.all', 'All')}
            selected={!selectedVersion && (releaseEnabled || !history)}
            onPress={() => (releaseEnabled ? pickVersion(null) : history && toggleHistory())}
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
          {releaseEnabled &&
            versions.map((v) => (
              <BoardPill
                compact
                key={v.version}
                label={versionLabel(v, today, t)}
                selected={selectedVersion === v.version}
                onPress={() => pickVersion(v.version)}
              />
            ))}
        </ScrollView>
      )}
      {documents.count > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={
            releaseEnabled ? t('workBoard.schedule.allVersions', 'All versions') : undefined
          }
          onPress={documents.open}
          style={({ pressed }) => [styles.documentInbox, pressed && styles.rowPressed]}
        >
          <FileDiff color={colors.warningText} size={16} />
          <Text style={styles.documentEntry}>
            {t('workBoard.docWatch.entry', 'Document updates {{total}}', {
              total: documents.count
            })}
          </Text>
          <ChevronRight color={colors.warningText} size={15} />
        </Pressable>
      )}
    </>
  )
}
