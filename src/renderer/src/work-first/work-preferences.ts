import { useSyncExternalStore } from 'react'

export type WorkPreference = 'warmup' | 'delivery' | 'quickDraft'
const event = 'orca:work-preferences'
function watch(notify: () => void) {
  window.addEventListener('storage', notify)
  window.addEventListener(event, notify)
  return () => {
    window.removeEventListener('storage', notify)
    window.removeEventListener(event, notify)
  }
}
export function useWorkPreference(key: WorkPreference) {
  return useSyncExternalStore(
    watch,
    () => window.localStorage.getItem(`orca.work.${key}`) !== 'off',
    () => false
  )
}
export function changeWorkPreference(key: WorkPreference, value: boolean) {
  window.localStorage.setItem(`orca.work.${key}`, value ? 'on' : 'off')
  window.dispatchEvent(new Event(event))
}
