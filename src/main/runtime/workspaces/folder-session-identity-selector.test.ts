// `orca reference add` writes through the identity `reference.list` reports (#53244).
import { expect, it } from 'vitest'
import { normalizeFolderWorkspaces } from '#shared/folder-workspaces/folder-workspaces'
import { partialRuntimeStore } from '../construction/test-context/runtime-store-partial-fixture'
import { OrcaRuntimeService } from '../orca-runtime'
import { OWNER_RPC_CALLER_SCOPE } from '../rpc/callers/rpc-caller-scope'
import type { WorktreeMeta } from '#shared/worktree/meta-types'

const REPO = {
  id: 'repo',
  path: '/proj',
  displayName: 'proj',
  badgeColor: 'blue',
  addedAt: 1,
  kind: 'folder' as const
}
const SESSION_ID = 'repo::/proj::workspace:uuid-1'

function meta(instanceId: string): WorktreeMeta {
  return {
    instanceId,
    hostId: 'local',
    displayName: instanceId,
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0
  }
}

it('resolves the identity selector reference.list reports for a folder-project session', async () => {
  const rows: Record<string, WorktreeMeta> = {
    'repo::/proj': meta('root'),
    [SESSION_ID]: meta('uuid-1')
  }
  const runtime = new OrcaRuntimeService(
    partialRuntimeStore({
      getProjectGroups: () => [],
      getProjects: () => [],
      getRepos: () => [REPO],
      getRepo: (id) => (id === REPO.id ? REPO : undefined),
      getAllWorktreeMeta: () => rows,
      getWorktreeMeta: (id) => rows[id],
      getWorktreeMetaForHost: (id) => rows[id],
      setWorktreeMeta: (target, updates) => (rows[target.id] = { ...rows[target.id], ...updates })
    })
  )
  const { worktree } = await runtime.listWorkspaceReferences(`id:${SESSION_ID}`)
  expect(worktree.identity?.key).toBe('wt2:local:uuid-1')

  await runtime.updateManagedWorktreeMeta(
    'identity:wt2:local:uuid-1',
    { comment: 'note' },
    OWNER_RPC_CALLER_SCOPE
  )

  expect(rows[SESSION_ID].comment).toBe('note')
  const changes: string[] = []
  const unsubscribe = runtime.onClientEvent((event) => {
    if (event.type === 'worktreesChanged') {
      changes.push(event.repoId)
    }
  })
  for (const key of ['orca:chat:one', 'orca:terminal:two', null]) {
    await runtime.updateManagedWorktreeMeta(
      'identity:wt2:local:uuid-1',
      { coordinatorKey: key },
      OWNER_RPC_CALLER_SCOPE
    )
    expect((await runtime.showManagedWorktree(`id:${SESSION_ID}`)).coordinatorKey).toBe(key)
    expect((await runtime.showManagedWorktree('id:repo::/proj')).coordinatorKey).toBeUndefined()
    await runtime.updateManagedWorktreeMeta(
      'identity:wt2:local:uuid-1',
      { coordinatorKey: 'orca:chat:legacy' },
      OWNER_RPC_CALLER_SCOPE,
      { initializeCoordinatorOnly: true }
    )
    expect(rows[SESSION_ID].coordinatorKey).toBe(key)
  }
  const rebind = (coordinatorKey: string) =>
    runtime.updateManagedWorktreeMeta(
      `id:${SESSION_ID}`,
      { coordinatorKey },
      OWNER_RPC_CALLER_SCOPE,
      { ifCoordinatorKey: null }
    )
  expect((await rebind('orca:chat:new')).coordinatorKey).toBe('orca:chat:new')
  expect((await rebind('orca:chat:obsolete')).coordinatorKey).toBe('orca:chat:new')
  unsubscribe()
  expect(changes).toEqual(['repo', 'repo', 'repo', 'repo'])
})

it('多仓库文件夹的独立元数据经工作区接口改绑、清空并投影到目录', async () => {
  let [folder] = normalizeFolderWorkspaces(
    [
      {
        id: 'multi',
        projectId: 'project',
        projectGroupId: 'group',
        name: '多仓库',
        folderPath: '/fixture/multi'
      }
    ],
    []
  )
  const runtime = new OrcaRuntimeService(
    partialRuntimeStore({
      getRepos: () => [],
      getProjectGroups: () => [],
      getFolderWorkspaces: () => [folder],
      getFolderWorkspace: () => folder,
      updateFolderWorkspace: (_id, updates) => (folder = { ...folder, ...updates })
    })
  )
  const changes: string[] = []
  const unsubscribe = runtime.onClientEvent((event) => {
    if (event.type === 'reposChanged') {
      changes.push(event.type)
    }
  })
  for (const key of ['orca:chat:one', null]) {
    const shown = await runtime.updateManagedWorktreeMeta(
      'id:folder:multi',
      { coordinatorKey: key },
      OWNER_RPC_CALLER_SCOPE
    )
    expect(shown.coordinatorKey).toBe(key)
    expect((await runtime.showManagedWorktree('id:folder:multi')).coordinatorKey).toBe(key)
    const migrated = await runtime.updateManagedWorktreeMeta(
      'id:folder:multi',
      { coordinatorKey: 'orca:chat:legacy' },
      OWNER_RPC_CALLER_SCOPE,
      { initializeCoordinatorOnly: true }
    )
    expect(migrated.coordinatorKey).toBe(key)
  }
  unsubscribe()
  expect(changes).toEqual(['reposChanged', 'reposChanged'])
})

it('reads model settings from the registered task folder of only the selected instance', async () => {
  const instance = '11111111-1111-4111-8111-111111111111'
  const id = `repo::/proj::workspace:${instance}`
  const rows: Record<string, WorktreeMeta> = {
    'repo::/proj': meta('root'),
    [id]: { ...meta(instance), taskFolderRoot: '/tasks/one' }
  }
  const runtime = new OrcaRuntimeService(
    partialRuntimeStore({
      getProjectGroups: () => [],
      getProjects: () => [],
      getRepos: () => [REPO, { ...REPO, executionHostId: 'runtime:paired' }],
      getRepo: (key) => (key === REPO.id ? REPO : undefined),
      getAllWorktreeMeta: () => rows,
      getWorktreeMeta: (key) => rows[key]
    })
  )
  expect((await runtime.showManagedWorktree(`id:${id}`)).path).toBe('/tasks/one')
  expect(await runtime.parts.chats.modelCatalogWorkspaceFolder.resolve(`id:${id}`)).toBe(
    '/tasks/one'
  )
  expect(
    await runtime.parts.chats.modelCatalogWorkspaceFolder.resolve(
      'id:repo::/proj::workspace:22222222-2222-4222-8222-222222222222'
    )
  ).toBeNull()
})
