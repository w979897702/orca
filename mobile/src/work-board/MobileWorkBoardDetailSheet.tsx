import { MobileWorkBoardWorkflow } from './MobileWorkBoardWorkflow'
import { formatAgentTypeLabel } from '../../../src/shared/agent-status/presentation/agent-type-label'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { GitBranch } from 'lucide-react-native'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { ListGroup, ListRow, SectionHeader } from '../components/list/ListGroup'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { radii, spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import {
  formatGroupLabel,
  normalizeGroup,
  normalizeRepos,
  priorityTone,
  statusDotColor,
  workBoardPriorityLabel,
  workBoardStatusLabel,
  type OpenWorkBoardCoordinator,
  type MobileWorkBoardProps,
  type CoordinatorChoice,
  type MobileWorkBoardItem
} from './work-board-model'

export function MobileWorkBoardDetailSheet({
  item,
  prStatuses,
  onRepair,
  workflowActions,
  onOpenCoordinator,
  onChoices,
  onClose
}: {
  prStatuses?: MobileWorkBoardProps['prStatuses']
  onRepair?: MobileWorkBoardProps['onRepair']
  workflowActions?: MobileWorkBoardProps['workflowActions']
  onChoices: MobileWorkBoardProps['onChoices']
  onOpenCoordinator?: OpenWorkBoardCoordinator
  item: MobileWorkBoardItem | null
  onClose: () => void
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)

  const [expandedItem, setExpandedItem] = useState<string | null>(null)
  const expanded = !!item && (item.version === undefined || expandedItem === item.id)
  const repos = item ? normalizeRepos(item.repos) : []
  const dotColor = item ? statusDotColor(item.status, colors) : colors.textMuted
  const pTone = item ? priorityTone(item.priority, colors) : null
  const statusLabel = item ? workBoardStatusLabel(item.status, t) : ''

  return (
    <BottomDrawer visible={item !== null} onClose={onClose} scrollResetKey={item?.id ?? null}>
      {item ? (
        <View style={styles.container} testID="work-board-detail-sheet">
          <SheetHeader title={item.identifier} subtitle={statusLabel} onClose={onClose} />

          <Text style={styles.title} selectable>
            {item.title}
          </Text>

          {item.status !== 'done' && item.status !== 'canceled' ? (
            <CoordinatorRow
              key={item.id}
              item={item}
              onChoices={onChoices}
              open={onOpenCoordinator}
            />
          ) : null}
          <SectionHeader
            title={t('workBoard.detail.properties', 'Details')}
            first
            expanded={expanded}
            onToggle={
              item.version !== undefined
                ? () => setExpandedItem(expanded ? null : item.id)
                : undefined
            }
          />
          {expanded && (
            <>
              <ListGroup>
                <ListRow key="id" title={t('workBoard.detail.id', 'ID')} value={item.identifier} />
                <ListRow
                  key="status"
                  title={t('workBoard.detail.status', 'Status')}
                  value={statusLabel}
                  valueIcon={<View style={[styles.dot, { backgroundColor: dotColor }]} />}
                />
                <ListRow
                  key="priority"
                  title={t('workBoard.detail.priority', 'Priority')}
                  value={workBoardPriorityLabel(item.priority, t)}
                  valueColor={item.priority === 'none' ? undefined : pTone?.text}
                />
                <ListRow
                  key="group"
                  title={t('workBoard.detail.group', 'Group')}
                  value={formatGroupLabel(normalizeGroup(item.group), t)}
                />
              </ListGroup>

              <SectionHeader
                title={t('workBoard.detail.repos', 'Repositories')}
                trailing={repos.length > 0 ? String(repos.length) : undefined}
              />
              {repos.length > 0 ? (
                <View style={styles.repoSurface}>
                  {repos.map((repo) => {
                    const modifiedColor = item.modifiedRepos?.includes(repo)
                      ? colors.gitDecorationModified
                      : undefined
                    return (
                      <View key={repo} style={styles.repoChip}>
                        <GitBranch
                          size={12}
                          color={modifiedColor ?? colors.textMuted}
                          strokeWidth={2.1}
                        />
                        <Text
                          style={[styles.repoText, modifiedColor && { color: modifiedColor }]}
                          selectable
                        >
                          {repo}
                        </Text>
                      </View>
                    )
                  })}
                </View>
              ) : (
                <ListGroup>
                  <ListRow key="empty" title={t('workBoard.detail.noRepos', 'No repositories')} />
                </ListGroup>
              )}
            </>
          )}
          {item.workflowPreset && (
            <MobileWorkBoardWorkflow
              key={item.id}
              item={item}
              actions={workflowActions}
              prStatuses={prStatuses}
              onRepair={onRepair}
            />
          )}
        </View>
      ) : null}
    </BottomDrawer>
  )
}

function CoordinatorRow({
  item,
  onChoices,
  open
}: {
  item: MobileWorkBoardItem
  onChoices: MobileWorkBoardProps['onChoices']
  open?: OpenWorkBoardCoordinator
}) {
  const t = useMobileTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const request = useRef<symbol | null>(null)
  useEffect(
    () => () => {
      request.current = null
    },
    []
  )
  const [choices, setChoices] = useState<CoordinatorChoice[] | null>(null)
  const press = async (pick: boolean, selected?: string) => {
    if (!open || request.current) {
      return
    }
    const token = Symbol()
    request.current = token
    const current = () => request.current === token
    setBusy(true)
    setError(undefined)
    try {
      if (pick && !item.coordinator && item.hasHistorySessions) {
        const rows = await onChoices(item.id)
        if (current()) {
          setChoices(rows)
        }
      } else {
        await open(item, current, selected)
      }
    } catch (err) {
      if (current()) {
        setError(err instanceof Error ? err.message : String(err))
      }
    } finally {
      if (current()) {
        request.current = null
        setBusy(false)
      }
    }
  }
  return (
    <ListGroup>
      <ListRow
        title={
          item.coordinator
            ? item.waiting
              ? t('workBoard.review', 'Review decision')
              : t('workBoard.continue', 'Continue coordinator')
            : t('workBoard.start', 'Start coordinator')
        }
        subtitle={error}
        navigates
        accent
        busy={busy}
        disabled={!open || busy}
        onPress={() => void press(true)}
      />
      {choices && !item.coordinator ? (
        <>
          {choices.map((choice) => (
            <ListRow
              key={choice.key}
              title={choice.title}
              subtitle={formatAgentTypeLabel(choice.agent)}
              disabled={!open || busy}
              onPress={() => void press(false, choice.key)}
            />
          ))}
          <ListRow
            title={t('workBoard.newGemini', 'New Gemini coordinator')}
            accent
            disabled={!open || busy}
            onPress={() => void press(false)}
          />
        </>
      ) : null}
    </ListGroup>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  container: { paddingBottom: spacing.md },
  title: {
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.md,
    fontSize: typography.titleSize,
    lineHeight: 24,
    fontWeight: '600',
    color: colors.textPrimary
  },
  dot: { width: 8, height: 8, borderRadius: radii.pill },
  repoSurface: {
    borderRadius: radii.surface,
    backgroundColor: colors.sheetGroup,
    padding: spacing.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm
  },
  repoChip: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.tile,
    backgroundColor: colors.sheetSurface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle
  },
  repoText: {
    fontSize: 13,
    color: colors.textPrimary,
    fontFamily: typography.monoFamily,
    flexShrink: 1
  }
}))
