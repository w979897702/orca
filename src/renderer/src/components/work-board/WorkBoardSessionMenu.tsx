import { useAppStoreFields } from '@/store/use-app-store-keys'
import { CopyX, X } from 'lucide-react'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { CopyTabIdMenuItem } from '@/components/tab-bar/pane-actions/CopyTabIdMenuItem'
import { WorkspaceCoordinatorMenuItem } from '@/components/tab-bar/session-actions/WorkspaceCoordinatorMenuItem'
import { useTranslate } from '@/i18n/use-translate'
import { structuredAgentSessionTabId } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import { workTabFields, workSessionTab } from './work-board-session'

export function WorkBoardSessionMenu({
  session,
  refresh,
  close,
  closeOthers
}: {
  refresh: () => Promise<void>
  session?: WorkBoardSession
  close?: () => void
  closeOthers?: () => void
}) {
  const t = useTranslate()
  const tab = useAppStoreFields(workTabFields, (s) => session && workSessionTab(s, session))
  return (
    <>
      {session && (
        <>
          <WorkspaceCoordinatorMenuItem
            menu="tab"
            onChanged={refresh}
            worktreeId={session.worktreeId}
            host="local"
            kind={session.kind}
            entityId={session.sessionId}
            providerSessionId={tab?.aiVaultTitle?.sessionId}
          />
          <CopyTabIdMenuItem
            menuKind="context"
            reference={{
              kind: session.kind,
              unifiedTabId:
                tab?.id ??
                (session.kind === 'chat'
                  ? structuredAgentSessionTabId(session.sessionId)
                  : session.sessionId),
              terminalTabId: session.kind === 'terminal' ? session.sessionId : null,
              orcaSessionId: session.kind === 'chat' ? session.sessionId : null
            }}
          />
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuItem disabled={!close || tab?.isPinned} onSelect={close}>
        <X className="size-3.5" />
        {t('auto.components.tab.bar.SortableTabContextMenu.89359a36f7', 'Close')}
      </ContextMenuItem>
      <ContextMenuItem disabled={!closeOthers} onSelect={closeOthers}>
        <CopyX className="size-3.5" />
        {t('auto.components.tab.bar.SortableTabContextMenu.8d16f9cd30', 'Close Others')}
      </ContextMenuItem>
    </>
  )
}
