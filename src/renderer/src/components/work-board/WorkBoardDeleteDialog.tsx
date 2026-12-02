// @protected-copy scope=file
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { BoardDialog, Action } from './work-board-actions'
import { boardRpc, type Item } from './work-board-rpc'
export function WorkBoardDeleteDialog({
  item,
  refresh,
  close
}: {
  item: Item
  refresh: () => Promise<void>
  close: () => void
}) {
  const t = useTranslate()
  const [deleting, setDeleting] = useState(false)
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setDeleting(true)}>
        {t('workBoard.native.deleteWork', 'Delete Work')}
      </Button>
      {deleting && (
        <BoardDialog
          security
          close={() => setDeleting(false)}
          title={t('workBoard.native.deleteValue0', 'Delete {{value0}}?', {
            value0: item.identifier
          })}
          description={t(
            'workBoard.native.deleteHint',
            'This Work will be removed from the board.'
          )}
          footer={
            <>
              <Button variant="outline" onClick={() => setDeleting(false)}>
                {t('workBoard.native.cancelDialog', 'Cancel')}
              </Button>
              <Action
                variant="destructive"
                run={async () => {
                  await boardRpc('delete', { id: item.id, ifVersion: item.version })
                  close()
                  toast(t('workBoard.native.workDeleted', 'Work deleted'), {
                    action: {
                      label: t('workBoard.native.undo', 'Undo'),
                      onClick: () => {
                        void boardRpc('undoDelete', { id: item.id })
                          .then(refresh)
                          .catch((e) => toast.error(String(e)))
                      }
                    }
                  })
                  await refresh()
                }}
              >
                {t('workBoard.native.deleteWork', 'Delete Work')}
              </Action>
            </>
          }
        >
          {item.title}
        </BoardDialog>
      )}
    </>
  )
}
