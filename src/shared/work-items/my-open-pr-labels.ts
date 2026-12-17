import type { MyOpenPr, MyOpenPrs, PrFilter } from './my-open-prs'

type Translate = (key: string, fallback: string, options?: Record<string, string>) => string

export function prFilters(t: Translate): { value: PrFilter; label: string }[] {
  return [
    { value: 'all', label: t('workBoard.myPrs.all', 'All') },
    { value: 'attention', label: t('workBoard.myPrs.attention', 'Needs action') },
    { value: 'ready', label: t('workBoard.myPrs.ready', 'Ready') },
    { value: 'draft', label: t('workBoard.myPrs.draft', 'Draft') }
  ]
}
export function prErrorLabel(error: MyOpenPrs['error'], t: Translate) {
  switch (error) {
    case 'auth':
      return t(
        'workBoard.myPrs.auth',
        'Run gh auth login on the host. GitHub access will retry in 20 minutes.'
      )
    case 'limit':
      return t('workBoard.myPrs.limit', 'GitHub rate limit reached. Retrying in 20 minutes.')
    case 'timeout':
      return t('workBoard.myPrs.timeout', 'GitHub timed out. Refresh to try again.')
    case 'unavailable':
      return t(
        'workBoard.myPrs.unavailable',
        'Could not load PRs. Check GitHub CLI and the network on the host.'
      )
    case undefined:
      return ''
  }
}

export function prLabels(pr: MyOpenPr, t: Translate) {
  const labels: { label: string; variant: 'urgent' | 'compactMuted' | 'success' | 'warning' }[] = []
  if (pr.isDraft) {
    labels.push({ label: t('workBoard.myPrs.draft', 'Draft'), variant: 'compactMuted' })
  }
  if (pr.ciState === 'passing') {
    labels.push({ label: t('workBoard.myPrs.passing', 'CI passed'), variant: 'success' })
  }
  if (pr.ciState === 'failing') {
    labels.push({ label: t('workBoard.myPrs.failing', 'CI failed'), variant: 'urgent' })
  }
  if (pr.ciState === 'pending') {
    labels.push({ label: t('workBoard.myPrs.pending', 'CI pending'), variant: 'compactMuted' })
  }
  if (pr.reviewDecision === 'CHANGES_REQUESTED') {
    labels.push({ label: t('workBoard.myPrs.changes', 'Changes requested'), variant: 'warning' })
  }
  if (pr.reviewDecision === 'APPROVED') {
    labels.push({ label: t('workBoard.myPrs.approved', 'Approved'), variant: 'success' })
  }
  if (pr.commentCount) {
    labels.push({
      label: t('workBoard.myPrs.comments', 'Comments: {{total}}', {
        total: String(pr.commentCount)
      }),
      variant: 'compactMuted'
    })
  }
  return labels
}
