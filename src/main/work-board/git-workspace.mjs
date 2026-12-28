import {
  inspectCleanup,
  inspectResidual,
  removeResidual,
  removeWorktree,
  inspectWorkspaceDirectory,
  inspectRootContents,
  removeRootEntries,
  removeWorkspaceDirectory,
  removeManagedRepositoryCache
} from './git-worktree-cleanup.mjs'
import { existsSync } from 'node:fs'
import { mkdir, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { runWorkBoardCommand as execFileAsync } from './work-board-command.mjs'
const MAX_GIT_OUTPUT = 4 * 1024 * 1024
const TRANSIENT_GIT_ERROR =
  /connection closed|connection reset|timed out|could not resolve host|failed to connect|network is unreachable|broken pipe|early eof|unexpected disconnect|ssl|tls|curl (?:error )?(?:6|7|18|28|35|56)/i

function expandHome(value) {
  if (value === '~') {
    return os.homedir()
  }
  if (value.startsWith('~/')) {
    return path.join(os.homedir(), value.slice(2))
  }
  return value
}

export function errorMessage(error) {
  return String(error?.stderr || error?.stdout || error?.message || 'Git 操作失败')
    .trim()
    .slice(0, 2_000)
}

function sanitizeError(error, secrets = []) {
  let message = errorMessage(error)
  for (const secret of secrets.filter(Boolean)) {
    message = message.split(secret).join('<已隐藏仓库地址>')
  }
  return message.replace(/https?:\/\/[^\s/@]+:[^\s/@]+@/g, 'https://<已隐藏凭证>@')
}

function githubHttpsUrl(remoteUrl) {
  const value = String(remoteUrl || '').trim()
  const scp = value.match(/^git@(?:github\.com|ssh\.github\.com):(.+)$/i)
  if (scp) {
    return `https://github.com/${scp[1].replace(/^\/+/, '')}`
  }
  try {
    const url = new URL(value)
    return ['ssh:', 'git:'].includes(url.protocol) &&
      ['github.com', 'ssh.github.com'].includes(url.hostname.toLowerCase())
      ? `https://github.com${url.pathname}`
      : ''
  } catch {
    return ''
  }
}

function normalizeName(value) {
  return (
    value
      .replace(/\.git$/i, '')
      .replace(/\/$/, '')
      .split(/[/:]/)
      .at(-1) || 'repository'
  )
}

function slug(value, fallback) {
  return (
    String(value || '')
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^[._-]+|[._-]+$/g, '')
      .slice(0, 80) || fallback
  )
}

export function isInside(base, target) {
  const relative = path.relative(path.resolve(base), path.resolve(target))
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  )
}

export function workspaceFolderName(workspaceId) {
  return slug(workspaceId, 'workspace')
}

export function repositoryFolderName(name, id) {
  return slug(name, `repo-${String(id).slice(0, 8)}`)
}

export class GitWorkspace {
  constructor({ cacheRoot } = {}) {
    this.cacheRoot = path.resolve(expandHome(cacheRoot))
  }

  /**
   * @param {string[]} args
   * @param {{cwd?:string,secrets?:string[],timeoutMs?:number,signal?:AbortSignal}} [options]
   */
  async git(args, options = {}) {
    const { cwd, secrets = [], timeoutMs = 300_000 } = options
    try {
      const { stdout = '' } = await execFileAsync('git', args, {
        cwd,
        encoding: 'utf8',
        maxBuffer: MAX_GIT_OUTPUT,
        timeout: timeoutMs,
        signal: options.signal,
        env: options.signal ? { ...process.env, GIT_OPTIONAL_LOCKS: '0' } : undefined
      })
      return stdout.trim()
    } catch (cause) {
      const error = new Error(sanitizeError(cause, secrets))
      error.cause = cause
      throw error
    }
  }

  async #gitExists(args, options = {}) {
    try {
      await this.git(args, options)
      return true
    } catch (error) {
      if (error.cause?.code === 1 || error.cause?.code === 128) {
        return false
      }
      throw error
    }
  }

  async #gitWithFallback(args, { remoteUrl, fallbackArgs } = {}) {
    try {
      return await this.git(args, { secrets: [remoteUrl] })
    } catch (error) {
      const httpsUrl = githubHttpsUrl(remoteUrl)
      if (!httpsUrl || !TRANSIENT_GIT_ERROR.test(error.message)) {
        throw error
      }
      return this.git(fallbackArgs(httpsUrl), { secrets: [remoteUrl, httpsUrl] })
    }
  }

  async validateBranchName(branchName) {
    const normalized = typeof branchName === 'string' ? branchName.trim() : ''
    if (!normalized || normalized.length > 120) {
      throw new Error('分支名必须为 1 到 120 个字符')
    }
    await this.git(['check-ref-format', '--branch', normalized])
    return normalized
  }

  async inspectLocalRepository(localPath) {
    const value = String(localPath || '').trim()
    if (!value) {
      throw new Error('本地仓库路径不能为空')
    }
    const requestedPath = path.resolve(expandHome(value))
    if (!existsSync(requestedPath)) {
      throw new Error('本地仓库路径不存在')
    }
    const sourcePath = await realpath(
      await this.git(['-C', requestedPath, 'rev-parse', '--show-toplevel'])
    )
    const remoteUrl = await this.git(['-C', sourcePath, 'remote', 'get-url', 'origin'])
    let defaultBranch = ''
    try {
      defaultBranch = (
        await this.git([
          '-C',
          sourcePath,
          'symbolic-ref',
          '--quiet',
          '--short',
          'refs/remotes/origin/HEAD'
        ])
      ).replace(/^origin\//, '')
    } catch {}
    if (!defaultBranch) {
      for (const candidate of ['main', 'master']) {
        if (
          await this.#gitExists([
            '-C',
            sourcePath,
            'show-ref',
            '--verify',
            '--quiet',
            `refs/remotes/origin/${candidate}`
          ])
        ) {
          defaultBranch = candidate
          break
        }
      }
    }
    if (!defaultBranch) {
      defaultBranch = await this.git(['-C', sourcePath, 'branch', '--show-current'])
    }
    if (!defaultBranch) {
      throw new Error('无法识别仓库默认分支，请先设置 origin/HEAD')
    }
    return { name: normalizeName(remoteUrl || sourcePath), remoteUrl, defaultBranch, sourcePath }
  }

  async createManagedRepository({ id, remoteUrl }) {
    await mkdir(this.cacheRoot, { recursive: true })
    const sourcePath = path.resolve(this.cacheRoot, id)
    if (path.dirname(sourcePath) !== this.cacheRoot) {
      throw new Error('托管仓库缓存路径无效')
    }
    if (existsSync(sourcePath)) {
      throw new Error('托管仓库缓存路径已存在')
    }
    try {
      await this.#gitWithFallback(
        ['clone', '--no-checkout', '--origin', 'origin', '--', remoteUrl, sourcePath],
        {
          remoteUrl,
          fallbackArgs: (httpsUrl) => [
            'clone',
            '--no-checkout',
            '--origin',
            'origin',
            '--',
            httpsUrl,
            sourcePath
          ]
        }
      )
      await this.git(['-C', sourcePath, 'remote', 'set-url', 'origin', remoteUrl], {
        secrets: [remoteUrl]
      })
      return sourcePath
    } catch (error) {
      if (existsSync(sourcePath)) {
        throw new Error(`${error.message}；失败缓存已保留在 ${sourcePath}，请检查后手动处理`)
      }
      throw error
    }
  }

  async #checkedOutBranchPaths(sourcePath) {
    const output = await this.git(['-C', sourcePath, 'worktree', 'list', '--porcelain'])
    const entries = []
    let current = {}
    for (const line of output.split('\n')) {
      if (!line) {
        if (current.worktree) {
          entries.push(current)
        }
        current = {}
      } else if (line.startsWith('worktree ')) {
        current.worktree = line.slice(9)
      } else if (line.startsWith('branch refs/heads/')) {
        current.branch = line.slice('branch refs/heads/'.length)
      }
    }
    if (current.worktree) {
      entries.push(current)
    }
    return entries
  }

  async prepareWorktree({
    repository,
    branchName,
    worktreePath,
    reuseExistingBranch = false,
    requireExistingBranch = false,
    resumeIncludes = false
  }) {
    const sourcePath = path.resolve(repository.sourcePath)
    const target = path.resolve(worktreePath)
    if (resumeIncludes && existsSync(target)) {
      await this.inspectCleanup({
        repository,
        branchName,
        worktreePath: target,
        workspacePath: path.dirname(target),
        allowDirty: true,
        verifyOwnership: true
      })
      if ((await this.git(['-C', target, 'branch', '--show-current'])) !== branchName) {
        throw new Error('工作分支已变化，无法继续准备本机文件')
      }
      return { baseCommit: repository.baseCommit }
    }
    if (existsSync(target)) {
      throw new Error(`worktree 目录已存在：${target}`)
    }
    await this.git(['-C', sourcePath, 'rev-parse', '--is-inside-work-tree'])
    const baseRef = `refs/remotes/origin/${repository.baseBranch}`
    // 重新检出时沿用原基准提交，版本分支可能已经下线。
    let baseCommit = requireExistingBranch ? repository.baseCommit : null
    if (!baseCommit) {
      const refspec = `+refs/heads/${repository.baseBranch}:${baseRef}`
      await this.#gitWithFallback(['-C', sourcePath, 'fetch', 'origin', refspec], {
        remoteUrl: repository.remoteUrl,
        fallbackArgs: (url) => ['-C', sourcePath, 'fetch', url, refspec]
      })
      baseCommit = await this.git(['-C', sourcePath, 'rev-parse', baseRef])
    }
    const localExists = await this.#gitExists([
      '-C',
      sourcePath,
      'show-ref',
      '--verify',
      '--quiet',
      `refs/heads/${branchName}`
    ])
    const remoteOutput =
      !localExists &&
      (await this.#gitWithFallback(
        ['-C', sourcePath, 'ls-remote', '--heads', 'origin', `refs/heads/${branchName}`],
        {
          remoteUrl: repository.remoteUrl,
          fallbackArgs: (httpsUrl) => [
            '-C',
            sourcePath,
            'ls-remote',
            '--heads',
            httpsUrl,
            `refs/heads/${branchName}`
          ]
        }
      ))
    const remoteExists = Boolean(remoteOutput)
    if (requireExistingBranch && !localExists && !remoteExists) {
      throw new Error(`工作分支不存在：${branchName}`)
    }
    if (localExists) {
      const checkout = (await this.#checkedOutBranchPaths(sourcePath)).find(
        (entry) => entry.branch === branchName
      )
      if (checkout) {
        throw new Error(`本地分支 ${branchName} 已在其他 worktree 检出：${checkout.worktree}`)
      }
      if (!reuseExistingBranch) {
        throw new Error(`本地分支已存在：${branchName}；请明确选择复用`)
      }
    } else if (remoteExists && !reuseExistingBranch) {
      throw new Error(`远端分支已存在：${branchName}；请明确选择复用`)
    }
    await mkdir(path.dirname(target), { recursive: true })
    if (localExists) {
      await this.git(['-C', sourcePath, 'worktree', 'add', target, branchName])
    } else if (remoteExists) {
      await this.#gitWithFallback(
        [
          '-C',
          sourcePath,
          'fetch',
          'origin',
          `+refs/heads/${branchName}:refs/remotes/origin/${branchName}`
        ],
        {
          remoteUrl: repository.remoteUrl,
          fallbackArgs: (httpsUrl) => [
            '-C',
            sourcePath,
            'fetch',
            httpsUrl,
            `+refs/heads/${branchName}:refs/remotes/origin/${branchName}`
          ]
        }
      )
      await this.git([
        '-C',
        sourcePath,
        'worktree',
        'add',
        '-b',
        branchName,
        target,
        `refs/remotes/origin/${branchName}`
      ])
    } else {
      await this.git(['-C', sourcePath, 'worktree', 'add', '-b', branchName, target, baseRef])
    }
    return { baseCommit }
  }

  async createBranch({ repository, branchName, workspacePath }) {
    const branch = await this.validateBranchName(branchName)
    const base = await this.validateBranchName(repository.baseBranch)
    await this.inspectCleanup({
      repository,
      branchName: repository.branchName || branch,
      worktreePath: repository.worktreePath,
      workspacePath,
      verifyOwnership: true
    })
    const sourcePath = path.resolve(repository.sourcePath)
    await this.#gitWithFallback(
      ['-C', sourcePath, 'fetch', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`],
      {
        remoteUrl: repository.remoteUrl,
        fallbackArgs: (url) => [
          '-C',
          sourcePath,
          'fetch',
          url,
          `+refs/heads/${base}:refs/remotes/origin/${base}`
        ]
      }
    )
    const remoteOutput = await this.#gitWithFallback(
      ['-C', sourcePath, 'ls-remote', '--heads', 'origin', `refs/heads/${branch}`],
      {
        remoteUrl: repository.remoteUrl,
        fallbackArgs: (url) => [
          '-C',
          sourcePath,
          'ls-remote',
          '--heads',
          url,
          `refs/heads/${branch}`
        ]
      }
    )
    if (remoteOutput) {
      throw new Error(`远端分支已存在：${branch}`)
    }
    await this.git([
      '-C',
      repository.worktreePath,
      'switch',
      '-c',
      branch,
      `refs/remotes/origin/${base}`
    ])
    return branch
  }

  inspectCleanup(...args) {
    return inspectCleanup(this, ...args)
  }

  inspectResidual(...args) {
    return inspectResidual(this, ...args)
  }

  removeResidual(...args) {
    return removeResidual(this, ...args)
  }

  removeWorktree(...args) {
    return removeWorktree(this, ...args)
  }

  inspectWorkspaceDirectory(...args) {
    return inspectWorkspaceDirectory(this, ...args)
  }

  inspectRootContents(...args) {
    return inspectRootContents(this, ...args)
  }

  removeRootEntries(...args) {
    return removeRootEntries(this, ...args)
  }

  removeWorkspaceDirectory(...args) {
    return removeWorkspaceDirectory(this, ...args)
  }

  removeManagedRepositoryCache(...args) {
    return removeManagedRepositoryCache(this, ...args)
  }
}
