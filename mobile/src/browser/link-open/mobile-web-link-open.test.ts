import { expect, it, vi } from 'vitest'
import { openExternalLink } from '../../platform/external-links/external-link'
import { readBridgeExternalLinkUrl } from '../../mobile-web-shell/bridge/protocol/bridge-caps'
import { openMobileWebLink } from './mobile-web-link-open'

vi.mock('../../platform/external-links/external-link', () => ({ openExternalLink: vi.fn() }))

it.each(['127.0.0.1', 'localhost', '[::1]'])(
  '所有打开偏好都在断连时提示并阻止 %s 交给手机',
  (hostname) => {
    const url = 'http://' + hostname + ':18765/report.html'
    const prompted: string[] = []
    const opened: string[] = []
    for (const mode of ['ask', 'phone-browser', 'orca-browser'] as const) {
      openMobileWebLink(url, mode, undefined, (link) => prompted.push(link))
      openMobileWebLink(
        url,
        mode,
        (link) => opened.push(link),
        (link) => prompted.push(link)
      )
    }
    expect(prompted).toEqual([url, url, url])
    expect(opened).toEqual([url, url, url])
    expect(openExternalLink).not.toHaveBeenCalled()
    expect(readBridgeExternalLinkUrl(url, 4096)).toBeNull()
  }
)
