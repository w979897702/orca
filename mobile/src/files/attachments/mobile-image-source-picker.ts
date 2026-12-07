import * as DocumentPicker from 'expo-document-picker'
import { File as FsFile } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import { Platform } from 'react-native'
import {
  CLIPBOARD_IMAGE_MAX_SOURCE_BYTES,
  assertClipboardImageBase64LengthWithinLimit,
  assertClipboardImageByteLengthWithinLimit
} from '../../../../src/shared/clipboard/clipboard-image'
import { MobileImageBase64Accumulator } from './mobile-image-base64-accumulator'
import { base64DecodedByteLength } from '../../../../src/shared/agent-session/agent-session-attachments'
import {
  isPickedImageMime,
  pickedLibraryVideo
} from '../../platform/media-picking/mobile-picked-file-name'
// Import permission errors from the Expo-free contract so page-side catches cannot pull native picker code into the bundle.
import {
  ImageLibraryPermissionError,
  assertMobilePickedFileSize
} from '../../platform/media-picking/media-picker-contract'
import type {
  MobileImageSource,
  PickedMobileImage,
  PickedMobileMedia
} from '../../platform/media-picking/media-picker-contract'

const MOBILE_IMAGE_READ_CHUNK_BYTES = 256 * 1024
export const MOBILE_IMAGE_LIBRARY_SELECTION_LIMIT = 10

/** Library picks that agents and the page's canvas can read: HEIC arrives as JPEG on both platforms. */
export function agentReadableLibraryImageOptions(): ImagePicker.ImagePickerOptions {
  return {
    // Android hands back HEIC as-is at quality 1, which its WebView can't decode; below 1 it re-encodes to JPEG.
    quality: Platform.OS === 'android' ? 0.99 : 1,
    // iOS otherwise hands back HEIC as-is, which agents can't read; Compatible gives JPEG.
    preferredAssetRepresentationMode:
      ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible
  }
}

type MobileImageFileHandle = {
  readonly size: number | null
  readBytesSync(length: number): Uint8Array
  close(): void
}

type MobileImageFile = {
  readonly size: number
  open(): MobileImageFileHandle
}

export type MobileImageFileFactory = (uri: string) => MobileImageFile

export function defaultMobileImageFileFactory(uri: string): MobileImageFile {
  return new FsFile(uri)
}

export async function readUriAsBase64(
  uri: string,
  declaredSize: number | undefined | null,
  createFile: MobileImageFileFactory,
  assertBytes: (byteLength: number) => void = assertClipboardImageByteLengthWithinLimit
): Promise<string> {
  if (typeof declaredSize === 'number' && Number.isFinite(declaredSize)) {
    assertBytes(declaredSize)
  }

  const file = createFile(uri)
  assertBytes(file.size)
  const handle = file.open()
  try {
    if (handle.size !== null) {
      assertBytes(handle.size)
    }
    const accumulator = new MobileImageBase64Accumulator()
    let bytesRead = 0
    while (bytesRead <= CLIPBOARD_IMAGE_MAX_SOURCE_BYTES) {
      const requested = Math.min(
        MOBILE_IMAGE_READ_CHUNK_BYTES,
        CLIPBOARD_IMAGE_MAX_SOURCE_BYTES - bytesRead + 1
      )
      const bytes = handle.readBytesSync(requested)
      if (bytes.byteLength === 0) {
        break
      }
      bytesRead += bytes.byteLength
      assertBytes(bytesRead)
      accumulator.append(bytes)
    }
    const base64 = accumulator.finish()
    assertClipboardImageBase64LengthWithinLimit(base64.length)
    return base64
  } finally {
    handle.close()
  }
}

export function libraryPickerOptions(
  multiple: boolean,
  limit: number,
  includeVideos: boolean
): ImagePicker.ImagePickerOptions {
  return {
    mediaTypes: includeVideos ? ['images', 'videos'] : ['images'],
    base64: false,
    allowsMultipleSelection: multiple,
    ...(multiple ? { selectionLimit: limit, orderedSelection: true } : {}),
    ...agentReadableLibraryImageOptions(),
    // Compatible 供照片导出 JPEG，视频沿用 Expo 原始资源直通，避免重新编码。
    ...(includeVideos && Platform.OS === 'ios'
      ? { videoExportPreset: ImagePicker.VideoExportPreset.Passthrough }
      : {})
  }
}

function pickFromLibrary(
  multiple: boolean,
  includeVideos: false,
  deps?: MobileImagePickerDeps
): AsyncGenerator<PickedMobileImage>
function pickFromLibrary(
  multiple: boolean,
  includeVideos: true,
  deps?: MobileImagePickerDeps
): AsyncGenerator<PickedMobileMedia>
async function* pickFromLibrary(
  multiple: boolean,
  includeVideos: boolean,
  deps?: MobileImagePickerDeps
): AsyncGenerator<PickedMobileMedia> {
  const requestPermission =
    deps?.requestLibraryPermission ?? ImagePicker.requestMediaLibraryPermissionsAsync
  const launch = deps?.launchLibrary ?? ImagePicker.launchImageLibraryAsync
  const createFile = deps?.createFile ?? defaultMobileImageFileFactory
  const permission = await requestPermission()
  // Why: `granted` covers full + limited iOS access; only a hard denial blocks us.
  if (!permission.granted) {
    throw new ImageLibraryPermissionError()
  }
  const result = await launch(
    libraryPickerOptions(multiple, MOBILE_IMAGE_LIBRARY_SELECTION_LIMIT, includeVideos)
  )
  if (result.canceled) {
    return
  }
  const usable = result.assets.filter((asset) => Boolean(asset.uri))
  const capped = multiple
    ? usable.slice(0, MOBILE_IMAGE_LIBRARY_SELECTION_LIMIT)
    : usable.slice(0, 1)
  let firstFailure: { readonly error: unknown } | null = null
  for (let index = 0; index < capped.length; index += 1) {
    const asset = capped[index]!
    const video = includeVideos ? pickedLibraryVideo(asset, index + 1) : null
    let base64: string
    try {
      base64 = await readUriAsBase64(
        asset.uri,
        asset.fileSize,
        createFile,
        video
          ? (bytes) => assertMobilePickedFileSize(bytes, video.name)
          : assertClipboardImageByteLengthWithinLimit
      )
    } catch (error) {
      if (!multiple || capped.length <= 1) {
        throw error
      }
      firstFailure ??= { error }
      continue
    }
    if (video) {
      yield { ...video, base64, byteLength: base64DecodedByteLength(base64) }
    } else if (base64) {
      yield {
        base64,
        uri: asset.uri,
        ...(asset.mimeType && includeVideos ? { mime: asset.mimeType } : {}),
        ...(!includeVideos && index + 1 < capped.length ? { hasMore: true } : {})
      }
    }
  }
  if (firstFailure) {
    throw firstFailure.error
  }
}

async function* pickFromFiles(
  multiple: boolean,
  launch: typeof DocumentPicker.getDocumentAsync = DocumentPicker.getDocumentAsync,
  createFile: MobileImageFileFactory = defaultMobileImageFileFactory
): AsyncGenerator<PickedMobileImage> {
  const result = await launch({
    type: '*/*',
    multiple,
    copyToCacheDirectory: true
  })
  if (result.canceled) {
    return
  }
  const usable = result.assets.filter((asset) => Boolean(asset.uri))
  const capped = multiple
    ? usable.slice(0, MOBILE_IMAGE_LIBRARY_SELECTION_LIMIT)
    : usable.slice(0, 1)
  let firstFailure: { readonly error: unknown } | null = null
  for (let index = 0; index < capped.length; index += 1) {
    const asset = capped[index]!
    let base64: string
    try {
      base64 = await readUriAsBase64(asset.uri, asset.size, createFile)
    } catch (error) {
      if (!multiple || capped.length <= 1) {
        throw error
      }
      firstFailure ??= { error }
      continue
    }
    if (base64) {
      const fileName = isPickedImageMime(asset.mimeType)
        ? undefined
        : asset.name.trim() || 'attachment'
      yield index + 1 < capped.length
        ? { base64, uri: asset.uri, fileName, hasMore: true }
        : { base64, uri: asset.uri, fileName }
    }
  }
  if (firstFailure) {
    throw firstFailure.error
  }
}

type MobileImagePickerDeps = {
  readonly requestLibraryPermission?: typeof ImagePicker.requestMediaLibraryPermissionsAsync
  readonly launchLibrary?: typeof ImagePicker.launchImageLibraryAsync
  readonly launchFiles?: typeof DocumentPicker.getDocumentAsync
  readonly createFile?: MobileImageFileFactory
}

function pickMobileImagesWithMode(
  source: MobileImageSource,
  multiple: boolean,
  deps?: MobileImagePickerDeps
): AsyncIterable<PickedMobileImage> {
  if (source === 'library') {
    return pickFromLibrary(multiple, false, deps)
  }
  return pickFromFiles(multiple, deps?.launchFiles, deps?.createFile)
}

export function pickMobileLibraryMedia(
  deps?: MobileImagePickerDeps
): AsyncIterable<PickedMobileMedia> {
  return pickFromLibrary(true, true, deps)
}

export async function pickMobileImage(
  source: MobileImageSource,
  deps?: MobileImagePickerDeps
): Promise<PickedMobileImage | null> {
  for await (const image of pickMobileImagesWithMode(source, false, deps)) {
    return image
  }
  return null
}

export function pickMobileImages(
  source: MobileImageSource,
  deps?: MobileImagePickerDeps
): AsyncIterable<PickedMobileImage> {
  return pickMobileImagesWithMode(source, true, deps)
}
