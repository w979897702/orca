import { useReleaseEnabled } from './work-board-release-calendar'
import { WorkBoardVersionPicker } from './WorkBoardVersionPicker'
import { showBaseWarnings } from './WorkRepositoryBases'
import { ScopeRepositories, useScopeRepositories } from './WorkDeliveryScope'
import { useState } from 'react'
import { Link2, Loader2, X, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import {
  parseQuickIntakeInput,
  removeQuickIntakeLink
} from '../../../../shared/work-items/quick-intake'
import {
  maxWorkspaceRepositories,
  maxWorkspaceResources,
  maxResourceNameLength
} from '../../../../shared/work-items/workspace-limits'
import { BoardDialog, FieldSelect, withBoardActionCleanup } from './work-board-actions'
import { useBoardLabels } from './work-board-labels'
import { boardRpc, type Item, type Repository } from './work-board-rpc'

export function useIntakeLinks(text: string, setText: (text: string) => void, repoCount: number) {
  const t = useTranslate()
  const parsed = parseQuickIntakeInput(text)
  const resourceNames = new Map([
    ['飞书文档', t('workBoard.intake.feishu', 'Feishu document')],
    ['Figma 设计稿', t('workBoard.intake.figma', 'Figma design')],
    ['GitHub 链接', t('workBoard.intake.github', 'GitHub link')],
    ['QSE 缺陷', t('workBoard.intake.qse', 'QSE defect')]
  ])
  const title = resourceNames.get(parsed.title) ?? parsed.title
  const invalidResource = parsed.resources.find((link) => link.name.length > maxResourceNameLength)
  const limitError = invalidResource
    ? t('workBoard.intake.longName', 'Remove the link with the oversized hostname: {{name}}', {
        name: invalidResource.name
      })
    : parsed.resources.length > maxWorkspaceResources || repoCount > maxWorkspaceRepositories
      ? t('workBoard.intake.limit', 'Select up to {{repos}} repositories and {{links}} links.', {
          repos: maxWorkspaceRepositories,
          links: maxWorkspaceResources
        })
      : ''
  const links = !!parsed.resources.length && (
    <ul className="divide-y rounded-md border px-3">
      {parsed.resources.map((link) => (
        <li key={link.url} className="flex min-w-0 items-center gap-2 py-1">
          <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="shrink-0 text-xs font-medium">
            {resourceNames.get(link.name) ?? link.name}
          </span>
          <span title={link.url} className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {link.url}
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('workBoard.native.removeDevice', 'Remove {{name}}', {
              name: link.url
            })}
            onClick={() => setText(removeQuickIntakeLink(text, link.url))}
          >
            <X />
          </Button>
        </li>
      ))}
    </ul>
  )
  return { parsed, title, limitError, links }
}

export function WorkBoardQuickIntakeDialog({
  initialVersion,
  repos,
  close,
  open
}: {
  initialVersion: string | null
  repos: Repository[]
  close: () => void
  open: (id: string, start: boolean) => Promise<void>
}) {
  const t = useTranslate()
  const releaseEnabled = useReleaseEnabled()
  const [group, setGroup] = useState(initialVersion)
  const { deliveryScope, changeScope, repositories, picker, blocked } = useScopeRepositories(
    repos,
    releaseEnabled ? group : null
  )
  const { presets, scopes } = useBoardLabels()
  const [text, setText] = useState('')
  const [titleOverride, setTitle] = useState<string>()
  const [presetOverride, setPreset] = useState<Item['workflowPreset']>()
  const [start, setStart] = useState(false)
  const [created, setCreated] = useState<Item>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const {
    parsed,
    title: suggestion,
    limitError,
    links
  } = useIntakeLinks(text, setText, repositories.length)
  const title = titleOverride ?? suggestion
  const selectedPreset = presetOverride ?? parsed.workflowPreset
  const workflowPreset =
    !releaseEnabled && selectedPreset === 'release' ? 'quick_fix' : selectedPreset
  async function submit() {
    setBusy(true)
    setError('')
    await withBoardActionCleanup(
      async () => {
        try {
          const item =
            created ??
            (await boardRpc('create', {
              title,
              description: text,
              workflowPreset,
              deliveryScope,
              group: releaseEnabled ? group : null
            }))
          setCreated(item)
          if (parsed.resources.length || repositories.length) {
            const current = created ? (await boardRpc('get', { id: item.id })).item : item
            const prepared = await boardRpc('workspace.prepare', {
              id: item.id,
              ifVersion: current.version,
              resources: parsed.resources,
              repositories
            })
            showBaseWarnings(t, prepared.workspace)
          }
          await open(item.id, start)
        } catch (failure) {
          setError(String(failure))
        }
      },
      () => setBusy(false)
    )
  }
  const paste = t(
    'workBoard.intake.paste',
    'Paste a Feishu PRD, Figma or QSE link, or describe your request…'
  )
  return (
    <BoardDialog
      width="create"
      title={t('workBoard.intake.title', 'Quick intake')}
      close={() => {
        if (!busy) {
          close()
        }
      }}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={close}>
            {t('workBoard.native.cancelDialog', 'Cancel')}
          </Button>
          <Button
            onClick={() => void submit()}
            disabled={busy || blocked || !!limitError || !title.trim()}
          >
            {busy ? <Loader2 className="motion-safe:animate-spin" /> : start ? <Zap /> : null}
            {start
              ? t('workBoard.intake.submit', 'Start work')
              : t('workBoard.intake.createOpen', 'Create and open workbench')}
          </Button>
        </>
      }
    >
      <fieldset disabled={busy || !!created} className="space-y-3">
        <Textarea
          autoFocus
          className="min-h-24"
          aria-label={paste}
          placeholder={paste}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {links}
        <div
          className={
            releaseEnabled
              ? 'grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-3'
              : 'grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3'
          }
        >
          <label className="grid gap-1 text-sm">
            {t('workBoard.native.title', 'Title')}
            <Input value={title} maxLength={500} onChange={(e) => setTitle(e.target.value)} />
          </label>
          {releaseEnabled && (
            <div className="grid gap-1 text-sm">
              {t('workBoard.calendar.version', 'Version')}
              <WorkBoardVersionPicker value={group} change={setGroup} />
            </div>
          )}
          <FieldSelect
            label={t('workBoard.native.deliveryScope', 'Delivery scope')}
            value={deliveryScope}
            change={changeScope}
            options={scopes}
          />
          <FieldSelect
            label={t('workBoard.native.workflowPreset', 'Workflow preset')}
            value={workflowPreset}
            change={setPreset}
            options={presets}
            hiddenOption={releaseEnabled ? undefined : 'release'}
          />
        </div>
      </fieldset>
      <ScopeRepositories {...picker} busy={busy} />
      <label className="flex items-center gap-2 border-t pt-3 text-sm">
        <Checkbox
          checked={start}
          disabled={busy}
          onCheckedChange={(value) => setStart(value === true)}
        />
        {t(
          'workBoard.intake.start',
          'Launch the coordinator and run the first stage after creation'
        )}
      </label>
      {limitError && (
        <p role="alert" className="text-xs text-destructive">
          {limitError}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {created?.identifier} {error}
        </p>
      )}
    </BoardDialog>
  )
}
