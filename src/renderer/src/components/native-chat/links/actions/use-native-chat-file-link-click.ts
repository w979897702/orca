import { useCallback, useContext, useMemo, type RefObject } from 'react'
import type { CommentMarkdownLinkClickHandler } from '@/components/comment-markdown/comment-markdown-element-renderers'
import type { LinkActionRequest } from '@/components/link-actions/link-action-request'
import { openDetectedFilePath } from '@/components/terminal-pane/links/files/terminal-file-open-routing'
import {
  mapTerminalFilePath,
  terminalLinkWslDistro
} from '@/components/terminal-pane/host-files/terminal-file-path-mapping'
import type { ExplicitFileOpenDestination } from '@/components/terminal-pane/links/files/terminal-file-open-failure'
import { isHtmlFilePath } from '@/components/terminal-pane/links/files/local-html-file-destinations'
import { canShowWorkspaceFileBrowserAction } from '@/lib/browser/documents/file-preview'
import { editorChangedFileView } from '@/lib/files/open/changed-file-view'
import type { AppState } from '@/store/types'
import { isTerminalLinkActionActivation } from '@/components/terminal-pane/links/gestures/terminal-link-activation'
import { useAppStore } from '../../../../store/index'
import { routeNativeChatHref } from '../../../../../../shared/native-chat/file-access/native-chat-href-routing'
import { translate } from '@/i18n/i18n'
import { NativeChatWorkBoardContext } from './native-chat-link-click-context'
import { resolveNativeChatFileLink } from './native-chat-file-link'
import type { NativeChatFileLinkContext } from './native-chat-file-link-context'
import { nativeChatPlainLinkClickBehavior } from './native-chat-link-click-behavior'
import {
  showFileLinkUnresolvedToast,
  showFileOrcaBrowserOpenFailureToast
} from './native-chat-file-link-toasts'
import {
  nativeChatFileLinkActions,
  nativeChatFileOpenDeps
} from './native-chat-link-target-actions'
import {
  nativeChatLinkRoot,
  nativeChatVideoLinkRoute,
  openNativeChatVideoLink,
  withVideoPrimary
} from '../../media/notes/video/native-chat-video-link'

/** An explicit open button's actions on chat file hrefs; undefined where the chat cannot open files. */
export type NativeChatFileOpener = {
  worktreeId: string
  /** The chat's working directory, which file names are shown relative to. */
  worktreePath: string
  /** The href's absolute path in this chat's workspace, or null when it does not resolve. */
  resolvePath: (href: string) => string | null
  /** Where an explicit open of the href goes right now: a page the Orca Browser can show, rendered Markdown, else the editor. */
  destinationFor: (href: string) => ExplicitFileOpenDestination
  /** Opens at exactly `destination`, ignoring link-click settings; a browser failure toasts, never the editor. */
  open: (href: string, options: { destination: ExplicitFileOpenDestination }) => void
}

export function nativeChatExplicitFileDestination(
  state: AppState,
  worktreeId: string,
  absolutePath: string
): ExplicitFileOpenDestination {
  // Mirror the router: only .html/.htm go to a browser, and only where this workspace can show one.
  if (
    isHtmlFilePath(absolutePath) &&
    canShowWorkspaceFileBrowserAction(state, worktreeId, absolutePath)
  ) {
    return 'orca-browser'
  }
  // Chat opens files to read them, so Markdown opens rendered rather than in the user's editor view.
  return editorChangedFileView(absolutePath) === 'markdown' ? 'markdown-preview' : 'editor'
}

function createNativeChatExplicitFileOpener(
  context: NativeChatFileLinkContext,
  workBoard: boolean
): NativeChatFileOpener {
  return {
    worktreeId: context.worktreeId,
    worktreePath: context.worktreePath,
    resolvePath: (href) => resolveNativeChatFileLink(href, context)?.absolutePath ?? null,
    destinationFor: (href) => {
      const target = resolveNativeChatFileLink(href, context)
      return target
        ? nativeChatExplicitFileDestination(
            useAppStore.getState(),
            context.worktreeId,
            target.absolutePath
          )
        : 'editor'
    },
    open: (href, { destination }) =>
      openNativeChatFileHref(
        href,
        context,
        workBoard ? { openWithSystemDefault: 'required' } : { explicitDestination: destination }
      )
  }
}

export function useNativeChatExplicitFileOpener(
  context: NativeChatFileLinkContext | null
): NativeChatFileOpener | undefined {
  const workBoard = useContext(NativeChatWorkBoardContext)
  return useMemo(
    () => (context ? createNativeChatExplicitFileOpener(context, workBoard) : undefined),
    [context, workBoard]
  )
}

export function openNativeChatFileHref(
  href: string | undefined,
  context: NativeChatFileLinkContext,
  options: {
    openWithSystemDefault?: boolean | 'required'
    explicitDestination?: ExplicitFileOpenDestination
  }
): void {
  const route = routeNativeChatHref(href)
  if (route.kind !== 'file') {
    return
  }
  const target = resolveNativeChatFileLink(href, context)
  if (!target) {
    showFileLinkUnresolvedToast(route.pathText)
    return
  }
  openDetectedFilePath(target.absolutePath, target.line, target.column, {
    ...nativeChatFileOpenDeps(target, context),
    openWithSystemDefault: options.openWithSystemDefault ?? false,
    ...(options.explicitDestination
      ? {
          explicitDestination: options.explicitDestination,
          onBrowserOpenFailure: () => showFileOrcaBrowserOpenFailureToast(target.absolutePath)
        }
      : {})
  })
}

/** Honor terminal link-click settings: plain-click popover, modifier opens in Orca, Shift uses the default app. */
export function useNativeChatFileLinkClick(
  context: NativeChatFileLinkContext | null,
  request?: (request: LinkActionRequest) => void,
  rootRef?: RefObject<HTMLElement | null>
): CommentMarkdownLinkClickHandler | undefined {
  const workBoard = useContext(NativeChatWorkBoardContext)
  const openFileLink = useCallback<CommentMarkdownLinkClickHandler>(
    (event, href) => {
      if (!context) {
        return
      }
      const route = routeNativeChatHref(href)
      if (route.kind !== 'file') {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      const state = useAppStore.getState()
      const behavior = isTerminalLinkActionActivation(event)
        ? nativeChatPlainLinkClickBehavior(state.settings)
        : 'open'
      if (behavior === 'none') {
        return
      }
      const anchor = event.currentTarget
      const chatRoot = nativeChatLinkRoot(anchor)
      const openDefault = (): void =>
        openNativeChatFileHref(href, context, {
          openWithSystemDefault: workBoard ? 'required' : event.shiftKey
        })
      const openInEditor = (): void =>
        openNativeChatFileHref(href, context, { explicitDestination: 'editor' })
      const resolved = resolveNativeChatFileLink(href, context)
      // The path on this computer, as the editor route maps it (a WSL worktree's POSIX path).
      const videoPath = !resolved
        ? null
        : mapTerminalFilePath(
            resolved.absolutePath,
            context.worktreePath,
            terminalLinkWslDistro(undefined, context.runtimeEnvironmentId)
          )
      // A video opens where notes can be made on its frames; Shift keeps the default app.
      const videoRoute =
        videoPath && !event.shiftKey
          ? nativeChatVideoLinkRoute(state, {
              absolutePath: videoPath,
              worktreeId: context.worktreeId,
              knownLocalSession: workBoard,
              runtimeEnvironmentId: context.runtimeEnvironmentId
            })
          : null
      const openVideo = (): boolean =>
        videoPath !== null &&
        openNativeChatVideoLink({
          route: videoRoute,
          absolutePath: videoPath,
          root: chatRoot,
          anchor,
          openInEditor: workBoard ? openInEditor : openDefault,
          openFallback: openDefault
        })
      if (behavior === 'open' || !request) {
        if (!openVideo()) {
          openDefault()
        }
        return
      }
      const target = resolved
      if (!target) {
        showFileLinkUnresolvedToast(route.pathText)
        return
      }
      // A keyboard-activated link has no pointer position; anchor under the link instead.
      const keyboardAnchor = event.detail === 0 ? anchor.getBoundingClientRect() : null
      const actions = nativeChatFileLinkActions(target, context)
      if (workBoard) {
        const systemAction = {
          label: translate(
            'auto.components.terminal.pane.TerminalLinkActionPopover.openWithDefaultApp',
            'Open with default app'
          ),
          run: openDefault
        }
        actions.primary = {
          label:
            videoRoute === 'notes'
              ? translate(
                  'auto.components.terminal.pane.TerminalLinkActionPopover.openFile',
                  'Open file'
                )
              : systemAction.label,
          run: openDefault
        }
        actions.alternate = videoRoute === 'notes' ? systemAction : undefined
        actions.secondaryActions = [
          {
            label: translate('components.native-chat.notes.openInEditor', 'Open in editor'),
            run: openInEditor
          },
          ...(actions.secondaryActions ?? [])
        ]
      }
      request({
        anchorX: keyboardAnchor?.left ?? event.clientX,
        anchorY: keyboardAnchor?.bottom ?? event.clientY,
        restoreFocus: () =>
          (anchor.isConnected ? anchor : rootRef?.current)?.focus({ preventScroll: true }),
        ...withVideoPrimary(actions, videoRoute, openVideo)
      })
    },
    [context, request, rootRef, workBoard]
  )
  return context ? openFileLink : undefined
}
