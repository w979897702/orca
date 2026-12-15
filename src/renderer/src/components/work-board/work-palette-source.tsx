import { useEffect, useMemo, useState } from 'react'
import { ListChecks } from 'lucide-react'
import { useAppStore } from '@/store'
import {
  matchPaletteExtraFields,
  type PaletteExtraSource,
  type PaletteExtraResult
} from '../cmd-j/palette-extra-results'
import { WORK_PALETTE_SOURCE_ID } from '../worktree-jump/worktree-jump-palette-model'
import { boardRpc } from './work-board-rpc'

async function loadWorkRows() {
  const [{ items }, spaces] = await Promise.all([boardRpc('list'), boardRpc('workspace.list')])
  const repos = new Map(
    [...spaces.active, ...spaces.archived].map((s) => [s.id, s.repositories.map((r) => r.name)])
  )
  return items.map((item) => ({
    id: item.id,
    title: `${item.identifier} · ${item.title}`,
    version: item.groupName ?? '',
    repos: (
      (item.workspaceId && repos.get(item.workspaceId)) ||
      item.workspaceGitStatus?.repositories?.map((r) => r.name) ||
      []
    ).join(' · '),
    ended: ['done', 'canceled'].includes(item.display?.status ?? item.status),
    updated: item.updatedAt ? Date.parse(item.updatedAt) : null
  }))
}

export function useWorkPaletteSource(query: string, visible: boolean) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof loadWorkRows>>>([])
  useEffect(() => {
    if (!visible) {
      return
    }
    let disposed = false
    void loadWorkRows().then(
      (next) => {
        if (!disposed) {
          setRows(next)
        }
      },
      (error) => {
        if (!disposed) {
          console.warn('[work-board] 加载快速跳转失败', error)
        }
      }
    )
    return () => {
      disposed = true
    }
  }, [visible])
  return useMemo<PaletteExtraSource | null>(() => {
    if (!visible || !query.trim()) {
      return null
    }
    const results: PaletteExtraResult[] = []
    for (const row of rows) {
      const match = matchPaletteExtraFields(
        row.id,
        [
          { id: 'title', text: row.title, role: 'primary' },
          { id: 'version', text: row.version, role: 'secondary' },
          { id: 'repos', text: row.repos, role: 'secondary' }
        ],
        query
      )
      if (!match) {
        continue
      }
      results.push({
        id: row.id,
        title: row.title,
        titleRanges: match.rangesByField.get('title') ?? [],
        rank: match.rank,
        qualityClass: match.qualityClass,
        order: results.length,
        dimmed: row.ended,
        lastActiveAt: row.updated,
        leading: <ListChecks className="size-4" />,
        line: [row.version, row.repos].filter(Boolean).join(' · '),
        onSelect: () => useAppStore.getState().openWorkBoard(row.id)
      })
    }
    return {
      id: WORK_PALETTE_SOURCE_ID,
      sectionLabel: (t) => t('workBoard.native.taskCenter', 'Task Center'),
      emptyQueryCap: 0,
      typedPlacement: 'before-workspaces',
      leadsOnTie: true,
      results
    }
  }, [rows, query, visible])
}
