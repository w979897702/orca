import {
  LOOPBACK_RESOURCE_CHUNK_BYTES,
  LoopbackResourceReply,
  MAX_LOOPBACK_RESOURCE_BYTES
} from '../../../../src/shared/rpc-contract/browser/browser-loopback-resource'
import { decodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  readLocalHtmlResource,
  writeLocalHtmlResource,
  type CachedLocalHtmlResource
} from './mobile-local-html-cache'

const fetchChunk = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'browser.local-html-resource',
    method: 'browser.fetchLoopbackResource',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('loopback-resource', LoopbackResourceReply)
  })
)

export type LocalHtmlRpcClient = Parameters<typeof fetchChunk.request>[0]

export async function downloadLoopbackResource(
  client: LocalHtmlRpcClient,
  hostId: string,
  url: string,
  signal: AbortSignal
): Promise<CachedLocalHtmlResource | null> {
  const key = JSON.stringify([hostId, url])
  const cached = await readLocalHtmlResource(key)
  const parts: Blob[] = []
  let offset = 0
  let etag: string | undefined
  let contentType = ''
  let responseUrl = url
  let totalSize: number | null = null
  let validator = cached?.etag
  for (;;) {
    signal.throwIfAborted()
    const raw = await fetchChunk.request(
      client,
      {
        url,
        offset,
        length: LOOPBACK_RESOURCE_CHUNK_BYTES,
        ...(offset === 0 && validator ? { ifNoneMatch: validator } : {})
      },
      { signal, failWhenDisconnected: true, timeoutMs: 30_000 }
    )
    signal.throwIfAborted()
    if (!raw.ok && isMobileMethodUnavailableError(raw.error.code, raw.error.message)) {
      throw new Error('当前主机不支持本机 HTML 预览')
    }
    const reply = fetchChunk.interpret(raw)
    const effectiveUrl = reply.responseUrl ?? url
    if (reply.status === 304 && offset === 0 && cached && validator) {
      if (cached.responseUrl === effectiveUrl) {
        return cached
      }
      // 两个重定向目标可能碰巧使用相同 ETag。
      validator = undefined
      continue
    }
    if (reply.status === 404 || reply.status === 410) {
      return null
    }
    if (offset === 0 && reply.status === 416 && reply.contentRange === 'bytes */0') {
      etag = reply.etag
      contentType = reply.contentType ?? ''
      responseUrl = effectiveUrl
      break
    }
    if (!('contentBase64' in reply)) {
      throw new Error(`本机资源读取失败（HTTP ${reply.status}）`)
    }
    if (offset === 0) {
      etag = reply.etag
      contentType = reply.contentType ?? ''
      responseUrl = effectiveUrl
      totalSize = reply.totalSize
    } else if (
      etag !== reply.etag ||
      responseUrl !== effectiveUrl ||
      (totalSize !== null && reply.totalSize !== totalSize)
    ) {
      throw new Error('本机资源在分块读取期间发生变化')
    }
    const bytes = decodeBase64Bytes(reply.contentBase64)
    offset += bytes.length
    if (
      bytes.length !== reply.bytesRead ||
      (!reply.eof && !bytes.length) ||
      offset > MAX_LOOPBACK_RESOURCE_BYTES ||
      (reply.totalSize !== null &&
        (offset > reply.totalSize || reply.eof !== (offset === reply.totalSize)))
    ) {
      throw new Error('本机资源分块长度与文件不符')
    }
    parts.push(new Blob([bytes]))
    if (reply.eof) {
      break
    }
  }
  const blob = new Blob(parts, { type: contentType })
  const resource = {
    key,
    url,
    responseUrl,
    etag,
    contentType,
    blob,
    size: blob.size,
    lastAccessedAt: Date.now()
  }
  await writeLocalHtmlResource(resource)
  return resource
}
