import { formatBytes } from '../../../../shared/text/format-bytes'
import type { ConfirmationDialogContextValue } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { workFinishBlockers } from '../../../../shared/work-items/work-finish-blockers'
import { WorkBoardFinishCheck } from './WorkBoardFinishCheck'
import { boardRpc, type Item } from './work-board-rpc'
import type { WorkPatch } from './WorkItemProperties'
import type { Translate } from '@/i18n/use-translate'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useState, useRef } from 'react'
import { toast } from 'sonner'
import { unwrapIpcErrorMessage } from '@/runtime/errors/ipc-error'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter
} from '@/components/ui/dialog'
import type { ReactNode } from 'react'

export function reportWorkError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  toast.error(unwrapIpcErrorMessage(message.replace(/^Error:\s*/, '')) || message)
}

export function Action({
  children,
  run,
  variant = 'outline',
  size = 'sm',
  className,
  title,
  disabled = false
}: {
  children: ReactNode
  run: () => Promise<unknown>
  variant?: 'outline' | 'default' | 'ghost' | 'ghost-muted' | 'secondary' | 'destructive'
  size?: 'sm' | 'xs' | 'toolbar' | 'icon-sm'
  className?: string
  title?: string
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  return (
    <Button
      type="button"
      size={size}
      className={className}
      title={title}
      aria-label={title}
      variant={variant}
      disabled={disabled || busy}
      onClick={async () => {
        if (lock.current) {
          return
        }
        lock.current = true
        setBusy(true)
        await withBoardActionCleanup(
          async () => {
            try {
              await run()
            } catch (error) {
              reportWorkError(error)
            }
          },
          async () => {
            lock.current = false
            setBusy(false)
          }
        )
      }}
    >
      {children}
    </Button>
  )
}
export function BoardDialog({
  title,
  description,
  flush,
  busy,
  width,
  footer,
  security,
  onKeyDownCapture,
  onOpenAutoFocus,
  close,
  children
}: {
  title: string
  description?: string
  width?:
    | 'evidence'
    | 'releases'
    | 'calendar'
    | 'cleanup'
    | 'repo'
    | 'simulators'
    | 'create'
    | 'environment'
  footer?: ReactNode
  flush?: boolean
  busy?: boolean
  onKeyDownCapture?: React.KeyboardEventHandler<HTMLDivElement>
  onOpenAutoFocus?: (event: Event) => void
  security?: boolean
  close: () => void
  children: ReactNode
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <DialogContent
        busy={busy}
        onOpenAutoFocus={onOpenAutoFocus}
        onKeyDownCapture={onKeyDownCapture}
        surface={security ? 'security' : undefined}
        size="flush"
        data-board-width={width}
        className="flex max-h-[calc(100dvh-3rem)] flex-col overflow-hidden sm:data-[board-width=evidence]:max-w-6xl sm:data-[board-width=calendar]:max-w-4xl data-[board-width=releases]:h-[84vh] data-[board-width=releases]:w-[90vw] data-[board-width=releases]:max-w-[90vw] sm:data-[board-width=releases]:max-w-[90vw] sm:data-[board-width=cleanup]:max-w-2xl sm:data-[board-width=repo]:max-w-[560px] sm:data-[board-width=simulators]:max-w-[560px] sm:data-[board-width=create]:max-w-[640px] sm:data-[board-width=environment]:max-w-[620px]"
      >
        <div className="shrink-0 border-b px-6 py-4 pr-12">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
        </div>
        {flush ? (
          children
        ) : (
          <div className="min-h-0 flex-1 space-y-3 scrollbar-sleek overflow-y-auto px-6 py-4">
            {children}
          </div>
        )}
        {footer && (
          <DialogFooter variant="bar" className="shrink-0">
            {footer}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}

export const boardSelectPosition = {
  position: 'popper',
  side: 'bottom',
  align: 'start',
  sideOffset: 4,
  // 避开工作项标题栏（--wf-header），上下额外预留 SelectContent 的 4px 位移。
  collisionPadding: { top: 52 + 4 + 8, right: 8, bottom: 4 + 8, left: 8 }
} as const

export function FieldSelect<T extends string>({
  label,
  value,
  options,
  hiddenOption,
  change
}: {
  label: string
  value: T
  options: Record<T, string>
  hiddenOption?: T
  change: (v: T) => void
}) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <Select
        value={JSON.stringify(value)}
        onValueChange={(selected) => {
          for (const key in options) {
            if (JSON.stringify(key) === selected) {
              change(key)
              break
            }
          }
        }}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent {...boardSelectPosition}>
          {Object.entries<string>(options)
            .filter(([key]) => key !== hiddenOption)
            .map(([key, label]) => (
              <SelectItem key={key} value={JSON.stringify(key)}>
                {label}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </label>
  )
}

export async function withBoardActionCleanup(
  run: () => Promise<void>,
  finish: () => void | Promise<void>
) {
  try {
    await run()
  } finally {
    await finish()
  }
}

export const openCompletedCleanup = 'work-board-clean-completed'
export async function updateBoardItem(
  item: Item,
  patch: WorkPatch,
  t: Translate,
  refresh: () => Promise<void>,
  prs: WorkPrStatuses,
  confirm: ConfirmationDialogContextValue
) {
  let confirmedTodoIds: string[] | undefined
  if (patch.status === 'done' && item.status !== 'done') {
    const { todos, pendingCreations } = await boardRpc('todos.list', { id: item.id })
    confirmedTodoIds = [
      ...todos.filter((todo) => !todo.completedAt).map((todo) => `${todo.id}:${todo.revision}`),
      ...pendingCreations.map((p) => `draft:${p.requestId}`)
    ]
    const blockers = workFinishBlockers({ ...item, todoCount: confirmedTodoIds.length }, prs)
    if (
      blockers.length &&
      !(await confirm({
        title: t('workBoard.finish.confirm', 'Complete {{identifier}} with outstanding items?', {
          identifier: item.identifier
        }),
        description: item.title,
        details: (
          <div className="scrollbar-sleek max-h-60 overflow-y-auto">
            <WorkBoardFinishCheck blockers={blockers} preset={item.workflowPreset} />
          </div>
        ),
        confirmLabel: t('workBoard.native.confirmDone', 'Confirm completion'),
        ignoresOpeningGesture: true
      }))
    ) {
      return
    }
  }
  // 移回活跃态可能已经落库，即使环境恢复失败也要展示恢复入口。
  await withBoardActionCleanup(async () => {
    const updated = await boardRpc('update', {
      id: item.id,
      ifVersion: item.version,
      ...patch,
      confirmedTodoIds
    })
    if (updated.contextSyncWarning) {
      toast.warning(updated.contextSyncWarning)
    }
    if (patch.status === 'done' && item.status !== 'done') {
      showCompletionToast(item, updated.version, t, refresh)
    }
  }, refresh)
}

function showCompletionToast(
  item: Item,
  version: number,
  t: Translate,
  refresh: () => Promise<void>
) {
  const checkUsage = item.workspaceBinding === 'exclusive' && !item.directDirectory
  const title = t('workBoard.delivery.completed', '{{identifier}} marked as done', {
    identifier: item.identifier
  })
  let closed = false
  const close = () => {
    closed = true
  }
  const toastId = toast.success(title, {
    onDismiss: close,
    onAutoClose: close,
    ...(checkUsage && {
      duration: 10000,
      description: t('workBoard.native.localKept', 'Local environment retained'),
      cancel: {
        label: t('workBoard.native.cleanEnvironment', 'Clean environments'),
        onClick: () => {
          close()
          window.dispatchEvent(new CustomEvent(openCompletedCleanup, { detail: item.id }))
        }
      }
    }),
    action: {
      label: t('workBoard.native.undo', 'Undo'),
      onClick: async () => {
        close()
        try {
          const restored = await boardRpc('update', {
            id: item.id,
            ifVersion: version,
            status: item.status
          })
          if (restored.contextSyncWarning) {
            toast.warning(restored.contextSyncWarning)
          }
        } catch (error) {
          reportWorkError(error)
        } finally {
          await refresh()
        }
      }
    }
  })
  if (!checkUsage) {
    return
  }
  void boardRpc('cleanup.preview', { workItemId: item.id, mode: 'usage' })
    .then(({ entries: [entry] }) => {
      if (closed || !toast.getToasts().some((current) => current.id === toastId)) {
        return
      }
      if (entry?.retained === false) {
        toast.success(title, {
          id: toastId,
          description: undefined,
          cancel: undefined,
          duration: undefined
        })
      } else if (entry?.retained && entry.totalBytes != null) {
        toast.success(title, {
          id: toastId,
          description: t(
            'workBoard.native.stillOnDisk',
            'Local environment still uses about {{size}}',
            {
              size: formatBytes(entry.totalBytes)
            }
          )
        })
      }
    })
    .catch(() => {})
}
