import { inspect } from 'node:util'
import { getOptionalStringFlagAllowingEmpty, getRequiredStringFlag } from '../arguments/flags'
import type { HandlerContext } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'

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
