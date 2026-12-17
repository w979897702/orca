import { useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { Button } from '../ui/components/Button'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import { docWatchControls } from '../../../src/shared/work-items/doc-watch'
import { docWatchStatus, docReasons } from '../../../src/shared/work-items/doc-watch-labels'
import type { MobileWorkBoardItem, MobileWorkBoardProps } from './work-board-model'

export function MobileDocWatchCard({
  item,
  watch,
  action
}: {
  item: MobileWorkBoardItem
  watch: MobileWorkBoardProps['docWatch']
  action: MobileWorkBoardProps['onDocAction']
}) {
  const t = useMobileTranslation(),
    s = useUiStyles(workBoardStylesSheet)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const entries = docWatchControls(
    item.id,
    watch,
    item.stageContext?.description ?? '',
    item.stageContext?.resources
  )
  if (['done', 'canceled'].includes(item.status) || !entries.length) {
    return null
  }
  const changed = (e: (typeof entries)[number]) => e.hasUpdate && !e.muted && !e.unsupported
  const total = entries.filter(changed).length
  entries.sort((a, b) => Number(changed(b)) - Number(changed(a)))
  function button(label: string, op: Parameters<NonNullable<typeof action>>[1], url?: string) {
    return (
      <Button
        label={label}
        size="sm"
        variant="secondary"
        disabled={!action || busy}
        onPress={async () => {
          if (!action || busy) {
            return
          }
          setBusy(true)
          setError('')
          try {
            await action(
              item.id,
              op,
              url,
              () => live.current,
              entries.find((e) => e.url === url)?.latest
            )
          } catch (cause) {
            if (live.current) {
              setError(String(cause))
            }
          } finally {
            if (live.current) {
              setBusy(false)
            }
          }
        }}
      />
    )
  }
  return (
    <View style={s.deliverySurface}>
      <View style={s.cardTop}>
        <Text style={s.rowTitle}>
          {total
            ? t('workBoard.docWatch.summary', 'Updated documents: {{total}}', { total })
            : t('workBoard.sentinel.watch', 'Document watch')}
        </Text>
        {button(t('workBoard.docWatch.check', 'Check for updates'), 'refresh')}
      </View>
      {total > 0 &&
        button(t('workBoard.docWatch.review', 'Ask coordinator to assess impact'), 'review')}

      {entries.map((e) => (
        <View key={e.url} style={s.deliveryRow}>
          <View style={s.deliveryRow}>
            {changed(e) && (
              <Text selectable style={s.documentReason}>
                {docReasons([e], t).join(' · ')}
              </Text>
            )}
            <Text selectable style={s.summaryLine}>
              {e.name} · {docWatchStatus(e, t)}
            </Text>
            {entries.some((other) => other.name === e.name && other.url !== e.url) && (
              <Text selectable numberOfLines={1} style={s.summaryLine}>
                {e.url}
              </Text>
            )}
            {!!e.error && <Text style={s.summaryLine}>{e.error}</Text>}
          </View>
          <View style={s.formChips}>
            {e.hasUpdate && button(t('workBoard.docWatch.ack', 'Mark as synced'), 'ack', e.url)}
            {e.muted
              ? button(t('workBoard.docWatch.unmute', 'Resume watching'), 'unmute', e.url)
              : button(t('workBoard.docWatch.mute', 'Mute link'), 'mute', e.url)}
          </View>
        </View>
      ))}
      {!!error && <Text style={s.summaryLine}>{error}</Text>}
    </View>
  )
}
