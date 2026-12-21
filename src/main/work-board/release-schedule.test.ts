import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import {
  computeScheduleDiff,
  mapSchedulePriority,
  parseFeishuBaseUrl,
  parseScheduleRecord
} from '../../shared/work-items/release-schedule'
import { openWorkBoard } from './work-board-service.mjs'
import { ReleaseScheduleService } from './release-schedule-service.mjs'

const sourceUrl = 'https://example.invalid/base/demoBase?table=tblDemo&view=vewDemo'
const resource = { name: '入口设计', url: 'https://example.invalid/design' }

it('区分首次同步和空表基线，按字段报告已导入 Work 的变化', () => {
  const original = parseScheduleRecord({
    record_id: 'rec1',
    事项: '登录',
    版本: '2.0',
    状态: '评审',
    PRD: 'https://example.invalid/old'
  })!
  const next = { ...original, version: '2.1', status: '开发', resources: [resource] }
  const added = {
    ...original,
    recordId: 'rec2',
    title: '入口',
    owners: [{ id: 'dev', name: '开发' }]
  }
  const user = { openId: 'dev', userName: '' }
  expect(computeScheduleDiff(null, [next], {})).toEqual({
    isInitial: true,
    added: [],
    updated: [],
    versionChanged: []
  })
  expect(computeScheduleDiff([], [added], {}, user).added).toEqual([
    { recordId: 'rec2', title: '入口', version: '2.0', includesCurrentUser: true }
  ])
  expect(computeScheduleDiff([original], [next, added], { rec1: 'work-1' }, user)).toMatchObject({
    isInitial: false,
    versionChanged: [
      { recordId: 'rec1', fromVersion: '2.0', toVersion: '2.1', workItemId: 'work-1' }
    ],
    updated: [
      {
        recordId: 'rec1',
        workItemId: 'work-1',
        status: { from: '评审', to: '开发' },
        resources: { from: original.resources, to: [resource] }
      }
    ],
    added: [{ recordId: 'rec2', includesCurrentUser: true }]
  })
  expect(computeScheduleDiff([original], [next], {}).updated).toEqual([])
  expect(
    computeScheduleDiff(
      [{ ...original, resources: [resource, ...original.resources] }],
      [{ ...original, resources: [...original.resources, resource] }],
      { rec1: 'work-1' }
    ).updated
  ).toEqual([])
})

it('未读变更跨同步保留，标为已读后回读为空', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'orca-schedule-diff-'))
  let titles = ['甲']
  const read = async (args: string[]) =>
    args[0] === 'auth'
      ? { identities: { user: { openId: 'dev' } } }
      : {
          fields: ['事项'],
          record_id_list: titles.map((_, i) => String(i)),
          data: titles.map((title) => [title]),
          has_more: false
        }
  const service = new ReleaseScheduleService(dir, { getSnapshot: () => ({ items: [] }) }, {}, read)
  try {
    expect((await service.sync({ url: sourceUrl })).unreadDiff).toBeUndefined()
    titles = ['甲', '乙']
    expect((await service.sync()).unreadDiff.added.map((r: { title: string }) => r.title)).toEqual([
      '乙'
    ])
    titles.push('丙')
    await service.sync()
    expect((await service.sync()).unreadDiff.added.map((r: { title: string }) => r.title)).toEqual([
      '乙',
      '丙'
    ])
    expect((await service.ackDiff()).unreadDiff).toBeUndefined()
    expect(service.get().unreadDiff).toBeUndefined()
    expect((await service.sync()).unreadDiff).toBeUndefined()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('解析表与可选视图，拒绝不完整的坐标', () => {
  expect(parseFeishuBaseUrl(sourceUrl)).toEqual({
    baseToken: 'demoBase',
    tableId: 'tblDemo',
    viewId: 'vewDemo'
  })
  expect(parseFeishuBaseUrl(sourceUrl.split('&')[0]).viewId).toBeUndefined()
  for (const url of [
    'invalid',
    sourceUrl.replace('/base/', '/wiki/'),
    sourceUrl.replace('tblDemo', ''),
    sourceUrl.replace('vewDemo', '-v')
  ]) {
    expect(() => parseFeishuBaseUrl(url)).toThrow()
  }
})

it('按列名读取需求、人员和日期，合并 PRD 与设计链接', () => {
  expect(['P0', 'P1', 'P2', 'P3', '其他'].map((value) => mapSchedulePriority([value]))).toEqual([
    'urgent',
    'high',
    'medium',
    'low',
    'none'
  ])
  expect(
    parseScheduleRecord({
      record_id: 'recDemo',
      fields: {
        事项: '调整入口',
        Title: '旧列',
        版本: ['2.1.5'],
        状态: ['定容'],
        优先级: 'P1',
        研发: [{ id: 'demoDev', name: '李明' }],
        Owners: [{ id: 'demoOwner', name: '林溪' }],
        PRD需求文档: '[入口设计](https://example.invalid/design)',
        Figma: [{ text: '原型', link: 'https://example.invalid/prototype' }, resource.url],
        极简需求: ['是'],
        提测时间: '2026-12-07T02:00:00+08:00',
        期望上线时间: '2026-12-09',
        备注: '已定稿'
      }
    })
  ).toEqual({
    recordId: 'recDemo',
    title: '调整入口',
    version: '2.1.5',
    versionKey: '215',
    status: '定容',
    priority: 'high',
    developers: [{ id: 'demoDev', name: '李明' }],
    owners: [{ id: 'demoOwner', name: '林溪' }],
    resources: [resource, { name: '原型', url: 'https://example.invalid/prototype' }],
    isMinimal: true,
    qaDate: '2026-12-07',
    releaseDate: '2026-12-09',
    progressNote: '已定稿'
  })
})

it('重试只创建一个 Work，挂载资料后可从持久化映射找到，删除后可重新导入', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'orca-schedule-'))
  try {
    const config = path.join(root, 'config.json')
    await writeFile(config, JSON.stringify({ workspaceRoot: path.join(root, 'spaces') }))
    const board = await openWorkBoard(
      root,
      {},
      {
        databasePath: path.join(root, 'board', 'db'),
        legacyPath: path.join(root, 'absent'),
        configPaths: [config]
      }
    )
    try {
      board.workItems.createItem({ title: '已有需求', groupName: '215' })
      const read = async (args: string[]) =>
        args[0] === 'auth'
          ? { identities: { user: { available: true, openId: 'demoDev', userName: '李明' } } }
          : {
              fields: ['事项', '版本', '优先级', 'PRD'],
              record_id_list: ['recDemo'],
              data: [['需求', ['2.1.5'], ['P0'], `[入口设计](${resource.url})`]],
              has_more: false
            }
      const interrupted = new ReleaseScheduleService(
        root,
        board.workItems,
        {
          prepare: async () => {
            throw new Error('资料目录暂时不可写')
          }
        },
        read
      )
      await interrupted.sync({ url: sourceUrl })
      const request = { recordIds: ['recDemo', 'recDemo'] }
      const partial = await interrupted.import(request)
      expect(partial.failures).toEqual([{ recordId: 'recDemo', message: '资料目录暂时不可写' }])
      const reserved = board.workItems
        .getSnapshot()
        .items.find((i: { title: string }) => i.title === '需求').id
      const service = new ReleaseScheduleService(root, board.workItems, board.environments, read)
      const [first, second] = await Promise.all([service.import(request), service.import(request)])
      const id = first.created[0]
      expect(id).toBe(reserved)
      expect(first.failures).toEqual([])
      expect(second.created).toEqual([])
      expect(second.linked).toEqual([id])
      const { item, workspace } = board.environments.getContext(id)
      expect(item).toMatchObject({
        groupName: '215',
        priority: 'urgent',
        workflowPreset: 'standard'
      })
      expect(workspace.resources).toMatchObject([resource])
      const restarted = new ReleaseScheduleService(root, board.workItems, board.environments, read)
      await restarted.sync({ url: sourceUrl.replace('tblDemo', 'tblOther') })
      expect(restarted.get().importedByRecordId).toEqual({})
      await restarted.sync({ url: sourceUrl })
      expect(restarted.get().importedByRecordId).toEqual({ recDemo: id })
      board.workspaces.deviceLease.release = async () => ({ released: [] })
      await board.deleteItem(id, { ifVersion: item.version })
      expect(restarted.get().importedByRecordId).toEqual({})
      const again = await restarted.import(request)
      expect(again.created).toHaveLength(1)
      expect(again.created[0]).not.toBe(id)
      expect(board.workItems.getSnapshot().items).toHaveLength(2)
    } finally {
      board.store.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
