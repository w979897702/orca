import type { ReactNode } from 'react'
import { rememberWorkFocus } from './shell-preferences'
import { cockpitShortcutTitle } from '@/components/work-board/use-cockpit-shortcuts'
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
  MoreHorizontal,
  Kanban,
  MonitorSmartphone,
  Plus,
  Zap,
  RefreshCw,
  Smartphone
} from 'lucide-react'
import { useState } from 'react'
import { WorkBoardUsageStatsDialog } from '@/components/work-board/WorkBoardUsageStatsDialog'
import { trackBoardUsage, withBoardUsage } from '@/components/work-board/work-board-rpc'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function WorkInbox({
  view,
  setView,
  query,
  searchRef,
  setQuery,
  children,
  scheduleCount,
  focusCount,
  deviceCount,
  openReleases,
  openBrief,
  bindDirectory,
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
  children: (actions: ReactNode) => ReactNode
  scheduleCount: number
  deviceCount: number
  focusCount: number
  openReleases: () => void
  openBrief: () => void
  bindDirectory: () => void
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
  const calendarOpen = view === 'calendar' || view === 'releases'
  const boardTarget = view === 'board' ? 'cockpit' : 'board'
  const boardLabel =
    boardTarget === 'cockpit'
      ? t('workBoard.cockpit.title', 'Cockpit')
      : t('workBoard.native.board', 'Board')
  return (
    <div data-work-inbox="" className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-2 pt-2">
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
          className="min-w-0 flex-1"
          value={query}
          onChange={(e) => {
            if (!query.trim() && e.target.value.trim()) {
              trackBoardUsage('search')
            }
            setQuery(e.target.value)
          }}
        />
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
              <DropdownMenuItem onSelect={bindDirectory}>
                <Folder />
                {t('workBoard.direct.path', 'Bind a local directory directly (no worktree)')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={openImport}>
                <FolderInput />
                {t('workBoard.toolbar.importWorkspaces', 'Import Orca workspaces')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {children(
          <>
            <InboxButton
              label={t('workBoard.brief.title', 'Today’s focus')}
              disabled={!loaded}
              onClick={withBoardUsage('brief', openBrief)}
            >
              <Sparkles />
              {focusCount || null}
            </InboxButton>
            <InboxButton
              label={`${t('workFirst.calendar', 'Release calendar')} (${scheduleCount})`}
              pressed={calendarOpen}
              onClick={
                calendarOpen
                  ? withBoardUsage('cockpit', () => setView('cockpit'))
                  : withBoardUsage('releases', openReleases)
              }
            >
              <Calendar />
            </InboxButton>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('workBoard.native.more', 'More actions')}
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={withBoardUsage(boardTarget, () => setView(boardTarget))}
                >
                  <Kanban />
                  {boardLabel}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => {
                    void refresh()
                    trackBoardUsage('refresh')
                  }}
                >
                  <RefreshCw />
                  {t('workBoard.native.refresh', 'Refresh')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => {
                    trackBoardUsage('repos')
                    openDirectory('repositories')
                  }}
                >
                  <Layers />
                  {t('workBoard.native.repoDirectory', 'Repository directory')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setUsage(true)}>
                  <ChartBar />
                  {t('workBoard.usage.title', 'Usage statistics')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>
      <footer className="flex shrink-0 items-center justify-around border-t p-2">
        <InboxButton
          label={t('workFirst.settings', 'Settings and accounts')}
          onClick={() => {
            rememberWorkFocus()
            appStoreActions.openSettingsPage()
          }}
        >
          <Settings />
        </InboxButton>
        <InboxButton
          label={t('workFirst.pair', 'Pair a phone')}
          onClick={() => {
            rememberWorkFocus()
            appStoreActions.openMobilePage()
          }}
        >
          <Smartphone />
        </InboxButton>
        <InboxButton
          disabled={!loaded}
          label={t('workFirst.directories', 'Working directories')}
          onClick={() => openDirectory('workspaces')}
        >
          <Folder />
        </InboxButton>
        <InboxButton
          disabled={!loaded}
          label={t('workFirst.simulators', 'Simulator console')}
          onClick={withBoardUsage('console', openSettings)}
        >
          <MonitorSmartphone />
          {deviceCount}
        </InboxButton>
      </footer>
      {usage && <WorkBoardUsageStatsDialog close={() => setUsage(false)} />}
    </div>
  )
}
export function InboxButton({
  label,
  children,
  onClick,
  disabled,
  pressed
}: {
  label: string
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="toolbar"
          variant={pressed ? 'secondary' : 'ghost'}
          className="shrink-0"
          disabled={disabled}
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
