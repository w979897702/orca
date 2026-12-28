import { readPageDeviceStore } from '../../mobile-web-shell/bridge/page-storage/page-device-store'
import { mobileFileStatRead } from '../media/mobile-file-media-download'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import {
  previewStoreKey,
  readWorkspacePreview,
  saveWorkspacePreview
} from './workspace-preview-store'

import {
  isWindowsAbsolutePathLike,
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../src/shared/file-access/cross-platform-path'
import { translate } from '../../i18n/mobile-i18n'
import { routeMarkdownHref } from '../../components/markdown/links/markdown-href-routing'
import type { MobileFilePreviewRpcSender } from '../preview/mobile-file-preview-operations'
import { loadMobileFilePreview } from '../preview/mobile-file-preview-request'
import { classifyMobileArtifact } from '../preview/mobile-artifact-kind'
import { svgMarkupDataUri } from '../../../../src/shared/file-preview/svg-document'
import * as z from 'zod'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

// The shell refuses network requests, so the host fetches remote images and returns their bytes.
const remoteImageRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'linkPreview.image-or-skip',
    method: 'linkPreview.image',
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'link-preview-image',
      z.object({ dataUri: z.string().startsWith('data:image/').nullable() })
    )
  })
)

// Absolute paths leave the workspace; an external-file tab's document has no workspace images.
function isOutsideWorkspace(path: string): boolean {
  return (
    /^file:/i.test(path) ||
    /^[\\/]/.test(path) ||
    isWindowsAbsolutePathLike(path) ||
    path.includes('\0')
  )
}

export async function loadMarkdownPreviewImage(
  client: MobileFilePreviewRpcSender | null,
  worktreeId: string,
  documentPath: string,
  href: string,
  hostScope: string
): Promise<string> {
  if (/^https?:\/\//i.test(href)) {
    if (!client) {
      throw new Error('Waiting for host…')
    }
    const result = remoteImageRead.interpret(await remoteImageRead.request(client, { url: href }))
    if (result.accepted && result.value.dataUri) {
      return result.value.dataUri
    }
    throw new Error(translate('files.markdownPreviewImage.loadFailed', 'Unable to load image'))
  }
  // Ignore #L1 on images, but preserve internal file links that start with #.
  const local = href.trim()
  const suffix = local.search(/[?#]/)
  const sourcePath = suffix > 0 ? local.slice(0, suffix).trimEnd() : local
  // Escape stray percent signs so the router can still decode %23 and other escapes together.
  const encoded = sourcePath.startsWith('#')
    ? sourcePath
    : sourcePath.replace(/%(?![\da-f]{2})/gi, '%25')
  const link = routeMarkdownHref(encoded)
  if (link.kind !== 'file') {
    throw new Error('Unsupported image location')
  }
  // Invalid UTF-8 leaves the URL untouched. Avoid decoding a valid %2523 twice.
  const path = link.pathText === encoded ? sourcePath.replaceAll('%23', '#') : link.pathText
  // GitHub reads a path such as /assets/logo.png from the repository root, not the disk root.
  // A file: or sandbox: URL also routes to such a path, but names the disk root.
  const fromRoot = href.startsWith('/') && /^\/(?![\\/])/.test(path)
  const target = fromRoot ? `.${path}` : path
  if (isOutsideWorkspace(target) || isOutsideWorkspace(documentPath)) {
    throw new Error('Image must be inside this workspace')
  }
  const source = documentPath.replaceAll('\\', '/')
  const directory = fromRoot ? '' : source.slice(0, source.lastIndexOf('/') + 1)
  const relativePath = relativePathInsideRoot(
    '/workspace',
    resolveRuntimePath(`/workspace/${directory}`, target)
  )
  const artifactKind = relativePath ? classifyMobileArtifact(relativePath) : null
  if (!relativePath || (artifactKind !== 'image' && artifactKind !== 'vector')) {
    throw new Error('Unsupported image location')
  }
  const key = previewStoreKey(hostScope, worktreeId, relativePath)
  const store = readPageDeviceStore()
  if (!client) {
    const held = store && (await readWorkspacePreview(store, key))
    if (held) {
      return held.value
    }
    throw new Error('Waiting for host…')
  }
  let pending = downloads.get(client)
  if (!pending) {
    pending = new Map()
    downloads.set(client, pending)
  }
  const existing = pending.get(key)
  if (existing) {
    return existing
  }
  const task = (async () => {
    if (!store?.available()) {
      return readImage(client, worktreeId, relativePath)
    }
    const params = { worktree: 'id:' + worktreeId, relativePath }
    const stat = () => mobileFileStatRead.request(client, params, { failWhenDisconnected: true })
    const reply = await stat()
    if (!reply.ok) {
      if (isMobileMethodUnavailableError(reply.error.code, reply.error.message)) {
        return readImage(client, worktreeId, relativePath)
      }
      if (
        /enoent|no such file|not found|forbidden|eacces|permission denied/i.test(
          reply.error.code + ' ' + reply.error.message
        )
      ) {
        await store.write('cache', [{ key, value: null }])
      }
      throw new Error(reply.error.message)
    }
    const version = fileVersion(mobileFileStatRead.interpret(reply))
    const held = await readWorkspacePreview(store, key)
    if (held?.version === version) {
      return held.value
    }
    if (held) {
      await store.write('cache', [{ key, value: null }])
    }
    const value = await readImage(client, worktreeId, relativePath)
    const after = await stat()
    if (after.ok && fileVersion(mobileFileStatRead.interpret(after)) === version) {
      await saveWorkspacePreview(store, key, version, value)
    }
    return value
  })().finally(() => pending.delete(key))
  pending.set(key, task)
  return task
}
const downloads = new WeakMap<MobileFilePreviewRpcSender, Map<string, Promise<string>>>()
async function readImage(
  client: MobileFilePreviewRpcSender,
  worktreeId: string,
  relativePath: string
) {
  const result = await loadMobileFilePreview(client, worktreeId, relativePath)
  if (result.status === 'ready' && result.kind === 'image') {
    return result.dataUri
  }
  if (result.status === 'ready' && result.kind === 'svg' && !result.truncated) {
    return svgMarkupDataUri(result.content)
  }
  throw new Error(
    'message' in result
      ? result.message
      : translate('files.markdownPreviewImage.loadFailed', 'Unable to load image')
  )
}

function fileVersion(stat: { mtime: number; size: number; ctime?: number }) {
  return JSON.stringify([stat.size, stat.mtime, stat.ctime])
}
