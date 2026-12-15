import type { Item } from './work-board-rpc'
import { createContext, useContext, useMemo } from 'react'
import { openWorkspaceHttpLink } from '@/lib/browser/navigation/open-workspace-http-link'
import { ExternalLink } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { workStageResources } from '../../../../shared/work-items/quick-intake'

export const WorkLinkSource = createContext<{
  worktreeId: string
  work: { id: string; label: string }
} | null>(null)

export function useWorkLinkSource(primaryWorktreeId: string | null, item: Item) {
  return useMemo(
    () =>
      primaryWorktreeId
        ? {
            worktreeId: primaryWorktreeId,
            work: { id: item.id, label: `${item.identifier} · ${item.title}` }
          }
        : null,
    [primaryWorktreeId, item.id, item.identifier, item.title]
  )
}

export function useWorkLink() {
  const source = useContext(WorkLinkSource)
  return (event: Pick<MouseEvent, 'preventDefault' | 'altKey'>, url: string) => {
    event.preventDefault()
    if (event.altKey || !source || !openWorkspaceHttpLink(source, url)) {
      void openSystemHttpLink(url)
    }
  }
}

export function ResourceLink({
  url,
  label,
  primary
}: {
  url: string
  label: string
  primary?: boolean
}) {
  const openLink = useWorkLink()
  return (
    <a
      href={url}
      title={url}
      className="inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-accent hover:underline data-[primary=true]:bg-secondary data-[primary=true]:font-medium"
      data-primary={primary}
      onClick={(event) => openLink(event, url)}
    >
      <span className="truncate">{label}</span>
      <ExternalLink aria-hidden className="size-3 shrink-0" />
    </a>
  )
}

export function WorkResourceLinks({
  resources
}: {
  resources: ReturnType<typeof workStageResources>
}) {
  const t = useTranslate()
  if (!resources.length) {
    return null
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {resources.map(({ name, url, primary }) => (
        <ResourceLink
          key={url}
          url={url}
          primary={primary}
          label={
            name === '飞书文档'
              ? t('workBoard.intake.feishu', 'Feishu document')
              : name === 'Figma 设计稿'
                ? t('workBoard.intake.figma', 'Figma design')
                : name
          }
        />
      ))}
    </div>
  )
}

export function AttachedWorkResources({
  description,
  resources
}: {
  description: string
  resources?: { name: string; url: string }[]
}) {
  if (!resources?.length) {
    return null
  }
  const linked = new Set(workStageResources(description, []).map((r) => new URL(r.url).href))
  return (
    <WorkResourceLinks
      resources={workStageResources('', resources).filter((r) => !linked.has(new URL(r.url).href))}
    />
  )
}
