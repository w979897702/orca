import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { onTestFinished, vi } from 'vitest'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { RuntimeWorktreePsSummary } from '../../shared/worktree/catalog/runtime-worktree-contracts'
import { openWorkBoard } from './work-board-service.mjs'
export async function tempRoot(prefix = 'orca-board-') {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), prefix)))
  vi.stubEnv('DEVICE_LEASE_HOME', path.join(root, 'device-lease'))
  onTestFinished(() => {
    vi.unstubAllEnvs()
    return rm(root, { recursive: true, force: true })
  })
  return root
}

export function boardOptions(root: string, configPaths: string[] = []) {
  return { legacyPath: path.join(root, 'absent.db'), configPaths }
}

type WorkspaceRow = Pick<
  RuntimeWorktreePsSummary,
  'worktreeId' | 'path' | 'hostId' | 'coordinatorKey' | 'sidebarStatus'
> & {
  displayName?: string
  agents?: Partial<RuntimeWorktreePsSummary['agents'][number]>[]
}

type SessionRecord = Pick<AgentSessionRecord, 'provider' | 'conversationName'> & {
  location: Pick<AgentSessionRecord['location'], 'executionHostId' | 'workspaceId'>
}

export async function coordinatorBoard(roleRouting?: Record<string, object>) {
  const root = await tempRoot()
  const config = path.join(root, 'config.json')
  await writeFile(config, JSON.stringify({ workspaceRoot: path.join(root, 'workspaces') }))
  if (roleRouting) {
    await mkdir(path.join(root, 'work-board'))
    await writeFile(path.join(root, 'work-board', 'config.json'), JSON.stringify({ roleRouting }))
  }
  const projects = new Map<string, { id: string; path: string; kind: 'folder' }>()
  const rows = new Map<string, WorkspaceRow>()
  const records = new Map<string, SessionRecord>()
  const host = {
    getWorktreePs: async () => ({ worktrees: Array.from(rows.values(), (row) => ({ ...row })) }),
    listVisibleRepos: () => [...projects.values()],
    deleteProjectHostSetup: async ({ setupId }: { setupId: string }) => {
      rows.delete(`${setupId}::${projects.get(setupId)!.path}`)
      projects.delete(setupId)
    },
    rekeyWorkspace: async (directory: string, target: string) => {
      for (const { location } of records.values()) {
        if (location.workspaceId.endsWith(`::${directory}`)) {
          location.workspaceId = target
        }
      }
    },
    retryArchivedSessions: async () => {},
    updateProjectHostSetup: async () => {},
    showManagedWorktree: async (selector: string) => rows.get(selector.slice(3))!,
    updateManagedWorktreeMeta: async (
      selector: string,
      patch: Partial<WorkspaceRow>,
      _writer: unknown,
      condition?: { initializeCoordinatorOnly?: true; ifCoordinatorKey?: null }
    ) => {
      const row = rows.get(selector.slice(3))!
      if (
        !condition ||
        row.coordinatorKey ===
          (condition.initializeCoordinatorOnly ? undefined : condition.ifCoordinatorKey)
      ) {
        Object.assign(row, patch)
      }
      return { ...row }
    },
    addRepo: async (directory: string) => {
      const repoId = randomUUID()
      projects.set(repoId, { id: repoId, path: directory, kind: 'folder' })
      const worktreeId = `${repoId}::${directory}`
      rows.set(worktreeId, { worktreeId, path: directory, hostId: 'local' })
      return projects.get(repoId)!
    },
    openAgentSessionRecordStore: () => ({ getRecord: (id: string) => records.get(id) })
  }
  const board = await openWorkBoard(root, host, boardOptions(root, [config]))
  const item = board.workItems.createItem({ title: '迁移验收' })
  let launches = 0
  const launch = async (selector: string) => ({
    worktreeId: selector.slice(3),
    outcome: { kind: 'structured', sessionId: `launched-${++launches}` }
  })
  return { board, item, rows, records, host, launch, launches: () => launches }
}

export async function directBoard(root: string) {
  const repoId = randomUUID()
  const directory = path.join(root, 'project')
  const folder = path.join(root, 'folder')
  await Promise.all([mkdir(directory), mkdir(folder)])
  const original = Buffer.from('自己的规则\r\n')
  const rules = path.join(directory, 'AGENTS.md')
  await writeFile(rules, original)
  const worktreeId = `${repoId}::${directory}`
  const session = { kind: 'chat', sessionId: 'existing', title: '原有会话', worktreeId }
  const rows = [directory, folder].map((dir, i) => ({
    path: dir,
    repoId: i ? 'folder' : repoId,
    worktreeId: i ? `folder:${randomUUID()}` : worktreeId,
    displayName: i ? '目录' : '原项目名称',
    hostId: 'local',
    isPinned: !i,
    coordinatorKey: i ? undefined : 'orca:chat:existing'
  }))
  const board = await openWorkBoard(
    root,
    {
      getWorktreePs: () => ({ worktrees: rows }),
      listVisibleRepos: () =>
        rows.map((r, i) => ({ id: r.repoId, path: r.path, kind: i ? 'folder' : 'git' })),
      listWorkspaceSessions: (id: string) => (id === worktreeId ? [session] : []),
      openAgentSessionRecordStore: () => ({
        getRecord: () => ({
          location: { executionHostId: 'local', workspaceId: worktreeId },
          provider: 'codex'
        })
      })
    },
    boardOptions(root)
  )
  return { board, directory, folder, session, original, rules }
}

export function seedSimulatorLease(
  board: Awaited<ReturnType<typeof openWorkBoard>>,
  workId: string
) {
  const lease = {
    workId,
    owner: 'worker',
    platform: 'ios',
    selector: 'device',
    leaseId: 'test-lease'
  }
  const leases = [lease]
  board.workspaces.deviceLease.status = async () => ({ leases, pruned: [], warnings: [] })
  board.workspaces.deviceLease.release = async (options: { leaseId: string; force: boolean }) => {
    if (options.leaseId !== lease.leaseId || !options.force) {
      throw new Error('主控没有按租约凭据强制释放')
    }
    return { released: leases.splice(0) }
  }
  return lease
}
