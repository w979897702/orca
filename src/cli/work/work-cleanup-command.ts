import type {
  Preview as CleanupPreview,
  Job as CleanupJob
} from '../../shared/work-items/work-cleanup'
import type { HandlerContext } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { required, invalid } from './work-command-io'
export async function cleanup(ctx: HandlerContext, prune: boolean) {
  const workItemId = prune || ctx.flags.has('work') ? required(ctx, 'work') : undefined
  const response = await ctx.client.call<CleanupPreview>(
    'workBoard.cleanup.preview',
    { workItemId, mode: prune ? 'cache' : 'overview', includeResiduals: true },
    { timeoutMs: 120000 }
  )
  if (
    response.result.mode !== (prune ? 'cache' : 'overview') ||
    (prune && !response.result.previewId)
  ) {
    invalid('当前 Orca 服务不支持所选清理模式，请更新后重试')
  }
  if (!prune || ctx.flags.get('yes') !== true) {
    printResult(response, ctx.json, (preview) =>
      [
        ...preview.entries.flatMap((e) => [
          `${e.identifier} · ${e.title} · 总占用 ${e.totalBytes ?? '未知'} B · 可清构建产物 ${e.cacheBytes} B · ${e.reason}`,
          ...e.skippedArtifacts.map((s) => `跳过 ${s.path} · ${s.reason}`)
        ]),
        `历史空壳目录 ${preview.shells.length} 个`,
        ...preview.shells.map((s) => s.workspacePath),
        ...(prune ? ['仅预览。确认后加 --yes 只清构建产物，保留代码。'] : [])
      ].join('\n')
    )
    return
  }
  let result = await ctx.client.call<{ job: CleanupJob }>('workBoard.cleanup.execute', {
    previewId: response.result.previewId,
    forceWorkspaceIds: [],
    mode: 'cache'
  })
  const deadline = Date.now() + 120000
  while (result.result.job.status === 'running' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500))
    result = await ctx.client.call<{ job: CleanupJob }>('workBoard.cleanup.job', {
      id: result.result.job.id
    })
    if (!result.result.job) {
      invalid('未找到清理任务，请重新预览')
    }
  }
  printResult(result, ctx.json, ({ job }) =>
    job.status === 'running'
      ? `任务 ${job.id} 仍在执行`
      : (job.error ??
        (job.result?.results ?? [])
          .flatMap((entry) => [
            `${entry.message} · 释放 ${entry.releasedBytes ?? 0} B`,
            ...(entry.removed ?? []).map((r) => `已删除 ${r.path}`),
            ...(entry.skipped ?? []).map((r) => `跳过 ${r.path} · ${r.reason}`)
          ])
          .join('\n'))
  )
}
