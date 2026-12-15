import { ArrowLeft, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  clearBrowserSessionReturnOrigin,
  returnToBrowserSource,
  useBrowserSessionReturnOrigin
} from '@/lib/browser/navigation/browser-session-return-origin'

export function BrowserSessionReturnBanner({
  worktreeId,
  pageId
}: {
  worktreeId: string
  pageId: string
}) {
  const t = useTranslate()
  const origin = useBrowserSessionReturnOrigin(worktreeId, pageId)
  if (!origin) {
    return null
  }
  return (
    <div className="flex items-center gap-2 border-b border-border/60 bg-background py-1 pl-3 pr-2 text-xs text-muted-foreground">
      <span className="min-w-0 truncate">
        {t('browser.sessionReturn.from', 'Opened from “{{source}}”', {
          source: origin.sourceLabel
        })}
      </span>
      <Button
        size="xs"
        variant="outline"
        className="shrink-0"
        onClick={() => returnToBrowserSource(origin)}
      >
        <ArrowLeft aria-hidden />
        {t('browser.sessionReturn.back', 'Return to previous session')}
      </Button>
      <Button
        size="icon-xs"
        variant="muted-field-icon"
        className="ml-auto shrink-0"
        onClick={() => clearBrowserSessionReturnOrigin(origin)}
        aria-label={t('auto.components.browser.pane.BrowserPane.2fdca7df09', 'Dismiss')}
      >
        <X className="size-3.5" />
      </Button>
    </div>
  )
}
