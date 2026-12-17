import './work-first.css'
import { useEffect, createContext, useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import { PanelLeftOpen, PanelLeftClose, ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { useWindowWidth } from '@/components/right-sidebar/layout/use-window-width'
import { rememberWorkFocus, switchShell } from './shell-preferences'

export function useWorkSlots() {
  const [topBar, setTopBar] = useState<HTMLDivElement | null>(null)
  const [inbox, setInbox] = useState<HTMLDivElement | null>(null)
  const [menu, setMenu] = useState<HTMLDivElement | null>(null)
  const [drawer, setDrawer] = useState<HTMLDivElement | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  const [taskView, setTaskView] = useState<{ workId: string; tab: string }>()
  const [overview, setOverview] = useState(false)
  const width = useWindowWidth() ?? 1280
  const drawerOpen = useAppStoreKey('workDrawerOpen')
  const open = drawerOpen && !overview
  const side = useAppStoreFields(['activityBarPosition', 'workDrawerSection'], (s) =>
    s.activityBarPosition === 'side' && s.workDrawerSection === 'code' ? 40 : 0
  )
  const narrow = width < 552 + 274 + 18 + (drawerOpen ? 320 + side : 0)
  const [expandedAt, expand] = useState<number | null>(null)
  const hidden = collapsed || (narrow && expandedAt !== width)
  const overlay = width < 552 + 320 + 18 + side
  return {
    topBar,
    setTopBar,
    menu,
    setMenu,
    inbox,
    setInbox,
    drawer,
    setDrawer,
    hidden,
    overlay,
    open,
    overview,
    setOverview,
    taskView,
    setTaskView,
    narrow,
    setListCollapsed(value: boolean) {
      setCollapsed(value)
      expand(value ? null : width)
    }
  }
}
export const WorkSlots = createContext<ReturnType<typeof useWorkSlots> | null>(null)
export function useWorkShell() {
  const slots = useContext(WorkSlots)
  if (!slots) {
    throw new Error('WorkSlots')
  }
  return slots
}
export function WorkFirstShell({ children }: { children: React.ReactNode }) {
  const { inbox } = useWorkShell()
  useEffect(() => {
    document.addEventListener('focusin', rememberWorkFocus)
    return () => document.removeEventListener('focusin', rememberWorkFocus)
  }, [])
  return <>{inbox && createPortal(children, inbox)}</>
}
export function WorkWindowBar({ children }: { children?: React.ReactNode }) {
  const t = useTranslate()
  const { hidden, setListCollapsed } = useWorkShell()
  const board = useAppStoreKey('activeView') === 'work-board'
  const back = useAppStoreFields(
    ['activeView', 'previousViewBeforeSettings', 'previousViewBeforeMobile'],
    (s) =>
      (s.activeView === 'settings' && s.previousViewBeforeSettings === 'work-board') ||
      (s.activeView === 'mobile' && s.previousViewBeforeMobile === 'work-board')
  )
  return (
    <div className="titlebar" data-work-window="">
      <div className="titlebar-traffic-light-pad" />
      {children}
      {board && <span data-work-brand="">{t('workBoard.native.taskCenter', 'Task Center')}</span>}
      <div className="titlebar-no-drag">
        {board && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={
              hidden
                ? t('workBoard.cockpit.expand', 'Expand command list')
                : t('workBoard.cockpit.collapse', 'Collapse command list')
            }
            onClick={() => setListCollapsed(!hidden)}
          >
            {hidden ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
        )}
        {back && (
          <Button variant="ghost" size="sm" onClick={() => switchShell(true)}>
            <ArrowLeft />
            {t('workFirst.back', 'Return to Task Center')}
          </Button>
        )}
      </div>
    </div>
  )
}
