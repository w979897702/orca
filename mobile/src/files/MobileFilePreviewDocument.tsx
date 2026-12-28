import { MOBILE_STAGED_FILE_SAVE_RUNTIME_CAPABILITY } from '../../../src/shared/file-write/staged-file-save'
import { previewError, type MobileFilePreviewResult } from './preview/mobile-file-preview-response'
import { workspaceMarkdownCopy } from './markdown/workspace-markdown-copy'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { translate } from '../i18n/mobile-i18n'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import { useWorkspaceRouteHandoff } from '../navigation/workspace-route-handoff'
import { getWorktreeLabel } from '../worktree/row-presentation/worktree-label'
import { useWorkspaceClient } from '../worktree/execution-hosts/use-workspace-client'
import { useMobileFilePreviewLoad } from './preview/use-mobile-file-preview-load'
import { useMobileFilePreviewRetry } from './preview/use-mobile-file-preview-retry'
import { loadMobileFilePreview } from './preview/mobile-file-preview-request'
import { MobileFilePreviewDiscardModal } from './preview/MobileFilePreviewDiscardModal'
import { TransientToast, useTransientToast } from '../components/feedback/TransientToast'
import { MobileFilePreviewBody } from './preview/MobileFilePreviewBody'
import { usePreviewSourceMode } from './preview/documents/MobilePreviewSourceTabs'
import { MobileFilePreviewHeader } from './preview/MobileFilePreviewHeader'
import { useMobileFilePreviewShare } from './preview/use-mobile-file-preview-share'
import {
  displayNameFromPreviewPath,
  type MobileFilePreviewRouteState
} from './preview/mobile-file-preview-route'
import { previewSourceFromRoute, sourceKeyForPreview } from './preview/mobile-file-preview-source'
import { normalizeMobileFilePreviewLineColumn } from './preview/mobile-file-preview-line-column'
import {
  hasUnsavedMobileFilePreviewDraft,
  isEditableMobileFilePreview,
  previewWithSavedText,
  shouldKeepDirtyDraftOnPreviewLoadResult
} from './preview/mobile-file-preview-editability'
import { MOBILE_FILE_WRITE_RUNTIME_CAPABILITY } from '../../../src/shared/file-write/file-write-disk-precondition'
import { useRouteCapability } from '../worktree/execution-hosts/use-route-capability'
import { useMobileFilePreviewSave } from './preview/use-mobile-file-preview-save'
import { MobileFilePreviewConflictBar } from './preview/MobileFilePreviewConflictBar'
import { filePreviewStylesSheet } from './preview/mobile-file-preview-styles'
import { useMobileFilePreviewBack } from './preview/use-mobile-file-preview-back'
import {
  filePreviewEditDraftKey,
  MobileFilePreviewEditDraft
} from './preview/MobileFilePreviewEditDraft'
import { dropDocumentEditDraft } from '../drafts/document-edit-draft-rows'
import { useThemedStyles } from '../theme/themed-styles'

type Props = {
  route: MobileFilePreviewRouteState
  routeKey: string
}

export function MobileFilePreviewDocument({ route, routeKey }: Props) {
  const styles = useThemedStyles(filePreviewStylesSheet)
  const t = useMobileTranslation()
  const executionHost = useWorkspaceExecutionHost()
  // Use the shared route handoff to keep this screen within the bundle asset budget.
  const router = useWorkspaceRouteHandoff()
  const previewParams = route.ok ? route.params : null
  const { client, state: connState } = useWorkspaceClient(previewParams?.hostId)
  const [preview, setPreview] = useState<MobileFilePreviewResult>(() =>
    route.ok
      ? { status: 'loading', message: t('files.filePreviewScreen.loading', 'Loading preview...') }
      : previewError(route.message)
  )
  const draftSourceKeyRef = useRef<string | null>(null)
  const routePreviewSource = useMemo(
    () => (previewParams ? previewSourceFromRoute(previewParams) : null),
    [previewParams]
  )
  const [previewSource, setPreviewSource] = useState(routePreviewSource)
  const previewSourceKey = useMemo(() => sourceKeyForPreview(previewSource), [previewSource])
  const routePreviewSourceKey = useMemo(
    () => sourceKeyForPreview(routePreviewSource),
    [routePreviewSource]
  )
  const routeRef = useRef(route)
  const previewSourceKeyRef = useRef(previewSourceKey)
  // Grant-only refreshes keep the source key, so loads read the source here instead of re-running.
  const previewSourceRef = useRef(previewSource)
  const previewLoadRevisionRef = useRef(0)
  const lineColumn = useMemo(
    () =>
      previewParams
        ? normalizeMobileFilePreviewLineColumn(previewParams.line, previewParams.column)
        : null,
    [previewParams]
  )

  // 同一文件重渲染时保留已刷新的终端附件授权。
  const [seededRouteSourceKey, setSeededRouteSourceKey] = useState(routePreviewSourceKey)
  if (seededRouteSourceKey !== routePreviewSourceKey) {
    setSeededRouteSourceKey(routePreviewSourceKey)
    setPreviewSource(routePreviewSource)
  }

  useEffect(() => {
    routeRef.current = route
    previewSourceKeyRef.current = previewSourceKey
    previewSourceRef.current = previewSource
  })

  const routeSupportsStagedSaves = useRouteCapability(MOBILE_STAGED_FILE_SAVE_RUNTIME_CAPABILITY)
  const routeWritesFiles = useRouteCapability(MOBILE_FILE_WRITE_RUNTIME_CAPABILITY)
  const [editRequested, setEditRequested] = useState(false)
  const isArtifact = previewSource?.source === 'terminalArtifact'
  const canEdit =
    previewSource !== null &&
    isEditableMobileFilePreview(
      preview,
      previewSource.source === 'terminalArtifact'
        ? previewSource.readOnly === true
        : !routeWritesFiles
    )
  // Artifacts open in the editor; workspace files open to read, and edit on request.
  const isMarkdownPreview = preview.status === 'ready' && preview.kind === 'markdown'
  const editing = canEdit && ((isArtifact && !isMarkdownPreview) || editRequested)
  const draftLoaded = draftSourceKeyRef.current === previewSourceKey
  const onSaved = useCallback((fileText: string, draftUnchanged: boolean) => {
    setPreview((current) => previewWithSavedText(current, fileText))
    // Typing during the save keeps the editor open on the newer draft.
    if (draftUnchanged) {
      setEditRequested(false)
    }
  }, [])
  const {
    draftContent,
    setDraftContent,
    savedContent,
    draftContentRef,
    savedContentRef,
    conflict,
    saveError,
    setSaveError,
    saving,
    acceptLoaded,
    revertDraft,
    save
  } = useMobileFilePreviewSave({
    client,
    source: previewSource,
    supportsStagedSave: routeSupportsStagedSaves,
    canWrite: editing && draftLoaded,
    onSourceRefreshed: setPreviewSource,
    onSaved
  })

  const loadPreview = useCallback(async () => {
    const revision = ++previewLoadRevisionRef.current
    const loadRoute = routeRef.current
    const loadSourceKey = previewSourceKey
    const loadSource = previewSourceRef.current
    const isCurrent = () =>
      revision === previewLoadRevisionRef.current && previewSourceKeyRef.current === loadSourceKey
    if (!loadRoute.ok || !loadSource || loadSourceKey !== routePreviewSourceKey) {
      setPreview(previewError(loadRoute.ok ? '' : loadRoute.message))
      return
    }
    const preserveDirtyDraft =
      draftSourceKeyRef.current === previewSourceKey &&
      draftContentRef.current !== savedContentRef.current
    const copy = workspaceMarkdownCopy(
      JSON.stringify([loadRoute.params.hostId, executionHost]),
      loadSource
    )
    if (!client || connState !== 'connected') {
      if (preserveDirtyDraft) {
        setSaveError(translate('common.waitingForHost', 'Waiting for host…'))
        return
      }
      const held = connState !== 'auth-failed' && (await copy?.read())
      if (!isCurrent()) {
        return
      }
      if (held) {
        setPreview(held)
        return
      }
      setPreview({
        status: 'waiting',
        message: translate('common.waitingForHost', 'Waiting for host…'),
        reconnect: true
      })
      return
    }
    if (!preserveDirtyDraft) {
      setPreview({
        status: 'loading',
        message: translate('files.filePreviewScreen.loading', 'Loading preview...')
      })
    }
    setSaveError('')
    try {
      const result = await loadMobileFilePreview(client, loadSource, undefined, {
        isCurrent,
        onTerminalArtifactSourceRefreshed: (source) => {
          if (isCurrent()) {
            previewSourceRef.current = source
            setPreviewSource(source)
          }
        },
        refreshGrant: true
      })
      if (!isCurrent()) {
        return
      }
      if (shouldKeepDirtyDraftOnPreviewLoadResult(preserveDirtyDraft, result)) {
        setSaveError(result.message)
        return
      }
      // A refreshed preview can become truncated or binary while this editor owns a dirty draft.
      if (preserveDirtyDraft) {
        return
      }
      void copy?.update(result)
      const loadedContent =
        result.status === 'ready' && result.kind !== 'image' && result.kind !== 'media'
          ? result.content
          : result.status === 'empty'
            ? ''
            : null
      if (loadedContent !== null) {
        acceptLoaded(loadedContent)
        draftSourceKeyRef.current = previewSourceKey
      }
      setPreview(result)
    } catch (err) {
      if (!isCurrent()) {
        return
      }
      const message = err instanceof Error ? err.message : null
      if (preserveDirtyDraft) {
        setSaveError(
          message ?? translate('files.filePreviewScreen.loadFailed', 'Unable to load preview')
        )
        return
      }
      setPreview(previewError(message ?? ''))
    }
  }, [
    acceptLoaded,
    client,
    connState,
    draftContentRef,
    previewSourceKey,
    routePreviewSourceKey,
    executionHost,
    savedContentRef,
    setSaveError
  ])

  useMobileFilePreviewLoad(routeKey, preview, loadPreview, previewLoadRevisionRef)

  const retry = useMobileFilePreviewRetry(previewParams?.hostId, preview, connState, loadPreview)

  const displayPath =
    previewParams?.source === 'terminalArtifact'
      ? (previewParams.absolutePath ?? '')
      : (previewParams?.relativePath ?? '')
  const title = previewParams?.name ?? displayNameFromPreviewPath(displayPath)
  const worktreeLabel = getWorktreeLabel(
    previewParams?.worktreeName,
    previewParams?.worktreeId ?? '',
    t
  )
  const [previewMode, setPreviewMode] = usePreviewSourceMode(displayPath, lineColumn?.line)
  const insets = useSafeAreaInsets()
  const { message: toast, showToast } = useTransientToast()
  const worktreeId = previewSource?.source === 'worktree' ? previewSource.worktreeId : undefined
  const share = useMobileFilePreviewShare(previewSourceKey, worktreeId, title, displayPath)
  const canSave = editing && draftLoaded && draftContent !== savedContent
  const hasUnsavedDraft = hasUnsavedMobileFilePreviewDraft({
    draftSourceKey: draftSourceKeyRef.current,
    previewSourceKey,
    draftContent,
    savedContent
  })

  // Unmount retires pending saves; a refused back keeps the document and its save alive.
  const editDraftKey = filePreviewEditDraftKey(previewSource, previewParams?.hostId, executionHost)
  const dropEditDraft = () => editDraftKey && dropDocumentEditDraft(editDraftKey)
  const { confirmingDiscard, requestBack, stay, discard } = useMobileFilePreviewBack({
    hasUnsavedDraft,
    router,
    previewParams,
    onDiscard: dropEditDraft
  })
  // Reload, once confirmed, drops the draft for what disk holds now.
  const reloadFromDisk = () => {
    revertDraft()
    dropEditDraft()
    void loadPreview()
  }

  return (
    <View style={styles.container}>
      <MobileFilePreviewHeader
        title={title}
        subtitle={previewParams ? worktreeLabel : undefined}
        params={previewParams}
        client={client}
        source={previewSource}
        displayPath={displayPath}
        preview={preview}
        share={share}
        editing={editing}
        canEdit={canEdit}
        isArtifact={isArtifact}
        canSave={canSave}
        saving={saving}
        hasConflict={conflict !== null}
        draftContent={draftContent}
        hasUnsavedDraft={hasUnsavedDraft}
        previewMode={previewMode}
        onPreviewModeChange={setPreviewMode}
        onBack={requestBack}
        onEdit={() => setEditRequested(true)}
        onSave={() => void save('save')}
        showToast={showToast}
      />
      <MobileFilePreviewBody
        preview={preview}
        imageHostScope={JSON.stringify([previewParams?.hostId, executionHost])}
        connected={connState === 'connected'}
        client={client}
        worktreeId={previewSource?.source === 'worktree' ? previewSource.worktreeId : undefined}
        relativePath={displayPath}
        title={title || t('files.filePreviewScreen.fileTitle', 'File')}
        editable={editing}
        previewMode={previewMode}
        draftContent={draftContent}
        saveError={saveError}
        lineColumn={lineColumn}
        onDraftChange={setDraftContent}
        onImageError={() =>
          setPreview({
            status: 'error',
            message: t('files.filePreviewScreen.loadFailed', 'Unable to load preview'),
            reconnect: false
          })
        }
        onRetry={retry}
        onTerminalArtifactSourceRefreshed={(source) => {
          previewSourceRef.current = source
          setPreviewSource(source)
        }}
        linkParams={previewParams}
        onOpenFileFailed={showToast}
      />
      <MobileFilePreviewEditDraft
        draftKey={editDraftKey}
        base={draftLoaded ? savedContent : null}
        editable={canEdit}
        live={draftContent}
        onRestore={(content) => {
          setDraftContent(content)
          setEditRequested(true)
        }}
        fallback={
          conflict && editing ? (
            <MobileFilePreviewConflictBar
              hostId={previewParams?.hostId ?? ''}
              conflict={conflict}
              saving={saving}
              onReload={reloadFromDisk}
              onOverwrite={() => void save('overwrite')}
            />
          ) : null
        }
      />
      <TransientToast message={toast} bottomInset={insets.bottom} />
      <MobileFilePreviewDiscardModal
        visible={confirmingDiscard}
        saving={saving}
        onConfirm={discard}
        onCancel={stay}
      />
    </View>
  )
}
