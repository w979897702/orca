import { proposedUrls, finishDelivery } from '@/work-first/delivery-target'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { Action, FieldSelect } from './work-board-actions'
import { boardRpc, type Item } from './work-board-rpc'
import {
  parseUiEvidenceLine,
  isUiEvidencePath,
  maxUiEvidenceImages,
  type WorkDeliverySummary,
  type DeliveryReviewStatus
} from '../../../../shared/work-items/workflow-delivery'

const summaryFields = ['prUrls', 'reviewSummary', 'uiSummary', 'trackingSummary', 'risks'] as const

export function deliveryLabels(t: Translate) {
  return {
    prUrls: t('workBoard.delivery.pr', 'Pull requests'),
    reviewSummary: t('workBoard.delivery.review', 'Cross-review'),
    uiSummary: t('workBoard.stages.uiAcceptance', 'UI acceptance'),
    trackingSummary: t('workBoard.stages.trackingVerify', 'Tracking verification'),
    risks: t('workBoard.delivery.risks', 'Risks')
  }
}

export function reviewStatuses(t: Translate) {
  return {
    pending: t('workBoard.delivery.pending', 'Pending review'),
    passed: t('workBoard.delivery.passed', 'Passed'),
    changes_requested: t('workBoard.delivery.changes', 'Changes requested'),
    skipped: t('workBoard.stages.skipped', 'Skipped')
  } satisfies Record<DeliveryReviewStatus, string>
}

export function DeliveryEditor({
  item,
  close,
  refresh
}: {
  item: Item
  close: () => void
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  const [initial] = useState(() => {
    const d = item.deliverySummary
    return {
      prUrls: d?.prUrls?.join('\n') ?? '',
      reviewStatus: d?.reviewStatus ?? 'pending',
      reviewSummary: d?.reviewSummary ?? '',
      uiEvidence: (d?.uiEvidence ?? [])
        .map((image) => (image.caption ? `${image.path} | ${image.caption}` : image.path))
        .join('\n'),
      uiSummary: d?.uiSummary ?? '',
      trackingSummary: d?.trackingSummary ?? '',
      risks: d?.risks?.join('\n') ?? ''
    }
  })
  const [draft, setDraft] = useState(() => ({
    ...initial,
    prUrls: proposedUrls(item.id, initial.prUrls)
  }))
  const fields = deliveryLabels(t)
  const lines = (value: string) => [
    ...new Set(
      value
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    )
  ]
  const urlsValid = lines(draft.prUrls).every(
    (url) => /^https?:\/\//i.test(url) && URL.canParse(url)
  )
  const images = draft.uiEvidence
    .split('\n')
    .filter((line) => line.trim())
    .map(parseUiEvidenceLine)
  const imagesValid =
    images.length <= maxUiEvidenceImages && images.every((image) => isUiEvidencePath(image.path))
  async function save() {
    const patch: WorkDeliverySummary = Object.fromEntries(
      summaryFields
        .filter((key) => draft[key] !== initial[key])
        .map((key) => [key, key === 'prUrls' || key === 'risks' ? lines(draft[key]) : draft[key]])
    )
    if (draft.uiEvidence !== initial.uiEvidence) {
      patch.uiEvidence = images
    }
    if (draft.reviewStatus !== initial.reviewStatus || !item.deliverySummary?.reviewStatus) {
      patch.reviewStatus = draft.reviewStatus
    }
    if (Object.keys(patch).length) {
      await boardRpc('delivery.set', { id: item.id, ...patch })
    }
    finishDelivery(item.id)
    await refresh()
    close()
  }
  return (
    <div className="grid gap-2">
      <FieldSelect
        label={t('workBoard.delivery.verdict', 'Review status')}
        value={draft.reviewStatus}
        options={reviewStatuses(t)}
        change={(reviewStatus) => setDraft({ ...draft, reviewStatus })}
      />
      {summaryFields.map((key) => (
        <label key={key} className="grid gap-1 text-xs">
          {fields[key]}
          <Textarea
            className="min-h-12"
            rows={2}
            value={draft[key]}
            aria-invalid={key === 'prUrls' && !urlsValid}
            placeholder={
              key === 'prUrls' || key === 'risks'
                ? t('workBoard.delivery.onePerLine', 'One per line')
                : undefined
            }
            onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
          />
        </label>
      ))}
      <label className="grid gap-1 text-xs">
        {t('workBoard.evidence.title', 'UI evidence')}
        <Textarea
          rows={2}
          aria-label={t('workBoard.evidence.title', 'UI evidence')}
          value={draft.uiEvidence}
          aria-invalid={!imagesValid}
          placeholder={t(
            'workBoard.evidence.hint',
            'One absolute path per line, optionally followed by | caption (up to 12).'
          )}
          onChange={(event) => setDraft({ ...draft, uiEvidence: event.target.value })}
        />
      </label>
      {!imagesValid && (
        <p role="alert" className="text-xs text-destructive">
          {t(
            'workBoard.evidence.invalid',
            'Use up to 12 absolute local paths without parent directory segments.'
          )}
        </p>
      )}
      {!urlsValid && (
        <p role="alert" className="text-xs text-destructive">
          {t('workBoard.delivery.invalidUrl', 'Use an HTTP or HTTPS URL for each pull request.')}
        </p>
      )}
      <div className="flex justify-end gap-1">
        <Button size="xs" variant="ghost" onClick={close}>
          {t('workBoard.native.cancelDialog', 'Cancel')}
        </Button>
        <Action size="xs" variant="default" disabled={!urlsValid || !imagesValid} run={save}>
          {t('workBoard.native.save', 'Save')}
        </Action>
      </div>
    </div>
  )
}
