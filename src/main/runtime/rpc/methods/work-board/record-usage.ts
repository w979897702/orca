import type { RpcContext } from '../../core'
import { isAgentRpcCaller } from '../../callers/rpc-caller-identity'
import type { UsageFeatureId } from '../../../../../shared/work-items/feature-usage-catalog'
import { workBoardCall } from './host-work-board'

export function recordUsage<P, R>(
  source: 'desktop' | 'mobile',
  feature: (params: P, result: R) => UsageFeatureId | undefined,
  run: (params: P, context: RpcContext) => Promise<R>
) {
  return async (params: P, context: RpcContext) => {
    const result = await run(params, context)
    if (!isAgentRpcCaller(context.caller)) {
      void Promise.resolve()
        .then(async () => {
          const featureId = feature(params, result)
          if (featureId) {
            await workBoardCall(context, 'usage.track', { featureId, source })
          }
        })
        .catch(() => {})
    }
    return result
  }
}
