import type { ReactNode, CSSProperties } from 'react'
import { Badge } from '@/components/ui/badge'
import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import { useBoardLabels } from './work-board-labels'
import type { BoardData } from './WorkBoardPage'
import type { Item } from './work-board-rpc'
import { Coordinator } from './WorkBoardCoordinator'
import { OpenZed } from './WorkBoardEnvironment'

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
      className="grid cursor-pointer gap-2 rounded-xl border border-foreground/10 bg-card/95 p-3 text-card-foreground shadow-xs transition hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-md"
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
          {gitRepositories.map((repo) => {
            const dirty = repo.hasChanges
            const name =
              repo.name ??
              space?.repositories.find((r) => r.repositoryId === repo.repositoryId)?.name ??
              repo.repositoryId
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
                className={`rounded border px-1.5 py-0.5 text-xs ${
                  dirty
                    ? 'border-status-warning-foreground/30 bg-status-warning-foreground/10 text-status-warning-foreground'
                    : 'border-border text-muted-foreground'
                }`}
              >
                {name}
              </span>
            )
          })}
        </div>
      )}
      {space ? (
        <div className="flex flex-wrap gap-2 text-xs">
          {(['android', 'ios'] as const).map((platform) => {
            const name = platform === 'android' ? space.androidSimulator : space.iosSimulator
            if (!name) {
              return null
            }
            const hue = data.settings.simulatorColors?.[platform]?.[name]
            const style: CSSProperties & { '--hue'?: number } = { '--hue': hue }
            return (
              <span key={platform}>
                {platform === 'android'
                  ? t('workBoard.native.androidPlatform', 'Android')
                  : t('workBoard.native.iosPlatform', 'iOS')}{' '}
                <Badge variant={hue === undefined ? 'secondary' : 'simulator'} style={style}>
                  {name}
                </Badge>
              </span>
            )
          })}
          {!space.androidSimulator && !space.iosSimulator && (
            <span className="text-muted-foreground">
              {t('workBoard.native.unbound', 'Unbound')}
            </span>
          )}
        </div>
      ) : (
        item.description && (
          <p className="line-clamp-2 text-xs leading-5 text-muted-foreground">{item.description}</p>
        )
      )}
      {item.todoCount > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('workBoard.native.openTodos', 'To-dos {{count}}', { count: item.todoCount })}
        </p>
      )}
      {(item.waiting || !!item.display?.pendingQuestionThreadIds?.length) && (
        <p className="text-xs text-muted-foreground">
          {t('workBoard.native.question', 'Awaiting an answer')}
        </p>
      )}
      {item.priority !== 'none' && (
        <Badge variant={item.priority}>{priorities[item.priority]}</Badge>
      )}
      {!['done', 'canceled'].includes(item.status) && (
        <div className="flex flex-wrap justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {space && <OpenZed compact space={space} />}
          <Coordinator item={item} refresh={refresh} />
        </div>
      )}
    </article>
  )
}
