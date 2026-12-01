import { chatImageStore } from '../../session/native-chat/visual/chat-image-store'
import {
  previewStoreKey,
  readWorkspacePreview,
  saveWorkspacePreview
} from '../markdown/workspace-preview-store'
import { classifyMobileArtifact } from '../preview/mobile-artifact-kind'
import type { MobileFilePreviewRpcSender } from '../preview/mobile-file-preview-operations'
import {
  loadMobileFilePreview,
  type MobileFilePreviewSource
} from '../preview/mobile-file-preview-request'
import type { MobileFilePreviewResult } from '../preview/mobile-file-preview-response'
import { artifactStat, mobileFileStatRead } from './mobile-file-media-download'

export async function loadChatMediaPreview(
  client: MobileFilePreviewRpcSender,
  source: MobileFilePreviewSource,
  hostId: string,
  executionHost: string | undefined,
  isCurrent: () => boolean,
  onFileRead: () => void
): Promise<MobileFilePreviewResult> {
  const read = () => {
    onFileRead()
    return loadMobileFilePreview(client, source, undefined, { isCurrent })
  }
  const path = source.source === 'worktree' ? source.relativePath : source.absolutePath
  if (classifyMobileArtifact(path) !== 'image') {
    return read()
  }
  const store = chatImageStore(hostId)
  if (!store) {
    return read()
  }

  const worktree = 'id:' + source.worktreeId
  const version = async () => {
    const options = { failWhenDisconnected: true }
    const reply =
      source.source === 'worktree'
        ? await mobileFileStatRead.request(
            client,
            { worktree, relativePath: source.relativePath },
            options
          )
        : await artifactStat.request(
            client,
            { worktree, absolutePath: source.absolutePath, grantId: source.grantId },
            options
          )
    if (!reply.ok) {
      return null
    }
    const stat = mobileFileStatRead.interpret(reply)
    return stat.isDirectory ? null : JSON.stringify([stat.size, stat.mtime, stat.ctime])
  }
  // 每次打开都用当前授权检查文件；授权更新本身不改变图片版本。
  const before = await version().catch(() => null)
  if (!before) {
    return read()
  }
  const key = previewStoreKey(
    'chat-media-image',
    hostId,
    executionHost ?? '',
    source.worktreeId,
    source.source,
    path
  )
  const cached = await readWorkspacePreview(store, key).catch(() => null)
  if (cached?.version === before) {
    return { status: 'ready', kind: 'image', dataUri: cached.value }
  }

  const result = await read()
  if (
    result.status === 'ready' &&
    result.kind === 'image' &&
    isCurrent() &&
    (await version().catch(() => null)) === before
  ) {
    await saveWorkspacePreview(store, key, before, result.dataUri).catch(() => undefined)
  }
  return result
}
