import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import type { DeliveryScope } from '../../shared/work-items/delivery-scope'
import * as atomic from './atomic-text-file.mjs'
import { tempRoot } from './work-board-service.fixture'
import { syncWorkspaceAgents, syncWorkspaceWorkItemAgents } from './workspace-agents.mjs'

async function workspaceRules(names: readonly string[], deliveryScope: DeliveryScope) {
  const root = await tempRoot('orca-agents-')
  const workspace = {
    id: 'demo',
    name: 'demo',
    workspacePath: root,
    branchName: 'demo',
    resources: [],
    repositories: names.map((name) => ({
      name,
      worktreePath: path.join(root, name),
      baseBranch: 'main',
      status: 'ready'
    }))
  }
  const item = {
    identifier: 'WORK-1',
    title: '发布验收',
    workflowPreset: 'standard',
    crossReviewMode: 'auto',
    deliveryScope
  }
  const file = path.join(root, 'AGENTS.md')
  expect(syncWorkspaceWorkItemAgents(workspace, item).synced).toBe(true)
  const rules = await readFile(file, 'utf8')
  expect(syncWorkspaceAgents(workspace, deliveryScope).synced).toBe(true)
  expect(await readFile(file, 'utf8')).toBe(rules)
  return rules
}

it('重复同步时跳过原子写入，只有工作区区块变化时仍更新 AGENTS.md', async () => {
  const root = await tempRoot('orca-agents-')
  const workspace = {
    id: 'demo',
    name: '初始名称',
    workspacePath: root,
    branchName: 'demo',
    resources: [],
    repositories: []
  }
  const item = { identifier: 'WORK-1', title: '确认完成', workflowPreset: 'standard' }
  const sync = () => syncWorkspaceWorkItemAgents(workspace, item)
  expect(sync().synced).toBe(true)
  const write = vi.spyOn(atomic, 'writeAtomically').mockImplementation(() => {
    throw new Error('重复同步不应进入原子写入')
  })
  try {
    expect(sync()).toEqual({ synced: true, warning: null })
  } finally {
    write.mockRestore()
  }
  workspace.name = '变更后的名称'
  expect(sync().synced).toBe(true)
  expect(await readFile(path.join(root, 'AGENTS.md'), 'utf8')).toContain('变更后的名称')
})

it.each([
  ['fullstack', ['platform', 'mobile']],
  ['fullstack', ['mobile']],
  ['client', ['mobile']],
  ['custom', ['mobile']]
] as const)('%s 关联 %j 且未绑设备时，默认使用 mobile 并保留设备规则', async (scope, names) => {
  const rules = await workspaceRules(names, scope)
  expect(rules).toContain('双端改动与验收默认在当前 `mobile` 仓完成')
  expect(rules).toMatch(/仅确需双端物理并行拆独立 PR 时.*另领 .*mobile-android-ui.*mobile-ios-ui/)
  expect(rules).not.toMatch(/优先.*mobile-(android|ios)-ui/)
  expect(rules).toContain('push 成功后归还租约')
  expect(rules).toMatch(/等待用户确认截图.*复验.*保留租约并保持设备运行/)
  expect(rules).toMatch(/截图或取证后立即停用.*临时 Orbit Mock.*收尾或提 PR 时再删除/)
  if (names.length === 1) {
    expect([...rules].length).toBeLessThan(3000)
  }
})

it.each(['mobile-web', 'backend'])('fullstack 只关联 %s 时不引入原生设备规则', async (name) => {
  const rules = await workspaceRules([name], 'fullstack')
  expect(rules).not.toMatch(/iOS UDID|归还租约|临时 Orbit Mock/)
  expect([...rules].length).toBeLessThan(3000)
})
