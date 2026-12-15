import { useAppStoreKey } from '@/store/use-app-store-keys'
import { cockpitShortcutTitle } from './use-cockpit-shortcuts'
import { appStoreActions } from '@/store/actions'
import {
  ChartBar,
  Calendar,
  FolderInput,
  ChevronDown,
  Folder,
  Layers,
  Settings,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
  PanelLeft,
  Plus,
  Zap,
  RefreshCw,
  Smartphone
} from 'lucide-react'
import { useState } from 'react'
import { WorkBoardUsageStatsDialog } from './WorkBoardUsageStatsDialog'
import { trackBoardUsage, withBoardUsage } from './work-board-rpc'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Action } from './work-board-actions'

export function WorkBoardToolbar({
  view,
  setView,
  query,
  searchRef,
  setQuery,
  decisionCount,
  scheduleCount,
  focusCount,
  deviceCount,
  openReleases,
  openBrief,
  listCollapsed,
  restoreList,
  onExpandSidebar,
  loaded,
  refresh,
  openDirectory,
  openSettings,
  openIntake,
  openImport,
  openCreate
}: {
  view: string
  setView: (view: string) => void
  searchRef: React.RefObject<HTMLInputElement | null>
  query: string
  setQuery: (query: string) => void
  decisionCount: number
  scheduleCount: number
  deviceCount: number
  focusCount: number
  openReleases: () => void
  openBrief: () => void
  listCollapsed: boolean
  restoreList: () => void
  onExpandSidebar: () => void
  loaded: boolean
  refresh: () => Promise<void>
  openDirectory: (kind: 'repositories' | 'workspaces') => void
  openSettings: () => void
  openIntake: () => void
  openImport: () => void
  openCreate: () => void
}) {
  const [usage, setUsage] = useState(false)
  const t = useTranslate()
  const sidebarOpen = useAppStoreKey('sidebarOpen')
  const toggleSidebar = appStoreActions.toggleSidebar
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
          trackBoardUsage(v === 'cockpit' ? 'cockpit' : 'board')
          setView(v)
        }}
      >
        <TabsList size="segmented">
          {Object.entries({
            cockpit: t('workBoard.cockpit.title', 'Cockpit'),
            board: t('workBoard.native.board', 'Board')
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
        ref={searchRef}
        title={
          view === 'cockpit'
            ? cockpitShortcutTitle(
                t('workBoard.native.searchBoard', 'Search ID, title, version…'),
                'Slash'
              )
            : undefined
        }
        density="compact"
        aria-label={t('workBoard.native.search', 'Search')}
        placeholder={
          view === 'board' || view === 'cockpit'
            ? t('workBoard.native.searchBoard', 'Search ID, title, version…')
            : t('workBoard.native.search', 'Search')
        }
        className="ml-auto w-48 min-w-12 shrink"
        value={query}
        onChange={(e) => {
          if (!query.trim() && e.target.value.trim()) {
            trackBoardUsage('search')
          }
          setQuery(e.target.value)
        }}
      />
      <Action
        run={async () => {
          await refresh()
          trackBoardUsage('refresh')
        }}
        size="icon-sm"
        variant="ghost"
        title={t('workBoard.native.refresh', 'Refresh')}
      >
        <RefreshCw />
      </Action>
      <Button
        size="sm"
        variant="ghost"
        disabled={!loaded}
        onClick={withBoardUsage('console', openSettings)}
        aria-label={t('workBoard.devices.title', 'Device console')}
        title={`${t('workBoard.devices.online', 'Running and online')} · ${deviceCount}`}
      >
        <Smartphone />
        <span>{deviceCount}</span>
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={!loaded}
        onClick={withBoardUsage('releases', openReleases)}
        title={t('workBoard.toolbar.releases', 'Releases')}
        aria-label={t('workBoard.toolbar.releases', 'Releases')}
      >
        <Calendar />
        {scheduleCount > 0 && <Badge variant="warning">{scheduleCount}</Badge>}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={!loaded}
        onClick={withBoardUsage('brief', openBrief)}
      >
        <Sparkles />
        {t('workBoard.brief.title', 'Today’s focus')}
        {focusCount > 0 && <Badge variant="warning">{focusCount}</Badge>}
      </Button>
      <div className="flex shrink-0 items-stretch rounded-md border border-border bg-background shadow-xs">
        <Button
          size="toolbar"
          title={
            view === 'cockpit'
              ? cockpitShortcutTitle(t('workBoard.intake.title', 'Quick intake'), 'KeyN')
              : undefined
          }
          disabled={!loaded}
          variant="menu-launch"
          onClick={openIntake}
        >
          <Plus />
          {t('workBoard.toolbar.new', 'New')}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              disabled={!loaded}
              variant="menu-segment"
              aria-label={t('workBoard.toolbar.new', 'New')}
            >
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={openIntake}>
              <Zap />
              {t('workBoard.intake.title', 'Quick intake')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={openCreate}>
              <Plus />
              {t('workBoard.native.newWork', 'New Work')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={openImport}>
              <FolderInput />
              {t('workBoard.toolbar.importWorkspaces', 'Import Orca workspaces')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={!loaded}
            title={t('workBoard.toolbar.settings', 'Settings')}
            aria-label={t('workBoard.toolbar.settings', 'Settings')}
          >
            <Settings />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setUsage(true)}>
            <ChartBar />
            {t('workBoard.usage.title', 'Usage statistics')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              trackBoardUsage('repos')
              openDirectory('repositories')
            }}
          >
            <Folder />
            {t('workBoard.native.repoDirectory', 'Repository directory')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openDirectory('workspaces')}>
            <Layers />
            {t('workBoard.native.workspaceDirectory', 'Workspace management')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={withBoardUsage('console', openSettings)}>
            <Smartphone />
            {t('workBoard.toolbar.simulators', 'Simulator devices')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {usage && <WorkBoardUsageStatsDialog close={() => setUsage(false)} />}
    </header>
  )
}
