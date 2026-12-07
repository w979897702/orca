import { encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import {
  assertMobilePickedFileSize,
  type MediaPicker,
  type MobileImageSource,
  type PickedMobileFile,
  type PickedMobileImage,
  type PickedMobileMedia
} from './media-picker-contract'
import { pickedLibraryVideo, isPickedImageMime } from './mobile-picked-file-name'

function chooseFiles(accept: string, multiple: boolean): Promise<File[]> {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.multiple = multiple
  return new Promise((resolve) => {
    input.onchange = () => resolve(Array.from(input.files ?? []))
    input.oncancel = () => resolve([])
    input.click()
  })
}

async function readFile(file: File): Promise<PickedMobileFile> {
  assertMobilePickedFileSize(file.size, file.name)
  return {
    name: file.name,
    mime: file.type || 'application/octet-stream',
    byteLength: file.size,
    base64: encodeBase64Bytes(new Uint8Array(await file.arrayBuffer()))
  }
}

async function* pickImages(
  source: MobileImageSource,
  multiple: boolean
): AsyncGenerator<PickedMobileImage> {
  const files = await chooseFiles(source === 'library' ? 'image/*' : '*/*', multiple)
  for (const [index, file] of files.entries()) {
    const { base64, mime, name } = await readFile(file)
    yield {
      base64,
      mime,
      fileName: source === 'files' && !isPickedImageMime(mime) ? name : undefined,
      hasMore: index + 1 < files.length
    }
  }
}

async function* pickLibraryMedia(): AsyncGenerator<PickedMobileMedia> {
  const files = await chooseFiles('image/*,video/*', true)
  let failure: unknown
  for (const [index, file] of files.entries()) {
    try {
      const item = await readFile(file)
      const video = pickedLibraryVideo(
        { fileName: file.name, uri: '', mimeType: file.type },
        index + 1
      )
      yield video ? { ...item, ...video } : { base64: item.base64, mime: item.mime }
    } catch (error) {
      failure ??= error
    }
  }
  if (failure) {
    throw failure
  }
}

export const browserMediaPicker: MediaPicker = {
  pickLibraryMedia,
  pickImages: (source) => pickImages(source, true),
  pickImage: async (source) => {
    for await (const image of pickImages(source, false)) {
      return image
    }
    return null
  },
  pickFiles: async function* () {
    for (const file of await chooseFiles('*/*', true)) {
      yield await readFile(file)
    }
  }
}
