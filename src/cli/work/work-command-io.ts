import { deliveryScopes } from '../../shared/work-items/delivery-scope'
import { parseUiEvidenceLine } from '../../shared/work-items/workflow-delivery'
import { printResult } from '../output/command-result-output'
import { inspect } from 'node:util'
import { crossReviewModes, workflowPresets } from '../../shared/work-items/workflow-preset'
import { mobileWorkBoardItem } from '../../shared/work-items/mobile-work-board'
import {
  getOptionalStringFlagAllowingEmpty,
  getRequiredStringFlag,
  getRepeatedStringFlag
} from '../arguments/flags'
import type { HandlerContext } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'
import { readTextOrFileFlag } from '../arguments/command-body-input'
import { WorkCoordinatorHandoff } from '#shared/work-items/work-board-params'

export function invalid(message: string): never {
  throw new RuntimeClientError('invalid_argument', message)
}

export function flag(ctx: HandlerContext, key: string, choices?: readonly string[]) {
  const value = getOptionalStringFlagAllowingEmpty(ctx.flags, key)
  if (value === undefined) {
    return undefined
  }
  if (choices && !choices.includes(value)) {
    return invalid(`--${key} 可选值为 ${choices.join('、')}`)
  }
  return value
}

export function required(ctx: HandlerContext, key: string) {
  return getRequiredStringFlag(ctx.flags, key)
}

export function versionFlag(ctx: HandlerContext, key: 'if-version' | 'if-revision') {
  const value = flag(ctx, key)
  if (value === undefined) {
    return undefined
  }
  const version = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(version) || version < 1) {
    invalid(`--${key} 需要正整数`)
  }
  return version
}

export function details(value: unknown) {
  return inspect(value, {
    depth: null,
    colors: false,
    maxArrayLength: null,
    maxStringLength: null,
    compact: false
  })
}

export function todoUpdateFields(ctx: HandlerContext) {
  const title = ctx.flags.has('title') ? required(ctx, 'title') : undefined
  const description = flag(ctx, 'description')
  if (title === undefined && description === undefined) {
    invalid('请指定要更新的待办字段')
  }
  return { title, description }
}

export function workItemChanges(ctx: HandlerContext, create: boolean) {
  const changes: Record<string, unknown> = {}
  const fields = [
    ['title', 'title'],
    ['group', create ? 'group' : 'groupName'],
    ['priority', 'priority', mobileWorkBoardItem.shape.priority.options],
    ['description', 'description'],
    ['status', 'status', mobileWorkBoardItem.shape.status.options],
    ['assignee', 'assignee', ['user', 'agent']],
    ['delivery-scope', 'deliveryScope', deliveryScopes],
    ['preset', 'workflowPreset', workflowPresets],
    ['cross-review', 'crossReviewMode', crossReviewModes]
  ] as const
  for (const [option, field, choices] of fields) {
    const value = flag(ctx, option, choices)
    if (value !== undefined) {
      changes[field] = value
    }
  }
  return changes
}

export async function setAutoPilot(ctx: HandlerContext) {
  const stage = required(ctx, 'stage')
  const params = { id: required(ctx, 'id'), untilStage: stage === 'off' ? null : stage }
  printResult(await ctx.client.call('workBoard.autoPilot.set', params), ctx.json, details)
}

export async function setWorkDelivery(ctx: HandlerContext) {
  const clearImages = ctx.flags.get('clear-ui-images') === true
  if (clearImages && ctx.flags.has('ui-image')) {
    invalid('--ui-image 与 --clear-ui-images 不能同时使用')
  }
  const imageLines = ctx.flags.has('ui-image')
    ? getRepeatedStringFlag(ctx.flags, 'ui-image')
    : undefined
  if (imageLines?.length === 0) {
    invalid('--ui-image 需要图片绝对路径')
  }
  const params = {
    id: required(ctx, 'id'),
    prUrls: ctx.flags.has('pr') ? getRepeatedStringFlag(ctx.flags, 'pr') : undefined,
    reviewStatus: flag(ctx, 'review-status'),
    reviewSummary: flag(ctx, 'review'),
    uiEvidence: clearImages ? [] : imageLines?.map(parseUiEvidenceLine),
    uiSummary: flag(ctx, 'ui'),
    trackingSummary: flag(ctx, 'tracking'),
    risks: ctx.flags.has('risk') ? getRepeatedStringFlag(ctx.flags, 'risk') : undefined
  }
  printResult(await ctx.client.call('workBoard.delivery.set', params), ctx.json, details)
}

export async function handoffWork(ctx: HandlerContext) {
  const id = required(ctx, 'id')
  const stage = flag(ctx, 'stage', WorkCoordinatorHandoff.shape.stage.unwrap().options)
  const prompt = await readTextOrFileFlag(ctx.flags, ctx.cwd, 'prompt', false)
  if (prompt !== undefined && !prompt.trim()) {
    invalid('交接简报不能为空')
  }
  const response = await ctx.client.call<{
    item: { identifier: string }
    sessionId: string
    workspacePath: string
    delivered: boolean
  }>('workBoard.coordinator.handoff', { id, prompt, stage })
  printResult(response, ctx.json, ({ item, sessionId, workspacePath, delivered }) =>
    [
      `${item.identifier} · ${delivered ? '已投递' : '已绑定，未投递'}`,
      `主控会话 ${sessionId}`,
      `专属工作区 ${workspacePath}`
    ].join('\n')
  )
}

export async function setWorkStage(ctx: HandlerContext, run = false) {
  const params = {
    id: required(ctx, 'id'),
    stage: required(ctx, 'stage'),
    status: run ? 'in_progress' : required(ctx, 'status'),
    ...(run && { incrementRunCount: true, cwd: ctx.client.isRemote ? undefined : ctx.cwd })
  }
  printResult(await ctx.client.call('workBoard.stage.set', params), ctx.json, details)
}
