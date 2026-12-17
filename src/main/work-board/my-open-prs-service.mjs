import path from 'node:path'
import { myOpenPrsSnapshot } from '../../shared/work-items/my-open-prs.ts'
import { parseGitHubPrUrl, workPrUrls } from '../../shared/work-items/pr-status.ts'
import { normalizeGitRemoteUrl } from '../../shared/git/remotes/git-remote-identity.ts'
import { cachedJson } from './board-file-cache.mjs'
import { writeAtomically } from './atomic-text-file.mjs'
import { runWorkBoardCommand } from './work-board-command.mjs'

const query = `query {
  search(query: "is:pr is:open author:@me sort:updated-desc", type: ISSUE, first: 100) {
    issueCount
    nodes {
      ... on PullRequest {
        url number title isDraft createdAt updatedAt headRefName baseRefName reviewDecision
        repository { nameWithOwner }
        comments { totalCount }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
  }
}`

function parseResponse(stdout) {
  const { data, errors } = JSON.parse(stdout)
  if (errors?.length) {
    throw new Error(errors.map((e) => e.message).join(' '))
  }
  const { issueCount, nodes } = data.search
  const items = nodes
    .filter((node) => node?.url && node?.repository?.nameWithOwner)
    .map(({ repository, comments, commits, ...pr }) => {
      const state = commits?.nodes?.[0]?.commit?.statusCheckRollup?.state
      const ciState = !state
        ? 'none'
        : state === 'SUCCESS'
          ? 'passing'
          : ['FAILURE', 'ERROR'].includes(state)
            ? 'failing'
            : 'pending'
      return {
        ...pr,
        repository: repository.nameWithOwner,
        headRefName: pr.headRefName ?? '',
        baseRefName: pr.baseRefName ?? '',
        commentCount: comments?.totalCount ?? 0,
        ciState
      }
    })
  return myOpenPrsSnapshot.parse({ items, issueCount, fetchedAt: new Date().toISOString() })
}

function classify(cause) {
  if (cause.timedOut) {
    return 'timeout'
  }
  const message = String(cause.message)
  if (/rate.?limit|429|abuse detection/i.test(message)) {
    return 'limit'
  }
  if (/gh auth login|not logged in|authentication|401|403|credentials|GH_TOKEN/i.test(message)) {
    return 'auth'
  }
  return 'unavailable'
}

export class MyOpenPrsService {
  constructor(directory, run = runWorkBoardCommand) {
    this.filename = path.join(directory, 'my-open-prs.json')
    this.file = cachedJson(this.filename, () => ({ items: [], issueCount: 0 }))
    this.run = run
  }
  get() {
    const snapshot = myOpenPrsSnapshot.parse(this.file.read())
    if (snapshot.retryAt <= Date.now()) {
      delete snapshot.retryAt
    }
    return snapshot
  }
  refresh({ force = false } = {}) {
    this.pending ??= this.fetch(force).finally(() => {
      this.pending = undefined
    })
    return this.pending
  }
  async fetch(force) {
    let previous
    try {
      previous = this.get()
    } catch (error) {
      console.warn('未合并 PR 缓存读取失败，重新获取', error)
    }
    if (
      (Date.now() < previous?.retryAt && !(force && previous.error === 'auth')) ||
      (!force && Date.now() - Date.parse(previous?.lastAttemptedAt) < 120000)
    ) {
      return previous
    }
    const lastAttemptedAt = new Date().toISOString()
    let next
    try {
      const { stdout } = await this.run('gh', ['api', 'graphql', '-f', `query=${query}`], {
        timeout: 12000,
        maxBuffer: 4 * 1024 * 1024
      })
      next = { ...parseResponse(stdout), lastAttemptedAt }
    } catch (cause) {
      const error = classify(cause)
      next = {
        ...(previous ?? { items: [], issueCount: 0 }),
        lastAttemptedAt,
        error,
        retryAt: error === 'auth' || error === 'limit' ? Date.now() + 20 * 60_000 : undefined
      }
    }
    writeAtomically(this.filename, `${JSON.stringify(next)}\n`, 0o600)
    this.file.invalidate()
    return next
  }
}

export function associatePrs(snapshot, items, branches, spaces) {
  if (!snapshot.items.length) {
    return snapshot
  }
  const urls = new Map()
  const heads = new Map()
  for (const item of items) {
    const archived =
      ['done', 'canceled'].includes(item.status) || !!spaces.get(item.workspaceId)?.archivedAt
    const work = {
      workId: item.id,
      identifier: item.identifier,
      title: item.title,
      groupName: item.groupName,
      archived,
      worktreeId: archived ? null : (item.orcaWorktreeIds?.[0] ?? null)
    }
    for (const raw of workPrUrls(item)) {
      const url = parseGitHubPrUrl(raw)?.url
      if (url && !urls.has(url)) {
        urls.set(url, work)
      }
    }
    for (const [remote, branch] of branches.get(item.id) ?? []) {
      const slug = normalizeGitRemoteUrl(remote ?? '')
        ?.toLowerCase()
        .match(/^(?:ssh\.)?github\.com\/(.+)$/)?.[1]
      if (slug && branch) {
        const key = JSON.stringify([slug, branch])
        if (!heads.has(key)) {
          heads.set(key, work)
        }
      }
    }
  }
  return {
    ...snapshot,
    items: snapshot.items.map((pr) => ({
      ...pr,
      work:
        urls.get(parseGitHubPrUrl(pr.url).url) ??
        heads.get(JSON.stringify([pr.repository.toLowerCase(), pr.headRefName]))
    }))
  }
}
