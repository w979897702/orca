import { openExternalLink } from '../../platform/external-links/external-link'
import type { MobileLinkOpenMode } from '../../storage/preferences'
import { isLoopbackHttpUrl } from '../../../../src/shared/workspace/ports/localhost-worktree-labels'

/** 聊天与终端共用。断连时本地链接只显示等待提示，主机恢复后可在原菜单打开。 */
export function openMobileWebLink(
  url: string,
  mode: MobileLinkOpenMode,
  openInOrca: ((url: string) => void) | undefined,
  ask: (url: string) => void
): void {
  if (isLoopbackHttpUrl(url)) {
    const openLocal = openInOrca ?? ask
    openLocal(url)
  } else if (mode === 'ask') {
    ask(url)
  } else if (mode === 'orca-browser' && openInOrca) {
    openInOrca(url)
  } else {
    openExternalLink(url)
  }
}
