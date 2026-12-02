import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectItem,
  SelectValue
} from '@/components/ui/select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useBoardLabels, statusColors } from './work-board-labels'
import { Action } from './work-board-actions'
import type { Item } from './work-board-rpc'
import type { BoardData } from './WorkBoardPage'

export type WorkPatch = Partial<
  Pick<Item, 'title' | 'description' | 'status' | 'groupName' | 'assignee' | 'priority'>
>
function PropertySelect<T extends string>({
  value,
  options,
  change,
  label,
  children,
  empty
}: {
  value: T
  options: Record<T, string>
  change: (v: T) => Promise<void>
  label: string
  children: ReactNode
  empty?: boolean
}) {
  const [saving, setSaving] = useState(false)
  return (
    <Select
      value={value}
      disabled={saving}
      onValueChange={(selected) => {
        for (const key in options) {
          if (key === selected) {
            setSaving(true)
            void change(key)
              .catch((e) => toast.error(String(e)))
              .finally(() => setSaving(false))
            return
          }
        }
      }}
    >
      <SelectTrigger size="xs" appearance={empty ? 'addPill' : 'pill'} aria-label={label}>
        <SelectValue>{children}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {Object.entries<string>(options).map(([key, text]) => (
          <SelectItem key={key} value={key}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
export function WorkItemProperties({
  item,
  data,
  save,
  children
}: {
  item: Item
  data: BoardData
  save: (p: WorkPatch) => Promise<void>
  children: ReactNode
}) {
  const t = useTranslate()
  const { statuses, priorities } = useBoardLabels()
  const [open, setOpen] = useState(false)
  const [group, setGroup] = useState('')
  const groups = Array.from(
    new Set(data.snapshot.items.flatMap((i) => (i.groupName ? [i.groupName] : [])))
  )
  const status = item.display?.status ?? item.status
  const assignees = { user: t('workBoard.native.user', 'User'), agent: 'Agent' }
  const groupLabel = t('workBoard.native.group', 'Group')
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <PropertySelect
        label={t('workBoard.native.status', 'Status')}
        value={status}
        options={statuses}
        change={(status) => save({ status })}
      >
        <span className={`size-[7px] rounded-full ${statusColors[status]}`} />
        {statuses[status]}
      </PropertySelect>
      <Popover
        open={open}
        onOpenChange={(v) => {
          if (v) {
            setGroup(item.groupName ?? '')
          }
          setOpen(v)
        }}
      >
        <PopoverTrigger asChild>
          <Button size="pill" variant="secondary" className="max-w-full">
            <span className="truncate">
              {groupLabel} · {item.groupName || t('workBoard.native.ungrouped', 'Ungrouped')}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-60">
          <div className="grid gap-2 p-3">
            <Input
              aria-label={groupLabel}
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              list="work-board-group-names"
            />
            <datalist id="work-board-group-names">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
            <Action
              run={async () => {
                await save({ groupName: group.trim() || null })
                setOpen(false)
              }}
            >
              {t('workBoard.native.save', 'Save')}
            </Action>
          </div>
        </PopoverContent>
      </Popover>
      <PropertySelect
        label={t('workBoard.native.assignee', 'Assignee')}
        value={item.assignee}
        options={assignees}
        change={(assignee) => save({ assignee })}
      >
        {t('workBoard.native.assignee', 'Assignee')} · {assignees[item.assignee]}
      </PropertySelect>
      <PropertySelect
        label={t('workBoard.native.priority', 'Priority')}
        empty={item.priority === 'none'}
        value={item.priority}
        options={priorities}
        change={(priority) => save({ priority })}
      >
        {item.priority === 'none'
          ? `＋ ${t('workBoard.native.priority', 'Priority')}`
          : priorities[item.priority]}
      </PropertySelect>
      {children}
    </div>
  )
}
