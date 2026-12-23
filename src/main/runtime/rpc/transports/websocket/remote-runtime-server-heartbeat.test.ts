import { once } from 'node:events'
import { expect, it, vi } from 'vitest'
import { WebSocket, WebSocketServer } from 'ws'
import { RemoteRuntimeServerHeartbeat } from './remote-runtime-server-heartbeat'

async function withConnection(
  run: (heartbeat: RemoteRuntimeServerHeartbeat, socket: WebSocket) => void
) {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('未分配本机端口')
  }
  const peer = new WebSocket(`ws://127.0.0.1:${address.port}`, { autoPong: false })
  await once(peer, 'open')
  const [socket] = server.clients
  const heartbeat = new RemoteRuntimeServerHeartbeat(15_000)
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    heartbeat.track(socket)
    heartbeat.start(() => server.clients)
    run(heartbeat, socket)
  } finally {
    heartbeat.stop()
    vi.useRealTimers()
    vi.restoreAllMocks()
    peer.terminate()
    socket.terminate()
    server.close()
  }
}

it('积压排空后允许迟到的 pong，随后恢复正常回收期限', async () => {
  await withConnection((heartbeat, socket) => {
    const pending = vi.spyOn(socket, 'bufferedAmount', 'get').mockReturnValue(131072)
    vi.advanceTimersByTime(30_000)
    pending.mockReturnValue(0)
    vi.advanceTimersByTime(30_000)
    expect(socket.readyState).toBe(WebSocket.OPEN)
    heartbeat.notePong(socket)
    vi.advanceTimersByTime(60_000)
    expect(socket.readyState).not.toBe(WebSocket.OPEN)
  })
})

it('出站缓冲永远不空也无法延长半开连接的回收上限', async () => {
  await withConnection((_heartbeat, socket) => {
    vi.spyOn(socket, 'bufferedAmount', 'get').mockReturnValue(131072)
    vi.advanceTimersByTime(89_999)
    expect(socket.readyState).toBe(WebSocket.OPEN)
    vi.advanceTimersByTime(1)
    expect(socket.readyState).not.toBe(WebSocket.OPEN)
  })
})

it('有 RPC 入站时重新计数，最后一条消息之后的宽限有界', async () => {
  await withConnection((heartbeat, socket) => {
    for (let n = 0; n < 4; n++) {
      vi.advanceTimersByTime(30_000)
      heartbeat.noteMessage(socket)
    }
    vi.advanceTimersByTime(75_000)
    expect(socket.readyState).toBe(WebSocket.OPEN)
    vi.advanceTimersByTime(30_000)
    expect(socket.readyState).not.toBe(WebSocket.OPEN)
  })
})
