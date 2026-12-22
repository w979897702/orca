import { useReleaseEnabled, WorkVersions } from './work-board-release-calendar'
import { workVersionLabel } from '../../../../shared/work-items/release-calendar'
import { WorkBoardVersionPicker } from './WorkBoardVersionPicker'
import { useIntakeLinks } from './WorkBoardQuickIntakeDialog'
import { showBaseWarnings } from './WorkRepositoryBases'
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
}
export function WorkBoardCreateDialog({
  repos,
  imported,
  close,
  initial
}: DialogProps & {
  initial: { directory?: string; status: Item['status']; group: string | null }
}) {
  const t = useTranslate()
  const releaseEnabled = useReleaseEnabled()
  const versionOptions = useContext(WorkVersions)

  const { statuses, priorities, presets, reviews, scopes } = useBoardLabels()
  const [presetOverride, setPreset] = useState<Item['workflowPreset']>()
  const [reviewOverride, setReviewOverride] = useState<Item['crossReviewMode']>()
  const [created, setCreated] = useState<Item>()
  const directoryId = useId()
  const [directory, setDirectory] = useState(initial.directory ?? '')
  const [pin, setPin] = useState(true)
  const [titleOverride, setTitle] = useState<string>(),
    [description, setDesc] = useState(''),
    [status, setStatus] = useState<Item['status']>(initial.status),
    [group, setGroup] = useState(() => workVersionLabel(initial.group, versionOptions)),
    [assignee, setAssignee] = useState<Item['assignee']>('user'),
    [priority, setPriority] = useState<Item['priority']>('none')
  const workGroup = releaseEnabled ? workVersionLabel(group, versionOptions) : null
  const { deliveryScope, changeScope, repositories, picker, blocked } = useScopeRepositories(
    repos,
    workGroup,
    !directory.trim() && presetOverride !== 'release'
  )
  const {
    parsed,
    title: suggestion,
    limitError,
    links
  } = useIntakeLinks(description, setDesc, repositories.length)
  const selectedPreset =
    presetOverride ?? (parsed.resources.length ? parsed.workflowPreset : 'standard')
  const workflowPreset =
    !releaseEnabled && selectedPreset === 'release' ? 'standard' : selectedPreset
  const release = workflowPreset === 'release' && !directory.trim()
  const title = titleOverride ?? (release && group ? `${group} ${presets.release}` : suggestion)
  const crossReviewMode = release
    ? 'off'
    : (reviewOverride ?? defaultCrossReviewMode(workflowPreset))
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
            {!directory.trim() && links}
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
              {releaseEnabled && !directory.trim() && (
                <div className="grid gap-1 text-sm">
                  {t('workBoard.calendar.version', 'Version')}
                  <WorkBoardVersionPicker value={group} change={setGroup} />
                </div>
              )}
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
                      if (!title.trim()) {
                        setTitle(basename(selected))
                      }
                    }
                  }}
                >
                  <FolderOpen className="size-4" />
                  {t('workBoard.direct.chooseFolder', 'Choose folder')}
                </Action>
              </div>
            </div>
            {directory.trim() ? (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={pin} onCheckedChange={(v) => setPin(v === true)} />
                {t('workBoard.direct.pinCreate', 'Pin to the top after creation')}
              </label>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {!release && (
                  <FieldSelect
                    label={t('workBoard.native.deliveryScope', 'Delivery scope')}
                    value={deliveryScope}
                    change={changeScope}
                    options={scopes}
                  />
                )}
                <FieldSelect
                  label={t('workBoard.native.workflowPreset', 'Workflow preset')}
                  value={workflowPreset}
                  options={presets}
                  hiddenOption={releaseEnabled ? undefined : 'release'}
                  change={setPreset}
                />
                {!release && (
                  <FieldSelect
                    label={t('workBoard.native.crossReviewMode', 'Cross-review')}
                    value={crossReviewMode}
                    options={reviews}
                    change={setReviewOverride}
                  />
                )}
              </div>
            )}
          </fieldset>
          {!directory.trim() && (
            <>
              {!release && <ScopeRepositories {...picker} />}
              {release && !group && (
                <p className="text-xs text-muted-foreground">
                  {t('workBoard.versionPicker.invalid', 'Enter a version such as 2.4.0 or 240.')}
                </p>
              )}
              {limitError && (
                <p role="alert" className="text-xs text-destructive">
                  {limitError}
                </p>
              )}
              {!repositories.length && !parsed.resources.length && (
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
              !title.trim() ||
              (release && !group) ||
              (!directory.trim() && (!!limitError || (!release && blocked)))
            }
            run={async () => {
              const item =
                created ??
                (await boardRpc('create', {
                  title,
                  description,
                  assignee,
                  status,
                  priority,
                  ...(directory.trim()
                    ? { directDirectory: directory.trim() }
                    : {
                        group: workGroup,
                        deliveryScope: release ? 'client' : deliveryScope,
                        workflowPreset,
                        crossReviewMode
                      })
                }))
              if (
                !directory.trim() &&
                ((!release && repositories.length) || parsed.resources.length)
              ) {
                setCreated(item)
                const current = created ? (await boardRpc('get', { id: item.id })).item : item
                if (!current.workspaceId) {
                  const prepared = await boardRpc('workspace.prepare', {
                    id: item.id,
                    ifVersion: current.version,
                    repositories: release ? [] : repositories,
                    resources: parsed.resources
                  })
                  showBaseWarnings(t, prepared.workspace)
                }
              }
              close()
              await imported([item], !!directory.trim() && pin)
            }}
          >
            {t('workBoard.native.createWork', 'Create Work')}
          </Action>
        </DialogFooter>
      </section>
    </BoardDialog>
  )
}
