import { createRequire } from 'node:module'
import { isMachO } from '../../orcad-distribution/template/packaged-orcad-template.cjs'

// serve-sim launches these with `simctl spawn`, whose DYLD_ROOT_PATH the hardened runtime drops (#40509).
const IOS_SIMULATOR_HELPER_PATHS = [
  '/node_modules/serve-sim/dist/simduo/serve-sim-duo-hid',
  '/node_modules/serve-sim/dist/simax/serve-sim-ax-settings'
]
const IOS_SIMULATOR_HELPER_ENTITLEMENTS = ['com.apple.security.cs.allow-dyld-environment-variables']
const OTHER_FAT_MAGICS = new Set(['bebafeca', 'cafebabf', 'bfbafeca'])

export function signMacApp(options, { sign, retry }) {
  const optionsForFile = (filePath, context) => {
    const fileOptions = options.optionsForFile?.(filePath, context)
    return IOS_SIMULATOR_HELPER_PATHS.some((helperPath) => filePath.endsWith(helperPath))
      ? { ...fileOptions, entitlements: IOS_SIMULATOR_HELPER_ENTITLEMENTS }
      : fileOptions
  }
  // A custom signer bypasses electron-builder's retry wrapper.
  return retry(() => sign({ ...options, optionsForFile, batchCodesignCalls: true }), {
    retries: 3,
    interval: 5000,
    backoff: 5000
  })
}

export function signLocal(options) {
  return sign({
    ...options,
    // osx-sign 也会发现字体、图片等二进制资源。这些文件由外层 CodeResources 密封。
    ignore: (file) =>
      options.ignore(file) ||
      (!file.endsWith('.app') && !file.endsWith('.framework') && !isMachO(file, OTHER_FAT_MAGICS)),
    optionsForFile: (file, context) => ({
      ...options.optionsForFile(file, context),
      timestamp: 'none'
    })
  })
}

export default async function sign(options) {
  const { sign: signApplication } = await import('@electron/osx-sign')
  const builderRequire = createRequire(createRequire(import.meta.url).resolve('electron-builder'))
  const require = createRequire(builderRequire.resolve('app-builder-lib'))
  const { retry } = require('builder-util')
  const started = performance.now()
  await signMacApp(options, { sign: signApplication, retry })
  console.log(
    `[mac-sign] batched signing completed in ${Math.round(performance.now() - started)}ms`
  )
}
