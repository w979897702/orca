import { parseScheduleRecord } from '../../shared/work-items/release-schedule.ts'
import { runWorkBoardCommand } from './work-board-command.mjs'

const fixCommand = 'lark-cli auth login --scope "base:record:read"'

export async function readLark(args) {
  let output
  try {
    output = await runWorkBoardCommand('lark-cli', args, {
      timeout: 20000,
      maxBuffer: 16 * 1024 * 1024
    })
  } catch (error) {
    for (const text of [error.stderr, error.stdout]) {
      const failure = text?.trim().startsWith('{') ? tryReadError(text) : null
      if (failure) {
        throw Object.assign(new Error(failure.message), { lark: failure })
      }
    }
    throw error
  }
  const result = JSON.parse(output.stdout)
  if (result.ok === false) {
    throw Object.assign(new Error(result.error?.message), { lark: result.error })
  }
  return result.data ?? result
}

function tryReadError(text) {
  try {
    return JSON.parse(text).error
  } catch {
    return null
  }
}

export function syncHealth(error) {
  const info = error.lark
  const message = info?.message || error.message
  if (info?.missing_scopes?.length || info?.subtype === 'missing_scope') {
    return { status: 'missing_scope', message, fixCommand }
  }
  if (
    info?.type === 'auth' ||
    info?.type === 'authentication' ||
    /not_logged_in|needs_auth|expired|no_user_token|login_required/.test(info?.subtype ?? '') ||
    /not logged in|invalid user access token|未登录/i.test(message)
  ) {
    return { status: 'needs_auth', message, fixCommand }
  }
  if (info?.type === 'authorization' || info?.subtype === 'forbidden') {
    return { status: 'forbidden', message, fixCommand: 'lark-cli auth status' }
  }
  if (error.code === 'ENOENT' || /ENOENT|command not found/.test(message)) {
    return { status: 'unavailable', message }
  }
  return { status: 'error', message }
}

export async function readRecords(read, { baseToken, tableId, viewId }) {
  const args = ['base', '+record-list', '--base-token', baseToken, '--table-id', tableId]
  if (viewId) {
    args.push('--view-id', viewId)
  }
  args.push('--format', 'json', '--limit', '200', '--as', 'user')
  const records = new Map()
  let offset = 0
  for (let page = 0; page < 3; page++) {
    const data = await read(offset ? [...args, '--offset', String(offset)] : args)
    const { fields, record_id_list: ids, data: rows } = data
    if (
      !Array.isArray(fields) ||
      !Array.isArray(rows) ||
      !Array.isArray(ids) ||
      ids.length !== rows.length
    ) {
      throw new Error('飞书排期表缺少匹配的 fields、record_id_list 或 data。')
    }
    if (!fields.some((name) => ['事项', '需求名称', '标题', 'Title'].includes(name))) {
      throw new Error('飞书排期表缺少标题列（事项、需求名称、标题或 Title）。')
    }
    for (const [index, cells] of rows.entries()) {
      if (!Array.isArray(cells)) {
        throw new Error('飞书排期表行格式无效。')
      }
      const record = parseScheduleRecord({
        record_id: ids[index],
        fields: Object.fromEntries(fields.map((key, i) => [key, cells[i]]))
      })
      if (record) {
        records.set(record.recordId, record)
      }
    }
    if (!data.has_more) {
      return { records: [...records.values()], truncated: false }
    }
    const next = data.next_offset ?? offset + rows.length
    if (!Number.isSafeInteger(next) || next <= offset) {
      throw new Error('飞书排期表分页偏移无效。')
    }
    offset = next
  }
  return { records: [...records.values()], truncated: true }
}
