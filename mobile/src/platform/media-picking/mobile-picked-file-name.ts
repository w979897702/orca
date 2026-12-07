import { MEDIA_FILE_MIME_TYPES } from '../../../../src/shared/file-preview/media-mime-types'

const EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'application/json': 'json',
  'application/zip': 'zip',
  'application/xml': 'xml',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/csv': 'csv',
  'text/html': 'html',
  'image/png': 'png',
  'image/apng': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/pjpeg': 'jpg',
  'image/bmp': 'bmp',
  'image/x-bmp': 'bmp',
  'image/x-ms-bmp': 'bmp',
  'image/ico': 'ico',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
  'video/3gpp': '3gp'
}

export function mobileFileExtensionForMime(mime: string): string {
  const base = mime.split(';')[0]!.trim().toLowerCase()
  const subtype = base.split('/')[1] ?? ''
  return EXTENSION_BY_MIME[base] ?? (/^[a-z0-9]{1,8}$/.test(subtype) ? subtype : '')
}

export function mobilePickedFileFallbackName(mime: string, index: number): string {
  const extension = mobileFileExtensionForMime(mime)
  return extension ? `attachment-${index}.${extension}` : `attachment-${index}`
}

/** 系统相册有时只返回媒体类型或缓存 URI，文件名仍需带上视频扩展名。 */
export function pickedLibraryVideo(
  asset: {
    type?: string | null
    mimeType?: string | null
    fileName?: string | null
    uri: string
  },
  index: number
): { name: string; mime: string } | null {
  const name = asset.fileName?.trim()
  const extensionOf = (path: string) => path.match(/\.(\w+)(?:[?#].*)?$/)?.[1]?.toLowerCase()
  const nameExtension = extensionOf(name ?? '')
  const extension = nameExtension ?? extensionOf(asset.uri)
  const inferred = extension && MEDIA_FILE_MIME_TYPES[`.${extension}`]
  const mime = asset.mimeType?.trim().toLowerCase()
  if (asset.type === 'image' || asset.type === 'livePhoto' || isPickedImageMime(mime)) {
    return null
  }
  if (asset.type !== 'video' && !mime?.startsWith('video/') && !inferred?.startsWith('video/')) {
    return null
  }
  const videoMime = mime?.startsWith('video/')
    ? mime
    : inferred?.startsWith('video/')
      ? inferred
      : 'video/mp4'
  const suffix = inferred?.startsWith('video/') ? extension : mobileFileExtensionForMime(videoMime)
  return {
    name: name && nameExtension ? name : `${name || `video-${index}`}.${suffix || 'mp4'}`,
    mime: videoMime
  }
}

// Images take the host's orca-paste-* name, which transcript readers recognize as a pasted image.
export function isPickedImageMime(mime: string | null | undefined): boolean {
  return mime?.trim().toLowerCase().startsWith('image/') ?? false
}
