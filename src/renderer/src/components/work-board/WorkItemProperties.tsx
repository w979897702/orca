import { Button } from '@/components/ui/button'
import { ChevronDown } from 'lucide-react'
import { useWorkVersionLabel } from './work-board-release-calendar'
import { WorkBoardVersionPicker } from './WorkBoardVersionPicker'
import { normalizeDeliveryScope } from '../../../../shared/work-items/delivery-scope'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectItem,
  SelectValue
} from '@/components/ui/select'

import { useTranslate } from '@/i18n/use-translate'
import { useBoardLabels } from './work-board-labels'

import type { Item } from './work-board-rpc'

export type WorkPatch = Partial<
  Pick<
    Item,
    | 'title'
    | 'description'
    | 'status'
    | 'groupName'
    | 'assignee'
    | 'priority'
    | 'workflowPreset'
    | 'deliveryScope'
    | 'crossReviewMode'
  >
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
  readOnly,
  forceOpen,
  save,
  children
}: {
  readOnly: boolean
  forceOpen: boolean
  item: Item
  save: (p: WorkPatch) => Promise<void>
  children: ReactNode
}) {
  const t = useTranslate()
  const { statuses, priorities, presets, reviews, scopes } = useBoardLabels()
  const status = item.display?.status ?? item.status
  const assignees = { user: t('workBoard.native.user', 'User'), agent: 'Agent' }
  const presetLabel = t('workBoard.native.workflowPreset', 'Workflow preset')
  const scopeLabel = t('workBoard.native.deliveryScope', 'Delivery scope')
  const scope = normalizeDeliveryScope(item.deliveryScope)
  const reviewLabel = t('workBoard.native.crossReviewMode', 'Cross-review')
  const [expanded, toggle] = useState(false)
  const open = expanded || forceOpen
  const version =
    useWorkVersionLabel(item.groupName) || t('workBoard.versionPicker.none', 'No version')
  const summary = item.directDirectory
    ? statuses[status]
    : [statuses[status], version, scopes[scope], presets[item.workflowPreset]].join(' · ')
  return (
    <>
      <Button
        variant="ghost-muted"
        size="xs"
        className="w-full min-w-0 justify-between"
        title={summary}
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <span className="truncate">{summary}</span>
        <ChevronDown className={open ? 'rotate-180' : undefined} />
      </Button>
      {open && (
        <fieldset disabled={readOnly} className="flex min-w-0 flex-wrap items-center gap-1.5">
          <PropertySelect
            label={t('workBoard.native.status', 'Status')}
            value={status}
            options={statuses}
            change={(status) => save({ status })}
          >
            {statuses[status]}
          </PropertySelect>
          {!item.directDirectory && (
            <WorkBoardVersionPicker
              value={item.groupName}
              change={(groupName) => save({ groupName })}
              pill
            />
          )}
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
          {!item.directDirectory && (
            <>
              <PropertySelect
                label={presetLabel}
                value={item.workflowPreset}
                options={presets}
                change={(workflowPreset) => save({ workflowPreset })}
              >
                {presetLabel} · {presets[item.workflowPreset]}
              </PropertySelect>
              <PropertySelect
                label={scopeLabel}
                value={scope}
                options={scopes}
                change={(deliveryScope) => save({ deliveryScope })}
              >
                {scopeLabel} · {scopes[scope]}
              </PropertySelect>
              <PropertySelect
                label={reviewLabel}
                value={item.crossReviewMode}
                options={reviews}
                change={(crossReviewMode) => save({ crossReviewMode })}
              >
                {reviewLabel} · {reviews[item.crossReviewMode]}
              </PropertySelect>
            </>
          )}
          {children}
        </fieldset>
      )}
    </>
  )
}
