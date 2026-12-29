import { errorMessage } from '../../../src/shared/errors/error-message'
import { isRpcDeliveryUnknown } from '../transport/rpc/rpc-delivery-ambiguity'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { stageCoordinator, stageResult } from '../host-screen/work-board/work-board-results'
import { useEffect, useRef, useState } from 'react'
import * as z from 'zod'
import {
  docWatchAckParams,
  docWatchSnapshot,
  type DocWatchEntry,
  type DocWatchSnapshot
} from '../../../src/shared/work-items/doc-watch'
import type { Translate } from '../i18n/mobile-i18n'
import type { QueryClient } from '@tanstack/react-query'
import type {
  MobileWorkBoardItem,
  MobileWorkBoardSnapshot
} from '../../../src/shared/work-items/mobile-work-board'

type DocOperation =
  | { type: 'review' }
  | { type: 'refresh' }
  | { type: 'mute' | 'unmute'; url: string }
  | { type: 'ack'; entry: DocWatchEntry }
  | { type: 'ackAll'; entries: DocWatchEntry[] }

export type DocWatchAction = (
  id: string,
  operation: DocOperation,
  current: () => boolean
) => Promise<void>

export function canActOnDocs(item: MobileWorkBoardItem) {
  return (
    !item.stageContext?.archived &&
    ![item.status, item.originalStatus].some((status) => status === 'done' || status === 'canceled')
  )
}

type DocWatchMethod =
  | 'mobileRelay.workBoard.docWatch.ack'
  | 'mobileRelay.workBoard.docWatch.setMuted'
  | 'mobileRelay.workBoard.docWatch.refresh'
export type BoardChangeMethod =
  | 'mobileRelay.workBoard.myOpenPrs.refresh'
  | 'mobileRelay.workBoard.update'
  | 'mobileRelay.workBoard.workspace.restore'
  | DocWatchMethod
  | 'mobileRelay.workBoard.runDataReview'
  | 'mobileRelay.workBoard.ackDataReview'
  | 'mobileRelay.workBoard.release.ensure'
  | 'mobileRelay.workBoard.runFactAudit'
  | 'mobileRelay.workBoard.release.runPreReviewRegression'
  | 'mobileRelay.workBoard.todos.change'
  | 'mobileRelay.workBoard.stage.set'
  | 'mobileRelay.workBoard.stage.run'
  | 'mobileRelay.workBoard.autoPilot.set'
export type BoardRequestMethod =
  | 'mobileRelay.workBoard'
  | 'mobileRelay.workBoard.todos.list'
  | 'mobileRelay.workBoard.read'
  | 'mobileRelay.workBoard.pins.set'
  | 'mobileRelay.workBoard.create'
  | BoardChangeMethod
  | 'mobileRelay.workBoard.coordinatorChoices'
  | 'mobileRelay.workBoard.openCoordinator'

const ackResult = z.object({ stale: z.boolean(), snapshot: docWatchSnapshot })

export function boardRequest(client: RpcClient | null, t: Translate) {
  return async (method: BoardRequestMethod, input: unknown) => {
    if (!client) {
      throw new Error(t('session.routeHelpers.disconnected', 'Disconnected'))
    }
    try {
      const reply = await client.sendRequest(method, input, { failWhenDisconnected: true })
      if (!reply.ok) {
        throw new Error(reply.error.message)
      }
      return reply.result
    } catch (error) {
      if (method === 'mobileRelay.workBoard.stage.run' && isRpcDeliveryUnknown(error)) {
        throw new Error(
          t(
            'workBoard.stages.unconfirmed',
            'Delivery is unconfirmed. Check the coordinator chat before retrying.'
          )
        )
      }
      throw error
    }
  }
}

export type DocReview = { workId: string; warning?: 'failed' | 'stale' }
export type CachedWorkBoard = MobileWorkBoardSnapshot & { docReview?: DocReview }

// 主控跳转后看板可能已暂停，只回写本次操作的 Work。
export function updateDocWatchCache(
  cache: QueryClient,
  hostId: string,
  id: string,
  snapshot: DocWatchSnapshot,
  review?: DocReview
) {
  cache.setQueryData<CachedWorkBoard>(['work-board', hostId], (board) =>
    board?.docWatch
      ? {
          ...board,
          docReview: review,
          docWatch: {
            entries: [
              ...board.docWatch.entries.filter((entry) => entry.workId !== id),
              ...snapshot.entries.filter((entry) => entry.workId === id)
            ]
          }
        }
      : board
  )
}

export function docWatchAction(
  request: ReturnType<typeof boardRequest>,
  t: Translate,
  refresh: (snapshot?: DocWatchSnapshot, review?: DocReview) => Promise<unknown> | void,
  reveal?: (session: ReturnType<typeof stageCoordinator>, current: () => boolean) => Promise<void>
): DocWatchAction {
  return async (workId, op, current) => {
    let snapshot: DocWatchSnapshot | undefined
    let review: DocReview | undefined
    let stale = false
    try {
      if (op.type === 'review') {
        const result = stageResult.parse(
          await request('mobileRelay.workBoard.stage.run', {
            id: workId,
            action: 'review_docs'
          })
        )
        const session = stageCoordinator(result, t)
        if (result.outcome === 'recorded') {
          snapshot = result.docWatch
          review = {
            workId,
            warning: result.ackFailed ? 'failed' : result.stale ? 'stale' : undefined
          }
          // 先跳转再刷新，否则 Agenda 卡片卸载会取消跳转。
          await reveal?.(session, current)
          if (!snapshot && result.ackFailed) {
            throw new Error(docReviewWarning('failed', t))
          }
        }
      } else if (op.type === 'ack' || op.type === 'ackAll') {
        for (const entry of op.type === 'ack' ? [op.entry] : op.entries) {
          const result = ackResult.parse(
            await request('mobileRelay.workBoard.docWatch.ack', docWatchAckParams(entry))
          )
          stale ||= result.stale
          snapshot = result.snapshot
        }
      } else if (op.type === 'refresh') {
        await request('mobileRelay.workBoard.docWatch.refresh', { targets: [workId], force: true })
      } else {
        await request('mobileRelay.workBoard.docWatch.setMuted', {
          workId,
          url: op.url,
          muted: op.type === 'mute'
        })
      }
    } finally {
      await refresh(snapshot, review)
    }
    if (stale) {
      throw new Error(docReviewWarning('stale', t))
    }
  }
}

export function docReviewWarning(warning: DocReview['warning'], t: Translate) {
  if (warning === 'failed') {
    return t(
      'workFirst.docsSyncFailed',
      'Instruction sent. Some updates could not be marked as synced.'
    )
  }
  return warning === 'stale'
    ? t('workFirst.docsChanged', 'Some documents changed again. Review the remaining updates.')
    : ''
}

export function useDocAction(id: string, action?: DocWatchAction) {
  const [pending, setPending] = useState<string>()
  const [error, setError] = useState('')
  const request = useRef<symbol | null>(null)
  useEffect(
    () => () => {
      request.current = null
    },
    []
  )
  function control(op: DocOperation, success?: () => void) {
    const key = op.type + (op.type === 'ack' ? op.entry.url : 'url' in op ? op.url : '')
    return {
      disabled: !action || !!pending,
      loading: pending === key,
      onPress: async () => {
        if (!action || request.current) {
          return
        }
        const token = Symbol()
        request.current = token
        const current = () => request.current === token
        setPending(key)
        setError('')
        try {
          await action(id, op, current)
          if (current()) {
            success?.()
          }
        } catch (cause) {
          if (current()) {
            setError(errorMessage(cause))
          }
        } finally {
          if (current()) {
            request.current = null
            setPending(undefined)
          }
        }
      }
    }
  }
  return { control, error, pending }
}

export type MobileSentinelActions = {
  onRefreshPrs?: () => Promise<void>
  onDocAction?: DocWatchAction
  onRepair?: (
    item: MobileWorkBoardItem,
    url: string,
    action: 'fix_ci' | 'address_review',
    current: () => boolean
  ) => Promise<void>
}
