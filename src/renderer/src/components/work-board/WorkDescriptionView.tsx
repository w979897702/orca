import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { Item } from './work-board-rpc'
export type WorkDescriptionDraft = {
  title: string
  description: string
  original: Pick<Item, 'title' | 'description'>
}
const brandIcons = { 'feishu.cn': '飞', 'figma.com': 'Fg', 'github.com': 'GH' } as const
import { CommentMarkdownAsync } from '@/components/comment-markdown/comment-markdown-lazy'
import { useWorkLink } from './WorkResourceLinks'

type Block = { line: number } & (
  | { kind: 'text'; text: string }
  | { kind: 'link'; title: string; url: URL }
)
function descriptionBlocks(description: string) {
  const blocks: Block[] = []
  let fence = ''
  for (const [sourceLine, line] of description.split(/\r?\n/u).entries()) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line)
    const insideFence = !!fence
    if (marker) {
      if (!fence) {
        fence = marker[1]
      } else if (marker[1].startsWith(fence) && !marker[2].trim()) {
        fence = ''
      }
    }
    const match =
      !insideFence &&
      !marker &&
      /^ {0,3}(?:(.+?)\s*[:：]\s*)?(https?:\/\/[^\s<>]+)\s*$/iu.exec(line)
    if (match && URL.canParse(match[2])) {
      const url = new URL(match[2])
      blocks.push({
        line: sourceLine,
        kind: 'link',
        title: match[1]?.trim() || url.hostname + url.pathname,
        url
      })
    } else {
      const last = blocks.at(-1)
      if (last?.kind === 'text') {
        last.text += `\n${line}`
      } else {
        blocks.push({ line: sourceLine, kind: 'text', text: line })
      }
    }
  }
  return blocks
}
export function WorkDescriptionView({ description }: { description: string }) {
  const openLink = useWorkLink()
  return (
    <div className="min-w-0 text-sm leading-6 [overflow-wrap:anywhere]">
      {descriptionBlocks(description).map((block) => {
        if (block.kind === 'text') {
          return (
            block.text.trim() && (
              <CommentMarkdownAsync
                key={block.line}
                content={block.text}
                variant="document"
                onLinkClick={(event, href) => {
                  if (href && /^https?:\/\//iu.test(href)) {
                    openLink(event, href)
                  }
                }}
                className="my-2 min-w-0 max-w-full [&_pre]:overflow-x-auto"
              />
            )
          )
        }
        const host = block.url.hostname
        const match = Object.entries(brandIcons).find(([h]) => host === h || host.endsWith(`.${h}`))
        const brand = match?.[0]
        return (
          <a
            key={block.line}
            href={block.url.href}
            onClick={(e) => openLink(e, block.url.href)}
            title={block.url.href}
            className="flex min-w-0 items-center gap-2.5 border-b px-1.5 py-2 hover:bg-accent"
          >
            <span
              className={`grid size-5 shrink-0 place-items-center rounded text-3xs font-semibold ${
                brand === 'feishu.cn'
                  ? 'bg-callout-note/10 text-callout-note'
                  : brand === 'figma.com'
                    ? 'bg-callout-important/10 text-callout-important'
                    : 'bg-muted text-muted-foreground'
              }`}
            >
              {match?.[1] ?? '↗'}
            </span>
            <span className="min-w-0 flex-1">{block.title}</span>
            <span className="max-w-[35%] text-xs text-muted-foreground">{brand ?? host} ↗</span>
          </a>
        )
      })}
    </div>
  )
}

export function useWorkDraft(
  item: Item,
  cache: React.RefObject<Map<string, WorkDescriptionDraft>>,
  save: (value: Pick<Item, 'title' | 'description'>) => Promise<void>
) {
  const t = useTranslate()
  const [draft, updateDraft] = useState(() => {
    const original = { title: item.title, description: item.description }
    return cache.current.get(item.id) ?? { ...original, original }
  })
  function changed(value: WorkDescriptionDraft) {
    return value.title !== value.original.title || value.description !== value.original.description
  }
  function discardDraft() {
    cache.current.delete(item.id)
  }
  function setDraft(value: WorkDescriptionDraft) {
    if (changed(value)) {
      cache.current.set(item.id, value)
    } else {
      discardDraft()
    }
    updateDraft(value)
  }
  const conflict =
    item.title !== draft.original.title || item.description !== draft.original.description
      ? t(
          'workBoard.native.editConflict',
          'The title or description has changed. Reopen the editor to use the latest version.'
        )
      : null
  const canSave = !conflict && !!draft.title.trim() && changed(draft)
  async function saveDraft() {
    if (!canSave) {
      return
    }
    await save({ title: draft.title, description: draft.description })
    discardDraft()
  }
  return { draft, setDraft, discardDraft, conflict, canSave, saveDraft }
}
