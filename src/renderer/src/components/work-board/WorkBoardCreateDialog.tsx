import { WorkVersions } from './work-board-release-calendar'
import { workVersionLabel } from '../../../../shared/work-items/release-calendar'
import { WorkBoardVersionPicker } from './WorkBoardVersionPicker'
import {
  maxWorkspaceRepositories,
  maxWorkspaceResources
} from '../../../../shared/work-items/workspace-limits'
import { ScopeRepositories, useScopeRepositories } from './WorkDeliveryScope'
import { Checkbox } from '@/components/ui/checkbox'
import { FolderOpen } from 'lucide-react'
import { useId, useState, useContext } from 'react'
import { DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { basename } from '@/lib/path'
import { useBoardLabels } from './work-board-labels'
import { Action, BoardDialog, FieldSelect } from './work-board-actions'
import { boardRpc, type Item, type Repository } from './work-board-rpc'
import { defaultCrossReviewMode } from '../../../../shared/work-items/workflow-preset'
type DialogProps = {
  repos: Repository[]
  imported: (items: Item[], pin: boolean) => Promise<void>
  close: () => void
  refresh: () => Promise<void>
}
export function WorkBoardCreateDialog({
  repos,
  imported,
  close,
  refresh,
  initial
}: DialogProps & { initial: { status: Item['status']; group: string | null } }) {
  const t = useTranslate()
  const versionOptions = useContext(WorkVersions)
  const { deliveryScope, changeScope, repositories, picker } = useScopeRepositories(repos)

  const { statuses, priorities, presets, reviews, scopes } = useBoardLabels()
  const [workflowPreset, setPreset] = useState<Item['workflowPreset']>('standard')
  const [reviewOverride, setReviewOverride] = useState<Item['crossReviewMode']>()
  const crossReviewMode = reviewOverride ?? defaultCrossReviewMode(workflowPreset)
  const [created, setCreated] = useState<Item>()
  const directoryId = useId()
  const [directory, setDirectory] = useState('')
  const [pin, setPin] = useState(true)
  const [title, setTitle] = useState(''),
    [description, setDesc] = useState(''),
    [status, setStatus] = useState<Item['status']>(initial.status),
    [group, setGroup] = useState(() => workVersionLabel(initial.group, versionOptions)),
    [assignee, setAssignee] = useState<Item['assignee']>('user'),
    [priority, setPriority] = useState<Item['priority']>('none')
  return (
    <BoardDialog
      flush
      width="create"
      title={t('workBoard.native.newWork', 'New Work')}
      description={t(
        'workBoard.native.createHelp',
        'Describe the outcome. You can fill in the details later.'
      )}
      close={close}
    >
      <section className="flex min-h-0 flex-col">
        <div className="scrollbar-sleek min-h-0 space-y-4 overflow-y-auto px-6 py-4">
          <fieldset disabled={!!created} className="min-w-0 space-y-4">
            <label className="grid gap-1 text-sm">
              {t('workBoard.native.title', 'Title')}
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="grid gap-1 text-sm">
              <span>
                {t('workBoard.native.description', 'Description')}{' '}
                <small className="text-muted-foreground">
                  {t('workBoard.native.optionalMarkdown', 'Optional · Markdown supported')}
                </small>
              </span>
              <Textarea
                className="min-h-32"
                value={description}
                onChange={(e) => setDesc(e.target.value)}
              />
            </label>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>label]:grid [&>label]:gap-1 [&>label]:text-sm">
              {' '}
              <FieldSelect
                label={t('workBoard.native.status', 'Status')}
                value={status}
                options={statuses}
                change={setStatus}
              />
              <FieldSelect
                label={t('workBoard.native.priority', 'Priority')}
                value={priority}
                options={priorities}
                change={setPriority}
              />
              <FieldSelect
                label={t('workBoard.native.assignee', 'Assignee')}
                value={assignee}
                options={{ user: t('workBoard.native.user', 'User'), agent: 'Agent' }}
                change={setAssignee}
              />
              <div className="grid gap-1 text-sm">
                {t('workBoard.calendar.version', 'Version')}
                <WorkBoardVersionPicker value={group} change={setGroup} />
              </div>
            </div>
            <div className="grid gap-1 text-sm">
              <label htmlFor={directoryId}>
                {t('workBoard.direct.path', 'Bind a local directory directly (no worktree)')}
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id={directoryId}
                  className="min-w-0 flex-1"
                  value={directory}
                  onChange={(e) => setDirectory(e.target.value)}
                />
                <Action
                  variant="outline"
                  run={async () => {
                    const selected = await window.api.repos.pickDirectory()
                    if (selected !== null) {
                      setDirectory(selected)
                      setTitle((current) => (current.trim() ? current : basename(selected)))
                    }
                  }}
                >
                  <FolderOpen className="size-4" />
                  {t('workBoard.direct.chooseFolder', 'Choose folder')}
                </Action>
              </div>
            </div>
            {directory.trim() ? (
              <>
                <FieldSelect
                  label={t('workBoard.native.deliveryScope', 'Delivery scope')}
                  value={deliveryScope}
                  change={changeScope}
                  options={scopes}
                />
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={pin} onCheckedChange={(v) => setPin(v === true)} />
                  {t('workBoard.direct.pinCreate', 'Pin to the top after creation')}
                </label>
              </>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                <FieldSelect
                  label={t('workBoard.native.deliveryScope', 'Delivery scope')}
                  value={deliveryScope}
                  change={changeScope}
                  options={scopes}
                />
                <FieldSelect
                  label={t('workBoard.native.workflowPreset', 'Workflow preset')}
                  value={workflowPreset}
                  options={presets}
                  change={setPreset}
                />
                <FieldSelect
                  label={t('workBoard.native.crossReviewMode', 'Cross-review')}
                  value={crossReviewMode}
                  options={reviews}
                  change={setReviewOverride}
                />
              </div>
            )}
          </fieldset>
          {!directory.trim() && (
            <>
              <ScopeRepositories {...picker} />
              {repositories.length > maxWorkspaceRepositories && (
                <p role="alert" className="text-xs text-destructive">
                  {t(
                    'workBoard.intake.limit',
                    'Select up to {{repos}} repositories and {{links}} links.',
                    { repos: maxWorkspaceRepositories, links: maxWorkspaceResources }
                  )}
                </p>
              )}
              {!repositories.length && (
                <p className="text-xs text-muted-foreground">
                  {t(
                    'workBoard.native.createHint',
                    'You can link a workspace after creating this Work.'
                  )}
                </p>
              )}
            </>
          )}
        </div>
        <DialogFooter variant="bar">
          <Button variant="ghost" onClick={close}>
            {t('workBoard.native.cancelDialog', 'Cancel')}
          </Button>
          <Action
            variant="default"
            disabled={
              !title.trim() || (!directory.trim() && repositories.length > maxWorkspaceRepositories)
            }
            run={async () => {
              const item =
                created ??
                (await boardRpc('create', {
                  title,
                  description,
                  group: workVersionLabel(group, versionOptions),
                  assignee,
                  status,
                  priority,
                  deliveryScope,
                  ...(directory.trim()
                    ? { directDirectory: directory.trim() }
                    : { workflowPreset, crossReviewMode })
                }))
              if (!directory.trim() && repositories.length) {
                setCreated(item)
                const current = created ? (await boardRpc('get', { id: item.id })).item : item
                if (!current.workspaceId) {
                  await boardRpc('workspace.prepare', {
                    id: item.id,
                    ifVersion: current.version,
                    repositories
                  })
                }
              }
              close()
              await (directory.trim() ? imported([item], pin) : refresh())
            }}
          >
            {t('workBoard.native.createWork', 'Create Work')}
          </Action>
        </DialogFooter>
      </section>
    </BoardDialog>
  )
}
