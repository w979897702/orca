import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import {
  matchesPrFilter,
  type MyOpenPrs,
  type PrFilter
} from '../../../src/shared/work-items/my-open-prs'
import { prFilters, prLabels, prErrorLabel } from '../../../src/shared/work-items/my-open-pr-labels'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import { Button } from '../ui/components/Button'
import { SegmentedControl } from '../ui/components/SegmentedControl'
import { Refresh01Icon } from '../ui/icons/icon-set'
import { useUiStyles } from '../ui/theme/ui-theme'
import { openWorkBoardLink } from './open-work-board-link'
import { workBoardStylesSheet } from './work-board-styles'

export function MobileMyOpenPrs({
  snapshot,
  refresh,
  open
}: {
  snapshot?: MyOpenPrs
  refresh?: () => Promise<void>
  open: (id: string) => void
}) {
  const t = useMobileTranslation()
  const locale = useMobileUiLocale()
  const s = useUiStyles(workBoardStylesSheet)
  const [filter, setFilter] = useState<PrFilter>('all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const rows = snapshot?.items.filter((pr) => matchesPrFilter(pr, filter)) ?? []
  const message = error || prErrorLabel(snapshot?.error, t)
  async function reload() {
    if (!refresh || busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      await refresh()
    } catch (cause) {
      setError(String(cause))
    }
    setBusy(false)
  }
  return (
    <>
      <View style={s.cardTop}>
        <Text style={[s.summaryLine, s.flex]}>
          {snapshot?.fetchedAt &&
            t('workBoard.myPrs.updated', 'Updated {{time}}', {
              time: new Date(snapshot.fetchedAt).toLocaleString(locale, {
                dateStyle: 'short',
                timeStyle: 'short'
              })
            })}
        </Text>
        <Button
          size="sm"
          variant="tertiary"
          label={t('common.refresh', 'Refresh')}
          icon={Refresh01Icon}
          loading={busy}
          disabled={!refresh || busy || (snapshot?.error === 'limit' && !!snapshot.retryAt)}
          onPress={() => void reload()}
        />
      </View>
      <SegmentedControl segments={prFilters(t)} selected={filter} onSelect={setFilter} />
      {!!message && <Text style={s.formError}>{message}</Text>}
      {snapshot && snapshot.issueCount > snapshot.items.length && (
        <Text style={s.summaryLine}>
          {t('workBoard.myPrs.truncated', 'Showing the 100 most recently updated PRs.')}
        </Text>
      )}
      {!rows.length &&
        snapshot?.fetchedAt &&
        (snapshot.items.length ? (
          <>
            <Text style={s.summaryLine}>{t('workBoard.myPrs.noMatches', 'No matching PRs')}</Text>
            <Button
              variant="secondary"
              label={t('workBoard.myPrs.reset', 'Reset filters')}
              onPress={() => setFilter('all')}
            />
          </>
        ) : (
          <Text style={s.summaryLine}>{t('workBoard.myPrs.empty', 'No open PRs')}</Text>
        ))}
      {rows.map((pr) => {
        const work = pr.work
        return (
          <View key={pr.url} style={s.deliverySurface}>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`${pr.repository} #${pr.number} · ${pr.title}`}
              style={({ pressed }) => [s.prTarget, pressed && s.rowPressed]}
              onPress={() => void openWorkBoardLink(pr.url, t, setError)}
            />
            <View pointerEvents="box-none" style={s.cardTop}>
              <Text pointerEvents="none" numberOfLines={1} style={[s.eyebrow, s.flex]}>
                {pr.repository} #{pr.number}
              </Text>
              {work && (
                <Button
                  size="sm"
                  variant="tertiary"
                  label={`${work.identifier} ›`}
                  onPress={() => open(work.workId)}
                />
              )}
            </View>
            <View pointerEvents="none" style={s.filterTouch}>
              <Text style={s.cardTitle}>{pr.title}</Text>
              <Text style={s.summaryLine} numberOfLines={1}>
                {pr.headRefName} · {new Date(pr.updatedAt).toLocaleDateString(locale)}
              </Text>
            </View>
            <View pointerEvents="none" style={s.formChips}>
              {prLabels(pr, t).map(({ variant, label }) => (
                <Text
                  key={label}
                  style={[
                    s.summaryLine,
                    variant === 'urgent' && s.dangerTag,
                    variant === 'warning' && s.warningTag,
                    variant === 'success' && s.finishReady
                  ]}
                >
                  {label}
                </Text>
              ))}
            </View>
          </View>
        )
      })}
    </>
  )
}
