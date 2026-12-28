import type { UsageFeatureId } from '../../shared/work-items/feature-usage-catalog'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
const commandFeatures: Record<string, UsageFeatureId> = {
  'work list': 'list',
  'work get': 'get',
  'work resource list': 'get',
  'work resource add': 'edit',
  'work context': 'context',
  'work create': 'create',
  'work handoff': 'handoff',
  'work update': 'edit',
  'work autopilot set': 'pilot',
  'work delivery set': 'delivery',
  'work stage run': 'run',
  'work stage set': 'state',
  'work todos': 'todos',
  'work repo list': 'repos',
  'work repo register': 'manageRepo',
  'work repo add': 'manageRepo',
  'work repo base': 'manageRepo',
  'work simulator status': 'leases',
  'work simulator start': 'start',
  'work simulator stop': 'stop',
  'work simulator release': 'release',
  'work simulator acquire': 'bind',
  'work simulator reclaim': 'reclaim'
}
export function withWorkUsage(
  handlers: Record<string, CommandHandler>
): Record<string, CommandHandler> {
  return Object.fromEntries(
    Object.entries(handlers).map(([command, run]) => [
      command,
      async (ctx: HandlerContext) => {
        await run(ctx)
        const featureId = command.startsWith('work todo ')
          ? 'todo'
          : command === 'work update' && ctx.flags.has('delivery-scope')
            ? 'deliveryScope'
            : command === 'work update' && ctx.flags.get('status') === 'done'
              ? 'complete'
              : commandFeatures[command]
        if (featureId) {
          await ctx.client
            .call('workBoard.usage.track', { featureId, source: 'cli' }, { timeoutMs: 1000 })
            .catch(() => {})
        }
      }
    ])
  )
}
