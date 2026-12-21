import { clearFeedPreviewLayout, recordFeedPreviewLayout } from '../home/feed-preview-layout'
import { useCallback, useState, useRef } from 'react'
import { useFocusEffect, type useRouter } from 'expo-router'
import { keepNativeHostQueries } from '../query/native-query-persistence'
import { clearWorkProjection } from './use-clear-work-projection'
import { replaceEqualDeep, useQueryClient } from '@tanstack/react-query'
import * as onboarding from '../onboarding/mobile-onboarding-plan'
import { recomputeOn } from '../hooks/recompute-on'
import { loadHostCatalog } from '../host-catalog/host-store'
import type { HostCatalogEntry } from '../host-catalog/host-profile'
const EMPTY_HOST_CATALOG: HostCatalogEntry[] = []

export function useHomeCatalog(router: ReturnType<typeof useRouter>) {
  const cache = useQueryClient()
  // Null until a catalog read succeeds so callers can tell an unauthoritative empty list from zero paired desktops.
  const [loadedHostCatalog, setLoadedHostCatalog] = useState<HostCatalogEntry[] | null>(null)
  const hostCatalog = loadedHostCatalog ?? EMPTY_HOST_CATALOG
  const hostCatalogAuthoritative = loadedHostCatalog !== null
  // Until the catalog read lands, an empty list says nothing; a paired user must not see first-run.
  const [loadAttempt, retryCatalog] = useState(0)
  const [hostCatalogLoaded, setHostCatalogLoaded] = useState(false)
  const onboardingCheckedRef = useRef(false)
  // Drives the agent clock and Home's reads; Home stays mounted under other screens.
  const [homeFocused, setHomeFocused] = useState(false)
  useFocusEffect(
    useCallback(() => {
      let stale = false
      setHomeFocused(true)
      void recomputeOn([loadAttempt], loadHostCatalog)
        // A failed read proves nothing about the desktops; keep the ones already shown.
        .catch((): HostCatalogEntry[] | null => null)
        .then(async (catalog) => {
          if (stale) {
            return
          }
          if (!catalog) {
            setHostCatalogLoaded(true)
            return
          }
          for (const host of catalog) {
            if (host.credentialStatus === 'missing') {
              keepNativeHostQueries(cache, host.id)
              clearWorkProjection(cache, host.id)
            }
          }
          // An unchanged list keeps its identity, so focusing Home again redraws nothing.
          setLoadedHostCatalog((previous) =>
            previous === null ? catalog : replaceEqualDeep(previous, catalog)
          )
          if (catalog.length === 0) {
            clearFeedPreviewLayout()
          } else {
            recordFeedPreviewLayout({ computerCount: catalog.length })
          }
          if (catalog.length === 0 || onboardingCheckedRef.current) {
            setHostCatalogLoaded(true)
            return
          }
          onboardingCheckedRef.current = true
          const steps = await onboarding.loadMobileOnboardingSteps()
          if (!stale && !steps.length) {
            setHostCatalogLoaded(true)
          }
          if (!stale && steps.length > 0) {
            router.replace(onboarding.mobileOnboardingDestination(steps))
          }
        })
      return () => {
        stale = true
        setHomeFocused(false)
      }
    }, [router, loadAttempt, cache])
  )

  return {
    homeFocused,
    hostCatalog,
    hostCatalogAuthoritative,
    hostCatalogLoaded,
    setLoadedHostCatalog,
    retryCatalog: () => {
      setHostCatalogLoaded(false)
      retryCatalog((n) => n + 1)
    }
  }
}
