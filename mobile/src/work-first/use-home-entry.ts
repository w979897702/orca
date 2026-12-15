import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useFocusEffect, useNavigation, usePathname } from 'expo-router'
import type { useMobileHomeData } from '../home/use-mobile-home-data'
import { decideEntry, entryState, stayHome, watchEntry } from './entry-decision'

export function useHomeEntry(data: ReturnType<typeof useMobileHomeData>) {
  const state = useSyncExternalStore(watchEntry, entryState, entryState)
  const navigation = useNavigation()
  const pathname = usePathname()
  const { hostCatalog, hostCatalogLoaded, hostCatalogAuthoritative, router } = data
  useEffect(() => {
    if (pathname !== '/' || !navigation.isFocused()) {
      return
    }
    if (state === 'entered_host') {
      return
    }
    if (state !== 'pending' || !hostCatalogLoaded || !hostCatalogAuthoritative) {
      return
    }
    const id = decideEntry(hostCatalog)
    if (id) {
      router.push(`/h/${encodeURIComponent(id)}`)
    }
  }, [
    state,
    pathname,
    navigation,
    hostCatalog,
    hostCatalogLoaded,
    hostCatalogAuthoritative,
    router
  ])
  useFocusEffect(
    useCallback(() => {
      if (entryState() === 'entered_host') {
        stayHome()
      }
    }, [])
  )
  return state !== 'stay_home'
}
