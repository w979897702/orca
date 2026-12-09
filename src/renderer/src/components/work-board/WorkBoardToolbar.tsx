import {
  FolderInput,
  Calendar,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
  PanelLeft,
  Plus,
  Zap,
  RefreshCw,
  Smartphone
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Action } from './work-board-actions'

export function WorkBoardToolbar({
  view,
  setView,
  query,
  setQuery,
  decisionCount,
  scheduleCount,
  focusCount,
  openBrief,
  listCollapsed,
  restoreList,
  onExpandSidebar,
  loaded,
  refresh,
  openCalendar,
  openSettings,
  openIntake,
  openImport,
  openCreate
}: {
  view: string
  setView: (view: string) => void
  query: string
  setQuery: (query: string) => void
  decisionCount: number
  scheduleCount: number
  focusCount: number
  openBrief: () => void
  listCollapsed: boolean
  restoreList: () => void
  onExpandSidebar: () => void
  loaded: boolean
  refresh: () => Promise<void>
  openCalendar: () => void
  openSettings: () => void
  openIntake: () => void
  openImport: () => void
  openCreate: () => void
}) {
  const t = useTranslate()
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const toggleSidebar = useAppStore((s) => s.toggleSidebar)
  const sidebarLabel = sidebarOpen
    ? t('workBoard.inbox.collapseSidebar', 'Collapse sidebar')
    : t('workBoard.inbox.expandSidebar', 'Expand sidebar')

  const restoreLabel = t('workBoard.cockpit.expand', 'Expand command list')
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b px-5">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={sidebarLabel}
            aria-expanded={sidebarOpen}
            onClick={() => {
              if (!sidebarOpen) {
                onExpandSidebar()
              }
              toggleSidebar()
            }}
          >
            {sidebarOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{sidebarLabel}</TooltipContent>
      </Tooltip>
      <Tabs
        value={view}
        onValueChange={(v) => {
          if (!(['board', 'cockpit'].includes(v) && ['board', 'cockpit'].includes(view))) {
            setQuery('')
          }
          setView(v)
        }}
      >
        <TabsList size="segmented">
          {Object.entries({
            cockpit: t('workBoard.cockpit.title', 'Cockpit'),
            board: t('workBoard.native.board', 'Board'),
            repositories: t('workBoard.native.repositories', 'Repositories'),
            workspaces: t('workBoard.native.workspaces', 'Workspaces')
          }).map(([v, label]) => (
            <TabsTrigger key={v} value={v}>
              {label}
              {v === 'cockpit' && decisionCount > 0 && (
                <Badge variant="warning">{decisionCount}</Badge>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {view === 'cockpit' && listCollapsed && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={restoreLabel}
              onClick={() => restoreList()}
            >
              <PanelLeft />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{restoreLabel}</TooltipContent>
        </Tooltip>
      )}
      <Input
        density="compact"
        aria-label={t('workBoard.native.search', 'Search')}
        placeholder={
          view === 'board' || view === 'cockpit'
            ? t('workBoard.native.searchBoard', 'Search ID, title, group…')
            : t('workBoard.native.search', 'Search')
        }
        className="ml-auto w-48 min-w-12 shrink"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <Button size="sm" variant="ghost" disabled={!loaded} onClick={openSettings}>
        <Smartphone />
        {t('workBoard.native.simulators', 'Simulators')}
      </Button>
      <Button size="sm" variant="ghost" disabled={!loaded} onClick={openBrief}>
        <Sparkles />
        {t('workBoard.brief.title', 'Today’s focus')}
        {focusCount > 0 && <Badge variant="warning">{focusCount}</Badge>}
      </Button>
      <Button size="sm" variant="ghost" disabled={!loaded} onClick={openCalendar}>
        <Calendar />
        {t('workBoard.calendar.title', 'Release calendar')}
        {scheduleCount > 0 && <Badge variant="warning">{scheduleCount}</Badge>}
      </Button>
      <Action
        run={refresh}
        size="icon-sm"
        variant="ghost"
        title={t('workBoard.native.refresh', 'Refresh')}
      >
        <RefreshCw />
      </Action>
      <Button size="toolbar" variant="outline" disabled={!loaded} onClick={openIntake}>
        <Zap />
        {t('workBoard.intake.title', 'Quick intake')}
      </Button>
      <Button size="toolbar" variant="outline" disabled={!loaded} onClick={openImport}>
        <FolderInput />
        {t('workBoard.direct.import', 'Import workspaces')}
      </Button>
      <Button size="toolbar" onClick={openCreate}>
        <Plus />
        {t('workBoard.native.newWork', 'New Work')}
      </Button>
    </header>
  )
}
