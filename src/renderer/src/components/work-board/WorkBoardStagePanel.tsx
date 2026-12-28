import { WorkBoardStageActions } from './WorkBoardStageActions'
import { CheckDocumentUpdates } from './WorkBoardDocWatchBanner'
import { MessageSquare, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { ResourceLink, WorkResourceLinks } from './WorkResourceLinks'
import { releaseSkills } from '../../../../shared/work-items/workflow-stage-actions'
import { workStageResources } from '../../../../shared/work-items/quick-intake'
import {
  stageRunHint,
  type WorkflowStageId,
  type WorkflowStageStatus
} from '../../../../shared/work-items/workflow-stages'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import { useBoardLabels } from './work-board-labels'
import type { Item, Workspace } from './work-board-rpc'
import { workSessionKey } from './work-board-session'
import { workStageLabels } from './work-stage-labels'
import { reviewStatuses, WorkRepositoryStatusList } from './WorkBoardDeliveryTab'

export type StagePanelContext = {
  finishCheck: React.ReactNode
  workspace?: Workspace
  codexSessions: WorkBoardSession[]
  selectChat: (key: string) => void
  openDetails: (
    tab: 'overview' | 'environment' | 'delivery',
    action?: 'description' | 'simulators'
  ) => void
}

function StageContent({
  finishCheck,
  item,
  stage,
  workspace,
  codexSessions,
  selectChat,
  readOnly,
  openDetails
}: StagePanelContext & { item: Item; stage: WorkflowStageId; readOnly: boolean }) {
  const t = useTranslate()
  const { reviews } = useBoardLabels()
  const summary = item.deliverySummary
  const preview = (
    <p className="line-clamp-2 whitespace-pre-line">{item.description.trim() || item.title}</p>
  )
  function simulators() {
    if (
      item.deliveryScope === 'custom' &&
      !workspace?.repositories.some((repo) => repo.name.toLowerCase() === 'mobile')
    ) {
      return null
    }
    return workspace?.androidSimulator || workspace?.iosSimulator ? (
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['Android', workspace.androidSimulator],
            ['iOS', workspace.iosSimulator]
          ] as const
        ).map(
          ([platform, name]) =>
            name && (
              <Badge key={platform} variant="compactOutline">
                {t('workBoard.panel.simulator', '{{platform}} simulator · {{name}}', {
                  platform,
                  name
                })}
              </Badge>
            )
        )}
      </div>
    ) : (
      <div className="flex flex-wrap items-center gap-2">
        <span>{t('workBoard.panel.noDevices', 'No simulator linked yet.')}</span>
        <Button
          size="xs"
          variant="outline"
          disabled={readOnly}
          onClick={() => openDetails('overview', 'simulators')}
        >
          {t('workBoard.native.bindSimulator', 'Bind simulator')}
        </Button>
      </div>
    )
  }
  switch (stage) {
    case 'fact_audit':
      return item.workflowPreset === 'standard' ? (
        <p>
          {t(
            'workBoard.panel.workFactHint',
            'Compare Android and iOS for this request, check both against FACT and back, and verify the release notes.'
          )}
        </p>
      ) : (
        <p>
          {t('workBoard.calendar.runFactAudit', 'Version FACT audit')} · {releaseSkills.fact}
        </p>
      )
    case 'pre_review_regression':
      return (
        <>
          <p>
            {releaseSkills.regression} ·{' '}
            {t('workBoard.stages.releaseBuilds', 'Android and iOS Release builds')}
          </p>
          {simulators()}
        </>
      )
    case 'data_review_t1':
    case 'data_review_t3':
    case 'data_review_t7':
      return (
        <p>
          {t('workBoard.calendar.dataReview', 'Post-release data review')} · {releaseSkills.review}
        </p>
      )
    case 'prd_design_review':
    case 'tracking_implement':
    case 'tracking_review': {
      const resources = workStageResources(item.description, workspace?.resources ?? [])
      return (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {resources.length ? (
              <WorkResourceLinks resources={resources} />
            ) : (
              <>
                <span>{t('workBoard.panel.noLinks', 'No PRD or Figma links yet.')}</span>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={readOnly}
                  onClick={() => openDetails('overview', 'description')}
                >
                  {t('workBoard.panel.addLinks', 'Add links')}
                </Button>
              </>
            )}
          </div>
          {stage === 'tracking_implement' && (
            <WorkRepositoryStatusList item={item} workspace={workspace} showPaths />
          )}
          {stage === 'prd_design_review' && preview}
          <p className="text-muted-foreground">
            {stage === 'prd_design_review'
              ? t(
                  'workBoard.panel.prdHint',
                  'Use review-prd to check requirements, designs and acceptance criteria.'
                )
              : t(
                  'workBoard.panel.trackingHint',
                  'Check event names, fields, timing, duplicates and missing events.'
                )}
          </p>
        </>
      )
    }
    case 'tech_design':
      return (
        <>
          {preview}
          <div className="flex flex-wrap items-center gap-2">
            <span>
              {t('workBoard.native.openTodos', 'To-dos {{count}}', { count: item.todoCount })}
            </span>
            <Button size="xs" variant="outline" onClick={() => openDetails('overview')}>
              {t('workBoard.panel.overview', 'View overview')}
            </Button>
          </div>
          {workspace?.repositories.some((r) => r.status !== 'cleaned') ? (
            <p>
              {workspace.repositories
                .filter((r) => r.status !== 'cleaned')
                .map((r) => r.name)
                .join(' · ')}
            </p>
          ) : (
            <Button
              className="justify-self-start"
              size="xs"
              variant="outline"
              onClick={() => openDetails('environment')}
            >
              {t('workBoard.native.addRepository', 'Add repository')}
            </Button>
          )}
        </>
      )
    case 'implement':
      return (
        <>
          <WorkRepositoryStatusList item={item} workspace={workspace} showPaths />
          <div className="flex flex-wrap items-center gap-1.5">
            {codexSessions.length ? (
              codexSessions.map((session) => (
                <Button
                  key={workSessionKey(session)}
                  size="xs"
                  variant="outline"
                  className="max-w-full"
                  onClick={() => selectChat(workSessionKey(session))}
                >
                  <MessageSquare />{' '}
                  <span className="truncate" title={session.title}>
                    {t('workBoard.panel.codexSession', 'Codex session · {{title}}', {
                      title: session.title
                    })}
                  </span>
                </Button>
              ))
            ) : (
              <span className="text-muted-foreground">
                {t('workBoard.panel.noCodex', 'No linked Codex sessions yet.')}
              </span>
            )}
          </div>
        </>
      )
    case 'feature_test':
      return (
        <>
          {item.deliveryScope !== 'server' && simulators()}
          <WorkRepositoryStatusList item={item} workspace={workspace} showPaths />
          <p>
            {item.deliveryScope === 'custom'
              ? t(
                  'workBoard.panel.verifyHint',
                  'Run project checks and verify the changed flow from its entry point.'
                )
              : t(
                  'workBoard.panel.featureTestHint',
                  'Verify core flows, edge cases and regressions in PPE. Record the build and results.'
                )}
          </p>
        </>
      )
    case 'ui_acceptance':
      return (
        <>
          {simulators()}
          <p>
            {summary?.uiSummary ||
              t(
                'workBoard.panel.uiHint',
                'Check layout, copy and interactions against the design.'
              )}
          </p>
        </>
      )
    case 'tracking_verify':
    case 'verify':
      return (
        <>
          <p>
            {stage === 'tracking_verify'
              ? summary?.trackingSummary ||
                t(
                  'workBoard.panel.trackingHint',
                  'Check event names, fields, timing, duplicates and missing events.'
                )
              : t(
                  'workBoard.panel.verifyHint',
                  'Run project checks and verify the changed flow from its entry point.'
                )}
          </p>
          <WorkRepositoryStatusList item={item} workspace={workspace} showPaths />
        </>
      )
    case 'review_deliver':
      return (
        <>
          {!readOnly && finishCheck}
          <div className="flex flex-wrap items-center gap-2">
            <span>
              {t('workBoard.delivery.review', 'Cross-review')} · {reviews[item.crossReviewMode]}
            </span>
            <Badge
              variant={summary?.reviewStatus === 'changes_requested' ? 'warning' : 'compactOutline'}
            >
              {reviewStatuses(t)[summary?.reviewStatus ?? 'pending']}
            </Badge>
            <Button size="xs" variant="outline" onClick={() => openDetails('delivery')}>
              {t('workBoard.panel.openDelivery', 'Open delivery sheet')}
            </Button>
          </div>
          {summary?.prUrls?.length ? (
            <div className="flex flex-wrap gap-1">
              {summary.prUrls.map((url) => (
                <ResourceLink key={url} url={url} label={url} />
              ))}
            </div>
          ) : null}
          {!!summary?.risks?.length && (
            <p>
              {t('workBoard.delivery.risks', 'Risks')} · {summary.risks.join(' · ')}
            </p>
          )}
        </>
      )
  }
}

export function WorkBoardStagePanel({
  item,
  stage,
  readOnly,
  pending,
  change,
  close,
  refresh,
  ...context
}: StagePanelContext & {
  item: Item
  stage: WorkflowStageId
  readOnly: boolean
  refresh: () => Promise<void>
  pending: boolean
  change: (status?: WorkflowStageStatus) => void
  close: () => void
}) {
  const t = useTranslate()
  const status = item.workflowStages[stage]?.status ?? 'idle'
  const label = workStageLabels(t, item.workflowPreset)[stage]
  const hint = stageRunHint(item, stage, t)
  return (
    <section
      id="work-board-stage-panel"
      aria-label={label}
      className="flex min-h-0 min-w-0 flex-col gap-2 pt-3 text-xs"
    >
      <header className="flex min-w-0 flex-wrap items-center justify-between">
        <h2 className="mr-auto text-sm font-semibold">{label}</h2>
        {!readOnly && (stage === 'prd_design_review' || stage === 'tracking_review') && (
          <CheckDocumentUpdates workId={item.id} refresh={refresh} compact />
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('workBoard.panel.collapse', 'Collapse stage panel')}
          onClick={close}
        >
          <X />
        </Button>
      </header>
      <div className="scrollbar-sleek grid min-h-0 grid-cols-1 gap-1.5 overflow-y-auto [overflow-wrap:anywhere]">
        {['ui_acceptance', 'tech_design', 'feature_test'].includes(stage) && (
          <WorkResourceLinks
            resources={workStageResources(
              item.description,
              context.workspace?.resources ?? []
            ).filter((r) => stage !== 'ui_acceptance' || r.primary)}
          />
        )}
        <StageContent readOnly={readOnly} item={item} stage={stage} {...context} />
      </div>
      {!readOnly && (
        <>
          {hint && <p className="text-muted-foreground">{hint}</p>}
          <WorkBoardStageActions
            status={status}
            pending={pending}
            runDisabled={!!hint}
            runLabel={
              stage === 'fact_audit' && item.workflowPreset === 'standard'
                ? t('workBoard.cockpit.run', 'Run: {{stage}}', { stage: label })
                : undefined
            }
            change={change}
          />
        </>
      )}
    </section>
  )
}
