import type { ReactNode, CSSProperties } from 'react'
import { Badge } from '@/components/ui/badge'
import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import { useBoardLabels } from './work-board-labels'
import type { BoardData } from './WorkBoardPage'
import type { Item } from './work-board-rpc'
import { Coordinator } from './WorkBoardCoordinator'

export function WorkBoardCard({
  item,
  data,
  open,
  refresh,
  handle
}: {
  item: Item
  data: BoardData
  open: (id: string) => void
  refresh: () => Promise<void>
  handle?: ReactNode
}) {
  const t = useTranslate(),
    { priorities } = useBoardLabels()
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
        {item.todoCount > 0 && (
          <p className="text-xs text-muted-foreground">
            {t('workBoard.native.openTodos', 'To-dos {{count}}', { count: item.todoCount })}
          </p>
        )}
        {waiting && (
          <p className="text-xs text-muted-foreground">
            {t('workBoard.native.question', 'Awaiting an answer')}
          </p>
        )}
        {!['done', 'canceled'].includes(item.status) && (
          <div className="ml-auto" onClick={(e) => e.stopPropagation()}>
            <Coordinator compact item={{ ...item, waiting }} refresh={refresh} />
          </div>
        )}
      </div>
    </article>
  )
}
