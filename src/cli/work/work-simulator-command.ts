import type { HandlerContext } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { details, flag, invalid, required } from './work-command-io'
import { readInjectedAgentSessionId } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
type Lease = { owner: string; selector: string; leaseId: string }
export async function simulator(
  ctx: HandlerContext,
  action: 'status' | 'acquire' | 'release' | 'reclaim'
) {
  const id = required(ctx, 'id')
  const platform = flag(ctx, 'platform', ['ios', 'android'])
  if (action === 'status') {
    const platforms = platform ? [platform] : ['android', 'ios']
    const rows = await Promise.all(
      platforms.map((platform) =>
        ctx.client.call<{ leases: Lease[] }>('workBoard.simulator.status', { id, platform })
      )
    )
    const leases = rows.flatMap((row, i) =>
      row.result.leases.map((lease) => ({ ...lease, platform: platforms[i] }))
    )
    const coordinator =
      ctx.flags.get('include-coordinator') === true
        ? ((await ctx.client.call<{ item: { orcaCoordinator?: string } }>('workBoard.get', { id }))
            .result.item.orcaCoordinator ?? null)
        : undefined
    printResult({ ...rows[0], result: { leases, coordinator } }, ctx.json, details)
    return
  }
  if (!platform) {
    invalid('缺少 --platform')
  }
  const params: Record<string, unknown> = { id, platform }
  if (action === 'release') {
    let leaseId = flag(ctx, 'lease-id')
    if (!leaseId) {
      const owner = readInjectedAgentSessionId()
      const response = await ctx.client.call<{ leases: Lease[] }>('workBoard.simulator.status', {
        id,
        platform
      })
      leaseId = response.result.leases.find((lease) => lease.owner === owner)?.leaseId
      if (!leaseId) {
        invalid('未找到当前会话的租约，请指定领取时返回的 --lease-id')
      }
    }
    params.leaseId = leaseId
  }
  if (action === 'reclaim') {
    if (ctx.flags.get('owner-stopped') !== true) {
      invalid('核实原会话已停止后传入 --owner-stopped')
    }
    Object.assign(params, {
      leaseId: required(ctx, 'lease-id'),
      owner: required(ctx, 'owner'),
      selector: required(ctx, 'selector'),
      ownerStopped: true
    })
  }
  printResult(await ctx.client.call(`workBoard.simulator.${action}`, params), ctx.json, details)
}
