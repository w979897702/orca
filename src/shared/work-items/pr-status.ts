import {
  classifyPRCheckRollupResult,
  summarizePRCheckRollup
} from '../source-control/checks/pr-check-status'

export type WorkPrStatus = {
  url: string
  title?: string
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  ciState: 'passing' | 'failing' | 'pending' | 'none'
  failedChecks: string[]
  reviewState: 'approved' | 'changes_requested' | 'commented' | 'pending'
  commentCount: number
  mergeable?: string
  needsAttention: boolean
  fetchedAt?: string
  lastAttemptedAt?: string
  lastError?: string
  error?: string
}
export type WorkPrStatuses = Record<string, WorkPrStatus>

export function parseGitHubPrUrl(raw: string) {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.origin !== 'https://github.com' || url.username || url.password) {
    return null
  }
  const match = /^\/([\w-]+)\/([\w.-]+)\/pull\/([1-9]\d*)\/?$/.exec(url.pathname)
  if (!match || !Number.isSafeInteger(Number(match[3]))) {
    return null
  }
  const [, owner, repo, id] = match
  return {
    owner,
    repo,
    number: Number(id),
    url: `https://github.com/${owner.toLowerCase()}/${repo.toLowerCase()}/pull/${id}`
  }
}

export function workPrUrls(item: {
  deliverySummary?: { prUrls?: string[] } | null
  prDiscovery?: { urls: string[] }
}) {
  return [...new Set([...(item.deliverySummary?.prUrls ?? []), ...(item.prDiscovery?.urls ?? [])])]
}

export function workPrStatus(raw: string, statuses: WorkPrStatuses) {
  const pr = parseGitHubPrUrl(raw)
  return pr ? statuses[pr.url] : undefined
}

type GhReview = { state: string; author?: { login: string } | null }
type GhPr = {
  url: string
  title?: string
  state: WorkPrStatus['state']
  mergeable?: string
  reviewDecision?: string | null
  statusCheckRollup?: unknown[] | null
  comments?: unknown[] | null
  reviews?: GhReview[] | null
}

function reviewState(
  decision: GhPr['reviewDecision'],
  reviews: GhReview[]
): WorkPrStatus['reviewState'] {
  if (decision === 'CHANGES_REQUESTED') {
    return 'changes_requested'
  }
  if (decision === 'APPROVED') {
    return 'approved'
  }
  const latest = new Map<string | number, string>()
  for (const [index, review] of reviews.entries()) {
    if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) {
      latest.set(review.author?.login ?? index, review.state)
    }
  }
  const states = [...latest.values()]
  if (states.includes('CHANGES_REQUESTED')) {
    return 'changes_requested'
  }
  if (decision !== 'REVIEW_REQUIRED' && states.includes('APPROVED')) {
    return 'approved'
  }
  return reviews.some((r) => r.state === 'COMMENTED') ? 'commented' : 'pending'
}

export function normalizeWorkPrStatus(pr: GhPr, fetchedAt: string): WorkPrStatus {
  const parsed = parseGitHubPrUrl(pr.url)
  if (!parsed || !['OPEN', 'MERGED', 'CLOSED'].includes(pr.state)) {
    throw new Error('GitHub 返回的 PR 地址或状态无效。')
  }
  const rollup = pr.statusCheckRollup ?? []
  const { state } = summarizePRCheckRollup(rollup)
  const ciState = {
    success: 'passing',
    failure: 'failing',
    pending: 'pending',
    neutral: 'none',
    none: 'none'
  } as const
  const review = reviewState(pr.reviewDecision, pr.reviews ?? [])
  return {
    url: parsed.url,
    title: pr.title,
    state: pr.state,
    mergeable: pr.mergeable,
    ciState: ciState[state],
    failedChecks: classifyPRCheckRollupResult(rollup, true).failingCheckNames,
    reviewState: review,
    commentCount: pr.comments?.length ?? 0,
    fetchedAt,
    needsAttention: pr.state === 'OPEN' && (state === 'failure' || review === 'changes_requested')
  }
}

export function buildPrActionInstruction(
  item: { identifier: string },
  pr: WorkPrStatus,
  action: 'fix_ci' | 'address_review'
) {
  return [
    `${item.identifier} · ${action === 'fix_ci' ? '修复 CI' : '处理 Review'}`,
    `PR：${pr.url}`,
    action === 'fix_ci'
      ? `失败的 CI 检查：${JSON.stringify(pr.failedChecks)}`
      : `Review 状态：${pr.reviewState}`,
    `请用 gh pr view ${pr.url} --comments 和 gh pr checks ${pr.url} 核实最新反馈。`,
    '将仍需修复的问题派给 Codex，复核改动并回报验证结果。'
  ].join('\n')
}
