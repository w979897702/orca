import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import {
  DEVICE_STORE_MAX_VALUE_LENGTH,
  decodeDeviceStoreValue,
  encodeDeviceStoreValue
} from '../../../device-store/device-store-value-codec'
import { chatImageStore } from './chat-image-store'

const maxChunks = 40
const hash = (value: string) => bytesToHex(sha256(value))
const manifestKey = (identity: string) => 'chat-image-v1:' + hash(identity)
const chunkKey = (bytes: string) => 'chat-image-bytes:' + hash(bytes)

export async function loadChatImage(hostId: string, identity: string): Promise<string | null> {
  const store = chatImageStore(hostId)
  if (!store) {
    return null
  }
  const result = await store.read('cache', [manifestKey(identity)])
  const raw = result.status === 'ok' && result.values[0]
  const meta = raw && decodeDeviceStoreValue(raw)
  if (
    !meta ||
    typeof meta !== 'object' ||
    !('header' in meta) ||
    typeof meta.header !== 'string' ||
    !/^data:image\/[\w.+-]+;base64,$/i.test(meta.header) ||
    !('keys' in meta) ||
    !Array.isArray(meta.keys) ||
    !meta.keys.length ||
    meta.keys.length > maxChunks ||
    !meta.keys.every(
      (k: unknown) => typeof k === 'string' && /^chat-image-bytes:[a-f0-9]{64}$/.test(k)
    )
  ) {
    return null
  }
  const parts = await store.read('cache', meta.keys)
  return parts.status === 'ok' &&
    parts.values.length === meta.keys.length &&
    parts.values.every(Boolean)
    ? meta.header + parts.values.join('')
    : null
}

export async function saveChatImage(hostId: string, identity: string, uri: string): Promise<void> {
  const store = chatImageStore(hostId)
  const start = uri.indexOf(',') + 1
  if (!store || !start || uri.length - start > DEVICE_STORE_MAX_VALUE_LENGTH * maxChunks) {
    return
  }
  const chunks = []
  for (let at = start; at < uri.length; at += DEVICE_STORE_MAX_VALUE_LENGTH) {
    const value = uri.slice(at, at + DEVICE_STORE_MAX_VALUE_LENGTH)
    chunks.push({ key: chunkKey(value), value })
  }
  // 先写不可变的图片分块，再发布索引；被清理的分块按未命中处理。
  if ((await store.write('cache', chunks)).written) {
    await store.write('cache', [
      {
        key: manifestKey(identity),
        value: encodeDeviceStoreValue({
          header: uri.slice(0, start),
          keys: chunks.map((part) => part.key)
        })
      }
    ])
  }
}
