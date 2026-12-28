import { randomUUID } from 'node:crypto'
import { cachedJson } from './board-file-cache.mjs'
import path from 'node:path'
import {
  computeScheduleDiff,
  mergeUnreadScheduleDiff,
  scheduleDiffCount,
  parseFeishuBaseUrl
} from '../../shared/work-items/release-schedule.ts'
import { normalizeVersionKey } from '../../shared/work-items/release-calendar.ts'
import { writeAtomically } from './atomic-text-file.mjs'
import { readLark, readRecords, syncHealth } from './release-schedule-lark.mjs'

function describe(record, sourceUrl) {
  const source = new URL(sourceUrl)
  source.searchParams.set('record', record.recordId)
  return [
    `飞书排期：${source.href}`,
    record.version && `版本：${record.version}`,
    record.status && `状态：${record.status}`,
    record.isMinimal && '极简需求：是',
    record.developers.length && `研发：${record.developers.map((p) => p.name || p.id).join('、')}`,
    record.owners.length && `对接人：${record.owners.map((p) => p.name || p.id).join('、')}`,
    record.qaDate && `提测时间：${record.qaDate}`,
    record.releaseDate && `期望上线时间：${record.releaseDate}`,
    record.progressNote && `进展说明：${record.progressNote}`,
    ...record.resources.map((r) => `[${r.name}](${r.url})`)
  ]
    .filter(Boolean)
    .join('\n')
}

export class ReleaseScheduleService {
  constructor(directory, workItems, environments, read = readLark) {
    this.filename = path.join(directory, 'release-schedule.json')
    this.workItems = workItems
    this.environments = environments
    this.file = cachedJson(this.filename, () => ({
      records: [],
      importedByRecordId: {},
      health: { status: 'unconfigured' }
    }))
    this.read = read
    this.queue = Promise.resolve()
  }

  stored() {
    return this.file.read()
  }

  save(stored) {
    writeAtomically(this.filename, `${JSON.stringify(stored)}\n`, 0o600)
    this.file.invalidate()
  }

  get(rows) {
    const { otherTables: _tables, pendingByRecordId: _pending, ...state } = this.stored()
    const items = new Map(
      (rows ?? this.workItems.getSnapshot({ summary: true }).items).map((i) => [i.id, i.identifier])
    )
    const links = Object.entries(state.importedByRecordId).filter(([, id]) => items.has(id))
    return {
      ...state,
      importedByRecordId: Object.fromEntries(links),
      identifiersByWorkId: Object.fromEntries(links.map(([, id]) => [id, items.get(id)]))
    }
  }

  /**
   * @template T
   * @param {() => T | Promise<T>} run
   * @returns {Promise<T>}
   */
  enqueue(run) {
    const result = this.queue.then(run)
    this.queue = result.then(
      () => {},
      () => {}
    )
    return result
  }

  ackDiff() {
    return this.enqueue(() => {
      const stored = this.stored()
      delete stored.unreadDiff
      this.save(stored)
      return this.get()
    })
  }

  sync({ url } = {}) {
    return this.enqueue(async () => {
      const stored = this.stored()
      const sourceUrl = url?.trim() ?? stored.sourceUrl
      if (!sourceUrl) {
        throw new Error('请先粘贴飞书多维表格链接。')
      }
      const coords = parseFeishuBaseUrl(sourceUrl)
      if (coords.baseToken !== stored.baseToken || coords.tableId !== stored.tableId) {
        const tables = (stored.otherTables ??= {})
        if (stored.tableId) {
          tables[`${stored.baseToken}/${stored.tableId}`] = {
            importedByRecordId: stored.importedByRecordId,
            pendingByRecordId: stored.pendingByRecordId
          }
        }
        const key = `${coords.baseToken}/${coords.tableId}`
        stored.importedByRecordId = tables[key]?.importedByRecordId ?? {}
        stored.pendingByRecordId = tables[key]?.pendingByRecordId ?? {}
        delete tables[key]
      }
      if (
        coords.baseToken !== stored.baseToken ||
        coords.tableId !== stored.tableId ||
        coords.viewId !== stored.viewId
      ) {
        Object.assign(stored, {
          records: [],
          lastSyncedAt: undefined,
          unreadDiff: undefined,
          truncated: false
        })
      }
      Object.assign(stored, coords, {
        sourceUrl,
        currentUser: undefined,
        lastAttemptedAt: new Date().toISOString()
      })
      try {
        const auth = await this.read(['auth', 'status'])
        const user = auth.identities?.user
        if (!user || user.available === false || !(user.openId || user.userName)) {
          throw Object.assign(new Error('请先在终端登录飞书用户账号。'), {
            lark: { type: 'authentication' }
          })
        }
        stored.currentUser = { openId: user.openId ?? '', userName: user.userName ?? '' }
        const next = await readRecords(this.read, coords)
        const previous = stored.lastSyncedAt ? stored.records : null
        const active = new Set(this.workItems.getSnapshot().items.map((item) => item.id))
        const links = Object.fromEntries(
          Object.entries(stored.importedByRecordId).filter(([, id]) => active.has(id))
        )
        const diff = computeScheduleDiff(previous, next.records, links, stored.currentUser)
        // 超过分页上限时，未出现在本批的条目不能判作删除。
        if (next.truncated) {
          delete diff.deleted
        }
        const unread = mergeUnreadScheduleDiff(
          stored.unreadDiff,
          diff,
          next.records,
          links,
          stored.currentUser
        )
        stored.unreadDiff = scheduleDiffCount(unread) ? unread : undefined
        Object.assign(stored, next, {
          lastSyncedAt: new Date().toISOString(),
          health: { status: 'ready' }
        })
      } catch (error) {
        stored.health = syncHealth(error)
      }
      this.save(stored)
      return this.get()
    })
  }

  import({ recordIds, groupStyle = undefined, sourceUrl = undefined }) {
    return this.enqueue(async () => {
      const stored = this.stored()
      if (sourceUrl && stored.sourceUrl !== sourceUrl) {
        throw new Error('排期来源已变更，请刷新后再导入。')
      }
      const rows = new Map(stored.records.map((r) => [r.recordId, r]))
      const records = [...new Set(recordIds)].map((id) => {
        if (!rows.has(id)) {
          throw new Error(`排期记录不存在，请重新同步：${id}`)
        }
        return rows.get(id)
      })
      const items = this.workItems.getSnapshot().items
      const active = new Set(items.map((i) => i.id))
      const groups = new Set(items.map((i) => i.groupName).filter(Boolean))
      const created = [],
        linked = [],
        failures = []
      const pending = (stored.pendingByRecordId ??= {})
      const todo = records.filter((record) => {
        const id = stored.importedByRecordId[record.recordId]
        if (active.has(id)) {
          linked.push(id)
          return false
        }
        // 先保存建单 ID；建单后挂载失败或应用退出，可在同一 Work 上重试。
        const reserved = pending[record.recordId]
        if (
          !reserved ||
          this.workItems.store.itemRow(reserved, { includeDeleted: true })?.deleted_at
        ) {
          pending[record.recordId] = `schedule-record-${randomUUID()}`
        }
        return true
      })
      this.save(stored)
      for (const record of todo) {
        try {
          const groupName =
            groupStyle === 'normalized'
              ? (record.versionKey ?? record.version)
              : groupStyle === 'raw' || groups.has(record.version)
                ? record.version
                : ([...groups].find(
                    (g) => record.versionKey && normalizeVersionKey(g) === record.versionKey
                  ) ?? record.version)
          const item = this.workItems.createItem(
            {
              title: record.title,
              priority: record.priority,
              workflowPreset: 'standard',
              description: describe(record, stored.sourceUrl),
              groupName
            },
            { creationId: pending[record.recordId] }
          )
          if (record.resources.length) {
            await this.environments.prepare(item.id, {
              repositories: [],
              resources: record.resources,
              ifVersion: item.version
            })
          }
          stored.importedByRecordId[record.recordId] = item.id
          delete pending[record.recordId]
          if (groupName) {
            groups.add(groupName)
          }
          created.push(item.id)
        } catch (error) {
          failures.push({ recordId: record.recordId, message: error.message })
        }
      }
      this.save(stored)
      return { state: this.get(), created, linked, failures }
    })
  }
}
