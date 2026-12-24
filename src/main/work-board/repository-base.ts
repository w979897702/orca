import path from 'node:path'
import { gitCredentialPromptGuardEnv } from '../../shared/git/commands/git-credential-prompt-env'
import { addWslEnvKeys } from '../../shared/shell/wsl/wsl-env'
import {
  dottedReleaseVersion,
  normalizeVersionKey,
  type ReleaseVersionEntry
} from '../../shared/work-items/release-calendar'
import type { RepositoryBase } from '../../shared/work-items/repository-base'
import { runWorkBoardCommand } from './work-board-command.mjs'

type Repository = {
  id: string
  name: string
  remoteUrl: string
  sourcePath: string
  defaultBranch: string
}
type OriginBranches = {
  source: 'remote' | 'local' | 'unavailable'
  branches: string[]
}

function repositoryFamily(repo: Repository) {
  const names = [repo.name, repo.remoteUrl, repo.sourcePath].map((value) =>
    value
      .trim()
      .split(/[?#]/)[0]
      .replace(/[\\/]+$/, '')
      .split(/[\\/:]/)
      .at(-1)
      ?.replace(/\.git$/i, '')
      .toLowerCase()
  )
  if (names.some((name) => name === 'mobile' || name?.startsWith('mobile-'))) {
    return 'mobile'
  }
  return names.some((name) => name && ['idl', 'platform', 'ominichannel', 'omini'].includes(name))
    ? 'release'
    : 'default'
}

export function repositoryBasePlan(
  repo: Repository,
  group: string,
  calendar: ReleaseVersionEntry[],
  explicit?: string,
  saved?: string
): RepositoryBase {
  const base = {
    repositoryId: repo.id,
    name: repo.name,
    candidates: [],
    status: 'matched' as const,
    expected: []
  }
  if (explicit !== undefined || saved !== undefined) {
    return {
      ...base,
      source: explicit !== undefined ? 'explicit' : 'saved',
      baseBranch: explicit ?? saved ?? null,
      message: explicit !== undefined ? '使用指定分支' : '沿用工作区已保存的基准分支'
    }
  }
  const family = repositoryFamily(repo)
  const key = normalizeVersionKey(group)
  const expected: string[] = []
  if (family === 'mobile' && key) {
    const version = dottedReleaseVersion(group, calendar)
    expected.push(`release/${version}`, `feature/${version}`)
  } else if (family === 'release' && key) {
    expected.push(`release/${key}`)
  }
  if (family === 'mobile') {
    return {
      ...base,
      expected,
      source: 'unavailable',
      baseBranch: null,
      status: 'blocked',
      message: key
        ? `未找到 ${expected.join(' 或 ')}，请明确选择基准分支`
        : 'Work 没有版本号，请明确选择基准分支'
    }
  }
  return {
    ...base,
    expected,
    baseBranch: repo.defaultBranch,
    source: 'default',
    message: '使用仓库默认分支'
  }
}

export function matchRepositoryBase(plan: RepositoryBase, refs: OriginBranches): RepositoryBase {
  const { source, branches } = refs
  const candidates = branches.slice(0, 8)
  const selected = plan.expected.find((branch) => branches.includes(branch))
  const base = { ...plan, candidates, source }
  if (selected) {
    return {
      ...base,
      status: 'matched',
      baseBranch: selected,
      message: source === 'remote' ? '匹配远端版本分支' : '远端查询失败，按本地 origin 引用选择'
    }
  }
  const offline =
    source === 'local' ? '远端查询失败，本地 origin 引用中' : '无法读取远端和本地引用，'
  if (plan.status === 'blocked') {
    return {
      ...base,
      message:
        source === 'remote' || !plan.expected.length ? plan.message : `${offline}${plan.message}`
    }
  }
  const missing = source === 'remote' ? '远端尚无' : `${offline}未找到`
  return {
    ...base,
    status: 'fallback',
    message: `${missing} ${plan.expected[0]}，已暂用 ${plan.baseBranch}`
  }
}

// 与 git-process-env 的非交互和离线策略保持一致，避免 worker 引入主进程启动模块。
function branchQueryEnvironments(sourcePath: string) {
  const remoteEnv = gitCredentialPromptGuardEnv({
    ...process.env,
    LANGUAGE: 'en',
    LC_ALL: 'en_US.UTF-8',
    LANG: 'en_US.UTF-8',
    GIT_LITERAL_PATHSPECS: '0',
    GIT_GLOB_PATHSPECS: '0',
    GIT_NOGLOB_PATHSPECS: '0',
    GIT_ICASE_PATHSPECS: '0',
    GIT_CEILING_DIRECTORIES: path.dirname(sourcePath)
  })
  const useBatchMode = !remoteEnv.GIT_SSH_COMMAND && !remoteEnv.GIT_SSH
  if (useBatchMode) {
    remoteEnv.GIT_SSH_COMMAND = 'ssh -o BatchMode=yes -o ConnectTimeout=8'
  }
  if (process.platform === 'win32') {
    remoteEnv.WSL_UTF8 = '1'
    if (useBatchMode) {
      addWslEnvKeys(remoteEnv, ['GIT_SSH_COMMAND'])
    }
  }
  const localEnv = { ...remoteEnv, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' }
  if (process.platform === 'win32') {
    addWslEnvKeys(localEnv, ['GIT_NO_LAZY_FETCH', 'GIT_ALLOW_PROTOCOL'])
  }
  return { remoteEnv, localEnv }
}

async function readBranches(sourcePath: string): Promise<OriginBranches> {
  const { remoteEnv, localEnv } = branchQueryEnvironments(sourcePath)
  const options = { cwd: sourcePath, maxBuffer: 4 * 1024 * 1024 }
  const [remote, local] = await Promise.allSettled([
    runWorkBoardCommand(
      'git',
      ['ls-remote', '--heads', 'origin', 'refs/heads/release/*', 'refs/heads/feature/*'],
      { ...options, env: remoteEnv, timeout: 10_000 }
    ),
    runWorkBoardCommand(
      'git',
      [
        'for-each-ref',
        '--sort=-committerdate',
        '--format=%(refname:strip=3)',
        'refs/remotes/origin/feature/',
        'refs/remotes/origin/release/'
      ],
      { ...options, env: localEnv, timeout: 1500 }
    )
  ])
  const recent =
    local.status === 'fulfilled' ? local.value.stdout.trim().split(/\r?\n/).filter(Boolean) : []
  if (remote.status === 'rejected') {
    return { source: local.status === 'fulfilled' ? 'local' : 'unavailable', branches: recent }
  }
  // ls-remote 不含提交时间。仅对远端仍存在的分支采用本地提交时间排序，其余按版本倒序补齐。
  const heads = new Set<string>()
  for (const line of remote.value.stdout.split(/\r?\n/)) {
    const name = line.split('\trefs/heads/')[1]
    if (name) {
      heads.add(name)
    }
  }
  const known = recent.filter((branch) => heads.delete(branch))
  const order = new Intl.Collator('en', { numeric: true })
  return {
    source: 'remote',
    branches: [...known, ...[...heads].sort((a, b) => order.compare(b, a))]
  }
}

export class RepositoryBaseResolver {
  private cache = new Map<string, { expires: number; result: Promise<OriginBranches> }>()

  async resolve(repo: Repository, plan: RepositoryBase, preview: boolean) {
    if (plan.status !== 'blocked' && !plan.expected.length) {
      return plan
    }
    const now = Date.now()
    const key = repo.sourcePath
    let entry = this.cache.get(key)
    if (!entry || entry.expires < now || !preview) {
      for (const [id, cached] of this.cache) {
        if (cached.expires < now) {
          this.cache.delete(id)
        }
      }
      entry = { expires: now + 15_000, result: readBranches(key) }
      this.cache.set(key, entry)
    }
    const refs = await entry.result
    // 正式领取可能已发起新查询，旧预览失败时只能清掉自己的缓存。
    if (refs.source !== 'remote' && this.cache.get(key) === entry) {
      this.cache.delete(key)
    }
    return matchRepositoryBase(plan, refs)
  }
}
