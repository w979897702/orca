import { normalizeVersionKey, type ReleaseCalendarHealth } from './release-calendar'
import type { MobileWorkBoardItem } from './mobile-work-board'
import { parseQuickIntakeInput } from './quick-intake'

type Person = { id: string; name: string }
type Resource = { name: string; url: string }
type Priority = MobileWorkBoardItem['priority']

export type ScheduleRecord = {
  recordId: string
  title: string
  version: string
  versionKey: string | null
  priority: Priority
  status: string
  developers: Person[]
  owners: Person[]
  resources: Resource[]
  isMinimal: boolean
  qaDate?: string
  releaseDate?: string
  progressNote: string
}

export {
  computeScheduleDiff,
  mergeUnreadScheduleDiff,
  scheduleDiffCount,
  scheduleIncludesUser
} from './release-schedule-diff'
export type { ScheduleDiff, ScheduleUpdate } from './release-schedule-diff'
import type { CurrentUser, ScheduleDiff } from './release-schedule-diff'

export type ReleaseScheduleState = {
  unreadDiff?: ScheduleDiff
  sourceUrl?: string
  baseToken?: string
  tableId?: string
  viewId?: string
  lastSyncedAt?: string
  lastAttemptedAt?: string
  currentUser?: CurrentUser
  health: ReleaseCalendarHealth | { status: 'forbidden'; message: string; fixCommand: string }
  truncated?: boolean
  records: ScheduleRecord[]
  importedByRecordId: Record<string, string>
  identifiersByWorkId: Record<string, string>
}
export type ScheduleImportResult = {
  state: ReleaseScheduleState
  created: string[]
  linked: string[]
  failures: { recordId: string; message: string }[]
}

export function parseFeishuBaseUrl(raw: string) {
  const url = URL.parse(raw.trim())
  const baseToken = url?.pathname.match(/^\/base\/([a-z0-9]+)\/?$/i)?.[1]
  if (!url || url.protocol !== 'https:' || url.username || url.password || !baseToken) {
    throw new Error('请输入包含 /base/ 的 HTTPS 多维表格链接。')
  }
  const tableId = url.searchParams.get('table')
  const viewId = url.searchParams.get('view')
  if (!tableId || !/^tbl[a-z0-9]+$/i.test(tableId)) {
    throw new Error('链接中缺少有效的 table 数据表 ID。')
  }
  if (viewId !== null && !/^vew[a-z0-9]+$/i.test(viewId)) {
    throw new Error('链接中的 view 视图 ID 无效。')
  }
  return { baseToken, tableId, viewId: viewId ?? undefined }
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
}

function cellText(raw: unknown): string {
  if (Array.isArray(raw)) {
    return raw.map(cellText).join('').trim()
  }
  if (typeof raw === 'string') {
    return raw.trim()
  }
  const cell = isRecord(raw) ? raw : {}
  return typeof cell.text === 'string'
    ? cell.text.trim()
    : typeof cell.name === 'string'
      ? cell.name.trim()
      : ''
}

export function mapSchedulePriority(raw: unknown): Priority {
  switch (cellText(raw).toUpperCase()) {
    case 'P0':
      return 'urgent'
    case 'P1':
      return 'high'
    case 'P2':
      return 'medium'
    case 'P3':
      return 'low'
    default:
      return 'none'
  }
}

function people(raw: unknown): Person[] {
  return (Array.isArray(raw) ? raw : [raw])
    .map((value) => {
      const person = isRecord(value) ? value : {}
      return { id: cellText(person.id ?? person.open_id), name: cellText(value) }
    })
    .filter((person) => person.id || person.name)
}

function collectResources(raw: unknown, field: string, result: Map<string, Resource>) {
  if (Array.isArray(raw)) {
    for (const part of raw) {
      collectResources(part, field, result)
    }
    return
  }
  function add(url: string, name: string) {
    const parsed = URL.parse(url)
    if (parsed && ['http:', 'https:'].includes(parsed.protocol) && !result.has(parsed.href)) {
      result.set(parsed.href, { name: name || field, url })
    }
  }
  const rich = isRecord(raw) ? raw : {}
  const target = cellText(rich.link ?? rich.url ?? rich.href)
  if (target) {
    add(target, cellText(raw))
    return
  }
  const remainder = cellText(raw).replace(
    /\[([^\]]*)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/gi,
    (_match, name: string, url: string) => {
      add(url, name)
      return ''
    }
  )
  for (const { url } of parseQuickIntakeInput(remainder).resources) {
    add(url, field)
  }
}

export function parseScheduleRecord(raw: unknown): ScheduleRecord | null {
  const row = isRecord(raw) ? raw : {}
  const recordId = cellText(row.record_id ?? row.recordId)
  if (!recordId) {
    throw new Error('飞书排期记录缺少 record_id。')
  }
  const fields = isRecord(row.fields) ? row.fields : row
  const field = (...names: string[]) =>
    names
      .map((name) => fields[name])
      .find((value) => value != null && value !== '' && !(Array.isArray(value) && !value.length))
  const title = cellText(field('事项', '需求名称', '标题', 'Title'))
  if (!title) {
    return null
  }
  const version = cellText(field('版本', 'Version'))
  const resources = new Map<string, Resource>()
  for (const name of ['PRD需求文档', 'PRD', '设计稿', 'Figma']) {
    collectResources(fields[name], name, resources)
  }
  const date = (name: string) => cellText(fields[name]).match(/^\d{4}-\d{2}-\d{2}(?=$|[ T])/u)?.[0]
  return {
    recordId,
    title,
    version,
    versionKey: normalizeVersionKey(version),
    status: cellText(field('状态', 'Status')),
    priority: mapSchedulePriority(field('优先级', 'Priority')),
    developers: people(field('研发', '开发', 'Developers')),
    owners: people(field('对接人', '负责人', 'Owners')),
    resources: [...resources.values()],
    isMinimal: cellText(fields.极简需求) === '是',
    qaDate: date('提测时间'),
    releaseDate: date('期望上线时间'),
    progressNote: cellText(field('进展说明', '备注'))
  }
}
