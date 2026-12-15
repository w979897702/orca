import { useAppStore } from '@/store'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import {
  matchPaletteExtraFields,
  type PaletteExtraSource
} from '@/components/cmd-j/palette-extra-results'

// WorkBoardPage 保留导航与草稿。只记录窗口内焦点，原生两栏的偏好始终独立。
let restoreFocus: WeakRef<HTMLElement> | null = null
export function rememberWorkFocus() {
  const active = document.activeElement
  if (active instanceof HTMLElement && active.closest('[data-work-board-workspace]')) {
    restoreFocus = new WeakRef(active)
  }
}
export function restoreWorkFocus() {
  const target = restoreFocus?.deref()
  restoreFocus = null
  if (target) {
    requestAnimationFrame(() => {
      if (
        target.isConnected &&
        !target.closest('[inert], [aria-hidden=true], [data-unfocused-split-group]') &&
        target.closest('[data-work-board-workspace]') &&
        !document.body.hasAttribute('data-modal-overlay-open')
      ) {
        target.focus({ preventScroll: true })
      }
    })
  }
}

export function switchShell(work: boolean, persist = false) {
  if (persist) {
    useAppStore.setState({ workFirstShell: work })
  }
  if (work) {
    appStoreActions.openWorkBoard()
  } else {
    rememberWorkFocus()
    appStoreActions.setActiveView('terminal')
  }
}
export function useShellCommand(query: string, visible: boolean): PaletteExtraSource | null {
  const t = useTranslate()
  const board = useAppStoreKey('activeView', (v) => v === 'work-board')
  if (!visible || !isMainWindow() || isWebClientLocation()) {
    return null
  }
  const title = board
    ? t('workFirst.native', 'Switch to native Orca view')
    : t('workFirst.back', 'Return to Task Center')
  const id = 'work-first-shell'
  const match = matchPaletteExtraFields(
    id,
    [
      { id: 'title', text: title, role: 'primary' },
      { id: 'alias', text: 'Orca Work Task Center', role: 'secondary' }
    ],
    query
  )
  if (query.trim() && !match) {
    return null
  }
  return {
    id,
    sectionLabel: (tr) => tr('workBoard.native.taskCenter', 'Task Center'),
    emptyQueryCap: 1,
    emptyQueryPlacement: 'first',
    typedPlacement: 'before-workspaces',
    leadsOnTie: true,
    results: [
      {
        id,
        title,
        titleRanges: match?.rangesByField.get('title') ?? [],
        rank: match?.rank ?? null,
        qualityClass: match?.qualityClass ?? null,
        lastActiveAt: null,
        order: 0,
        onSelect: () => switchShell(!board)
      }
    ]
  }
}
