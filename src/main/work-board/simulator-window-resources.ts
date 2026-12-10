import path from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
export function simulatorClipboardApk() {
  const environment = getAppEnvironment()
  const root = environment.getAppPath()
  const resources = environment.isPackaged()
    ? (process.resourcesPath ?? path.dirname(root))
    : path.join(
        path.basename(root) === 'main' && path.basename(path.dirname(root)) === 'out'
          ? path.resolve(root, '../..')
          : root,
        'resources'
      )
  return path.join(resources, 'work-board/clipboard.apk')
}
