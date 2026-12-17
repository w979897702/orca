import type { Translate } from '../i18n/mobile-i18n'
import { openExternalLink } from '../platform/external-links/external-link'

export async function openWorkBoardLink(
  url: string,
  t: Translate,
  onError: (message: string) => void
) {
  if (!(await openExternalLink(url))) {
    onError(t('bots.link.openFailed', 'Couldn’t open this link'))
  }
}
