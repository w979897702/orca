// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { NativeVerbError } from '../../mobile-web-shell/bridge/native-capabilities/use-native-verbs'
import { MobileFileTooLargeError, type PickedMobileMedia } from './media-picker-contract'
import { browserMediaPicker } from './browser-media-picker'
import { pickBridgeLibraryMedia } from './media-picker.web'

vi.mock('../../transport/connection/client-context.web', () => ({
  usePageBridgeClientIfPresent: () => null
}))

type MediaVerbs = Parameters<typeof pickBridgeLibraryMedia>[0]

function verbsFor(pickMedia: MediaVerbs['pickMedia']): MediaVerbs {
  return {
    pickMedia,
    canNameMedia: false,
    nameMedia: async () => null,
    canReadMediaSkipped: false,
    readMediaSkipped: async () => ({ count: 0, reason: null }),
    readMedia: async () => ({ base64: 'AQ==', eof: true }),
    releaseMedia: async () => true
  }
}

it('浏览器相册允许照片和视频多选，纯图片入口维持图片过滤', async () => {
  const selections: Array<[string, boolean]> = []
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
    this: HTMLInputElement
  ) {
    selections.push([this.accept, this.multiple])
    this.dispatchEvent(new Event('cancel'))
  })
  try {
    await browserMediaPicker.pickLibraryMedia()[Symbol.asyncIterator]().next()
    await browserMediaPicker.pickImage('library')
    expect(selections).toEqual([
      ['image/*,video/*', true],
      ['image/*', false]
    ])
  } finally {
    click.mockRestore()
  }
})

describe('WebView 相册', () => {
  it('旧壳拒绝新参数时只打开一次纯图片相册', async () => {
    const sources: string[] = []
    const verbs = verbsFor(async (source) => {
      sources.push(source)
      if (source === 'libraryMedia') {
        throw new NativeVerbError('native_verb_params', '旧壳不识别该来源')
      }
      return [{ handle: 'photo', mime: 'image/jpeg', byteLength: 1 }]
    })
    const items: PickedMobileMedia[] = []
    for await (const item of pickBridgeLibraryMedia(verbs)) {
      items.push(item)
    }
    expect(sources).toEqual(['libraryMedia', 'library'])
    expect(items).toEqual([{ base64: 'AQ==', mime: 'image/jpeg' }])
  })

  it('视频超限时保留大小错误，不重新打开相册', async () => {
    const pick = vi.fn<MediaVerbs['pickMedia']>(async () => {
      throw new NativeVerbError('native_media_too_large', '超出暂存上限')
    })
    await expect(pickBridgeLibraryMedia(verbsFor(pick)).next()).rejects.toBeInstanceOf(
      MobileFileTooLargeError
    )
    expect(pick.mock.calls).toEqual([['libraryMedia', true]])
  })

  it('读取混选内容，缺少文件名时依据 MIME 补全 MOV 扩展名，并释放两项暂存', async () => {
    const verbs = verbsFor(async () => [
      { handle: 'p', mime: 'image/png', byteLength: 1 },
      { handle: 'v', mime: 'video/quicktime', byteLength: 1 }
    ])
    const released: string[] = []
    verbs.releaseMedia = async (handle) => {
      released.push(handle)
      return true
    }
    const items: PickedMobileMedia[] = []
    for await (const item of pickBridgeLibraryMedia(verbs)) {
      items.push(item)
    }
    expect(items).toEqual([
      { base64: 'AQ==', mime: 'image/png' },
      { base64: 'AQ==', name: 'attachment-2.mov', mime: 'video/quicktime', byteLength: 1 }
    ])
    expect(released).toEqual(['p', 'v'])
  })
})
