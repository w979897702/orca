import { createPortal } from 'react-dom'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { PanelRightClose } from 'lucide-react'
import { useWorkShell } from './WorkFirstShell'
import { useDisplayedWorkspace } from './workspace-presentation'

export function WorkDrawer({ children }: { children: React.ReactNode }) {
  const { drawer } = useWorkShell()
  return drawer ? createPortal(children, drawer) : null
}
export function useDrawerSlots() {
  const { setDrawer, open, hidden, narrow, overlay } = useWorkShell()
  const section = useAppStoreKey('workDrawerSection')
  const displayed = useDisplayedWorkspace()
  const t = useTranslate()
  const code = section === 'code' && !!displayed
  const header = (
    <>
      <div data-work-spacer="" className="titlebar" />
      <div className="flex h-10 shrink-0 items-center gap-2 px-3" data-work-drawer="">
        <Tabs
          value={section}
          onValueChange={(value) =>
            useAppStore.setState({ workDrawerSection: value === 'code' ? 'code' : 'task' })
          }
          className="min-w-0 flex-1"
        >
          <TabsList size="segmented" className="w-full">
            <TabsTrigger value="task">{t('workFirst.task', 'Task')}</TabsTrigger>
            <TabsTrigger value="code">{t('workFirst.code', 'Code')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('auto.components.right.sidebar.index.e8e2e4ce74', 'Toggle right sidebar')}
          onClick={() => useAppStore.setState({ workDrawerOpen: false })}
        >
          <PanelRightClose />
        </Button>
      </div>
    </>
  )
  const task = (
    <>
      <div
        ref={setDrawer}
        data-work-inspector=""
        hidden={(!open && !overlay) || section !== 'task'}
        className="min-h-0 flex-1 overflow-hidden"
      />
      {open && section === 'code' && !displayed && (
        <p className="m-auto p-4 text-sm text-muted-foreground">
          {t('workFirst.noWorkspace', 'Select a Work with a workspace to browse code.')}
        </p>
      )}
    </>
  )
  return { open, code, header, task, overlay, leftWidth: hidden || narrow ? 0 : 274 }
}
export type WorkDrawerSlots = ReturnType<typeof useDrawerSlots>
