import { randomUUID } from 'node:crypto'
import { WorkResourceAdd, WorkResourceUnsubscribe } from '#shared/work-items/work-resource-params'
import { WorkId } from '#shared/work-items/work-board-params'
import { defineMethod, defineStreamingMethod, type RpcContext } from '../../core'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'
import { workActor, workBoardCall } from './host-work-board'

const listeners = new WeakMap<RpcContext['runtime'], Set<(except?: string) => void>>()

export function notifyWorkBoardResources(ctx: RpcContext, except?: string) {
  listeners.get(ctx.runtime)?.forEach((refresh) => {
    try {
      refresh(except)
    } catch (error) {
      console.warn('[work-board] 资料更新通知失败', error)
    }
  })
}

export const WORK_BOARD_RESOURCE_METHODS = [
  defineMethod({
    name: 'workBoard.resource.list',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'resource.list', p.id)
  }),
  defineMethod({
    name: 'workBoard.resource.add',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkResourceAdd,
    handler: async (p, c) => {
      const result = await workBoardCall(c, 'resource.add', p, workActor(c))
      notifyWorkBoardResources(c)
      return result
    }
  }),
  defineStreamingMethod({
    name: 'workBoard.resource.subscribe',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, ctx, emit) => {
      const subscribers = listeners.get(ctx.runtime) ?? new Set<() => void>()
      listeners.set(ctx.runtime, subscribers)
      const refresh = (except?: string) => {
        if (!except || except !== ctx.connectionId) {
          emit({ type: 'changed' })
        }
      }
      const subscriptionId = randomUUID()
      const stream = bindStructuredAgentSessionStream(
        ctx,
        `workBoard.resource:${ctx.connectionId}:${subscriptionId}`,
        () => subscribers.delete(refresh)
      )
      if (!stream.isClosed()) {
        subscribers.add(refresh)
        emit({ type: 'ready', subscriptionId })
      }
    }
  }),
  defineMethod({
    name: 'workBoard.resource.unsubscribe',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkResourceUnsubscribe,
    handler: async ({ subscriptionId }, ctx) => {
      ctx.runtime.cleanupSubscription(`workBoard.resource:${ctx.connectionId}:${subscriptionId}`)
      return { unsubscribed: true }
    }
  })
]
