import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { readTextOrFileFlag } from './command-body-input'
import { normalizeCommandPositionals, parseArgs, validateCommandAndFlags } from './args'
import { dispatch } from '../dispatch/dispatch'
import { RuntimeClient } from '../runtime/client'
import { WORK_COMMAND_SPECS } from '../specs/work'
import { OrchestrationRequestEvidence } from '../orchestration/identity/orchestration-compatibility-envelope'

describe('readTextOrFileFlag --body-file from a WSL shell', () => {
  const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!

  afterEach(() => {
    Object.defineProperty(process, 'platform', originalPlatform)
    vi.unstubAllEnvs()
  })

  it('reads a typed Linux absolute path inside the caller distro', async () => {
    // The Windows CLI runs for a WSL caller whose typed paths are Linux; stub so every OS covers it.
    Object.defineProperty(process, 'platform', { value: 'win32' })
    vi.stubEnv('ORCA_CLI_WSL_DISTRO', 'Orca-Test-Distro')
    const flags = new Map([['body-file', '/home/me/../me/orca-missing-reply.md']])

    const message = await readTextOrFileFlag(flags, 'C:\\src\\app', 'body', true).then(
      () => '',
      (error: Error) => error.message
    )

    expect(message).toMatch(
      /^Could not read \\\\wsl\.localhost\\Orca-Test-Distro\\home\\me\\orca-missing-reply\.md: /
    )
  })
})

describe('readTextOrFileFlag --<flag>-file saved by a Windows editor', () => {
  it('drops the UTF-8 BOM so JSON flags like --values-file parse', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orca-body-bom-'))
    try {
      const file = join(dir, 'rows.json')
      await writeFile(file, '\uFEFF[["Ada",42]]')

      const text = await readTextOrFileFlag(new Map([['values-file', file]]), dir, 'values', true)

      expect(text).toBe('[["Ada",42]]')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('decodes a UTF-16LE file, the Windows PowerShell 5.1 Out-File default', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orca-body-bom-'))
    try {
      const file = join(dir, 'body.md')
      await writeFile(file, Buffer.from('fffee8553dd842de', 'hex'))

      const text = await readTextOrFileFlag(new Map([['body-file', file]]), dir, 'body', true)

      expect(text).toBe('嗨🙂')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('refuses a UTF-32 file instead of sending NULs between its letters', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orca-body-bom-'))
    try {
      const file = join(dir, 'body.md')
      await writeFile(file, Buffer.from('fffe000041000000', 'hex'))

      await expect(
        readTextOrFileFlag(new Map([['body-file', file]]), dir, 'body', true)
      ).rejects.toMatchObject({
        code: 'invalid_argument',
        message: expect.stringContaining('UTF-32')
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('decodes UTF-16LE piped to --body-file -', async () => {
    const stdin = Object.getOwnPropertyDescriptor(process, 'stdin')!
    Object.defineProperty(process, 'stdin', {
      value: Readable.from([Buffer.from('fffee8553dd842de', 'hex')]),
      configurable: true
    })
    try {
      const text = await readTextOrFileFlag(new Map([['body-file', '-']]), tmpdir(), 'body', true)

      expect(text).toBe('嗨🙂')
    } finally {
      Object.defineProperty(process, 'stdin', stdin)
    }
  })
})

it('work handoff 拒绝冲突参数，标准输入只投递一次，并输出完整 JSON 回执', async () => {
  const client = new RuntimeClient(tmpdir(), 60000, null, null)
  const requests: unknown[] = []
  const result = {
    item: { identifier: 'WORK-212' },
    workspaceId: 'space',
    workspacePath: '/work/212',
    sessionId: 'work-chat',
    delivered: true,
    stage: 'implement'
  }
  vi.spyOn(client, 'call').mockImplementation(async (method, params) => {
    if (method !== 'workBoard.usage.track') {
      requests.push({ method, params })
    }
    return { id: 'rpc', ok: true, result, _meta: { runtimeId: 'local' } }
  })
  const paths = WORK_COMMAND_SPECS.map((spec) => spec.path)
  const run = (args: string[]) => {
    const parsed = normalizeCommandPositionals(
      WORK_COMMAND_SPECS,
      parseArgs(['work', ...args], paths, WORK_COMMAND_SPECS)
    )
    validateCommandAndFlags(WORK_COMMAND_SPECS, parsed)
    return dispatch(parsed.commandPath, {
      flags: parsed.flags,
      client,
      cwd: tmpdir(),
      json: parsed.flags.has('json')
    })
  }
  const original = Object.getOwnPropertyDescriptor(process, 'stdin')!
  const output = vi.spyOn(console, 'log').mockImplementation(() => {})
  const prompt = '保留 `git status`\n不要执行 $(echo test)'
  Object.defineProperty(process, 'stdin', { value: Readable.from([prompt]), configurable: true })
  try {
    const args = ['handoff', 'WORK-212', '--prompt-file', '-']
    await expect(run([...args, '--prompt', '冲突'])).rejects.toThrow(/--prompt.*--prompt-file/)
    await expect(run(['handoff', 'WORK-212', '--prompt', '  '])).rejects.toThrow('不能为空')
    expect(requests).toEqual([])
    await run([...args, '--stage', 'implement', '--json'])
    expect(requests).toEqual([
      {
        method: 'workBoard.coordinator.handoff',
        params: { id: 'WORK-212', prompt, stage: 'implement' }
      }
    ])
    expect(JSON.parse(output.mock.calls[0][0])).toMatchObject({ ok: true, result })
    await run(['handoff', 'WORK-212', '--prompt', '交接'])
    expect(output.mock.calls[1][0]).toMatch(/WORK-212.*已投递.*work-chat.*\/work\/212/s)
    await run(['stage', 'run', 'WORK-212', 'implement'])
    expect(requests[2]).toMatchObject({
      method: 'workBoard.stage.set',
      params: { cwd: tmpdir(), incrementRunCount: true }
    })
    const evidence = new OrchestrationRequestEvidence({ ORCA_AGENT_SESSION_ID: 'from-code' })
    expect(
      evidence.envelopeFor('workBoard.coordinator.handoff', {
        remote: false,
        mutation: true,
        requestId: undefined
      }).orchestrationCompatibilityEvidence?.agentSessionId
    ).toBe('from-code')
  } finally {
    Object.defineProperty(process, 'stdin', original)
    output.mockRestore()
  }
})
