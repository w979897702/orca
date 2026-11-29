import type { WebContents } from 'electron'
import type { ExpectedPointerGeometry } from '../../../../shared/rpc-contract/browser/browser-params'
import { withTimeout } from '../../../../shared/concurrency/promise-timeout-fallback'
import { BrowserError } from '../../browser-error'
import { readRemoteCliAdmittedPage } from '../../routing/input-ownership/remote-cli-page-admission'

const GEOMETRY_WORLD_ID = 1_209

export async function assertPointerGeometry(
  guest: WebContents,
  pointer: { x: number; y: number },
  expected: ExpectedPointerGeometry
): Promise<void> {
  const code = `(() => {
    const expected = ${JSON.stringify(expected)}
    if (innerWidth !== expected.width || innerHeight !== expected.height) return 'viewport'
    if (scrollX !== expected.scrollX || scrollY !== expected.scrollY) return 'scroll'
    if (expected.element) {
      const rect = document.querySelector(expected.element.selector)?.getBoundingClientRect()
      if (!rect) return 'element'
      if (['x','y','width','height'].some(key => rect[key] !== expected.element.rect[key])) return 'rect'
    }
    return 'match'
  })()`
  const result: unknown = await readRemoteCliAdmittedPage(guest.id, () =>
    withTimeout(
      guest.executeJavaScriptInIsolatedWorld(GEOMETRY_WORLD_ID, [{ code }]),
      1000,
      'unreadable'
    )
  )
  const mismatch =
    pointer.x !== expected.point.x || pointer.y !== expected.point.y ? 'point' : result
  if (mismatch !== 'match') {
    const reason = typeof mismatch === 'string' ? mismatch : 'unreadable'
    throw new BrowserError(
      'browser_geometry_mismatch',
      `鼠标按下前几何校验失败（${reason}），请重新截图定位。`,
      { reason }
    )
  }
}
