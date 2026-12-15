import * as z from 'zod'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { normalizeGitRemoteUrl } from '../../shared/git/remotes/git-remote-identity.ts'
import { normalizeWorkPrStatus, parseGitHubPrUrl } from '../../shared/work-items/pr-status.ts'
import { writeAtomically } from './atomic-text-file.mjs'

const minute = 60_000
const shared = /^(main|master|develop|dev|release|hotfix)(\/|$)/i

function groupBranches(items, store) {
  const groups = new Map()
  const registered = new Map()
  for (const item of items) {
    if (['done', 'canceled'].includes(item.status)) {
      continue
    }
    for (const raw of item.deliverySummary?.prUrls ?? []) {
      const url = parseGitHubPrUrl(raw)?.url
      if (!url) {
        continue
      }
      if (!registered.has(url)) {
        registered.set(url, new Set())
      }
      registered.get(url).add(item.id)
    }
    const workspace = item.workspaceId && store.getWorkspace(item.workspaceId)
    if (!workspace || workspace.archivedAt) {
      continue
    }
    for (const repo of workspace.repositories) {
      const branch = repo.branchName || workspace.branchName
      if (
        repo.status !== 'ready' ||
        !branch ||
        shared.test(branch) ||
        branch === repo.defaultBranch ||
        branch === repo.baseBranch
      ) {
        continue
      }
      const remote = normalizeGitRemoteUrl(repo.remoteUrl ?? '')
        ?.toLowerCase()
        .replace(/^ssh\.github\.com\//, 'github.com/')
      const slug = /^github\.com\/([\w-]+\/[\w.-]+)$/.exec(remote ?? '')?.[1]?.toLowerCase()
      if (!slug) {
        continue
      }
      const key = JSON.stringify([slug, branch])
      if (!groups.has(key)) {
        groups.set(key, { key, slug, branch, owners: new Set() })
      }
      groups.get(key).owners.add(item.id)
    }
  }
  return { groups, registered }
}

export class PrDiscovery {
  constructor(directory, store) {
    this.filename = path.join(directory, 'pr-discovery.json')
    this.store = store
    try {
      const { retryAt, ...entries } = JSON.parse(readFileSync(this.filename, 'utf8'))
      this.cache = z
        .record(
          z.string(),
          z.object({
            urls: z.array(z.string().refine((raw) => !!parseGitHubPrUrl(raw))).optional(),
            verified: z.boolean().optional(),
            lastAttemptedAt: z.string(),
            fetchedAt: z.string().optional(),
            lastError: z.string().optional()
          })
        )
        .parse(entries)
      if (Number.isFinite(retryAt)) {
        this.cache.retryAt = retryAt
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.warn('PR 发现缓存读取失败', error)
      }
      this.cache = {}
    }
  }

  decorate(items, store = this.store) {
    const { groups, registered } = groupBranches(items, store)
    const results = new Map()
    for (const { key, owners } of groups.values()) {
      const entry = this.cache[key]
      if (!entry) {
        continue
      }
      for (const id of owners) {
        const result = results.get(id) ?? { urls: [], candidates: [] }
        if (entry.lastError) {
          result.error = entry.lastError
        }
        for (const url of entry.urls ?? []) {
          if (registered.get(url)?.has(id)) {
            continue
          }
          if (entry.verified && owners.size === 1 && !registered.has(url) && !entry.lastError) {
            result.urls.push(url)
          } else {
            result.candidates.push(url)
          }
        }
        results.set(id, result)
      }
    }
    return items.map((item) =>
      results.has(item.id) ? { ...item, prDiscovery: results.get(item.id) } : item
    )
  }

  async refresh(run, fields, statuses, workId, items) {
    const { groups } = groupBranches(items, this.store)
    const pending = groups.values()
    let changed = false
    const next = async () => {
      for (const { key, slug, branch, owners } of pending) {
        if (Date.now() < this.cache.retryAt) {
          return
        }
        if (workId && !owners.has(workId)) {
          continue
        }
        const prev = this.cache[key]
        const ttl = prev?.lastError ? 5 : prev?.urls?.length ? 2 : 20
        if (!workId && Date.now() - Date.parse(prev?.lastAttemptedAt) < ttl * minute) {
          continue
        }
        changed = true
        const lastAttemptedAt = new Date().toISOString()
        try {
          const { stdout } = await run(
            'gh',
            [
              'pr',
              'list',
              '--repo',
              slug,
              '--state',
              'open',
              '--head',
              branch,
              '--limit',
              '2',
              '--json',
              `${fields},headRepositoryOwner,headRepository,headRefName,isCrossRepository`
            ],
            { timeout: 12000, maxBuffer: 4 * 1024 * 1024 }
          )
          const rows = JSON.parse(stdout)
          const fetchedAt = new Date().toISOString()
          const parsed = rows.map((row) => normalizeWorkPrStatus(row, fetchedAt))
          const urls = parsed.map((pr) => pr.url)
          const [row] = rows
          const verified =
            rows.length === 1 &&
            row.state === 'OPEN' &&
            !row.isCrossRepository &&
            urls[0].startsWith(`https://github.com/${slug}/pull/`) &&
            row.headRefName === branch &&
            `${row.headRepositoryOwner?.login}/${row.headRepository?.name}`.toLowerCase() === slug
          if (verified) {
            statuses[urls[0]] = { ...parsed[0], lastAttemptedAt }
          }
          this.cache[key] = { urls, verified, fetchedAt, lastAttemptedAt }
        } catch (error) {
          const lastError = error.timedOut ? 'GitHub PR 查询超时。' : String(error.message)
          if (
            /auth login|not logged in|authentication|401|403|429|rate limit|invalid credentials/i.test(
              lastError
            )
          ) {
            this.cache.retryAt = Date.now() + 20 * minute
          }
          this.cache[key] = { ...prev, lastAttemptedAt, lastError }
        }
      }
    }
    await Promise.all([next(), next()])
    if (changed) {
      writeAtomically(this.filename, `${JSON.stringify(this.cache)}\n`, 0o600)
    }
    return changed
  }
}
