import { errorMessage } from '../../../src/shared/errors/error-message'
import {
  workVersionLabel,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import MobileWorkQuickActions from './MobileWorkQuickActions'
import { WorkSessionList } from '../work-first/WorkSessionList'
import { MobileWorkVersionEditor } from './MobileWorkVersionPicker'
import { MobileWorkBoardTodos } from './MobileWorkBoardTodos'
import { useReleaseEnabled, itemPrs, prStatusLabel } from './mobile-cockpit'
import { MobileDocWatchCard } from './MobileDocWatchCard'
import { MobileWorkBoardWorkflow } from './MobileWorkBoardWorkflow'
import { formatAgentTypeLabel } from '../../../src/shared/agent-status/presentation/agent-type-label'
import { useEffect, useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { Text } from '../ui/components/Text'
import { Banner } from '../ui/components/Banner'
import { IconButton } from '../ui/components/IconButton'
import { Cancel01Icon } from '../ui/icons/icon-set'
import { ListSection } from '../ui/components/ListSection'
import { ListRow } from '../ui/components/ListRow'
import { StatusLabel } from '../ui/components/Badge'
import { statusTones, workBoardStylesSheet } from './work-board-styles'
import { useUiStyles, useUiColors } from '../ui/theme/ui-theme'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import {
  isHistory,
  normalizeRepos,
  workBoardPriorityLabel,
  workBoardStatusLabel,
  type OpenWorkBoardCoordinator,
  type MobileWorkBoardProps,
  type CoordinatorChoice,
  type MobileWorkBoardItem
} from './work-board-model'

export function MobileWorkBoardDetailSheet({
  menu,
  item,
  versionOptions,
  pinned,
  togglePin,
  prStatuses,
  onRepair,
  docWatch,
  onDocAction,
  workflowActions,
  onOpenCoordinator,
  onChoices,
  onOpenChanges,
  onClose
}: {
  menu?: React.ComponentProps<typeof MobileWorkQuickActions>
  onOpenChanges?: MobileWorkBoardProps['onOpenChanges']
  versionOptions: ReleaseVersionEntry[]
  pinned: boolean
  togglePin?: (id: string) => void
  prStatuses?: MobileWorkBoardProps['prStatuses']
  docWatch?: MobileWorkBoardProps['docWatch']
  onDocAction?: MobileWorkBoardProps['onDocAction']
  onRepair?: MobileWorkBoardProps['onRepair']
  workflowActions?: MobileWorkBoardProps['workflowActions']
  onChoices: MobileWorkBoardProps['onChoices']
  onOpenCoordinator?: OpenWorkBoardCoordinator
  item: MobileWorkBoardItem | null
  onClose: () => void
}) {
  const releaseEnabled = useReleaseEnabled()
  const t = useMobileTranslation()
  const colors = useUiColors()
  const styles = useUiStyles(workBoardStylesSheet)

  const [expandedItem, setExpandedItem] = useState<string | null>(null)
  if (menu) {
    return <MobileWorkQuickActions key={menu.item.id} {...menu} />
  }
  const expanded = !!item && (item.version === undefined || expandedItem === item.id)
  const repos = item ? normalizeRepos(item.repos) : []
  const statusLabel = item ? workBoardStatusLabel(item.status, t) : ''
  const versionLabel = releaseEnabled && item && workVersionLabel(item.group, versionOptions)
  const properties = t('workBoard.detail.properties', 'Details')
  const tree = item?.primaryWorktreeId ?? item?.coordinator?.worktreeId
  const todos = item && workflowActions?.todos && (
    <MobileWorkBoardTodos
      key={item.id + '-todos'}
      id={item.id}
      actions={workflowActions.todos}
      readOnly={
        !!item.stageContext?.archived ||
        item.status === 'done' ||
        item.status === 'canceled' ||
        !item.version
      }
    />
  )
  const details = item && (
    <>
      <DetailActions
        key={item.id}
        item={item}
        onChoices={onChoices}
        open={onOpenCoordinator}
        actions={workflowActions}
        pinned={pinned}
        togglePin={togglePin}
        properties={properties}
        toggleProperties={() => setExpandedItem(expanded ? null : item.id)}
      />
      {expanded && (
        <View style={styles.deliverySurface}>
          <View style={styles.cardTop}>
            <Text variant="footnote" tone="mutedForeground">
              {t('workBoard.detail.priority', 'Priority')}
            </Text>
            <Text variant="subhead" selectable>
              {workBoardPriorityLabel(item.priority, t)}
            </Text>
          </View>
          {releaseEnabled && (
            <MobileWorkVersionEditor
              key={item.id}
              item={item}
              options={versionOptions}
              actions={workflowActions}
            />
          )}
          <Text variant="footnote" tone="mutedForeground">
            {t('workBoard.detail.repos', 'Repositories')}
          </Text>
          {repos.length ? (
            repos.map((repo) => (
              <Text
                variant="mono"
                selectable
                key={repo}
                style={styles.repository}
                tone={item.modifiedRepos?.includes(repo) ? 'warningText' : 'foreground'}
              >
                {repo}
              </Text>
            ))
          ) : (
            <Text variant="subhead">{t('workBoard.detail.noRepos', 'No repositories')}</Text>
          )}
        </View>
      )}
      {itemPrs(item, prStatuses ?? {})
        .filter(({ url }) => item.prDiscovery?.urls.includes(url))
        .map(({ url, pr }) => (
          <Text key={url} selectable variant="footnote" style={styles.deliveryText}>
            {t('components.smartWorkspaceSourceRow.pullRequest', 'PR #{{number}}', {
              number: Number(url.split('/').pop())
            })}{' '}
            · {prStatusLabel(pr, t)}
            {pr.title && ' · ' + pr.title}
          </Text>
        ))}
      {item.prDiscovery?.candidates.map((url) => (
        <Text key={url} selectable variant="footnote">
          {t('workBoard.sentinel.candidate', 'Unverified PR')} {url}
        </Text>
      ))}
      {item.prDiscovery?.error && <Text variant="footnote">{item.prDiscovery.error}</Text>}
      <MobileDocWatchCard
        key={item.id + '-watch'}
        item={item}
        watch={docWatch}
        action={onDocAction}
      />
      {tree &&
        (item.workflowPreset !== 'release' || repos.length > 0) &&
        !item.stageContext?.archived && (
          <View style={styles.sectionBleed}>
            <ListSection variant="insetGrouped">
              <ListRow
                title={t('workFirst.viewChanges', 'View changes')}
                detail={repos.join(' · ')}
                variant="navigation"
                disabled={!onOpenChanges}
                onPress={() => onOpenChanges?.(tree)}
              />
            </ListSection>
          </View>
        )}
    </>
  )
  return (
    <BottomDrawer
      visible={!!item}
      onClose={onClose}
      surfaceColor={colors.backgroundGrouped}
      fillAvailable
      contentScrollable={false}
    >
      {item && (
        <View style={styles.body} testID="work-board-detail-sheet">
          <View style={styles.detailHeader}>
            <View style={styles.flex}>
              <View style={styles.formChips}>
                <Text variant="mono" tone="mutedForeground" selectable>
                  {item.identifier}
                </Text>
                <StatusLabel label={statusLabel} tone={statusTones[item.status]} />
                {!!versionLabel && <StatusLabel label={versionLabel} tone="neutral" />}
              </View>
              <Text variant="headline" selectable>
                {item.title}
              </Text>
            </View>
            <IconButton
              label={t('common.close', 'Close')}
              icon={Cancel01Icon}
              variant="tonal"
              onPress={onClose}
            />
          </View>
          {item.workflowPreset ? (
            <MobileWorkBoardWorkflow
              key={item.id}
              item={item}
              actions={workflowActions}
              todos={todos}
              prStatuses={prStatuses}
              onRepair={onRepair}
            >
              {details}
            </MobileWorkBoardWorkflow>
          ) : (
            <ScrollView key={item.id} contentContainerStyle={styles.detailContent}>
              {todos}
              {details}
            </ScrollView>
          )}
        </View>
      )}
    </BottomDrawer>
  )
}

function DetailActions({
  item,
  onChoices,
  pinned,
  togglePin,
  properties,
  toggleProperties,
  actions,
  open
}: {
  item: MobileWorkBoardItem
  onChoices: MobileWorkBoardProps['onChoices']
  pinned: boolean
  togglePin?: (id: string) => void
  properties: string
  toggleProperties: () => void
  actions?: MobileWorkBoardProps['workflowActions']
  open?: OpenWorkBoardCoordinator
}) {
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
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
  const history = isHistory(item)
  const archived = item.workspaceBinding === 'exclusive' && item.stageContext?.archived
  const press = async (
    action: 'recover' | 'pick' | 'open',
    selected?: string,
    targetSession?: MobileWorkBoardItem['coordinator']
  ) => {
    if (request.current) {
      return
    }
    const token = Symbol()
    request.current = token
    const current = () => request.current === token
    setBusy(true)
    setError(undefined)
    try {
      if (action === 'recover' && actions) {
        if (history) {
          const result = await actions.update(item.id, item.version, { status: 'in_review' })
          if (current() && result.contextSyncWarning) {
            setError(result.contextSyncWarning)
          }
        } else if (item.workspaceId) {
          await actions.restoreWorkspace(item.workspaceId)
        } else {
          throw new Error(
            t('components.protocolBlockScreen.updateDesktopTitle', 'Update Orca on this host')
          )
        }
      } else if (action === 'pick' && !item.coordinator && item.hasHistorySessions) {
        const rows = await onChoices(item.id)
        if (current()) {
          setChoices(rows)
        }
      } else if (open) {
        await open(
          item,
          current,
          selected,
          targetSession ? { targetSession } : { focusCoordinator: true }
        )
      }
    } catch (err) {
      if (current()) {
        setError(errorMessage(err))
      }
    } finally {
      if (current()) {
        request.current = null
        setBusy(false)
      }
    }
  }
  return (
    <View style={styles.sessionActions}>
      <ListSection variant="insetGrouped">
        {history || archived ? (
          <ListRow
            title={
              history
                ? t('workBoard.detail.reopen', 'Reopen task')
                : t('workBoard.detail.restoreWorkspace', 'Restore workspace')
            }
            variant="action"
            disabled={!actions || busy}
            onPress={() => void press('recover')}
          />
        ) : (
          <ListRow
            title={
              item.coordinator
                ? item.waiting
                  ? t('workBoard.review', 'Review decision')
                  : t('workBoard.continue', 'Continue coordinator')
                : t('workBoard.start', 'Start coordinator')
            }
            variant="navigation"
            detail={busy ? '…' : undefined}
            disabled={!open || busy}
            onPress={() => void press('pick')}
          />
        )}
        {choices && !item.coordinator ? (
          <>
            {choices.map((choice) => (
              <ListRow
                key={choice.key}
                title={choice.title}
                variant="twoLine"
                subtitle={formatAgentTypeLabel(choice.agent)}
                disabled={!open || busy}
                onPress={() => void press('open', choice.key)}
              />
            ))}
            <ListRow
              title={t('workBoard.newGemini', 'New Gemini coordinator')}
              variant="action"
              disabled={!open || busy}
              onPress={() => void press('open')}
            />
          </>
        ) : null}
        <ListRow
          title={
            pinned
              ? t('workBoard.cockpit.unpin', 'Unpin')
              : t('workBoard.cockpit.pin', 'Pin to top')
          }
          variant="action"
          disabled={!togglePin}
          onPress={() => togglePin?.(item.id)}
        />
        {item.version !== undefined && (
          <ListRow title={properties} variant="navigation" onPress={toggleProperties} />
        )}
      </ListSection>
      <WorkSessionList
        item={item}
        disabled={!open || busy}
        select={(s) => void press('open', undefined, s)}
      />
      {error && (
        <View style={styles.controls}>
          <Banner
            tone="danger"
            title={t('components.nativeScreenRecovery.title', 'Something went wrong')}
            message={error}
          />
        </View>
      )}
    </View>
  )
}
