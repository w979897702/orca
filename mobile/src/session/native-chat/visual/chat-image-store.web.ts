import { readPageDeviceStore } from '../../../mobile-web-shell/bridge/page-storage/page-device-store'

export function chatImageStore(_hostId: string) {
  const store = readPageDeviceStore()
  return store?.available() ? store : null
}
