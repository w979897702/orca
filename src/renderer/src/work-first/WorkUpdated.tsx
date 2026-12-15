import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { Item } from '@/components/work-board/work-board-rpc'
export function WorkUpdated({ item }: { item: Item }) {
  const t = useTranslate()
  const locale = useIntlLocale()
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="font-mono">{item.identifier}</span>
      {item.updatedAt && (
        <span>
          ·{' '}
          {t('workBoard.native.updated', 'Updated {{date}}', {
            date: new Date(item.updatedAt).toLocaleString(locale, {
              dateStyle: 'short',
              timeStyle: 'short'
            })
          })}
        </span>
      )}
    </div>
  )
}
