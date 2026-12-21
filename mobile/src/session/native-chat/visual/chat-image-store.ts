import type { PageDeviceStore } from '../../../mobile-web-shell/bridge/page-storage/page-device-store'

// 聊天行和内存缓存不依赖原生文件系统，实际读写磁盘时才加载。
async function deviceStore() {
  const { processDeviceStore } = await import('../../../device-store/device-store')
  return processDeviceStore()
}

export function chatImageStore(hostId: string): Pick<PageDeviceStore, 'read' | 'write'> {
  return {
    read: async (table, keys) => (await deviceStore()).read(hostId, table, keys),
    write: async (table, ops) => (await deviceStore()).write(hostId, table, ops)
  }
}
