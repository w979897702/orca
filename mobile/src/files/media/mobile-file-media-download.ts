import { refreshTerminalArtifactSourceAfterGrantFailure } from '../terminal-artifacts/mobile-terminal-artifact-grant-refresh'
import * as z from 'zod'
import { previewStoreKey } from '../markdown/workspace-preview-store'
import {
  readPageDeviceStore,
  type PageDeviceStoreWriteOp
} from '../../mobile-web-shell/bridge/page-storage/page-device-store'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import type { MobileFilePreviewRpcSender } from '../preview/mobile-file-preview-operations'
import type { MobileFileMedia } from './mobile-file-media'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import { decodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'

export const MOBILE_MEDIA_CHUNK_BYTES = 384 * 1024
export const MOBILE_MEDIA_MAX_BYTES = 256 * 1024 * 1024

const statResult = rpcResultVariant(
  'media-file-stat',
  z.looseObject({
    size: z.number().int().nonnegative(),
    isDirectory: z.boolean(),
    mtime: z.number().finite(),
    ctime: z.number().finite().optional()
  })
)
const chunkResult = rpcResultVariant(
  'media-file-chunk',
  z.looseObject({
    contentBase64: z
      .string()
      .max((MOBILE_MEDIA_CHUNK_BYTES * 4) / 3)
      .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
    bytesRead: z.number().int().min(0).max(MOBILE_MEDIA_CHUNK_BYTES),
    eof: z.boolean()
  })
)
export const mobileFileStatRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'files.stat.media-preview',
    method: 'files.stat',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: statResult
  })
)
const chunkRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'files.readChunk.media-preview',
    method: 'files.readChunk',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: chunkResult
  })
)
export const artifactStat = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'files.statTerminalArtifact.media-preview',
    method: 'files.statTerminalArtifact',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: statResult
  })
)
const artifactChunk = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'files.readTerminalArtifactChunk.media-preview',
    method: 'files.readTerminalArtifactChunk',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: chunkResult
  })
)
export type MobileMediaSink = {
  append(bytes: Uint8Array): void
  finish(): string
  dispose(): void
}

// Typed so the shell can tell the page an update is needed; retrying cannot help.
export class MobileMediaHostOutdatedError extends Error {
  constructor() {
    super('Update Orca on your desktop to preview media files on mobile')
    this.name = 'MobileMediaHostOutdatedError'
  }
}

// Typed so the shell can name the limit to the page; retrying cannot help.
export class MobileMediaTooLargeError extends Error {
  constructor() {
    super('Files larger than 256 MB cannot be previewed on mobile')
    this.name = 'MobileMediaTooLargeError'
  }
}

export async function downloadMobileFileMedia(
  client: MobileFilePreviewRpcSender,
  media: Pick<MobileFileMedia, 'worktreeId' | 'relativePath'> &
    Partial<Pick<MobileFileMedia, 'artifact' | 'mimeType'>>,
  sink: MobileMediaSink,
  signal: AbortSignal,
  onProgress: (bytes: number, total: number) => void,
  /** A file being shared may be empty; a preview has nothing to play then. */
  download: { allowEmpty?: boolean; executionHost?: string | null } = {}
): Promise<string> {
  const params = { worktree: `id:${media.worktreeId}`, relativePath: media.relativePath }
  const options = { failWhenDisconnected: true, timeoutMs: 30_000 }
  let artifact = media.artifact
  const grantParams = (source: NonNullable<typeof artifact>) => ({
    worktree: params.worktree,
    grantId: source.grantId,
    absolutePath: source.absolutePath
  })
  const statRequest = () =>
    artifact
      ? artifactStat.request(client, grantParams(artifact), options)
      : mobileFileStatRead.request(client, params, options)
  try {
    checkDownloadActive(signal)
    let statReply = await statRequest()
    if (artifact && !statReply.ok) {
      const fresh = await refreshTerminalArtifactSourceAfterGrantFailure(
        client,
        artifact,
        statReply.error,
        { isCurrent: () => !signal.aborted }
      )
      if (fresh) {
        artifact = fresh
        statReply = await statRequest()
      }
    }
    if (
      !statReply.ok &&
      isMobileMethodUnavailableError(statReply.error.code, statReply.error.message)
    ) {
      throw new MobileMediaHostOutdatedError()
    }
    const stat = mobileFileStatRead.interpret(statReply)
    checkDownloadActive(signal)
    if (stat.isDirectory || (stat.size === 0 && !download.allowEmpty)) {
      throw new Error('This file has no playable media')
    }
    if (stat.size > MOBILE_MEDIA_MAX_BYTES) {
      throw new MobileMediaTooLargeError()
    }
    // 手机缓存按配对主机隔离。先验证文件访问权，临时授权更新后仍可复用同一版本。
    const store =
      media.mimeType?.startsWith('video/') && stat.size <= 32 * 1024 * 1024
        ? readPageDeviceStore()
        : null
    const cacheKey = store?.available()
      ? previewStoreKey(
          'video-v1',
          download.executionHost ?? '',
          media.worktreeId,
          artifact ? 'artifact' : 'worktree',
          artifact?.absolutePath ?? media.relativePath,
          String(stat.size),
          String(stat.mtime),
          String(stat.ctime ?? '')
        )
      : null
    const pending: PageDeviceStoreWriteOp[] = []
    let offset = 0
    while (offset < stat.size) {
      checkDownloadActive(signal)
      const length = Math.min(MOBILE_MEDIA_CHUNK_BYTES, stat.size - offset)
      const key = cacheKey && cacheKey + ':' + offset
      if (store && key) {
        const cached = await store.read('cache', [key])
        checkDownloadActive(signal)
        const value = cached.status === 'ok' && cached.values[0]
        if (value) {
          const bytes = decodeBase64Bytes(value)
          if (bytes.byteLength === length) {
            sink.append(bytes)
            offset += length
            onProgress(offset, stat.size)
            continue
          }
        }
      }
      const chunk = chunkRead.interpret(
        artifact
          ? await artifactChunk.request(
              client,
              { ...grantParams(artifact), offset, length },
              options
            )
          : await chunkRead.request(client, { ...params, offset, length }, options)
      )
      checkDownloadActive(signal)
      const bytes = decodeBase64Bytes(chunk.contentBase64)
      if (
        bytes.byteLength !== chunk.bytesRead ||
        chunk.bytesRead === 0 ||
        chunk.bytesRead > length ||
        (chunk.eof && offset + chunk.bytesRead !== stat.size)
      ) {
        throw new Error('File changed during download. Retry the preview')
      }
      if (key && chunk.bytesRead === length) {
        pending.push({ key, value: chunk.contentBase64 })
      }
      sink.append(bytes)
      offset += chunk.bytesRead
      onProgress(offset, stat.size)
    }
    const latest = mobileFileStatRead.interpret(await statRequest())
    checkDownloadActive(signal)
    if (
      latest.isDirectory ||
      latest.size !== stat.size ||
      latest.mtime !== stat.mtime ||
      (stat.ctime !== undefined && latest.ctime !== stat.ctime)
    ) {
      throw new Error('File changed during download. Retry the preview')
    }
    if (store && pending.length) {
      await store.write('cache', pending)
      checkDownloadActive(signal)
    }
    return sink.finish()
  } catch (error) {
    sink.dispose()
    throw error
  }
}

function checkDownloadActive(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error('Media download cancelled')
  }
}
