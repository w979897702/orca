import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { localHtmlBrowserToken } from '../../../shared/shell/opening/local-html-browser-url'
import { resolveLocalHtmlBrowserPath } from './local-html-browser-path'

it('只读反查原文件，忽略链接文件名，并在库、记录或文件缺失时返回 null', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-html-browser-'))
  try {
    const dbPath = join(dir, 'pages.sqlite3')
    const path = join(dir, '中文报告.html')
    const url = 'http://127.0.0.1:18765/ab-C_9/index.html'
    expect(await resolveLocalHtmlBrowserPath(url, dbPath)).toBeNull()
    expect(existsSync(dbPath)).toBe(false)
    const db = new DatabaseSync(dbPath)
    try {
      db.exec('CREATE TABLE pages (token TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL)')
      db.prepare('INSERT INTO pages VALUES (?, ?)').run('ab-C_9', path)
    } finally {
      db.close()
    }
    writeFileSync(path, '')
    expect(await resolveLocalHtmlBrowserPath(url, dbPath)).toBe(path)
    expect(await resolveLocalHtmlBrowserPath(url.replace('127.0.0.1', 'localhost'), dbPath)).toBe(
      path
    )
    expect(await resolveLocalHtmlBrowserPath(url.replace('ab-C_9', 'missing'), dbPath)).toBeNull()
    rmSync(path)
    expect(await resolveLocalHtmlBrowserPath(url, dbPath)).toBeNull()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it.each([
  'http://localhost:18764/token/a.html',
  'https://localhost:18765/token/a.html',
  'http://example.org:18765/token/a.html',
  'http://localhost:18765@evil.example/token/a.html',
  'http://localhost:18765//a.html',
  'http://localhost:18765/a%2Fb/file.html'
])('跳过不符合本机服务格式的链接 %s', (url) => {
  expect(localHtmlBrowserToken(url)).toBeNull()
})
