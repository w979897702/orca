import { ChevronRight, GitPullRequest, Loader2, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  matchesPrFilter,
  type MyOpenPrs,
  type MyOpenPr,
  type PrFilter
} from '../../../../shared/work-items/my-open-prs'
import { prFilters, prLabels, prErrorLabel } from '../../../../shared/work-items/my-open-pr-labels'
import { boardSelectPosition } from './work-board-actions'

export function WorkBoardMyPrsView({
  snapshot,
  busy,
  error,
  refresh,
  openPr,
  openWork
}: {
  snapshot?: MyOpenPrs
  busy: boolean
  error?: string
  refresh: () => void
  openPr: (pr: MyOpenPr, external: boolean) => void
  openWork: (id: string) => void
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [filter, setFilter] = useState<PrFilter>('all')
  const [repo, setRepo] = useState('*')
  const items = snapshot?.items ?? []
  const repos = [...new Set(items.map((pr) => pr.repository))].sort()
  const selected = repos.includes(repo) ? repo : '*'
  const rows = items.filter(
    (pr) => (selected === '*' || pr.repository === selected) && matchesPrFilter(pr, filter)
  )
  const message = error || prErrorLabel(snapshot?.error, t)
  const allRepos = t('workBoard.myPrs.repos', 'All repositories')
  const refreshLabel = t('workBoard.native.refresh', 'Refresh')
  return (
    <section
      data-my-prs=""
      className="flex min-h-0 flex-1 flex-col gap-3 bg-(--wf-bg-inspector) px-5 pt-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {prFilters(t).map(({ value, label }) => (
            <Button
              key={value}
              variant={value === filter ? 'secondary' : 'ghost'}
              size="pill"
              aria-pressed={value === filter}
              onClick={() => setFilter(value)}
            >
              {label}
            </Button>
          ))}
        </div>
        <Select value={selected} onValueChange={setRepo}>
          <SelectTrigger size="xs" className="max-w-56" aria-label={allRepos}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent {...boardSelectPosition}>
            <SelectItem value="*">{allRepos}</SelectItem>
            {repos.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
          {snapshot?.fetchedAt &&
            t('workBoard.myPrs.updated', 'Updated {{time}}', {
              time: new Date(snapshot.fetchedAt).toLocaleString(locale, {
                dateStyle: 'short',
                timeStyle: 'short'
              })
            })}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={refreshLabel}
            title={refreshLabel}
            disabled={busy || (snapshot?.error === 'limit' && !!snapshot.retryAt)}
            onClick={refresh}
          >
            {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <RefreshCw />}
          </Button>
        </div>
      </div>
      {message && (
        <div
          role="alert"
          className="rounded-md bg-(--wf-danger-bg) px-3 py-2 text-xs text-(--wf-danger-text)"
        >
          {message}
        </div>
      )}
      {snapshot && snapshot.issueCount > items.length && (
        <p className="text-xs text-muted-foreground">
          {t('workBoard.myPrs.truncated', 'Showing the 100 most recently updated PRs.')}
        </p>
      )}
      {!rows.length && (items.length > 0 || snapshot?.fetchedAt) && (
        <div className="m-auto flex flex-col items-center gap-3 text-sm text-muted-foreground">
          <GitPullRequest className="size-6" />
          {items.length ? (
            <>
              {t('workBoard.myPrs.noMatches', 'No matching PRs')}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setFilter('all')
                  setRepo('*')
                }}
              >
                {t('workBoard.myPrs.reset', 'Reset filters')}
              </Button>
            </>
          ) : (
            t('workBoard.myPrs.empty', 'No open PRs')
          )}
        </div>
      )}
      <div className="scrollbar-sleek min-h-0 overflow-y-auto pb-5">
        {rows.length > 0 && (
          <div className="divide-y divide-(--wf-border-hairline) rounded-xl border border-(--wf-border-card) bg-(--wf-bg-card) px-4">
            {rows.map((pr) => {
              const work = pr.work
              return (
                <article key={pr.url} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span
                        className="max-w-full truncate text-xs font-medium text-muted-foreground"
                        title={pr.repository}
                      >
                        {pr.repository.split('/').at(-1)} #{pr.number}
                      </span>
                      <a
                        href={pr.url}
                        className="text-sm font-semibold wrap-anywhere hover:underline"
                        onClick={(event) => {
                          event.preventDefault()
                          openPr(pr, event.altKey)
                        }}
                      >
                        {pr.title}
                      </a>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span
                        className="max-w-60 truncate font-mono"
                        title={`${pr.headRefName} → ${pr.baseRefName}`}
                      >
                        {pr.headRefName}
                      </span>
                      <time
                        dateTime={pr.updatedAt}
                        title={new Date(pr.updatedAt).toLocaleString(locale)}
                      >
                        {formatUiShortTimeAgo(Date.parse(pr.updatedAt), locale)}
                      </time>
                      {prLabels(pr, t).map(({ variant, label }) => (
                        <Badge key={label} variant={variant}>
                          {label}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  {work && (
                    <Button
                      size="sm"
                      variant="theme-accent-link"
                      title={work.title}
                      className="shrink-0"
                      onClick={() => openWork(work.workId)}
                    >
                      {work.identifier}
                      <ChevronRight />
                    </Button>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
