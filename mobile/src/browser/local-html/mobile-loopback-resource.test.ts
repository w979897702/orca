import { afterEach, expect, it, vi } from 'vitest'
import { FetchLoopbackResource } from '../../../../src/shared/rpc-contract/browser/browser-loopback-resource'
import {
  downloadLoopbackResource,
  type LocalHtmlProgress,
  type LocalHtmlRpcClient
} from './mobile-loopback-resource'

const url = 'http://127.0.0.1:18765/report.html'

function host(read: (offset: number) => { body: string; etag?: string }): LocalHtmlRpcClient {
  return {
    async sendRequest(_method, params, options) {
      const { offset, length } = FetchLoopbackResource.parse(params)
      expect(length).toBe(131072)
      expect(options?.failWhenDisconnected).toBeFalsy()
      const { body, etag } = read(offset)
      if (offset >= body.length) {
        return {
          id: '1',
          ok: true,
          result: { status: 416, contentRange: 'bytes */' + body.length }
        }
      }
      const chunk = body.slice(offset, offset + 3)
      return {
        id: '1',
        ok: true,
        result: {
          status: 206,
          etag,
          contentBase64: btoa(chunk),
          bytesRead: chunk.length,
          totalSize: body.length,
          eof: offset + chunk.length === body.length
        }
      }
    }
  }
}

afterEach(() => {
  vi.useRealTimers()
})

it('断连与超时均从未完成的分块续传，重复请求不重复累计字节', async () => {
  vi.useFakeTimers()
  const offsets: number[] = []
  const progress: LocalHtmlProgress[] = []
  const client = host((offset) => {
    offsets.push(offset)
    if (offsets.length === 2) {
      throw new Error('Connection interrupted')
    }
    if (offsets.length === 3) {
      throw new Error('Request timed out')
    }
    return { body: 'abcdefg' }
  })
  const result = downloadLoopbackResource(
    client,
    'resume',
    url,
    new AbortController().signal,
    (p) => progress.push(p)
  )
  await vi.runAllTimersAsync()
  expect(await (await result)?.blob.text()).toBe('abcdefg')
  expect(offsets).toEqual([0, 3, 3, 3, 6])
  expect(progress).toEqual([
    { receivedBytes: 3, totalBytes: 7, state: 'downloading' },
    { receivedBytes: 3, totalBytes: 7, state: 'reconnecting' },
    { receivedBytes: 3, totalBytes: 7, state: 'retrying' },
    { receivedBytes: 6, totalBytes: 7, state: 'downloading' },
    { receivedBytes: 7, totalBytes: 7, state: 'downloading' }
  ])
})

it.each([
  ['长度变化', '12345', 'a'],
  ['ETag 变化', '123456', 'b'],
  ['缩小导致 416', '12', 'a']
])('%s 时丢弃所有旧分块', async (name, body, etag) => {
  const offsets: number[] = []
  const client = host((offset) => {
    offsets.push(offset)
    return offsets.length === 1 ? { body: 'abcdef', etag: 'a' } : { body, etag }
  })
  const result = await downloadLoopbackResource(client, name, url, new AbortController().signal)
  expect(offsets.slice(0, 3)).toEqual([0, 3, 0])
  expect(await result?.blob.text()).toBe(body)
})

it('退避中取消立即退出且没有定时器残留', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const client = host(() => {
    throw new Error('Disconnected')
  })
  const request = downloadLoopbackResource(client, 'cancel', url, controller.signal)
  await vi.advanceTimersByTimeAsync(100)
  controller.abort()
  await expect(request).rejects.toMatchObject({ name: 'AbortError' })
  expect(vi.getTimerCount()).toBe(0)
})

it('断连重试有上限，耗尽后保留底层原因', async () => {
  vi.useFakeTimers()
  let attempts = 0
  const cause = new Error('Connection closed')
  const client = host(() => {
    attempts++
    throw cause
  })
  const check = expect(
    downloadLoopbackResource(client, 'limit', url, new AbortController().signal)
  ).rejects.toMatchObject({ message: expect.stringContaining('Download interrupted'), cause })
  await vi.runAllTimersAsync()
  await check
  expect(attempts).toBe(6)
})

it('源文件持续变化时停止重拉，不写入混合内容', async () => {
  let version = 0
  const client = host(() => ({ body: '123456', etag: String(++version) }))
  await expect(
    downloadLoopbackResource(client, 'moving', url, new AbortController().signal)
  ).rejects.toThrow('file keeps changing')
  expect(version).toBe(6)
})
