import { useWorkspaceExecutionHost } from '../../navigation/workspace-execution-host'
import { structuredAgentSessionPaneKey } from '../../../../src/shared/agent-session/view/structured-agent-session-projection'
import { mobileFileMediaMime } from '../media/mobile-file-media'
import type { MobileFilePreviewRouteParams } from './mobile-file-preview-route'
import { useShellSessionHandoff, type RouteHandoff } from '../../navigation/route-handoff'
import { stringifyRouteHref } from '../../navigation/route-href'
import { useSessionScreenHandlers } from '../../session/session-screen-handlers'
import { nextPaneIntent, SESSION_PANE_INTENT_PARAM } from '../../session/session-pane-intent'
import { useCallback, useState } from 'react'
import { useBackClaim } from '../../navigation/use-back-claim'

export type MobileFilePreviewBack = {
  confirmingDiscard: boolean
  /** Returns true when it handled the request, which is what a hardware back press reads. */
  requestBack: () => boolean
  stay: () => void
  discard: () => void
}

// Use ConfirmModal: React Native Web’s Alert.alert is a no-op, leaving Back with an unsaved draft unanswered.
// Claim Back through the platform seam; route handoff back asks the shell to pop the page’s native screen.
export function useMobileFilePreviewBack(options: {
  hasUnsavedDraft: boolean
  router: RouteHandoff
  previewParams: MobileFilePreviewRouteParams | null
  // Runs before leaving with a discarded draft, so it is not offered back later.
  onDiscard?: () => void
}): MobileFilePreviewBack {
  const { hasUnsavedDraft, onDiscard } = options
  const leave = useFilePreviewLeave(options.router, options.previewParams)
  const [asking, setAsking] = useState(false)
  const [askedAbout, setAskedAbout] = useState(hasUnsavedDraft)

  // Clear asking during render when the draft disappears; an effect would flash the old prompt and retaining the flag would reopen it on the next edit.
  if (askedAbout !== hasUnsavedDraft) {
    setAskedAbout(hasUnsavedDraft)
    if (!hasUnsavedDraft) {
      setAsking(false)
    }
  }

  const confirmingDiscard = asking && hasUnsavedDraft

  const requestBack = useCallback(() => {
    if (hasUnsavedDraft) {
      setAsking(true)
      return true
    }
    leave()
    return true
  }, [hasUnsavedDraft, leave])

  const stay = useCallback(() => setAsking(false), [])

  const discard = useCallback(() => {
    setAsking(false)
    onDiscard?.()
    leave()
  }, [leave, onDiscard])

  useBackClaim(requestBack)

  return { confirmingDiscard, requestBack, stay, discard }
}

function useFilePreviewLeave(router: RouteHandoff, params: MobileFilePreviewRouteParams | null) {
  const executionHost = useWorkspaceExecutionHost()
  const worktreeId = params?.originWorktreeId ?? params?.worktreeId
  const localSession = useSessionScreenHandlers(params?.hostId, worktreeId)
  const shell = useShellSessionHandoff()
  return useCallback(() => {
    if (
      !worktreeId ||
      !params?.nativeChatTab ||
      !params.nativeChatSession ||
      !mobileFileMediaMime(params.absolutePath ?? params.relativePath ?? '')?.startsWith('video/')
    ) {
      router.back()
      return
    }
    const href = stringifyRouteHref({
      pathname: '/h/[hostId]/session/[worktreeId]',
      params: {
        hostId: params.hostId,
        worktreeId,
        paneKey: structuredAgentSessionPaneKey(params.nativeChatTab, params.nativeChatSession),
        [SESSION_PANE_INTENT_PARAM]: nextPaneIntent(),
        ...(executionHost ? { executionHost } : {})
      }
    })
    if (!localSession && shell?.returns()) {
      shell.open(href)
    } else {
      router.dismissTo(href)
    }
  }, [executionHost, localSession, params, router, shell, worktreeId])
}
