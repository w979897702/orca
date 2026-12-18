import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { BoardDialog, reportWorkError } from './work-board-actions'
import type { Item } from './work-board-rpc'
import { useWorkDraft, type WorkDescriptionDraft } from './WorkDescriptionView'

export function WorkDescriptionDialog({
  item,
  draftCache,
  save,
  close
}: {
  item: Item
  draftCache: React.RefObject<Map<string, WorkDescriptionDraft>>
  save: (value: Pick<Item, 'title' | 'description'>) => Promise<void>
  close: () => void
}) {
  const t = useTranslate()
  const { draft, setDraft, discardDraft, conflict, canSave, saveDraft } = useWorkDraft(
    item,
    draftCache,
    save
  )
  const [busy, setBusy] = useState(false)
  const description = useRef<HTMLTextAreaElement>(null)
  const mac = getShortcutPlatform() === 'darwin'
  async function submit() {
    if (!canSave || busy) {
      return
    }
    setBusy(true)
    try {
      await saveDraft()
      close()
    } catch (error) {
      reportWorkError(error)
      setBusy(false)
    }
  }
  return (
    <BoardDialog
      width="cleanup"
      title={t('workBoard.native.editDescription', 'Edit description')}
      description={item.identifier}
      busy={busy}
      close={close}
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        description.current?.focus()
      }}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              discardDraft()
              close()
            }}
          >
            {t('workBoard.native.cancelDialog', 'Cancel')}
          </Button>
          <Button disabled={busy || !canSave} onClick={() => void submit()}>
            {t('workBoard.native.save', 'Save')}
            <ShortcutKeyCombo size="compact" onFill keys={mac ? ['⌘', '↵'] : ['Ctrl', 'Enter']} />
          </Button>
        </div>
      }
    >
      <fieldset
        disabled={busy}
        className="min-w-0 space-y-3"
        onKeyDown={(event) => {
          if (
            event.key === 'Enter' &&
            (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) &&
            !event.altKey &&
            !event.shiftKey
          ) {
            event.preventDefault()
            event.stopPropagation()
            if (!event.repeat) {
              void submit()
            }
          }
        }}
      >
        <label className="grid gap-1.5 text-sm">
          {t('workBoard.native.title', 'Title')}
          <Input
            value={draft.title}
            aria-invalid={!draft.title.trim()}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          />
        </label>
        <label className="grid gap-1.5 text-sm">
          {t('workBoard.native.description', 'Description')}
          <Textarea
            ref={description}
            className="h-[45vh] max-h-[55vh] min-h-[260px] resize-y"
            value={draft.description}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
          />
        </label>
      </fieldset>
      {conflict && (
        <p role="alert" className="text-sm text-destructive">
          {conflict}
        </p>
      )}
    </BoardDialog>
  )
}
