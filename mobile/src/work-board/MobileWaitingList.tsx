import { errorMessage } from '../../../src/shared/errors/error-message'
import { useReleaseEnabled } from './mobile-cockpit'
import { useState, useRef, useEffect } from 'react'
import { View, Text, Pressable } from 'react-native'
import type {
  workWaitingRows,
  WorkWaitingPrompt
} from '../../../src/shared/work-items/work-board-session'
import { normalizeVersionKey } from '../../../src/shared/work-items/release-calendar'
import type { MobileWorkBoardItem, OpenWorkBoardCoordinator } from './work-board-model'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { space } from '../ui/theme/tokens'
import { useWorkListStyles } from './work-board-styles'

export function useOpenWorkSession(
  onOpenCoordinator: OpenWorkBoardCoordinator | undefined,
  disconnected: boolean | undefined,
  setOpenError: (message: string) => void
) {
  const t = useMobileTranslation()
  const [failed, setFailed] = useState<MobileWorkBoardItem>()
  const [opening, setOpening] = useState(false)
  const request = useRef<symbol | null>(null)
  useEffect(
    () => () => {
      request.current = null
    },
    []
  )
  async function open(
    item: MobileWorkBoardItem,
    options?: Parameters<OpenWorkBoardCoordinator>[3]
  ) {
    if (!onOpenCoordinator || disconnected || request.current) {
      return
    }
    const token = Symbol()
    request.current = token
    setOpening(true)
    setFailed(undefined)
    setOpenError('')
    try {
      await onOpenCoordinator(item, () => request.current === token, undefined, options)
    } catch (e) {
      if (request.current === token) {
        if (options?.targetSession) {
          setFailed(item)
          setOpenError(
            t(
              'workBoard.reply.unavailable',
              'Could not open the original session. Try the coordinator instead.'
            )
          )
        } else {
          setOpenError(errorMessage(e))
        }
      }
    } finally {
      if (request.current === token) {
        request.current = null
        setOpening(false)
      }
    }
  }

  return {
    open,
    disabled: Boolean(disconnected || opening || !onOpenCoordinator),
    fallback: failed ? () => void open(failed, { focusCoordinator: true }) : undefined
  }
}

export function MobileWaitingList({
  rows,
  version,
  disabled,
  onOpen
}: {
  rows: ReturnType<typeof workWaitingRows<MobileWorkBoardItem>>
  version: string | null
  disabled: boolean
  onOpen: (item: MobileWorkBoardItem, prompt: WorkWaitingPrompt) => void
}) {
  const t = useMobileTranslation(),
    s = useWorkListStyles()
  const releaseEnabled = useReleaseEnabled()
  const other =
    releaseEnabled && version
      ? rows.filter(({ item }) => item.group && normalizeVersionKey(item.group) !== version).length
      : 0
  return (
    <View>
      <View style={s.groupHeader}>
        <Text style={s.eyebrow}>
          {t('workBoard.reply.title', 'Waiting for you ({{total}})', { total: rows.length })}
        </Text>
        {!!other && (
          <Text style={s.eyebrow}>
            {t('workBoard.reply.outside', 'Other versions: {{total}}', { total: other })}
          </Text>
        )}
      </View>
      {rows.map(({ prompt, item, pinned }, index) => (
        <Pressable
          accessibilityRole="button"
          key={prompt.paneKey}
          disabled={disabled}
          onPress={() => onOpen(item, prompt)}
          style={({ pressed }) => [
            s.microCard,
            pressed && s.rowPressed,
            index === 0 && s.groupFirst,
            index === rows.length - 1 && s.groupLast
          ]}
        >
          {index < rows.length - 1 && <View pointerEvents="none" style={s.separator} />}
          <View style={[s.cardMain, { paddingLeft: space[8], paddingRight: space[3] }]}>
            <View style={s.cardBody}>
              <View style={s.metaLine}>
                <Text numberOfLines={1} style={s.rowTitle}>
                  {item.title}
                </Text>
                {(pinned || (releaseEnabled && !!item.group)) && (
                  <Text numberOfLines={1} style={s.eyebrow}>
                    {pinned ? t('workBoard.cockpit.pinned', 'Pinned') : item.group}
                  </Text>
                )}
              </View>
              <View style={s.metaLine}>
                <Text numberOfLines={1} style={s.microSummary}>
                  {prompt.summary ||
                    prompt.title ||
                    t('workBoard.native.waitingReply', 'Awaiting reply')}
                </Text>
              </View>
            </View>
          </View>
        </Pressable>
      ))}
    </View>
  )
}
