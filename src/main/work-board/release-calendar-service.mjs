import { runWorkBoardCommand } from './work-board-command.mjs'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { writeAtomically } from './atomic-text-file.mjs'
import {
  collectReleaseEvents,
  mergeReleaseVersions,
  normalizeFeishuCalendarEvents,
  normalizeVersionKey,
  releaseCalendarDay
} from '../../shared/work-items/release-calendar.ts'

const fixCommand = 'lark-cli auth login --scope "calendar:calendar:read"'

function decodeFailure(text) {
  try {
    return JSON.parse(text)?.error
  } catch {
    return undefined
  }
}

async function readLark(args) {
  let output
  try {
    output = await runWorkBoardCommand('lark-cli', ['calendar', ...args, '--as', 'user'], {
      timeout: 15000,
      maxBuffer: 16 * 1024 * 1024
    })
  } catch (error) {
    error.lark = decodeFailure(error.stdout) ?? decodeFailure(error.stderr)
    throw error
  }
  return parseLarkResponse(output.stdout)
}

export function parseLarkResponse(stdout) {
  const result = JSON.parse(stdout)
  if ((result?.ok === true || result?.code === 0) && result.data) {
    return result.data
  }
  const message = result?.error?.message || result?.msg || '飞书日历响应不完整'
  throw Object.assign(new Error(message), { lark: result?.error })
}

function failureHealth(error) {
  const info = error.lark
  const message = info?.message ?? error.message
  if (info?.subtype === 'missing_scope' || info?.missing_scopes?.length) {
    return {
      status: 'missing_scope',
      message,
      hint: '请在终端授予飞书日历读取权限，然后重新同步。',
      fixCommand:
        info.missing_scopes?.includes('calendar:calendar.event:read') &&
        !info.missing_scopes.includes('calendar:calendar:read')
          ? 'lark-cli auth login --scope "calendar:calendar.event:read"'
          : fixCommand
    }
  }
  if (
    info?.type === 'authentication' ||
    info?.type === 'auth' ||
    /not logged in|no valid token|invalid user access token|user access token.*expired|未登录/i.test(
      message
    ) ||
    /needs_auth|not_logged_in|token_expired|login_required|user_not_authenticated|no_user_token/.test(
      info?.subtype ?? ''
    )
  ) {
    return {
      status: 'needs_auth',
      message,
      hint: '请在终端登录飞书用户账号，然后重新同步。',
      fixCommand
    }
  }
  if (error.code === 'ENOENT' || info?.subtype === 'not_configured') {
    return { status: 'unavailable', message, hint: '请安装并配置 lark-cli，或手动维护版本日期。' }
  }
  return { status: 'error', message, hint: '请检查飞书日历后重新同步。' }
}

async function readCalendars(read) {
  const rows = []
  const seen = new Set()
  let page
  do {
    const args = ['calendars', 'list']
    if (page) {
      args.push('--params', JSON.stringify({ page_token: page }))
    }
    const data = await read(args)
    if (!Array.isArray(data.calendar_list)) {
      throw new Error('飞书响应缺少日历列表')
    }
    rows.push(...data.calendar_list.filter((c) => !c.is_deleted && c.calendar_id))
    page = data.has_more ? data.page_token : undefined
    if (data.has_more && (!page || seen.has(page))) {
      throw new Error('飞书日历分页游标无效')
    }
    seen.add(page)
  } while (page)
  return rows
}

async function readVersions(read, id, now) {
  const midnight = Date.parse(`${releaseCalendarDay(now)}T00:00:00+08:00`) / 1000
  const day = 86400
  const end = midnight + 91 * day
  const events = []
  // instance_view 单次最多查询 40 天，并包含展开后的重复日程。
  for (let start = midnight - 45 * day; start < end; start += 35 * day) {
    const params = {
      calendar_id: id,
      start_time: String(start),
      end_time: String(Math.min(start + 35 * day, end) - 1)
    }
    const { items = [] } = await read([
      'events',
      'instance_view',
      '--params',
      JSON.stringify(params)
    ])
    if (!Array.isArray(items)) {
      throw new Error('飞书响应缺少日程列表')
    }
    events.push(...items)
  }
  return { versions: collectReleaseEvents(events), events: normalizeFeishuCalendarEvents(events) }
}

export class ReleaseCalendarService {
  constructor(directory, read = readLark) {
    this.filename = path.join(directory, 'release-calendar.json')
    this.read = read
    this.syncing = undefined
  }

  stored() {
    try {
      return JSON.parse(readFileSync(this.filename, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error
      }
      return {
        calendars: [],
        health: { status: 'unconfigured' },
        feishuVersions: [],
        manualVersions: []
      }
    }
  }

  state({ feishuVersions, ...stored }) {
    return {
      ...stored,
      calendars: stored.calendars ?? [],
      events: stored.events ?? [],
      versions: mergeReleaseVersions(feishuVersions, stored.manualVersions)
    }
  }

  get() {
    return this.state(this.stored())
  }

  update(patch) {
    const stored = { ...this.stored(), ...patch }
    writeAtomically(this.filename, `${JSON.stringify(stored, null, 2)}\n`, 0o600)
    return this.state(stored)
  }

  saveVersion({ version: label, ...dates }) {
    const version = normalizeVersionKey(label)
    if (!version) {
      throw new Error('请输入版本号，例如 215 或 2.1.5')
    }
    const others = this.stored().manualVersions.filter(
      (v) => normalizeVersionKey(v.label) !== version
    )
    return this.update({
      manualVersions: [...others, { version, label, ...dates, source: 'manual' }]
    })
  }

  deleteVersion({ version }) {
    const key = normalizeVersionKey(version)
    if (!key) {
      throw new Error('请输入版本号，例如 215 或 2.1.5')
    }
    return this.update({
      manualVersions: this.stored().manualVersions.filter(
        (v) => normalizeVersionKey(v.label) !== key
      )
    })
  }

  async sync({ calendarId } = {}) {
    if (this.syncing) {
      if (!calendarId || calendarId === this.syncing.id) {
        return this.syncing.promise
      }
      await this.syncing.promise
      return this.sync({ calendarId })
    }
    const promise = this.syncCalendar(calendarId)
    this.syncing = { id: calendarId, promise }
    try {
      return await promise
    } finally {
      this.syncing = undefined
    }
  }

  async syncCalendar(requestedId) {
    const now = new Date()
    const selectedId = requestedId ?? this.stored().calendarId
    const patch = { lastAttemptedAt: now.toISOString() }
    try {
      const rows = await readCalendars(this.read)
      patch.calendars = rows.map((c) => ({
        id: c.calendar_id,
        name: c.summary_alias || c.summary || c.calendar_id
      }))
      const selected = selectedId
        ? rows.find((c) => c.calendar_id === selectedId)
        : rows.find(
            (c) => ['primary', 'shared'].includes(c.type) && /版本|发版|release/i.test(c.summary)
          )
      if (!selected) {
        throw new Error('请选择可读取的飞书版本日历。')
      }
      const { versions, events } = await readVersions(this.read, selected.calendar_id, now)
      Object.assign(patch, {
        calendarId: selected.calendar_id,
        calendarName: selected.summary_alias || selected.summary || selected.calendar_id,
        feishuVersions: versions,
        events,
        lastSyncedAt: now.toISOString(),
        health: { status: 'ready' }
      })
    } catch (error) {
      patch.health = failureHealth(error)
    }
    return this.update(patch)
  }
}
