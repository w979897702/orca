import {
  committedTransaction,
  indexedDbConnection
} from '../../../../src/shared/storage/indexeddb-connection'

const CACHE_BYTES = 150 * 1024 * 1024
const MAX_ENTRY_BYTES = 128 * 1024 * 1024
const METADATA = 'resources'
const BLOBS = 'blobs'

export type CachedLocalHtmlResource = {
  key: string
  url: string
  responseUrl: string
  etag?: string
  contentType: string
  blob: Blob
  size: number
  lastAccessedAt: number
}
type Metadata = Omit<CachedLocalHtmlResource, 'blob'>

let open: ReturnType<typeof indexedDbConnection> | undefined
let storageUnavailable = false
const memory = new Map<string, CachedLocalHtmlResource>()
let memoryBytes = 0

function database() {
  return (open ??= indexedDbConnection(indexedDB, 'orca-local-html-preview', 1, (db) => {
    db.createObjectStore(METADATA, { keyPath: 'key' }).createIndex('byAccess', 'lastAccessedAt')
    db.createObjectStore(BLOBS)
  }))()
}

function fallBackToMemory(error: unknown) {
  if (!storageUnavailable) {
    console.warn('[local-html] IndexedDB 不可用，本次会话使用内存缓存', error)
  }
  storageUnavailable = true
}

function forgetMemoryEntry(key: string) {
  const previous = memory.get(key)
  if (previous) {
    memoryBytes -= previous.size
    memory.delete(key)
  }
}

export async function readLocalHtmlResource(
  key: string
): Promise<CachedLocalHtmlResource | undefined> {
  const held = memory.get(key)
  if (held) {
    memory.delete(key)
    held.lastAccessedAt = Date.now()
    memory.set(key, held)
    return held
  }
  if (storageUnavailable) {
    return undefined
  }
  try {
    const db = await database()
    const tx = db.transaction([METADATA, BLOBS], 'readwrite')
    const metadata = tx.objectStore(METADATA)
    const read: IDBRequest<Metadata | undefined> = metadata.get(key)
    const blob: IDBRequest<Blob | undefined> = tx.objectStore(BLOBS).get(key)
    const lastAccessedAt = Date.now()
    read.onsuccess = () => {
      if (read.result) {
        metadata.put({ ...read.result, lastAccessedAt })
      }
    }
    await committedTransaction(tx)
    if (read.result && blob.result) {
      return { ...read.result, blob: blob.result, lastAccessedAt }
    }
  } catch (error) {
    fallBackToMemory(error)
  }
  return undefined
}

export async function writeLocalHtmlResource(entry: CachedLocalHtmlResource): Promise<void> {
  forgetMemoryEntry(entry.key)
  if (!storageUnavailable) {
    try {
      const db = await database()
      const tx = db.transaction([METADATA, BLOBS], 'readwrite')
      const metadata = tx.objectStore(METADATA)
      const blobs = tx.objectStore(BLOBS)
      if (entry.size > MAX_ENTRY_BYTES) {
        metadata.delete(entry.key)
        blobs.delete(entry.key)
      } else {
        const { blob, ...record } = entry
        // 淘汰和写入共用事务；遍历索引只读元数据，命中时也不重写大 Blob。
        const oldestFirst: IDBRequest<Metadata[]> = metadata.index('byAccess').getAll()
        oldestFirst.onsuccess = () => {
          const others = oldestFirst.result.filter(({ key }) => key !== entry.key)
          let bytes = others.reduce((sum, item) => sum + item.size, entry.size)
          for (const item of others) {
            if (bytes <= CACHE_BYTES) {
              break
            }
            metadata.delete(item.key)
            blobs.delete(item.key)
            bytes -= item.size
          }
          metadata.put(record)
          blobs.put(blob, entry.key)
        }
      }
      await committedTransaction(tx)
      return
    } catch (error) {
      fallBackToMemory(error)
    }
  }
  if (entry.size > MAX_ENTRY_BYTES) {
    return
  }
  memory.set(entry.key, entry)
  memoryBytes += entry.size
  for (const key of memory.keys()) {
    if (memoryBytes <= CACHE_BYTES) {
      break
    }
    forgetMemoryEntry(key)
  }
}
