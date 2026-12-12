import { PrDiscovery } from './pr-discovery.mjs'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { normalizeWorkPrStatus, parseGitHubPrUrl } from '../../shared/work-items/pr-status.ts'
import { writeAtomically } from './atomic-text-file.mjs'
import { runWorkBoardCommand } from './work-board-command.mjs'

const fields =
  'url,title,state,mergeable,reviewDecision,statusCheckRollup,comments,reviews,updatedAt'

export class PrStatusService {
  constructor(directory, workItems, run = runWorkBoardCommand, store) {
    this.filename = path.join(directory, 'pr-status.json')
    this.discovery = new PrDiscovery(directory, store)
    this.workItems = workItems
    this.run = run
    this.queue = Promise.resolve()
  }

  get() {
    try {
      return JSON.parse(readFileSync(this.filename, 'utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') {
        return {}
      }
      throw error
    }
  }

  adopt(id, url) {
    const item = this.discovery
      .decorate(this.workItems.getSnapshot().items)
      .find((i) => i.id === id)
    if (!item?.prDiscovery?.urls.includes(url)) {
      throw new Error('PR 归属已变化，请刷新后重试。')
    }
    return this.workItems.setDelivery(id, {
      prUrls: [...(item.deliverySummary?.prUrls ?? []), url]
    })
  }

  refresh(params = {}) {
    const result = this.queue.then(() => this.refreshBatch(params))
    this.queue = result.catch(() => {})
    return result
  }

  async refreshBatch({ urls, workId }) {
    const items = urls
      ? []
      : workId
        ? [this.workItems.getItem(workId).item]
        : this.workItems
            .getSnapshot()
            .items.filter((item) => !['done', 'canceled'].includes(item.status))
    const targets = new Set(
      (urls ?? items.flatMap((item) => item.deliverySummary?.prUrls ?? [])).flatMap((raw) => {
        const parsed = parseGitHubPrUrl(raw)
        return parsed ? [parsed.url] : []
      })
    )
    const cache = this.get()
    const discovered =
      this.discovery.store &&
      (await this.discovery.refresh(
        this.run,
        fields,
        cache,
        workId,
        this.workItems.getSnapshot().items
      ))
    const pending = targets.values()
    const fetchNext = async () => {
      for (const url of pending) {
        const lastAttemptedAt = new Date().toISOString()
        try {
          const { stdout } = await this.run('gh', ['pr', 'view', url, '--json', fields], {
            timeout: 12000,
            maxBuffer: 4 * 1024 * 1024
          })
          cache[url] = {
            ...normalizeWorkPrStatus(JSON.parse(stdout), new Date().toISOString()),
            lastAttemptedAt
          }
        } catch (cause) {
          const message = cause.timedOut ? 'GitHub PR 查询超时。' : cause.message
          const error = /gh auth login|not logged in|authentication required|HTTP 401/i.test(
            message
          )
            ? 'GitHub CLI 尚未登录。请运行 gh auth login 后刷新。'
            : message
          cache[url] = {
            ...(cache[url] ?? {
              url,
              state: 'OPEN',
              ciState: 'none',
              failedChecks: [],
              reviewState: 'pending',
              commentCount: 0,
              needsAttention: false
            }),
            lastAttemptedAt,
            lastError: error,
            error
          }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(2, targets.size) }, fetchNext))
    if (targets.size || discovered) {
      writeAtomically(this.filename, `${JSON.stringify(cache)}\n`, 0o600)
    }
    return cache
  }
}
