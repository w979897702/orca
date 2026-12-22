import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { dottedReleaseVersion, normalizeVersionKey } from '../../shared/work-items/release-calendar'
import { matchRepositoryBase, repositoryBasePlan, RepositoryBaseResolver } from './repository-base'
import { runWorkBoardCommand } from './work-board-command.mjs'

const repo = { id: 'repo', name: 'mobile', remoteUrl: '', sourcePath: '', defaultBranch: 'main' }
const resolve = (name: string, group: string, ...branches: string[]) =>
  matchRepositoryBase(repositoryBasePlan({ ...repo, name }, group, []), {
    source: 'remote',
    branches
  })

it('版本前缀和提测后缀不改变分支版本，紧凑版本优先沿用日历中的分段', () => {
  for (const group of [
    '2.2.5',
    'v2.2.5',
    '2.2.5 提测',
    'release/2.2.5',
    '225',
    'v225',
    'release/225'
  ]) {
    expect(normalizeVersionKey(group)).toBe('225')
    expect(dottedReleaseVersion(group, [])).toBe('2.2.5')
  }
  const calendar = [{ version: '225', label: '2.25', source: 'manual' as const }]
  expect(dottedReleaseVersion('225', calendar)).toBe('2.25')
  expect(dottedReleaseVersion('2.2.5', calendar)).toBe('2.2.5')
  expect(dottedReleaseVersion('WORK-225', calendar)).toBeNull()
})

it('mobile 家族只自动匹配对应版本，并优先选择 release', () => {
  for (const name of [
    'Mobile',
    'mobile-iOS',
    'mobile-ios-ui',
    'mobile-android-ui',
    'mobile-web',
    'mobile-other'
  ]) {
    expect(resolve(name, '225', 'feature/2.2.5', 'release/2.2.5').baseBranch).toBe('release/2.2.5')
    expect(resolve(name, '225', 'feature/2.2.5').baseBranch).toBe('feature/2.2.5')
    for (const version of ['', '225']) {
      expect(resolve(name, version, 'feature/2.2.4')).toMatchObject({
        status: 'blocked',
        baseBranch: null,
        candidates: ['feature/2.2.4']
      })
    }
  }
})
it('服务端和运营仓没有对应 release 时提示回退，无版本和普通仓使用登记的默认分支', () => {
  for (const name of ['IDL', 'platform', 'omini', 'ominichannel']) {
    expect(resolve(name, '2.2.5', 'release/225').baseBranch).toBe('release/225')
    expect(resolve(name, '225', 'feature/2.2.5')).toMatchObject({
      status: 'fallback',
      baseBranch: 'main'
    })
    expect(repositoryBasePlan({ ...repo, name }, '', [])).toMatchObject({
      status: 'matched',
      baseBranch: 'main'
    })
  }
  expect(
    repositoryBasePlan({ ...repo, name: 'web', defaultBranch: 'trunk' }, '225', [])
  ).toMatchObject({ source: 'default', baseBranch: 'trunk' })
})
it('别名按远端或源路径识别，显式分支优先于已保存的基准，二者均绕过版本限制', () => {
  const alias = { ...repo, name: 'alias', remoteUrl: 'git@host:team/MOBILE.git' }
  expect(repositoryBasePlan(alias, '', []).status).toBe('blocked')
  expect(
    repositoryBasePlan({ ...alias, remoteUrl: '', sourcePath: 'C:\\code\\Platform\\' }, '225', [])
      .expected
  ).toEqual(['release/225'])
  expect(repositoryBasePlan(alias, '', [], undefined, 'saved').baseBranch).toBe('saved')
  expect(repositoryBasePlan(alias, '', [], 'main', 'saved').baseBranch).toBe('main')
})
it('origin 不可达时只读取本地的 origin 跟踪引用', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'orca-base-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const git = async (...args: string[]) =>
    (await runWorkBoardCommand('git', args, { cwd: root })).stdout.trim()
  await git('init', '--bare')
  writeFileSync(path.join(root, 'fixture'), 'offline')
  const oid = await git('hash-object', '-w', 'fixture')
  await git('update-ref', 'refs/remotes/origin/feature/2.2.5', oid)
  await git('update-ref', 'refs/remotes/other/release/2.2.5', oid)
  const result = await new RepositoryBaseResolver().resolve(
    { ...repo, sourcePath: root },
    repositoryBasePlan(repo, '225', []),
    false
  )
  expect(result).toMatchObject({
    source: 'local',
    baseBranch: 'feature/2.2.5',
    candidates: ['feature/2.2.5']
  })
})
