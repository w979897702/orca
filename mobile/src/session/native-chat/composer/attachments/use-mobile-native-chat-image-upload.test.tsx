// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT } from '../../../../../../src/shared/agent-session/agent-session-attachments'
import { saveMobileClipboardImageAsTempFile } from '../../../../files/attachments/mobile-clipboard-image'
import type * as MobileAgentImageFit from '../../../../files/attachments/mobile-agent-image-fit'
import type { PickedMobileImage } from '../../../../platform/media-picking/media-picker-contract'
import type { RpcClient } from '../../../../transport/rpc/rpc-client-contract'
import {
  addMobileNativeChatDraftImages,
  closeMobileNativeChatEditInputs,
  mobileNativeChatDraftDestination,
  readMobileNativeChatDraftInputs
} from '../drafts/mobile-native-chat-draft-inputs'
import { useMobileNativeChatFileAttachments } from './use-mobile-native-chat-file-attachments'
import { uploadMobileAgentSessionAttachment } from '../../../../files/attachments/mobile-agent-session-attachment-upload'
import { useMobileNativeChatImageAttachments } from './use-mobile-native-chat-image-attachments'

// Two picks can overlap: a second attach() starts while the first picture is still uploading. These
// tests drive the hook's real attach() through the real uploader and hold saves open to pin the
// reservation invariants across overlapping picks, multi-photo picks, failures, and draft moves.

type Deferred = { promise: Promise<void>; resolve: () => void }
function deferred(): Deferred {
  let resolve = (): void => {}
  const promise = new Promise<void>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

const pickLibraryMedia = vi.hoisted(() => vi.fn())
vi.mock('../../../../files/attachments/mobile-agent-session-attachment-upload', () => ({
  uploadMobileAgentSessionAttachment: vi.fn()
}))
const pickImages = vi.hoisted(() => vi.fn())
const fitMobileAgentImagesMock = vi.hoisted(() =>
  vi.fn<(image: PickedMobileImage, maxImages?: number) => Promise<PickedMobileImage[]>>()
)
vi.mock('../../../../platform/media-picking/media-picker', () => ({
  useMediaPicker: () => ({ pickImages, pickLibraryMedia })
}))
vi.mock('../../../../platform/clipboard/clipboard', () => ({
  useClipboardReader: () => ({ readImages: async () => [] })
}))
vi.mock('../../../../i18n/mobile-i18n', () => ({
  translate: (_key: string, fallback: string) => fallback
}))
vi.mock('../../../../files/attachments/mobile-clipboard-image', () => ({
  saveMobileClipboardImageAsTempFile: vi.fn()
}))
vi.mock('../../../../files/attachments/mobile-agent-image-fit', async (importOriginal) => ({
  ...(await importOriginal<typeof MobileAgentImageFit>()),
  fitMobileAgentImages: fitMobileAgentImagesMock
}))

const save = vi.mocked(saveMobileClipboardImageAsTempFile)
// Only read as a truthy gate: the host save and fitting are stubbed.
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the hook never calls into client here
const client = {} as RpcClient
const picked: PickedMobileImage = { base64: 'QUJD', mime: 'image/png' }

let root: Root | undefined
let container: HTMLElement | undefined
let scopeSeq = 0

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  container?.remove()
  container = undefined
  pickImages.mockReset()
  pickLibraryMedia.mockReset()
  vi.mocked(uploadMobileAgentSessionAttachment).mockReset()
  fitMobileAgentImagesMock.mockReset()
  save.mockReset()
})

function fillDraft(scope: string, count: number): void {
  for (let index = 0; index < count; index += 1) {
    addMobileNativeChatDraftImages(mobileNativeChatDraftDestination(scope), [
      { path: `/tmp/chip-${scope}-${index}.png`, previewUri: 'data:image/png;base64,QUJD' }
    ])
  }
}

async function mountAttach(scopeOverride?: string) {
  const scope = scopeOverride ?? `upload-race-${++scopeSeq}`
  const toasts: string[] = []
  const send = vi.fn<Parameters<typeof useMobileNativeChatImageAttachments>[0]['baseSend']>(
    async () => 'accepted'
  )
  let current: ReturnType<typeof useMobileNativeChatImageAttachments> | undefined

  let files: ReturnType<typeof useMobileNativeChatFileAttachments>
  function Harness() {
    files = useMobileNativeChatFileAttachments({
      client,
      sessionId: 'session-1',
      scopeKey: scope,
      enabled: true,
      showToast: (message) => toasts.push(message)
    })
    current = useMobileNativeChatImageAttachments({
      client,
      activeHandleRef: { current: 'terminal-1' },
      getActiveWorktreeConnectionId: async () => null,
      connState: 'connected',
      scopeKey: scope,
      structuredNativeChat: true,
      showToast: (message) => toasts.push(message),
      enabled: true,
      baseSend: send,
      files: files.files,
      onFilesSent: files.removeFiles,
      deviceTokenRef: { current: null },
      readSeededLaunchDraft: () => null,
      onSendError: (message) => toasts.push(message)
    })
    return null
  }

  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root!.render(<Harness />))
  fitMobileAgentImagesMock.mockImplementation(async (image) => [image])
  pickImages.mockImplementation(() =>
    (async function* () {
      yield picked
    })()
  )
  return {
    scope,
    toasts,
    attach: () => current!.attachImage('library'),
    attachLibrary: () => files.attachLibrary(current!.attachImage),
    submit: () => current!.sendNativeChat('一起发送'),
    send
  }
}

describe('slot reservations across selections and overlapping picks', () => {
  it('把同一次选择中的图片和视频保存到同一草稿，读取结束才允许发送', async () => {
    const mounted = await mountAttach()
    save.mockResolvedValue('/host/photo.png')
    vi.mocked(uploadMobileAgentSessionAttachment).mockResolvedValue({
      path: '/host/旅途.mov',
      name: '旅途.mov',
      byteLength: 3
    })
    pickLibraryMedia.mockImplementation(async function* () {
      yield picked
      expect(readMobileNativeChatDraftInputs(mounted.scope).pending).toBe(1)
      yield { name: '旅途.mov', mime: 'video/quicktime', byteLength: 3, base64: 'BAUG' }
    })
    await act(mounted.attachLibrary)
    const draft = readMobileNativeChatDraftInputs(mounted.scope)
    expect(draft.images.map(({ path }) => path)).toEqual(['/host/photo.png'])
    expect(draft.files.map(({ path, name, byteLength }) => ({ path, name, byteLength }))).toEqual([
      { path: '/host/旅途.mov', name: '旅途.mov', byteLength: 3 }
    ])
    expect(draft.pending).toBe(0)
    await act(async () => {
      expect(await mounted.submit()).toBe(true)
    })
    expect(mounted.send.mock.calls[0]?.[3]).toMatchObject([
      { path: '/host/photo.png', previewUri: 'data:image/png;base64,QUJD' },
      { kind: 'file', path: '/host/旅途.mov' }
    ])
    expect(mounted.toasts).toEqual([])
    expect(vi.mocked(uploadMobileAgentSessionAttachment).mock.calls[0]?.[1]).toEqual({
      sessionId: 'session-1',
      name: '旅途.mov',
      base64: 'BAUG'
    })
  })

  it('counts the tiles another pick is still uploading against the slots left', async () => {
    const mounted = await mountAttach()
    fillDraft(mounted.scope, AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT - 1)
    const firstSaveStarted = deferred()
    const finishFirstSave = deferred()
    save.mockImplementationOnce(async (_client, data) => {
      firstSaveStarted.resolve()
      await finishFirstSave.promise
      return data
    })

    let first!: Promise<void>
    await act(async () => {
      first = mounted.attach()
      await firstSaveStarted.promise
      await mounted.attach()
      finishFirstSave.resolve()
      await first
    })

    expect(save).toHaveBeenCalledTimes(1)
    expect(readMobileNativeChatDraftInputs(mounted.scope).images).toHaveLength(
      AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT
    )
    expect(mounted.toasts).toEqual([
      'Up to {{max}} images per message. Remove other images or split the screenshot.'
    ])
  })

  it('keeps two normal images in one selection within the limit without reading the second photo', async () => {
    const mounted = await mountAttach()
    fillDraft(mounted.scope, AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT - 1)
    let yielded = 0
    let closed = false
    pickImages.mockImplementationOnce(() =>
      (async function* () {
        try {
          yielded += 1
          yield { base64: 'Zmlyc3Q=', mime: 'image/png', hasMore: true }
          yielded += 1
          yield { base64: 'c2Vjb25k', mime: 'image/png' }
        } finally {
          closed = true
        }
      })()
    )
    save.mockImplementation(async (_client, data) => data)

    await act(async () => {
      await mounted.attach()
    })

    expect(yielded).toBe(1)
    expect(closed).toBe(true)
    expect(save).toHaveBeenCalledTimes(1)
    expect(readMobileNativeChatDraftInputs(mounted.scope).images).toHaveLength(
      AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT
    )
    expect(mounted.toasts).toEqual([
      'Up to {{max}} images per message. Remove other images or split the screenshot.'
    ])
  })

  it('refuses before opening the picker when the draft is already at the image limit', async () => {
    const mounted = await mountAttach()
    fillDraft(mounted.scope, AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT)

    await act(async () => {
      await mounted.attach()
    })

    expect(pickImages).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(mounted.toasts).toEqual([
      'Up to {{max}} images per message. Remove other images or split the screenshot.'
    ])
  })

  it('reserves only actual demand so overlapping picks both succeed when space remains', async () => {
    const mounted = await mountAttach()
    const firstSaveStarted = deferred()
    const finishFirstSave = deferred()
    save
      .mockImplementationOnce(async (_client, data) => {
        firstSaveStarted.resolve()
        await finishFirstSave.promise
        return `${data}-1`
      })
      .mockImplementationOnce(async (_client, data) => `${data}-2`)

    await act(async () => {
      const first = mounted.attach()
      await firstSaveStarted.promise
      await mounted.attach()
      finishFirstSave.resolve()
      await first
    })

    expect(save).toHaveBeenCalledTimes(2)
    expect(readMobileNativeChatDraftInputs(mounted.scope).images).toHaveLength(2)
    expect(mounted.toasts).toEqual([])
  })

  it('keeps buffered tiles counted while a later tile fails so an overlapping pick cannot overshoot', async () => {
    const mounted = await mountAttach()
    fillDraft(mounted.scope, AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT - 2)
    fitMobileAgentImagesMock
      .mockResolvedValueOnce([
        { base64: 'dGlsZTE=', mime: 'image/jpeg' },
        { base64: 'dGlsZTI=', mime: 'image/jpeg' }
      ])
      .mockResolvedValueOnce([
        { base64: 'YjE=', mime: 'image/jpeg' },
        { base64: 'YjI=', mime: 'image/jpeg' }
      ])
    const secondTileStarted = deferred()
    const failSecondTile = deferred()
    save
      .mockImplementationOnce(async (_client, data) => data)
      .mockImplementationOnce(async () => {
        secondTileStarted.resolve()
        await failSecondTile.promise
        throw new Error('upload failed')
      })

    await act(async () => {
      const first = mounted.attach()
      await secondTileStarted.promise
      await mounted.attach()
      failSecondTile.resolve()
      await first
    })

    expect(readMobileNativeChatDraftInputs(mounted.scope).images).toHaveLength(
      AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT - 1
    )
    expect(mounted.toasts).toEqual([
      'Up to {{max}} images per message. Remove other images or split the screenshot.',
      'Attach failed'
    ])
  })

  it('refuses to publish a tile when the draft redirects to a full destination mid-save', async () => {
    const editScope = `upload-edit-${++scopeSeq}`
    const chatScope = `upload-chat-${++scopeSeq}`
    fillDraft(editScope, 1)
    fillDraft(chatScope, AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT - 1)
    const mounted = await mountAttach(editScope)
    const saveStarted = deferred()
    const finishSave = deferred()
    save.mockImplementationOnce(async (_client, data) => {
      saveStarted.resolve()
      await finishSave.promise
      return data
    })

    await act(async () => {
      const pending = mounted.attach()
      await saveStarted.promise
      closeMobileNativeChatEditInputs(editScope, chatScope)
      finishSave.resolve()
      await pending
    })

    expect(readMobileNativeChatDraftInputs(chatScope).images).toHaveLength(
      AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT
    )
    expect(mounted.toasts).toEqual([
      'Up to {{max}} images per message. Remove other images or split the screenshot.'
    ])
  })

  it('revalidates previously buffered tiles when a multi-tile upload redirects onto a nearly full draft', async () => {
    const editScope = `upload-edit-multi-${++scopeSeq}`
    const chatScope = `upload-chat-multi-${++scopeSeq}`
    fillDraft(chatScope, AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT - 1)
    const mounted = await mountAttach(editScope)
    fitMobileAgentImagesMock.mockResolvedValueOnce([
      { base64: 'dDE=', mime: 'image/jpeg' },
      { base64: 'dDI=', mime: 'image/jpeg' },
      { base64: 'dDM=', mime: 'image/jpeg' }
    ])
    const thirdStarted = deferred()
    const finishThird = deferred()
    save
      .mockImplementationOnce(async (_client, data) => data)
      .mockImplementationOnce(async (_client, data) => data)
      .mockImplementationOnce(async (_client, data) => {
        thirdStarted.resolve()
        await finishThird.promise
        return data
      })

    await act(async () => {
      const pending = mounted.attach()
      await thirdStarted.promise
      closeMobileNativeChatEditInputs(editScope, chatScope)
      finishThird.resolve()
      await pending
    })

    expect(readMobileNativeChatDraftInputs(chatScope).images).toHaveLength(
      AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT
    )
    expect(mounted.toasts).toEqual([
      'Up to {{max}} images per message. Remove other images or split the screenshot.'
    ])
  })
})
