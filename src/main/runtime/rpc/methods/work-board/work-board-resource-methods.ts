import { randomUUID } from 'node:crypto'
import {
  WorkResourceAdd,
  WorkResourceUnsubscribe
} from '../../../../../shared/work-items/work-resource-params'
import { WorkId } from '../../../../../shared/work-items/work-board-params'
import { defineMethod, defineStreamingMethod, type RpcContext } from '../../core'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'
import { workActor, workBoardCall } from './host-work-board'

const listeners = new WeakMap<RpcContext['runtime'], Set<() => void>>()

export const WORK_BOARD_RESOURCE_METHODS = [
  defineMethod({
    name: 'workBoard.resource.list',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'resource.list', p.id)
  }),
  defineMethod({
    name: 'workBoard.resource.add',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkResourceAdd,
    handler: async (p, c) => {
      const result = await workBoardCall(c, 'resource.add', p, workActor(c))
      listeners.get(c.runtime)?.forEach((refresh) => refresh())
      return result
    }
  }),
  defineStreamingMethod({
    name: 'workBoard.resource.subscribe',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, ctx, emit) => {
      const subscribers = listeners.get(ctx.runtime) ?? new Set<() => void>()
      listeners.set(ctx.runtime, subscribers)
      const refresh = () => emit({ type: 'changed' })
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
    permission: 'workspace',
    share: 'not-shared',
    params: WorkResourceUnsubscribe,
    handler: async ({ subscriptionId }, ctx) => {
      ctx.runtime.cleanupSubscription(`workBoard.resource:${ctx.connectionId}:${subscriptionId}`)
      return { unsubscribed: true }
    }
  })
]
