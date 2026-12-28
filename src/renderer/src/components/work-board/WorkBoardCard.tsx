import type { ReactNode, CSSProperties } from 'react'
import { Zap } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import { WorkBoardCommandStatus } from './WorkBoardCommandStatus'
import { useBoardLabels } from './work-board-labels'
import type { BoardData } from './WorkBoardPage'
import type { Item } from './work-board-rpc'

import { stageSubtitle, currentWorkStage, workStageIds, workStageLabels } from './work-stage-labels'

export function WorkBoardCard({
  item,
  data,
  open,
  handle
}: {
  item: Item
  data: BoardData
  open: (id: string) => void
  handle?: ReactNode
}) {
  const t = useTranslate(),
    { priorities, presets } = useBoardLabels()
  const stages = workStageIds(item)
  const labels = workStageLabels(t, item.workflowPreset)
  const activeStage = stages.length ? currentWorkStage(item) : undefined
  const completed = stages.filter((id) =>
    ['done', 'skipped'].includes(item.workflowStages[id]?.status)
  ).length
  const showProgress =
    (stages.length > 0 && !item.directDirectory && item.workflowPreset !== 'quick_fix') ||
    stages.some((id) => item.workflowStages[id] && item.workflowStages[id].status !== 'idle')
  const progress =
    item.workflowPreset !== 'quick_fix'
      ? stageSubtitle(item, t)
      : activeStage
        ? `${labels[activeStage]} · ${stages.indexOf(activeStage) + 1}/${stages.length}`
        : `${completed}/${stages.length}`
  const locale = useIntlLocale()
  const gitRepositories = item.workspaceGitStatus?.repositories ?? []
  const space = data.spaces.find((s) => s.id === item.workspaceId)
  const ranked =
    gitRepositories.length > 3
      ? [...gitRepositories]
          .sort((a, b) => Number(b.hasChanges === true) - Number(a.hasChanges === true))
          .slice(0, 2)
      : gitRepositories
  const repoName = (repo: (typeof gitRepositories)[number]) =>
    repo.name ??
    space?.repositories.find((r) => r.repositoryId === repo.repositoryId)?.name ??
    repo.repositoryId
  const waiting = item.waiting || !!item.display?.pendingQuestionThreadIds?.length
  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => open(item.id)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && ['Enter', ' '].includes(e.key)) {
          e.preventDefault()
          open(item.id)
        }
      }}
      className="grid min-w-0 cursor-pointer gap-2 rounded-xl border border-foreground/10 bg-card/95 p-3 text-card-foreground transition-colors hover:border-foreground/25"
    >
      <div className="flex items-center gap-1.5">
        {handle}
        <WorkBoardCommandStatus item={item} prs={data.prs} />
        <strong
          title={item.title}
          className="min-w-0 flex-1 truncate text-sm leading-5 font-medium"
        >
          {item.title}
        </strong>
        <span className="shrink-0 font-mono text-3xs text-muted-foreground">{item.identifier}</span>
      </div>
      {!!gitRepositories.length && (
        <div className="flex flex-wrap gap-1">
          {ranked.map((repo) => {
            const dirty = repo.hasChanges
            const name = repoName(repo)
            const state = dirty
              ? t('workBoard.native.dirtyGit', 'Uncommitted or unpushed changes')
              : dirty === false && !repo.error
                ? t('workBoard.native.cleanGit', 'No uncommitted or unpushed changes')
                : t('workBoard.native.unknownGit', 'Git status pending')
            return (
              <span
                key={repo.repositoryId}
                title={[
                  state,
                  repo.checkedAt && new Date(repo.checkedAt).toLocaleString(locale),
                  repo.error
                ]
                  .filter(Boolean)
                  .join(' · ')}
                className={`max-w-full truncate rounded border px-1.5 py-0.5 text-2xs ${
                  dirty
                    ? 'border-status-warning-foreground/30 bg-status-warning-foreground/10 text-status-warning-foreground'
                    : 'border-border text-muted-foreground'
                }`}
              >
                {name}
              </span>
            )
          })}
          {ranked.length < gitRepositories.length && (
            <span
              className="rounded border px-1.5 py-0.5 text-2xs text-muted-foreground"
              title={gitRepositories.map(repoName).join(', ')}
            >
              +{gitRepositories.length - ranked.length}
            </span>
          )}
        </div>
      )}
      {item.liveSummary &&
        ['in_progress', 'in_review'].includes(item.display?.status ?? item.status) && (
          <p className="truncate text-xs text-muted-foreground">{item.liveSummary}</p>
        )}
      {space && (space.androidSimulator || space.iosSimulator) && (
        <div className="flex flex-wrap gap-2 text-xs">
          {(['android', 'ios'] as const).map((platform) => {
            const name = platform === 'android' ? space.androidSimulator : space.iosSimulator
            if (!name) {
              return null
            }
            const hue = data.settings.simulatorColors?.[platform]?.[name]
            const style: CSSProperties & { '--hue': number } = {
              '--hue': hue ?? (platform === 'android' ? 150 : 290)
            }
            return (
              <Badge
                key={platform}
                title={
                  platform === 'ios'
                    ? t('workBoard.native.iosPlatform', 'iOS')
                    : t('workBoard.native.androidPlatform', 'Android')
                }
                className="max-w-full"
                variant="simulator"
                style={style}
              >
                <span className="truncate">{name}</span>
              </Badge>
            )
          })}
        </div>
      )}
      {item.priority !== 'none' && (
        <Badge variant={item.priority}>{priorities[item.priority]}</Badge>
      )}
      <div className="flex flex-wrap items-center justify-between gap-1 empty:hidden">
        {item.autoPilotUntil && !['done', 'canceled'].includes(item.status) && (
          <Badge variant="compactOutline">
            <Zap />
            {t('workBoard.pilot.badge', 'Auto-advancing')}
          </Badge>
        )}
        {showProgress && (
          <Badge
            variant="compactMuted"
            className="h-auto max-w-full whitespace-normal"
            title={progress}
          >
            {progress}
          </Badge>
        )}
        {item.workflowPreset === 'quick_fix' && (
          <Badge variant="compactMuted">{presets.quick_fix}</Badge>
        )}
        {item.todoCount > 0 && (
          <p className="text-xs text-muted-foreground">
            {t('workBoard.native.openTodos', 'To-dos {{count}}', { count: item.todoCount })}
          </p>
        )}
        {waiting && (
          <Badge variant="warning" className="ml-auto">
            {t('workBoard.native.waitingReply', 'Awaiting reply')}
          </Badge>
        )}
      </div>
    </article>
  )
}
