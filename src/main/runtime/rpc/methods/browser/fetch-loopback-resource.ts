import { defineMethod } from '../../core'
import http from 'node:http'
import https from 'node:https'
import type { z } from 'zod'
import {
  MAX_LOOPBACK_RESOURCE_BYTES,
  FetchLoopbackResource,
  type LoopbackResourceReply
} from '#shared/rpc-contract/browser/browser-loopback-resource'
import {
  connectableLoopbackHost,
  isLoopbackHttpUrl,
  normalizeLocalhostHostname
} from '#shared/workspace/ports/localhost-worktree-labels'
import { pinnedLookup } from '../../../../host/pinned-address-fetch'
import { parseContentRange } from '../../../../speech/speech-model-download-response'

type Params = z.output<typeof FetchLoopbackResource>
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const localhostLookup = pinnedLookup([{ address: '::1' }, { address: '127.0.0.1' }])

function openResource(url: URL, headers: http.OutgoingHttpHeaders, signal?: AbortSignal) {
  const client = url.protocol === 'https:' ? https : http
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const req = client.get(
      url,
      {
        agent: false,
        hostname: connectableLoopbackHost(normalizeLocalhostHostname(url.hostname)),
        lookup: localhostLookup,
        headers: { ...headers, host: url.host },
        signal
      },
      resolve
    )
    req.setTimeout(15_000, () => req.destroy(new Error('读取本机资源超时')))
    req.on('error', reject)
  })
}

export async function fetchLoopbackResource(
  { url, offset, length, ifNoneMatch }: Params,
  signal?: AbortSignal
): Promise<z.output<typeof LoopbackResourceReply>> {
  if (offset > MAX_LOOPBACK_RESOURCE_BYTES) {
    throw new Error('本机资源超过 256 MiB')
  }
  const headers = {
    range: `bytes=${offset}-${offset + length - 1}`,
    'accept-encoding': 'identity',
    ...(offset === 0 && ifNoneMatch ? { 'if-none-match': ifNoneMatch } : {})
  }
  let target = new URL(url)
  for (let redirects = 0; ; redirects++) {
    if (!isLoopbackHttpUrl(target.href)) {
      throw new Error('只允许读取 HTTP(S) 回环地址')
    }
    const response = await openResource(target, headers, signal)
    try {
      const status = response.statusCode!
      const {
        etag,
        location,
        'content-type': contentType,
        'content-range': contentRange
      } = response.headers
      if (REDIRECTS.has(status) && location) {
        if (redirects === 3) {
          throw new Error('本机资源重定向超过 3 次')
        }
        target = new URL(location, target)
        continue
      }
      const resolved = redirects ? { responseUrl: target.href } : {}
      if (status === 304) {
        return { status, etag, ...resolved }
      }
      const rawLength = response.headers['content-length']
      const contentLength = rawLength === undefined ? undefined : Number(rawLength)
      if (status !== 200 && status !== 206) {
        return { status, etag, contentType, contentLength, contentRange, ...resolved }
      }
      if (
        response.headers['content-encoding'] &&
        response.headers['content-encoding'] !== 'identity'
      ) {
        throw new Error('本机服务器未返回请求的原始字节')
      }
      const range = status === 206 ? parseContentRange(contentRange) : null
      if (
        status === 206 &&
        (!range ||
          range.start !== offset ||
          range.end >= offset + length ||
          range.totalBytes === undefined)
      ) {
        throw new Error('本机服务器返回了无效的 Content-Range')
      }
      const totalSize = range?.totalBytes ?? contentLength ?? null
      if (totalSize !== null && totalSize > MAX_LOOPBACK_RESOURCE_BYTES) {
        throw new Error('本机资源超过 256 MiB')
      }
      const slice = await readSlice(
        response,
        range ? 0 : offset,
        length,
        range ? range.end - range.start + 1 : totalSize
      )
      return {
        status,
        etag,
        contentType,
        ...resolved,
        totalSize: totalSize ?? (slice.ended ? slice.received : null),
        contentBase64: slice.bytes.toString('base64'),
        bytesRead: slice.bytes.length,
        eof: totalSize === null ? slice.ended : offset + slice.bytes.length >= totalSize
      }
    } finally {
      // Range 被忽略时，取够当前片就断开本机连接。
      response.destroy()
    }
  }
}

async function readSlice(
  response: http.IncomingMessage,
  skip: number,
  length: number,
  size: number | null
) {
  const chunks: Buffer[] = []
  let received = 0
  for await (const chunk of response) {
    const start = received
    received += chunk.length
    if (received > MAX_LOOPBACK_RESOURCE_BYTES) {
      throw new Error('本机资源超过 256 MiB')
    }
    if (size !== null && received > size) {
      throw new Error('本机资源长度与响应头不符')
    }
    if (received > skip && start < skip + length) {
      chunks.push(
        chunk.subarray(Math.max(0, skip - start), Math.min(chunk.length, skip + length - start))
      )
    }
    // 未声明长度时多看一个字节，区分恰好整片的 EOF。
    if (size === null ? received > skip + length : received >= skip + length && received < size) {
      return { bytes: Buffer.concat(chunks), received, ended: false }
    }
  }
  if (size !== null && received !== size) {
    throw new Error('本机资源传输不完整')
  }
  return { bytes: Buffer.concat(chunks), received, ended: true }
}

export const FETCH_LOOPBACK_RESOURCE_METHOD = defineMethod({
  name: 'browser.fetchLoopbackResource',
  callers: { phone: 'execution-host', teammate: 'refused' },
  permission: 'workspace',
  share: 'not-shared',
  params: FetchLoopbackResource,
  handler: (params, { signal }) => fetchLoopbackResource(params, signal)
})
