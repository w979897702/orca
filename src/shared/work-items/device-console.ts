export type ConsoleDevice = {
  key: string
  id: string
  name: string
  binding: string
  platform: 'android' | 'ios'
  kind: 'avd' | 'ios' | 'usb'
  alias: string
  serial?: string
  transport?: string
  online: boolean
  missing?: boolean
  model?: string
  version?: string
  favorite: boolean
  pool: boolean
  registered: boolean
  disableVulkan: boolean
  hue?: number
  works: { identifier: string; title: string }[]
  lease: { owner: string; workId: string; leaseId: string; createdAt: string } | null
}
export type DeviceIdentity = {
  uid: string | null
  did: string | null
  capabilities?: {
    commands: string[]
    navigation: { hostResumed: boolean; targets: { name: string }[] }
  }
}
export type DeviceInventory = { devices: ConsoleDevice[]; warnings: string[] }
