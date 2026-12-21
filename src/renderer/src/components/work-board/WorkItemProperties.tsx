import { Button } from '@/components/ui/button'
import { ChevronDown } from 'lucide-react'
import { useReleaseEnabled, useWorkVersionLabel } from './work-board-release-calendar'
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
  hiddenOption,
  change,
  label,
  children
}: {
  value: T
  options: Record<T, string>
  hiddenOption?: T
  change: (v: T) => Promise<void>
  label: string
  children: ReactNode
}) {
  const [saving, setSaving] = useState(false)
  return (
    <>
      <span className="text-xs text-muted-foreground">{label}</span>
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
        <SelectTrigger size="xs" className="w-full min-w-0" aria-label={label}>
          <SelectValue>
            <span className="truncate">{children}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          {Object.entries<string>(options)
            .filter(([key]) => key !== hiddenOption)
            .map(([key, text]) => (
              <SelectItem key={key} value={key}>
                {text}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </>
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
  const releaseEnabled = useReleaseEnabled()
  const version =
    useWorkVersionLabel(item.groupName) || t('workBoard.versionPicker.none', 'No version')
  const chips = item.directDirectory
    ? { status: statuses[status] }
    : {
        status: statuses[status],
        ...(releaseEnabled ? { version } : {}),
        scope: scopes[scope],
        preset: presets[item.workflowPreset]
      }
  const summary = Object.values(chips).join(' · ')
  return (
    <>
      <Button
        variant="ghost-muted"
        size="xs"
        className="w-full min-w-0 justify-between"
        data-work-chips=""
        title={summary}
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <span className="flex min-w-0 flex-wrap gap-1">
          {Object.entries(chips).map(([key, label]) => (
            <span key={key} className="truncate">
              {label}
            </span>
          ))}
        </span>
        <ChevronDown className={open ? 'rotate-180' : undefined} />
      </Button>
      <div data-work-disclosure="" data-work-edit="" hidden={!open} inert={!open}>
        <fieldset
          disabled={readOnly}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-center gap-x-3 gap-y-1.5"
        >
          <PropertySelect
            label={t('workBoard.native.status', 'Status')}
            value={status}
            options={statuses}
            change={(status) => save({ status })}
          >
            {statuses[status]}
          </PropertySelect>
          {releaseEnabled && !item.directDirectory && (
            <>
              <span className="text-xs text-muted-foreground">
                {t('workBoard.calendar.version', 'Version')}
              </span>
              <WorkBoardVersionPicker
                value={item.groupName}
                change={(groupName) => save({ groupName })}
                compact
              />
            </>
          )}
          <PropertySelect
            label={t('workBoard.native.assignee', 'Assignee')}
            value={item.assignee}
            options={assignees}
            change={(assignee) => save({ assignee })}
          >
            {assignees[item.assignee]}
          </PropertySelect>
          <PropertySelect
            label={t('workBoard.native.priority', 'Priority')}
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
                hiddenOption={
                  releaseEnabled || item.workflowPreset === 'release' ? undefined : 'release'
                }
                change={(workflowPreset) => save({ workflowPreset })}
              >
                {presets[item.workflowPreset]}
              </PropertySelect>
              <PropertySelect
                label={scopeLabel}
                value={scope}
                options={scopes}
                change={(deliveryScope) => save({ deliveryScope })}
              >
                {scopes[scope]}
              </PropertySelect>
              <PropertySelect
                label={reviewLabel}
                value={item.crossReviewMode}
                options={reviews}
                change={(crossReviewMode) => save({ crossReviewMode })}
              >
                {reviews[item.crossReviewMode]}
              </PropertySelect>
            </>
          )}
          <span className="text-xs text-muted-foreground">
            {t('workBoard.native.bindSimulator', 'Bind simulator')}
          </span>
          {children}
        </fieldset>
      </div>
    </>
  )
}
