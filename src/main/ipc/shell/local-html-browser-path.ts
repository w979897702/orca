import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { localHtmlBrowserToken } from '../../../shared/shell/opening/local-html-browser-url'

export function resolveLocalHtmlBrowserPath(
  url: string,
  databasePath = join(homedir(), '.codex', 'html-browser', 'pages.sqlite3')
): string | null {
  const token = localHtmlBrowserToken(url)
  if (!token) {
    return null
  }
  try {
    let path: unknown
    const db = new DatabaseSync(databasePath, { readOnly: true, timeout: 0 })
    try {
      path = db.prepare('SELECT path FROM pages WHERE token = ?').get(token)?.path
    } finally {
      db.close()
    }
    return typeof path === 'string' && isAbsolute(path) && statSync(path).isFile() ? path : null
  } catch {
    return null
  }
}
