import { trackBoardUsage, type Workspace } from './work-board-rpc'
import { useTranslate } from '@/i18n/use-translate'
import { Action } from './work-board-actions'
export function OpenZed({ space, detail }: { space: Workspace; detail?: boolean }) {
  const t = useTranslate()
  return (
    <Action
      disabled={space.workspaceAvailable === false}
      title={t('workBoard.native.openInZed', 'Open in Zed')}
      variant={detail ? 'secondary' : 'outline'}
      size={detail ? 'xs' : 'sm'}
      run={async () => {
        const r = await window.api.shell.openInExternalEditor({
          path: space.workspacePath,
          ownerHostId: 'local',
          builtInEditorId: 'zed'
        })
        if (r.ok) {
          trackBoardUsage('zed')
        }
        if (!r.ok) {
          throw new Error(
            t('workBoard.native.couldNotOpenZedValue0', 'Could not open Zed · {{value0}}', {
              value0: r.reason
            })
          )
        }
      }}
    >
      {t('workBoard.native.openInZed', 'Open in Zed')}
    </Action>
  )
}
