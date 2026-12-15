import type { PersistedUIState } from '../../../shared/orca-profiles/persisted-ui-state-types'
import type { AppState } from '@/store/types'
import { sanitizeHydratedActiveView } from '@/store/slices/ui/ui-slice-hydration-sanitizers'

export function hydrateWorkPreferences(
  ui: PersistedUIState,
  s: AppState,
  source: 'sync' | 'startup' | 'startup-fallback',
  web: boolean
) {
  const activeView =
    source === 'sync' ||
    (source === 'startup' &&
      !s.persistedUIReady &&
      (s.activeView !== 'terminal' || !!s.activeWorktreeId || !!s.activePendingCreationId))
      ? s.activeView
      : sanitizeHydratedActiveView(ui.activeView, web)
  return {
    activeView,
    workFirstShell: ui.workFirstShell !== false,
    workDrawerOpen: ui.workDrawerOpen === true,
    workDrawerSection: ui.workDrawerSection === 'code' ? ('code' as const) : ('task' as const),
    rightSidebarWidthChosen: ui.rightSidebarWidthChosen === true
  }
}
