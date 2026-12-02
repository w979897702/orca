import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import { loadChatImage, saveChatImage } from './chat-image-disk-cache'

const limit = 32 * 1024 * 1024
type Pending = { promise: Promise<string | null>; controller: AbortController; users: number }
type Images = { bytes: number; uris: Map<string, string>; pending: Map<string, Pending> }
const clients = new WeakMap<RpcClient, Images>()

export function peekChatImage(client: RpcClient, key: string) {
  const uris = clients.get(client)?.uris
  const uri = uris?.get(key)
  if (uri && uris) {
    uris.delete(key)
    uris.set(key, uri)
  }
  return uri
}

export function cachedChatImage(
  client: RpcClient,
  hostId: string | undefined,
  key: string,
  signal: AbortSignal,
  fetchImage: (signal: AbortSignal) => Promise<string | null>
): Promise<string | null> {
  if (signal.aborted) {
    return Promise.resolve(null)
  }
  const hit = peekChatImage(client, key)
  if (hit) {
    return Promise.resolve(hit)
  }
  const images: Images = clients.get(client) ?? { bytes: 0, uris: new Map(), pending: new Map() }
  clients.set(client, images)
  let request = images.pending.get(key)
  if (!request || request.controller.signal.aborted) {
    const controller = new AbortController()
    const load = async () => {
      const disk = hostId ? await loadChatImage(hostId, key).catch(() => null) : null
      if (controller.signal.aborted) {
        return null
      }
      const uri = disk ?? (await fetchImage(controller.signal))
      if (!uri || controller.signal.aborted) {
        return null
      }
      if (uri.length <= limit) {
        for (const [old, value] of images.uris) {
          if (images.bytes + uri.length <= limit) {
            break
          }
          images.uris.delete(old)
          images.bytes -= value.length
        }
        images.uris.set(key, uri)
        images.bytes += uri.length
      }
      if (hostId && !disk) {
        void saveChatImage(hostId, key, uri).catch(() => undefined)
      }
      return uri
    }
    const promise = load().finally(() => {
      if (images.pending.get(key)?.controller === controller) {
        images.pending.delete(key)
      }
    })
    request = { promise, controller, users: 0 }
    images.pending.set(key, request)
  }
  const shared = request
  shared.users++
  let released = false
  const release = () => {
    if (released) {
      return
    }
    released = true
    if (--shared.users === 0) {
      shared.controller.abort()
    }
  }
  signal.addEventListener('abort', release, { once: true })
  return shared.promise
    .then((uri) => (signal.aborted ? null : uri))
    .finally(() => {
      signal.removeEventListener('abort', release)
      release()
    })
}
