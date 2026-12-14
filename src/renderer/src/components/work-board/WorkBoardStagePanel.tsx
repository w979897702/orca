import { WorkBoardDocWatchBanner } from './WorkBoardDocWatchBanner'
import {
  Check,
  ExternalLink,
  MessageSquare,
  Play,
  RotateCw,
  SkipForward,
  Undo2,
  X
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { workStageResources } from '../../../../shared/work-items/quick-intake'
import type {
  WorkflowStageId,
  WorkflowStageStatus
} from '../../../../shared/work-items/workflow-stages'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import { useBoardLabels } from './work-board-labels'
import type { Item, Workspace } from './work-board-rpc'
import { workSessionKey } from './work-board-session'
import { workStageLabels } from './work-stage-labels'
import { reviewStatuses, WorkRepositoryStatusList } from './WorkBoardDeliveryTab'

export type StagePanelContext = {
  workspace?: Workspace
  codexSessions: WorkBoardSession[]
  selectChat: (key: string) => void
  openDetails: (
    tab: 'overview' | 'environment' | 'delivery',
    action?: 'description' | 'simulators'
  ) => void
}

function ResourceLink({ url, label, primary }: { url: string; label: string; primary?: boolean }) {
  return (
    <a
      href={url}
      title={url}
      className="inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-accent hover:underline data-[primary=true]:bg-secondary data-[primary=true]:font-medium"
      data-primary={primary}
      onClick={(event) => {
        event.preventDefault()
        void openSystemHttpLink(url)
      }}
    >
      <span className="truncate">{label}</span>
      <ExternalLink aria-hidden className="size-3 shrink-0" />
    </a>
  )
}

function StageContent({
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
  switch (stage) {
    case 'prd_design_review':
    case 'tracking_implement':
    case 'tracking_review': {
      const resources = workStageResources(item.description, workspace?.resources ?? [])
      return (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {resources.length ? (
              resources.map(({ name, url, primary }) => (
                <ResourceLink
                  key={url}
                  url={url}
                  primary={primary}
                  label={
                    name === '飞书文档'
                      ? t('workBoard.intake.feishu', 'Feishu document')
                      : name === 'Figma 设计稿'
                        ? t('workBoard.intake.figma', 'Figma design')
                        : name
                  }
                />
              ))
            ) : (
              <>
                <span>{t('workBoard.panel.noLinks', 'No PRD or Figma links yet.')}</span>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={readOnly}
                  onClick={() => openDetails('overview', 'description')}
                >
                  {t('workBoard.panel.addLinks', 'Add links in Overview')}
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
                  onClick={() => selectChat(workSessionKey(session))}
                >
                  <MessageSquare />{' '}
                  {t('workBoard.panel.codexSession', 'Codex session · {{title}}', {
                    title: session.title
                  })}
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
    case 'ui_acceptance':
      return (
        <>
          {workspace?.androidSimulator || workspace?.iosSimulator ? (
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
          )}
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
  const rerun = status === 'in_progress' || status === 'done'
  const label = workStageLabels(t, item.workflowPreset)[stage]
  return (
    <section
      id="work-board-stage-panel"
      aria-label={label}
      className="flex max-h-[min(220px,30vh)] min-h-0 shrink-0 flex-col gap-2 border-b bg-card px-4 py-2.5 text-xs text-card-foreground"
    >
      <header className="flex shrink-0 items-center justify-between">
        <h2 className="text-sm font-semibold">{label}</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('workBoard.panel.collapse', 'Collapse stage panel')}
          onClick={close}
        >
          <X />
        </Button>
      </header>
      <div className="scrollbar-sleek grid min-h-0 gap-1.5 overflow-y-auto [overflow-wrap:anywhere]">
        {[
          'prd_design_review',
          'tracking_review',
          'tracking_implement',
          'ui_acceptance',
          'tech_design'
        ].includes(stage) &&
          !readOnly && <WorkBoardDocWatchBanner item={item} refresh={refresh} controls />}
        {['ui_acceptance', 'tech_design'].includes(stage) && (
          <div className="flex flex-wrap gap-1">
            {workStageResources(item.description, context.workspace?.resources ?? [])
              .filter((r) => r.primary)
              .map((r) => (
                <ResourceLink key={r.url} url={r.url} label={r.name} />
              ))}
          </div>
        )}
        <StageContent readOnly={readOnly} item={item} stage={stage} {...context} />
      </div>
      {!readOnly && (
        <footer className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button size="xs" disabled={pending} onClick={() => change()}>
            {rerun ? <RotateCw /> : <Play />}
            {rerun
              ? t('workBoard.panel.rerun', 'Run again')
              : t('workBoard.stages.run', 'Run this stage')}
          </Button>
          {status !== 'done' && (
            <Button size="xs" variant="outline" disabled={pending} onClick={() => change('done')}>
              <Check />
              {t('workBoard.stages.markDone', 'Mark as done')}
            </Button>
          )}
          {status !== 'skipped' && (
            <Button size="xs" variant="ghost" disabled={pending} onClick={() => change('skipped')}>
              <SkipForward />
              {t('workBoard.stages.skip', 'Skip this stage')}
            </Button>
          )}
          {status !== 'idle' && (
            <Button size="xs" variant="ghost" disabled={pending} onClick={() => change('idle')}>
              <Undo2 />
              {t('workBoard.stages.reset', 'Reset to not started')}
            </Button>
          )}
        </footer>
      )}
    </section>
  )
}
