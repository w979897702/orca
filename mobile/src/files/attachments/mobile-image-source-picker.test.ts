import type * as DocumentPicker from 'expo-document-picker'
import type * as ImagePicker from 'expo-image-picker'
import { describe, expect, it, vi } from 'vitest'
import type { PickedMobileMedia } from '../../platform/media-picking/media-picker-contract'
import type { MobileImageFileFactory } from './mobile-image-source-picker'

vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }))
vi.mock('expo-file-system', () => ({ File: class {} }))
vi.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
  VideoExportPreset: { Passthrough: 0 },
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
  PermissionStatus: { GRANTED: 'granted' }
}))
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))

import { PermissionStatus } from 'expo-image-picker'
import {
  CLIPBOARD_IMAGE_MAX_SOURCE_BYTES,
  CLIPBOARD_IMAGE_TOO_LARGE_ERROR
} from '../../../../src/shared/clipboard/clipboard-image'
import { pickMobileImages, pickMobileLibraryMedia } from './mobile-image-source-picker'

const grantedPermission: ImagePicker.MediaLibraryPermissionResponse = {
  granted: true,
  status: PermissionStatus.GRANTED,
  expires: 'never',
  canAskAgain: true
}

function createFakeFileFactory(
  payloads: Readonly<Record<string, Uint8Array>>
): MobileImageFileFactory {
  return (uri) => {
    const bytes = payloads[uri]
    if (!bytes) {
      throw new Error(`missing fixture for ${uri}`)
    }
    return {
      size: bytes.byteLength,
      open() {
        let read = false
        return {
          size: bytes.byteLength,
          readBytesSync() {
            if (read) {
              return new Uint8Array(0)
            }
            read = true
            return bytes
          },
          close() {}
        }
      }
    }
  }
}

describe('pickMobileImages', () => {
  it('requests ordered multi-selection capped at ten photos and bounds yielded assets to ten in pick order', async () => {
    const payloads: Record<string, Uint8Array> = {}
    const assets: ImagePicker.ImagePickerAsset[] = Array.from({ length: 12 }, (_, index) => {
      const uri = `file:///photo-${index + 1}.jpg`
      payloads[uri] = new Uint8Array([index + 1])
      return { uri, width: 100, height: 100, fileSize: 1 }
    })
    const launchLibrary = vi.fn<typeof ImagePicker.launchImageLibraryAsync>(async () => ({
      canceled: false,
      assets
    }))
    const requestLibraryPermission = vi.fn<typeof ImagePicker.requestMediaLibraryPermissionsAsync>(
      async () => grantedPermission
    )

    const picked = []
    for await (const image of pickMobileImages('library', {
      requestLibraryPermission,
      launchLibrary,
      createFile: createFakeFileFactory(payloads)
    })) {
      picked.push(image)
    }

    expect(launchLibrary).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: 10,
        orderedSelection: true
      })
    )
    expect(picked.map((image) => image.uri)).toEqual(assets.slice(0, 10).map((asset) => asset.uri))
  })

  it('混选时保留图片和 MOV 视频，大视频报错后仍可取得后面的附件', async () => {
    const assets: ImagePicker.ImagePickerAsset[] = [
      {
        uri: 'file:///photo.png',
        type: 'image',
        mimeType: 'image/png',
        fileSize: 1,
        width: 1,
        height: 1
      },
      {
        uri: 'file:///large.mp4',
        type: 'video',
        fileName: 'large.mp4',
        fileSize: CLIPBOARD_IMAGE_MAX_SOURCE_BYTES + 1,
        width: 1,
        height: 1
      },
      {
        uri: 'file:///cache.mov',
        type: 'video',
        fileName: '假期',
        fileSize: 1,
        width: 1,
        height: 1
      }
    ]
    const launchLibrary = vi.fn<typeof ImagePicker.launchImageLibraryAsync>(async () => ({
      canceled: false,
      assets
    }))
    const picked: PickedMobileMedia[] = []
    const collect = async () => {
      for await (const media of pickMobileLibraryMedia({
        launchLibrary,
        requestLibraryPermission: async () => grantedPermission,
        createFile: createFakeFileFactory({
          'file:///photo.png': new Uint8Array([1]),
          'file:///cache.mov': new Uint8Array([2])
        })
      })) {
        picked.push(media)
      }
    }
    await expect(collect()).rejects.toThrow('large.mp4 is over 18 MB')
    expect(picked).toEqual([
      { uri: 'file:///photo.png', mime: 'image/png', base64: 'AQ==' },
      { name: '假期.mov', mime: 'video/quicktime', byteLength: 1, base64: 'Ag==' }
    ])
    expect(launchLibrary.mock.calls[0]?.[0]).toMatchObject({
      mediaTypes: ['images', 'videos'],
      videoExportPreset: 0,
      allowsMultipleSelection: true
    })
  })

  it('bounds multi-file picks to ten items and yields later valid items past an oversized pick before failing', async () => {
    const payloads: Record<string, Uint8Array> = {}
    const assets: DocumentPicker.DocumentPickerAsset[] = Array.from({ length: 12 }, (_, index) => {
      const uri = `file:///doc-${index + 1}.png`
      payloads[uri] = new Uint8Array([index + 1])
      return {
        uri,
        name: `doc-${index + 1}.png`,
        mimeType: 'image/png',
        size: index === 1 ? CLIPBOARD_IMAGE_MAX_SOURCE_BYTES + 1 : 1,
        lastModified: 0
      }
    })
    const launchFiles = vi.fn<typeof DocumentPicker.getDocumentAsync>(async () => ({
      canceled: false,
      assets
    }))

    const picked = []
    let thrown: unknown = null
    try {
      for await (const image of pickMobileImages('files', {
        launchFiles,
        createFile: createFakeFileFactory(payloads)
      })) {
        picked.push(image)
      }
    } catch (error) {
      thrown = error
    }

    expect(picked.map((image) => image.uri)).toEqual(
      assets
        .slice(0, 10)
        .filter((_asset, index) => index !== 1)
        .map((asset) => asset.uri)
    )
    expect(thrown).toBeInstanceOf(Error)
    if (thrown instanceof Error) {
      expect(thrown.message).toBe(CLIPBOARD_IMAGE_TOO_LARGE_ERROR)
    }
  })

  it('yields nothing when photo-library or file picking is cancelled', async () => {
    const launchLibrary = vi.fn<typeof ImagePicker.launchImageLibraryAsync>(async () => ({
      canceled: true,
      assets: null
    }))
    const launchFiles = vi.fn<typeof DocumentPicker.getDocumentAsync>(async () => ({
      canceled: true,
      assets: null
    }))
    const requestLibraryPermission = vi.fn<typeof ImagePicker.requestMediaLibraryPermissionsAsync>(
      async () => grantedPermission
    )

    const libraryPicked = []
    for await (const image of pickMobileImages('library', {
      requestLibraryPermission,
      launchLibrary
    })) {
      libraryPicked.push(image)
    }

    const filesPicked = []
    for await (const image of pickMobileImages('files', {
      launchFiles
    })) {
      filesPicked.push(image)
    }

    expect(libraryPicked).toEqual([])
    expect(filesPicked).toEqual([])
  })
})
