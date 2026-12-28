import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import {
  buildPrActionInstruction,
  normalizeWorkPrStatus,
  parseGitHubPrUrl
} from '#shared/work-items/pr-status'
import { PrStatusService } from './pr-status-service.mjs'

const url = 'https://github.com/orca-demo/client/pull/42'
const base = { url, state: 'OPEN' as const }
const fetchedAt = '2026-01-01T00:00:00Z'

it('只接受 GitHub HTTPS PR，统一仓库大小写和片段', () => {
  expect(parseGitHubPrUrl(`${url.replace('/client/', '/Client/')}/#discussion`)).toEqual({
    owner: 'orca-demo',
    repo: 'Client',
    number: 42,
    url
  })
  for (const raw of [
    url.replace('https:', 'http:'),
    url.replace('github.com', 'github.com.example'),
    url.replace('github.com', 'user@github.com'),
    url.replace('/pull/', '/issues/'),
    url.replace('42', '0'),
    url.replace('42', '9007199254740992')
  ]) {
    expect(parseGitHubPrUrl(raw)).toBeNull()
  }
})

it('兼容检查和提交状态，已关闭 PR 不再需拍板', () => {
  const passing = { context: 'build', state: 'SUCCESS' }
  const failing = { name: 'lint', status: 'COMPLETED', conclusion: 'FAILURE' }
  const pending = { name: 'test', status: 'IN_PROGRESS' }
  const normalize = (statusCheckRollup: unknown[], reviewDecision = '') =>
    normalizeWorkPrStatus({ ...base, statusCheckRollup, reviewDecision }, fetchedAt)
  expect(normalize([passing])).toMatchObject({ ciState: 'passing', needsAttention: false })
  expect(normalize([pending, passing])).toMatchObject({ ciState: 'pending', needsAttention: false })
  const failed = normalize([pending, failing])
  expect(failed).toMatchObject({ ciState: 'failing', failedChecks: ['lint'], needsAttention: true })
  expect(buildPrActionInstruction({ identifier: 'WORK-12' }, failed, 'fix_ci')).toContain(
    '失败的 CI 检查：["lint"]'
  )
  expect(normalize([], 'CHANGES_REQUESTED')).toMatchObject({
    ciState: 'none',
    reviewState: 'changes_requested',
    needsAttention: true
  })
  for (const state of ['MERGED', 'CLOSED'] as const) {
    expect(
      normalizeWorkPrStatus(
        { ...base, state, statusCheckRollup: [failing], reviewDecision: 'CHANGES_REQUESTED' },
        fetchedAt
      ).needsAttention
    ).toBe(false)
  }
})

it('同批登录失败仍持久化其他 PR，重启后可以按 Work 刷新', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'orca-pr-status-'))
  const denied = url.replace('42', '43')
  const item = { status: 'todo', deliverySummary: { prUrls: [url, denied] } }
  const items = {
    getSnapshot: () => ({
      items: [item, { status: 'done', deliverySummary: { prUrls: [url.replace('42', '44')] } }]
    }),
    getItem: () => ({ item })
  }
  const run = async (_program: string, args: string[]) => {
    if (args[2] === denied) {
      throw new Error('Run gh auth login.')
    }
    return {
      code: 0,
      signal: null,
      stderr: '',
      timedOut: false,
      stdout: JSON.stringify({ ...base, title: '测试 PR' })
    }
  }
  try {
    const service = new PrStatusService(dir, items, run)
    const cache = await service.refresh()
    expect(Object.keys(cache).sort()).toEqual([url, denied])
    expect(cache[url]).toMatchObject({ title: '测试 PR', ciState: 'none' })
    expect(cache[denied].error).toContain('gh auth login')
    const restarted = new PrStatusService(dir, items, run)
    expect(restarted.get()).toEqual(cache)
    expect((await restarted.refresh({ workId: 'work-demo' }))[url].state).toBe('OPEN')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
