import { extractWatchableWorkDocs, isTechSpecTitle } from '../../shared/work-items/quick-intake.ts'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { docWatchSnapshot } from '../../shared/work-items/doc-watch-model.ts'
import { writeAtomically } from './atomic-text-file.mjs'
import { resolveWatchCli, watchJson } from './doc-watch-cli.mjs'
import { readFeishu, feishuClient } from './doc-watch-feishu.mjs'

const cooldown = 15 * 60_000
function hash(value) {
  const stable = JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]])
        )
      : v
  )
  return createHash('sha256').update(stable).digest('hex')
}

async function figma(entry, metadata, nodes, run) {
  if (!metadata.has(entry.fileKey)) {
    metadata.set(entry.fileKey, watchJson(run, ['metadata', entry.url]))
  }
  const result = await metadata.get(entry.fileKey)
  const file = result.file ?? result
  if (!file.version) {
    throw new Error('Figma 未返回文件版本')
  }
  const version = String(file.version)
  if (!entry.nodeId) {
    return {
      title: file.name,
      latest: { version },
      checkedFileVersion: version,
      editedAt: file.lastModified ?? file.last_touched_at
    }
  }
  if (entry.checkedFileVersion === version && entry.latest) {
    return { latest: entry.latest, checkedFileVersion: version }
  }
  if (!nodes.has(entry.url)) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'orca-figma-node-'))
    try {
      await run([
        'dump',
        '--file',
        entry.fileKey,
        '--ids',
        entry.nodeId,
        '--version',
        version,
        '--out',
        dir,
        '--full'
      ])
      const raw = JSON.parse(await readFile(path.join(dir, 'raw', 'nodes.json'), 'utf8'))
      const document = raw.nodes?.[entry.nodeId]?.document
      if (!document) {
        throw new Error('Figma 未返回目标节点')
      }
      nodes.set(entry.url, { hash: hash(document), title: document.name })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
  const { hash: nodeHash, title } = nodes.get(entry.url)
  return {
    title,
    latest: entry.latest?.nodeHash === nodeHash ? entry.latest : { version, nodeHash },
    checkedFileVersion: version,
    editedAt: file.lastModified ?? file.last_touched_at
  }
}

function reasons(entry, latest) {
  const base = entry.baseline
  if (!base) {
    return []
  }
  if (entry.kind === 'figma') {
    if (entry.nodeId) {
      return base.nodeHash !== latest.nodeHash ? ['figma_node_changed'] : []
    }
    return base.version !== latest.version ? ['figma_file_changed'] : []
  }
  return [
    ...(base.version !== latest.version ? ['doc_revised'] : []),
    ...(base.comments !== latest.comments ? ['comments_changed'] : [])
  ]
}

function resolvedTechSpec(target, title) {
  return target.kind === 'feishu' && target.name === '飞书文档' && isTechSpecTitle(title)
}

export class DocWatchService {
  queue = Promise.resolve()
  backoffUntil = 0
  constructor(directory, targets) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.file = path.join(directory, 'doc-watch.json')
    this.targets = targets
  }
  get state() {
    return (this.snapshot ??= existsSync(this.file)
      ? docWatchSnapshot.parse(JSON.parse(readFileSync(this.file, 'utf8')))
      : { entries: [] })
  }
  currentEntries(docs, { keepTitleCache = false } = {}) {
    const key = (e) => JSON.stringify([e.workId, e.url])
    const targets = new Map(docs.map((doc) => [key(doc), doc]))
    return this.state.entries.flatMap((entry) => {
      const target = targets.get(key(entry))
      if (!target) {
        return []
      }
      if (resolvedTechSpec(target, entry.name)) {
        // 保留裸链的标题，避免下次轮询重新请求已排除的文档。
        return keepTitleCache ? [{ ...entry, hasUpdate: false, reasons: [] }] : []
      }
      return [entry]
    })
  }
  get(items, getWorkspace) {
    return structuredClone({ entries: this.currentEntries(this.targets(items, getWorkspace)) })
  }
  save(entries) {
    const state = { entries }
    writeAtomically(this.file, JSON.stringify(state), 0o600)
    this.snapshot = state
  }
  patch(workId, url, change) {
    const entry = this.state.entries.find((e) => e.workId === workId && e.url === url)
    if (!entry) {
      throw new Error('资料链接已变更，请刷新')
    }
    this.save(this.state.entries.map((e) => (e === entry ? { ...e, ...change(e) } : e)))
    return this.get()
  }
  ack({ workId, url, expectedVersion, expectedComments }) {
    const current = this.state.entries.find((e) => e.workId === workId && e.url === url)
    if (
      !current ||
      (expectedVersion !== undefined && expectedVersion !== (current.latest?.version ?? null)) ||
      (expectedComments !== undefined && expectedComments !== (current.latest?.comments ?? null))
    ) {
      return { acked: false, stale: true, snapshot: this.get() }
    }
    const snapshot = this.patch(workId, url, (e) => ({
      baseline: e.latest,
      hasUpdate: false,
      reasons: []
    }))
    return { acked: true, stale: false, snapshot }
  }
  setMuted({ workId, url, muted }) {
    if (muted && !this.state.entries.some((e) => e.workId === workId && e.url === url)) {
      const target = this.targets().find((e) => e.workId === workId && e.url === url)
      if (target) {
        this.save([
          ...this.state.entries,
          { ...target, checkedAt: '', muted, hasUpdate: false, reasons: [] }
        ])
        return this.get()
      }
    }
    return this.patch(workId, url, (e) => ({ muted, hasUpdate: !muted && e.reasons.length > 0 }))
  }
  refresh(params = {}) {
    const next = this.queue.then(() => this.scan(params))
    this.queue = next.catch(() => {})
    return next
  }
  async scan({ targets, force }) {
    const docs = this.targets()
    this.save(this.currentEntries(docs, { keepTitleCache: true }))
    const metadata = new Map(),
      nodes = new Map()
    let lark, figmaCli
    for (const target of docs) {
      if (targets && !targets.includes(target.workId)) {
        continue
      }
      const match = (e) => e.workId === target.workId && e.url === target.url
      const old = this.state.entries.find(match)
      if (
        old?.muted ||
        (old && resolvedTechSpec(target, old.name)) ||
        (!force && old?.unsupported) ||
        (!force && Date.now() - Date.parse(old?.checkedAt) < cooldown)
      ) {
        continue
      }
      if (target.kind === 'figma' && Date.now() < this.backoffUntil) {
        continue
      }
      const defaultName = target.name === '飞书文档' || target.name === 'Figma 设计稿'
      const entry = {
        muted: false,
        hasUpdate: false,
        reasons: [],
        ...old,
        ...target,
        name: defaultName ? old?.name || target.name : target.name,
        checkedAt: new Date().toISOString(),
        error: undefined
      }
      let patch
      try {
        const result =
          target.kind === 'figma'
            ? await figma(entry, metadata, nodes, await (figmaCli ??= resolveWatchCli('figma-cli')))
            : await readFeishu(entry, await (lark ??= feishuClient()), hash)
        const current = this.state.entries.find(match) ?? entry
        if (result.unsupported) {
          patch = { unsupported: true }
        } else {
          const latest = result.latest
          let baseline = current.baseline ?? latest
          // 修订号与修改时间不能直接比较，切换探针时保留已有正文和评论告警。
          if (
            entry.kind === 'feishu' &&
            (baseline.versionKind ?? 'revision_id') !== latest.versionKind &&
            !current.reasons.includes('doc_revised')
          ) {
            baseline = { ...baseline, version: latest.version, versionKind: latest.versionKind }
          }
          const changes = reasons({ ...current, baseline }, latest)
          const changed =
            latest.version !== current.latest?.version ||
            latest.comments !== current.latest?.comments
          patch = {
            unsupported: false,
            lastSuccessAt: new Date().toISOString(),
            latest,
            name: defaultName ? result.title || entry.name : target.name,
            baseline,
            editedAt: result.editedAt ?? current.editedAt,
            checkedFileVersion: result.checkedFileVersion,
            updatedAt: changed
              ? changes.includes('comments_changed')
                ? entry.checkedAt
                : (result.editedAt ?? entry.checkedAt)
              : current.updatedAt,
            muted: current.muted,
            hasUpdate: !current.muted && changes.length > 0,
            reasons: changes
          }
        }
      } catch (error) {
        const message = String(error.stderr || error.stdout || error.message).slice(0, 500)
        if (entry.kind === 'figma' && /429|rate.limit/i.test(message)) {
          this.backoffUntil =
            Date.now() +
            Math.max(cooldown, Number(message.match(/retry.after\D+(\d+)/i)?.[1] ?? 0) * 1000)
        }
        patch = { error: message }
      }
      if (resolvedTechSpec(target, patch.name ?? entry.name)) {
        patch.hasUpdate = false
        patch.reasons = []
      }
      const current = this.state.entries.find(match)
      this.save([
        ...this.state.entries.filter((e) => !match(e)),
        {
          ...entry,
          ...current,
          ...target,
          name: entry.name,
          docToken: entry.docToken,
          checkedAt: entry.checkedAt,
          error: undefined,
          ...patch
        }
      ])
    }
    return this.get()
  }
}

export function createDocWatch(userData, workItems, store) {
  return new DocWatchService(
    path.join(userData, 'work-board'),
    (items = workItems.getSnapshot().items, getWorkspace = (id) => store.getWorkspace(id)) =>
      items
        .filter((item) => !['done', 'canceled'].includes(item.status))
        .flatMap((item) =>
          extractWatchableWorkDocs(
            item.description,
            item.workspaceId ? getWorkspace(item.workspaceId)?.resources : []
          ).map((doc) => ({ ...doc, workId: item.id }))
        )
  )
}
