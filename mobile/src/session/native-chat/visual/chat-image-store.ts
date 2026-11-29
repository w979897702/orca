import { processDeviceStore } from '../../../device-store/device-store'
import type { PageDeviceStore } from '../../../mobile-web-shell/bridge/page-storage/page-device-store'

export function chatImageStore(hostId: string): Pick<PageDeviceStore, 'read' | 'write'> {
  const store = processDeviceStore()
  return {
    read: (table, keys) => store.read(hostId, table, keys),
    write: (table, ops) => store.write(hostId, table, ops)
  }
}
