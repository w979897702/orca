import { ArrowLeft, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { useAppStore } from '@/store'
import { locateWork } from '@/work-first/work-tab-memory'
import type { MyOpenPr } from '../../../../shared/work-items/my-open-prs'
import type { Item } from './work-board-rpc'
import type { BoardData } from './use-work-board-data'
import { WorkBoardMyPrsView } from './WorkBoardMyPrsView'
import { useMyOpenPrsPoll } from './work-board-sentinels'
import { primaryWorktree, type useBoardNavigation } from './use-work-board-workspace'
import type { useCockpitSession } from './use-cockpit-session'

export function useMyPrNavigation({
  data,
  active,
  refresh,
  item,
  navigation,
  openFromBoard,
  focusSession,
  setView,
  view
}: {
  data?: BoardData
  active: boolean
  refresh: () => Promise<void>
  item?: Item
  navigation: ReturnType<typeof useBoardNavigation>
  openFromBoard: (id: string) => void
  focusSession: ReturnType<typeof useCockpitSession>['focusSession']
  setView: (view: string) => void
  view: string
}) {
  const t = useTranslate()
  const items = data?.snapshot.items ?? []
  const spaces = data?.spaces
  const poll = useMyOpenPrsPoll(active && !!data, refresh)
  const [origin, setOrigin] = useState<string>()
  if (origin && (view !== 'cockpit' || navigation.selectedId !== origin)) {
    setOrigin(undefined)
  }
  function openWork(id: string) {
    const work = items.find((row) => row.id === id)
    if (work?.orcaCoordinator) {
      focusSession(id, work.orcaCoordinator)
    } else {
      openFromBoard(id)
    }
  }
  function openPr(pr: MyOpenPr, external: boolean) {
    const linked = pr.work
    const target =
      linked && !linked.archived ? items.find((row) => row.id === linked.workId) : undefined
    if (!external) {
      for (const work of [target, item]) {
        if (!work || ['done', 'canceled'].includes(work.status)) {
          continue
        }
        const space = spaces?.find((row) => row.id === work.workspaceId)
        if (space?.archivedAt) {
          continue
        }
        const tree = primaryWorktree(useAppStore.getState(), work, space)
        if (!tree) {
          continue
        }
        openFromBoard(work.id)
        setOrigin(work.id)
        navigation.focus[1]({
          workId: work.id,
          location: locateWork(work.id, tree),
          link: { url: pr.url, label: `${work.identifier} · ${work.title}` }
        })
        return
      }
    }
    void openSystemHttpLink(pr.url)
  }
  const prReturn = origin && item?.id === origin && (
    <div className="flex items-center gap-1 border-b bg-muted/40 px-3 py-1">
      <Button size="xs" variant="ghost" onClick={() => setView('prs')}>
        <ArrowLeft />
        {t('workBoard.myPrs.back', 'Back to my PRs')}
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        className="ml-auto"
        aria-label={t('workBoard.native.closeDialog', 'Close')}
        onClick={() => setOrigin(undefined)}
      >
        <X />
      </Button>
    </div>
  )
  const prView = view === 'prs' && data && (
    <WorkBoardMyPrsView
      snapshot={data.myOpenPrs}
      {...poll}
      error={poll.error || data.myOpenPrsError}
      {...{ openPr, openWork }}
    />
  )
  return { prView, prReturn }
}
