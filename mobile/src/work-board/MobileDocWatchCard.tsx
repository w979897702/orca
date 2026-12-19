import { ListGroup, ListRow } from '../components/list/ListGroup'
import { canActOnDocs, useDocAction } from './doc-watch-actions'
import { Text, View } from 'react-native'
import { Button } from '../ui/components/Button'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiStyles, useUiColors } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import { docWatchControls, workDocUpdates } from '../../../src/shared/work-items/doc-watch'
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
  const { control, error } = useDocAction(item.id, canActOnDocs(item) ? action : undefined)
  const updates = workDocUpdates(item, watch)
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
  const total = updates.length
  entries.sort((a, b) => Number(changed(b)) - Number(changed(a)))
  return (
    <View style={s.deliverySurface}>
      <View style={s.cardTop}>
        <Text style={s.rowTitle}>
          {total
            ? t('workBoard.docWatch.summary', 'Updated documents: {{total}}', { total })
            : t('workBoard.sentinel.watch', 'Document watch')}
        </Text>
        <Button
          variant="secondary"
          size="sm"
          label={t('workBoard.docWatch.check', 'Check for updates')}
          {...control({ type: 'refresh' })}
        />
      </View>
      {total > 0 && (
        <View style={s.formChips}>
          <Button
            variant="secondary"
            size="sm"
            label={t('workBoard.docWatch.review', 'Ask coordinator to assess impact')}
            {...control({ type: 'review' })}
          />
          {total > 1 && (
            <Button
              variant="secondary"
              size="sm"
              label={t('workFirst.allSynced', 'All synced')}
              {...control({ type: 'ackAll', entries: updates })}
            />
          )}
        </View>
      )}
      {!!error && <Text style={s.formError}>{error}</Text>}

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
            {e.hasUpdate && (
              <Button
                variant="secondary"
                size="sm"
                label={t('workBoard.docWatch.ack', 'Mark as synced')}
                {...control({ type: 'ack', entry: e })}
              />
            )}
            <Button
              variant="secondary"
              size="sm"
              label={
                e.muted
                  ? t('workBoard.docWatch.unmute', 'Resume watching')
                  : t('workBoard.docWatch.mute', 'Mute link')
              }
              {...control({ type: e.muted ? 'unmute' : 'mute', url: e.url })}
            />
          </View>
        </View>
      ))}
    </View>
  )
}

export function AgendaDocuments({
  items,
  docItems,
  docWatch,
  onDocAction,
  close,
  open
}: Pick<MobileWorkBoardProps, 'items' | 'docWatch' | 'onDocAction'> & {
  docItems: { id: string }[]
  close: () => void
  open: (id: string, target: 'details') => void
}) {
  const byId = new Map(items.map((item) => [item.id, item]))
  return docItems.map(({ id }) => {
    const item = byId.get(id)
    return (
      item && (
        <AgendaDocumentCard
          key={id}
          {...{ item, close }}
          watch={docWatch}
          action={onDocAction}
          open={() => open(id, 'details')}
        />
      )
    )
  })
}

function AgendaDocumentCard({
  item,
  watch,
  action,
  open,
  close
}: {
  item: MobileWorkBoardItem
  watch: MobileWorkBoardProps['docWatch']
  action: MobileWorkBoardProps['onDocAction']
  open: () => void
  close: () => void
}) {
  const t = useMobileTranslation()
  const c = useUiColors()
  const s = useUiStyles(workBoardStylesSheet)
  const updates = workDocUpdates(item, watch)
  const { control, error } = useDocAction(item.id, canActOnDocs(item) ? action : undefined)
  return (
    <ListGroup style={{ backgroundColor: c.card }}>
      <ListRow
        title={item.title}
        wrapTitle
        titlePrefix={item.identifier}
        subtitle={docReasons(updates, t).join(' · ')}
        subtitleLines={0}
        navigates
        onPress={open}
      />
      <View style={s.actionInsets}>
        <Button
          variant="primary"
          size="sm"
          label={t('workBoard.docWatch.review', 'Ask coordinator to assess impact')}
          {...control({ type: 'review' }, close)}
        />
        <Button
          variant="secondary"
          size="sm"
          label={t('workFirst.allSynced', 'All synced')}
          {...control({ type: 'ackAll', entries: updates })}
        />
        {!!error && <Text style={s.formError}>{error}</Text>}
      </View>
    </ListGroup>
  )
}
