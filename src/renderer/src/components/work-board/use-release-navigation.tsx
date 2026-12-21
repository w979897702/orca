import { locateWork } from '@/work-first/work-tab-memory'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { ArrowLeft, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { BoardData } from './use-work-board-data'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { Item, Workspace } from './work-board-rpc'
import { primaryWorktree, type useBoardNavigation } from './use-work-board-workspace'
import type { BoardVersion } from '../../../../shared/work-items/release-readiness'

export function useReleaseVisibility(
  data: BoardData | undefined,
  { versionFilter, setVersionFilter }: ReturnType<typeof useBoardNavigation>,
  view: string,
  setView: (view: string) => void
) {
  const enabled = data && (data.settings.releaseManagementEnabled ?? true)
  useEffect(() => {
    if (enabled !== false) {
      return
    }
    if (view === 'calendar') {
      setView('cockpit')
    }
    if (versionFilter !== null) {
      setVersionFilter(null)
    }
  }, [enabled, view, versionFilter, setVersionFilter, setView])
  return !!enabled
}

export function useReleaseNavigation({
  cockpit,
  releaseOpen,
  item,
  spaces,
  versions,
  navigation,
  showList,
  setReleaseOpen,
  setBriefOpen,
  setListCollapsed
}: {
  cockpit: boolean
  releaseOpen: boolean
  item: Item | undefined
  spaces: Workspace[] | undefined
  versions: BoardVersion<Item>[]
  navigation: ReturnType<typeof useBoardNavigation>
  showList: () => void
  setReleaseOpen: (open: boolean) => void
  setBriefOpen: (open: boolean) => void
  setListCollapsed: (collapsed: boolean) => void
}) {
  const t = useTranslate()
  const { select, setHistory } = navigation
  const [calendarTab, setCalendarTab] = useState<'timeline' | 'schedule'>('timeline')
  const [returnToReleaseVersion, setOrigin] = useState<{ version: string; workId: string }>()
  const [selectedVersion, setSelectedVersion] = useState<string>()
  if (
    returnToReleaseVersion &&
    (!cockpit ||
      navigation.selectedId !== returnToReleaseVersion.workId ||
      (item && item.id !== returnToReleaseVersion.workId))
  ) {
    setOrigin(undefined)
  }

  function viewVersion(key: string | null, workId?: string) {
    setOrigin(releaseOpen && key && workId ? { version: key, workId } : undefined)
    showList()
    setBriefOpen(false)
    select((current) => workId ?? current)
    navigation.resetFilters(key)
    setHistory(true)
    setListCollapsed(false)
  }

  function openPr(version: string, work: Item, url: string, external: boolean) {
    const space = spaces?.find((s) => s.id === work.workspaceId)
    const tree =
      !external &&
      !space?.archivedAt &&
      !['done', 'canceled'].includes(work.status) &&
      primaryWorktree(useAppStore.getState(), work, space)
    if (!tree) {
      void openSystemHttpLink(url)
      return
    }
    viewVersion(version, work.id)
    navigation.focus[1]({
      workId: work.id,
      location: locateWork(work.id, tree),
      link: { url, label: `${work.identifier} · ${work.title}` }
    })
  }

  function openReadiness(key?: string) {
    if (key) {
      setSelectedVersion(key)
    }
    setCalendarTab('timeline')
    setReleaseOpen(true)
  }
  const returnBar = returnToReleaseVersion && item?.id === returnToReleaseVersion.workId && (
    <div className="flex min-w-0 shrink-0 items-center gap-2 border-b bg-muted/40 px-3 py-1 text-xs text-muted-foreground">
      <span className="truncate">
        {t('workFirst.releaseOrigin', 'From releases · {{version}}', {
          version:
            versions.find((v) => v.version === returnToReleaseVersion.version)?.label ??
            returnToReleaseVersion.version
        })}
      </span>
      <Button
        size="xs"
        variant="ghost"
        onClick={() => openReadiness(returnToReleaseVersion.version)}
      >
        <ArrowLeft />
        {t('workFirst.returnRelease', 'Back to release overview')}
      </Button>
      <Button
        className="ml-auto"
        size="icon-xs"
        variant="ghost"
        aria-label={t('workBoard.native.closeDialog', 'Close')}
        onClick={() => setOrigin(undefined)}
      >
        <X />
      </Button>
    </div>
  )
  return {
    returnBar,
    openReadiness,
    viewVersion,
    openSchedule: () => {
      setBriefOpen(false)
      setCalendarTab('schedule')
      setReleaseOpen(true)
    },
    releaseProps: {
      openPr,
      viewVersion,
      selectedVersion,
      selectVersion: setSelectedVersion,
      tab: calendarTab,
      setTab: setCalendarTab
    }
  }
}
