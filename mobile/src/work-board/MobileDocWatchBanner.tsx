import type { MobileSessionController } from '../session/use-mobile-session-controller'
import { mobileCoordinatorKey } from '../session/tabs/use-default-work-coordinator-tab'
import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, FileDiff } from 'lucide-react-native'
import { workspaceCoordinatorKey } from '../../../src/shared/work-items/work-coordinator-key'
import type {
  MobileWorkBoardItem,
  MobileWorkBoardSnapshot
} from '../../../src/shared/work-items/mobile-work-board'
import { workDocUpdates, type DocWatchEntry } from '../../../src/shared/work-items/doc-watch'
import { docReasons } from '../../../src/shared/work-items/doc-watch-labels'
import { useWorkspaceOnPairedHost } from '../navigation/workspace-execution-host'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { Button } from '../ui/components/Button'
import { hitTarget, radius, space } from '../ui/theme/tokens'
import { textVariants } from '../ui/theme/typography'
import { uiStyleSheet, useUiColors, useUiStyles } from '../ui/theme/ui-theme'
import { canActOnDocs, docWatchAction, useDocAction, boardRequest } from './doc-watch-actions'

type Host = { hostId: string; client: RpcClient | null }

export function MobileDocWatchBanner({
  controller
}: {
  controller: Pick<
    MobileSessionController,
    'hostId' | 'worktreeId' | 'client' | 'connState' | 'activeSessionTab'
  >
}) {
  const onPairedHost = useWorkspaceOnPairedHost()
  const { hostId, worktreeId, connState } = controller
  const sessionKey = mobileCoordinatorKey(controller.activeSessionTab)
  const client = connState === 'connected' ? controller.client : null
  const { data } = useQuery({
    queryKey: ['work-board', hostId],
    queryFn: skipToken,
    enabled: false,
    select: (board: MobileWorkBoardSnapshot) => {
      if (
        !onPairedHost ||
        connState === 'auth-failed' ||
        !sessionKey ||
        !board.docWatch?.entries.length
      ) {
        return null
      }
      const matches = (session: MobileWorkBoardItem['coordinator']) =>
        session?.worktreeId === worktreeId &&
        workspaceCoordinatorKey(session.kind, session.sessionId) === sessionKey
      const item = board.items.find(
        (row) => canActOnDocs(row) && (matches(row.coordinator) || row.sessions?.some(matches))
      )
      if (!item) {
        return null
      }
      const updates = workDocUpdates(item, board.docWatch)
      return updates.length ? { id: item.id, updates } : null
    }
  })
  return data ? (
    <DocumentBanner
      key={JSON.stringify([hostId, sessionKey, data.id])}
      hostId={hostId}
      client={client}
      id={data.id}
      updates={data.updates}
    />
  ) : null
}

function DocumentBanner({
  hostId,
  client,
  id,
  updates
}: Host & { id: string; updates: DocWatchEntry[] }) {
  const cache = useQueryClient()
  const t = useMobileTranslation()
  const c = useUiColors()
  const s = useUiStyles(sheet)
  const [expanded, setExpanded] = useState(false)
  const action = docWatchAction(boardRequest(client, t), t, (snapshot) => {
    // 聊天时看板可能已暂停，用最后一次确认的回执只更新当前 Work。
    if (!snapshot) {
      return
    }
    cache.setQueryData<MobileWorkBoardSnapshot>(['work-board', hostId], (board) =>
      board?.docWatch
        ? {
            ...board,
            docWatch: {
              entries: [
                ...board.docWatch.entries.filter((entry) => entry.workId !== id),
                ...snapshot.entries.filter((entry) => entry.workId === id)
              ]
            }
          }
        : board
    )
  })
  const { control, error } = useDocAction(id, client ? action : undefined)
  const Chevron = expanded ? ChevronUp : ChevronDown
  const total = updates.length
  const reason = docReasons(updates, t)[0]
  return (
    <View style={s.banner}>
      <View style={s.row}>
        <FileDiff size={18} color={c.warningText} />
        <View style={s.flex}>
          <Text style={s.title}>
            {t('workBoard.docWatch.summary', 'Updated documents: {{total}}', { total })}
          </Text>
          {!expanded && !!reason && <Text style={s.reason}>{reason}</Text>}
        </View>
        <Button
          variant="secondary"
          size="sm"
          label={t('workBoard.docWatch.impact', 'Check impact')}
          {...control({ type: 'review' })}
        />
        <Pressable
          role="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={
            expanded
              ? t('chat.promptCard.collapse', 'Collapse')
              : t('chat.promptStrip.expand', 'Expand')
          }
          style={s.toggle}
          onPress={() => setExpanded(!expanded)}
        >
          <Chevron size={18} color={c.warningText} />
        </Pressable>
      </View>
      {!!error && <Text style={s.error}>{error}</Text>}
      {expanded && (
        <ScrollView style={s.details}>
          {updates.map((entry) => (
            <View key={entry.url} style={s.row}>
              <View style={s.flex}>
                <Text style={s.title}>{entry.name}</Text>
                <Text style={s.reason}>{docReasons([entry], t).join(' · ')}</Text>
              </View>
              <Button
                variant="tertiary"
                size="sm"
                label={t('workBoard.sentinel.synced', 'Synced')}
                {...control({ type: 'ack', entry })}
              />
            </View>
          ))}
          {total > 1 && (
            <View style={s.all}>
              <Button
                variant="secondary"
                size="sm"
                label={t('workFirst.allSynced', 'All synced')}
                {...control({ type: 'ackAll', entries: updates })}
              />
            </View>
          )}
        </ScrollView>
      )}
    </View>
  )
}

const sheet = uiStyleSheet(({ colors }) => ({
  banner: {
    backgroundColor: colors.warningSubtle,
    borderRadius: radius.md,
    marginHorizontal: space[3],
    marginVertical: space[1],
    paddingLeft: space[3],
    maxHeight: '40%'
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    minHeight: hitTarget,
    paddingVertical: space[1]
  },
  flex: { flex: 1, minWidth: 0 },
  title: { ...textVariants.footnote, fontWeight: '600', color: colors.foreground },
  reason: { ...textVariants.caption, color: colors.foreground },
  error: {
    ...textVariants.footnote,
    color: colors.dangerText,
    paddingRight: space[3],
    paddingBottom: space[2]
  },
  toggle: { width: hitTarget, height: hitTarget, alignItems: 'center', justifyContent: 'center' },
  details: { paddingRight: space[3], flexShrink: 1 },
  all: { paddingVertical: space[2] }
}))
