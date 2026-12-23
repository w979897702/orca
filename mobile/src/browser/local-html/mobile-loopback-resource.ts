import { delayUnlessAborted } from '../../../../src/shared/concurrency/abort-aware-delay'
import {
  LoopbackResourceReply,
  MAX_LOOPBACK_RESOURCE_BYTES
} from '../../../../src/shared/rpc-contract/browser/browser-loopback-resource'
import { translate } from '../../i18n/mobile-i18n'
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

export type LocalHtmlProgress = {
  receivedBytes: number
  totalBytes: number | null
  state: 'downloading' | 'reconnecting' | 'retrying'
}

const CHUNK_BYTES = 128 * 1024
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15_000]

async function requestChunk(
  client: LocalHtmlRpcClient,
  params: Parameters<typeof fetchChunk.request>[1],
  signal: AbortSignal,
  report: (state: LocalHtmlProgress['state']) => void
) {
  const deadline = Date.now() + 90_000
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    try {
      const raw = await fetchChunk.request(client, params, {
        signal,
        timeoutMs: Math.min(30_000, Math.max(1, deadline - Date.now())),
        budgetSpansConnect: true
      })
      if (!raw.ok && (raw.error.code === 'timeout' || raw.error.message === '读取本机资源超时')) {
        throw new Error(raw.error.message)
      }
      return raw
    } catch (cause) {
      signal.throwIfAborted()
      const delay = RETRY_DELAYS_MS[attempt]
      if (delay === undefined || Date.now() + delay >= deadline) {
        throw new Error(
          translate(
            'browser.localHtml.interrupted',
            'Download interrupted. Check the host connection and try again.'
          ),
          { cause }
        )
      }
      report(
        cause instanceof Error && /timed? ?out|超时/i.test(cause.message)
          ? 'retrying'
          : 'reconnecting'
      )
      await delayUnlessAborted(delay, signal)
    }
  }
}

export async function downloadLoopbackResource(
  client: LocalHtmlRpcClient,
  hostId: string,
  url: string,
  signal: AbortSignal,
  onProgress?: (progress: LocalHtmlProgress) => void
): Promise<CachedLocalHtmlResource | null> {
  signal.throwIfAborted()
  const key = JSON.stringify([hostId, url])
  const cached = await readLocalHtmlResource(key)
  const parts: Blob[] = []
  let offset = 0
  let etag: string | undefined
  let contentType = ''
  let responseUrl = url
  let totalSize: number | null = null
  let validator = cached?.etag
  let restarts = 0
  function report(state: LocalHtmlProgress['state']) {
    onProgress?.({ receivedBytes: offset, totalBytes: totalSize, state })
  }
  for (;;) {
    const raw = await requestChunk(
      client,
      {
        url,
        offset,
        length: CHUNK_BYTES,
        ...(offset === 0 && validator ? { ifNoneMatch: validator } : {})
      },
      signal,
      report
    )
    signal.throwIfAborted()
    if (!raw.ok && isMobileMethodUnavailableError(raw.error.code, raw.error.message)) {
      throw new Error(
        translate(
          'browser.localHtml.unsupported',
          'This host does not support local HTML previews.'
        )
      )
    }
    const reply = fetchChunk.interpret(raw)
    const effectiveUrl = reply.responseUrl ?? url
    if (reply.status === 304 && offset === 0 && cached && validator) {
      if (cached.responseUrl === effectiveUrl) {
        onProgress?.({ receivedBytes: cached.size, totalBytes: cached.size, state: 'downloading' })
        return cached
      }
      // 两个重定向目标可能碰巧使用相同 ETag。
      validator = undefined
      continue
    }
    if (reply.status === 404 || reply.status === 410) {
      return null
    }
    if (
      offset > 0 &&
      (reply.status === 416 ||
        ('contentBase64' in reply &&
          (etag !== reply.etag ||
            responseUrl !== effectiveUrl ||
            (totalSize !== null && reply.totalSize !== totalSize))))
    ) {
      if (++restarts > 2) {
        throw new Error(
          translate(
            'browser.localHtml.changed',
            'The file keeps changing. Try again when it is ready.'
          )
        )
      }
      parts.length = 0
      offset = 0
      totalSize = null
      validator = undefined
      report('retrying')
      continue
    }
    if (offset === 0 && reply.status === 416 && reply.contentRange === 'bytes */0') {
      etag = reply.etag
      contentType = reply.contentType ?? ''
      responseUrl = effectiveUrl
      break
    }
    if (!('contentBase64' in reply)) {
      throw new Error(
        translate(
          'browser.localHtml.httpError',
          'Could not load the local resource (HTTP {{status}}).',
          { status: reply.status }
        )
      )
    }
    if (offset === 0) {
      etag = reply.etag
      contentType = reply.contentType ?? ''
      responseUrl = effectiveUrl
    }
    totalSize = reply.totalSize
    const bytes = decodeBase64Bytes(reply.contentBase64)
    offset += bytes.length
    if (
      bytes.length !== reply.bytesRead ||
      (!reply.eof && !bytes.length) ||
      offset > MAX_LOOPBACK_RESOURCE_BYTES ||
      (reply.totalSize !== null &&
        (offset > reply.totalSize || reply.eof !== (offset === reply.totalSize)))
    ) {
      throw new Error(
        translate('browser.localHtml.incomplete', 'The downloaded file is incomplete.')
      )
    }
    parts.push(new Blob([bytes]))
    report('downloading')
    signal.throwIfAborted()
    if (reply.eof) {
      break
    }
    await delayUnlessAborted(0, signal)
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
  signal.throwIfAborted()
  return resource
}
