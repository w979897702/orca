import path from 'node:path'
import { constants } from 'node:fs'
import { open, realpath, lstat } from 'node:fs/promises'
import { detectImageFileSignature } from '../../shared/file-content/image-file-signature.ts'
import { isUiEvidencePath } from '../../shared/work-items/workflow-delivery.ts'
import { readLocalFileBounded } from '../filesystem/local-file-io/local-regular-file-read.ts'

const maxBytes = 15 * 1024 * 1024

export async function readRegisteredDeliveryImage(summary, filePath) {
  if (!summary?.uiEvidence?.some((image) => image.path === filePath)) {
    throw new Error('此图片未在该工作项的交付单中登记')
  }
  if (!path.isAbsolute(filePath) || !isUiEvidencePath(filePath)) {
    throw new Error('验收图需要本机绝对路径')
  }
  const before = await lstat(filePath)
  if (!before.isFile()) {
    throw new Error('验收图需要普通文件')
  }
  const resolved = await realpath(filePath)
  const extension = path.extname(resolved).slice(1).toLowerCase()
  if (!['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(extension)) {
    throw new Error('不支持此验收图格式')
  }
  const handle = await open(
    resolved,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.ino !== before.ino || stat.dev !== before.dev) {
      throw new Error('验收图文件已变化')
    }
    if (stat.size > maxBytes) {
      throw new Error('验收图超过 15 MiB')
    }
    const data = await readLocalFileBounded(handle, maxBytes, stat.size)
    const signature = detectImageFileSignature(data)
    if (!signature || signature.extension !== (extension === 'jpeg' ? 'jpg' : extension)) {
      throw new Error('验收图格式与文件内容不符')
    }
    const { mimeType } = signature
    return {
      dataUrl: `data:${mimeType};base64,${data.toString('base64')}`,
      mimeType,
      bytes: data.length
    }
  } finally {
    await handle.close()
  }
}
