import { useQuery } from '@tanstack/react-query'
import { View } from 'react-native'
import {
  matchesWorkCoordinator,
  workCoordinatorKey
} from '../../../../src/shared/work-items/work-coordinator-key'
import { chatPaneKeySessionId } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { parsePaneKey } from '../../../../src/shared/workspace-layout/stable-pane-id'
import type { RuntimeWorktreeAgentRow } from '../../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import { filePreviewTextRead } from '../../files/preview/mobile-file-preview-operations'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { useThemedStyles } from '../../theme/themed-styles'
import type { Worktree } from '../workspace-list/workspace-list-types'
import { worktreeListRowStylesSheet } from './worktree-list-row-styles'

function workspaceHasUnreadReply(
  agents: readonly RuntimeWorktreeAgentRow[],
  binding: string | null
) {
  return agents.some((agent) => {
    if (agent.state === 'working' || !agent.activity?.unread) {
      return false
    }
    if (!binding) {
      return true
    }
    const chatId = chatPaneKeySessionId(agent.paneKey)
    return matchesWorkCoordinator(
      binding,
      chatId ? 'chat' : 'terminal',
      chatId ?? parsePaneKey(agent.paneKey)?.tabId,
      agent.providerSessionId
    )
  })
}

export function WorkspaceReplyUnreadDot({
  item,
  pairedHostId,
  client
}: {
  item: Worktree
  pairedHostId: string
  client: RpcClient
}) {
  const styles = useThemedStyles(worktreeListRowStylesSheet)
  const t = useMobileTranslation()
  const binding = useQuery({
    queryKey: [
      'workspace-coordinator',
      pairedHostId,
      item.hostId ?? 'local',
      item.worktreeId,
      item.path
    ],
    queryFn: async ({ signal }) => {
      const reply = await filePreviewTextRead.request(
        client,
        {
          worktree: 'id:' + item.worktreeId,
          relativePath: 'AGENTS.md'
        },
        { signal, failWhenDisconnected: true }
      )
      if (!reply.ok) {
        if (
          reply.error.code === 'file_not_found' ||
          /\bENOENT\b|no such file or directory/i.test(reply.error.message)
        ) {
          return null
        }
        throw new Error(reply.error.message)
      }
      const read = filePreviewTextRead.interpret(reply)
      return read.accepted ? workCoordinatorKey(read.value.content) : null
    },
    staleTime: 30_000,
    refetchInterval: 30_000
  })
  return binding.data !== undefined && workspaceHasUnreadReply(item.agents ?? [], binding.data) ? (
    <View
      accessible
      accessibilityLabel={t('agents.list.unread', 'Unread')}
      style={styles.unreadReplyDot}
    />
  ) : null
}
