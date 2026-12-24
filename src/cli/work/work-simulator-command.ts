import type { HandlerContext } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { details, flag, invalid, required } from './work-command-io'
export async function simulator(
  ctx: HandlerContext,
  action: 'status' | 'acquire' | 'start' | 'stop' | 'release' | 'reclaim'
) {
  const id = action === 'status' && !ctx.flags.has('id') ? undefined : required(ctx, 'id')
  const platform = flag(ctx, 'platform', ['ios', 'android'])
  if (action === 'status') {
    if (!id && ctx.flags.get('include-coordinator') === true) {
      invalid('--include-coordinator 需要指定 Work')
    }
    const response = await ctx.client.call<{ leases: unknown[] }>('workBoard.simulator.status', {
      id,
      platform
    })
    if (id && ctx.flags.get('include-coordinator') === true) {
      const { result } = await ctx.client.call<{ item: { orcaCoordinator?: string } }>(
        'workBoard.get',
        { id }
      )
      printResult(
        {
          ...response,
          result: { ...response.result, coordinator: result.item.orcaCoordinator ?? null }
        },
        ctx.json,
        details
      )
    } else {
      printResult(response, ctx.json, details)
    }
    return
  }
  if (!platform) {
    invalid('缺少 --platform')
  }
  if (action === 'start' || action === 'stop') {
    const response = await ctx.client.call(
      `workBoard.simulator.${action}`,
      { id, platform, leaseId: required(ctx, 'lease-id') },
      { timeoutMs: 210_000 }
    )
    printResult(response, ctx.json, details)
    return
  }
  const params: Record<string, unknown> = { id, platform }
  if (action === 'release') {
    params.leaseId = flag(ctx, 'lease-id') || undefined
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
