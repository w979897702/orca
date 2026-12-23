import { afterEach, expect, it, vi } from 'vitest'
import { mountFixture } from '../../test-support/rpc-recording/react-mounting/recorder-fixture-shape'
import { connectLocalHtmlFrame } from './mobile-local-html-frame'

afterEach(() => {
  vi.useRealTimers()
})

function frame(ready: boolean) {
  const controller = new AbortController()
  let port: MessagePort | undefined
  const target = mountFixture<Window>({
    postMessage(
      _message: unknown,
      _origin?: string | WindowPostMessageOptions,
      transfer?: Transferable[]
    ) {
      const channel = transfer?.[0]
      if (!(channel instanceof MessagePort)) {
        throw new Error('缺少预览端口')
      }
      port = channel
      if (ready) {
        channel.postMessage('ready')
      }
    }
  })
  return {
    connection: connectLocalHtmlFrame(target, 'srcdoc', 'Report', controller.signal),
    close() {
      controller.abort()
      port?.close()
    }
  }
}

it('握手 5 秒未响应就退出', async () => {
  vi.useFakeTimers()
  const host = frame(false)
  try {
    const rejected = expect(host.connection).rejects.toThrow('too long')
    await vi.advanceTimersByTimeAsync(5000)
    await rejected
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    host.close()
  }
})

it('握手成功后渲染独享 30 秒，超时会清理等待', async () => {
  vi.useFakeTimers()
  const host = frame(true)
  try {
    const connected = await host.connection
    const rejected = expect(connected.render('<body>report</body>')).rejects.toThrow('too long')
    await vi.advanceTimersByTimeAsync(29_999)
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    await rejected
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    host.close()
  }
})
