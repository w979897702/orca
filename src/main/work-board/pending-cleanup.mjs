import { removeTreeWithReadOnlyFolders } from '../filesystem/read-only-tree-removal.ts'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, rm, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

const pendingName = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/

// 删除凭据保存在应用私有目录，不能仅凭工作树或临时目录里的文件名恢复删除。
export class PendingCleanup {
  #queue = Promise.resolve()
  #active = new Set()

  constructor(directory) {
    this.directory = directory
  }

  async stage(target, parent, move) {
    const id = randomUUID()
    const record = path.join(this.directory, id)
    const dest = path.join(parent, `.orca-prune-${id}`)
    if ((await realpath(parent)) !== parent) {
      throw new Error('暂存目录路径已变化')
    }
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    this.#active.add(id)
    try {
      await writeFile(record, JSON.stringify({ parent, dev: target.dev, ino: target.ino }), {
        flag: 'wx',
        mode: 0o600
      })
      await move(dest)
    } finally {
      this.#active.delete(id)
      this.#enqueue(id)
    }
  }

  async resume() {
    const names = await readdir(this.directory).catch((error) => {
      if (error.code !== 'ENOENT') {
        throw error
      }
      return []
    })
    for (const name of names) {
      if (pendingName.test(name)) {
        this.#enqueue(name)
      }
    }
  }

  #enqueue(id) {
    if (this.#active.has(id)) {
      return
    }
    this.#active.add(id)
    this.#queue = this.#queue.then(async () => {
      const record = path.join(this.directory, id)
      try {
        const { parent, dev, ino } = JSON.parse(await readFile(record, 'utf8'))
        const dest = path.join(parent, `.orca-prune-${id}`)
        const info = await lstat(dest).catch((error) => {
          if (error.code !== 'ENOENT') {
            throw error
          }
          return null
        })
        if (info) {
          const verify = async (current) => {
            if (current.dev !== dev || current.ino !== ino || (await realpath(dest)) !== dest) {
              throw new Error('暂存目标身份变化，保留待核对')
            }
          }
          await verify(info)
          try {
            await rm(dest, { recursive: true, maxRetries: 2 })
          } catch (error) {
            if (!info.isDirectory() || !['EACCES', 'EPERM', 'ENOTEMPTY'].includes(error.code)) {
              throw error
            }
            await verify(await lstat(dest))
            await removeTreeWithReadOnlyFolders(dest)
          }
        }
        await unlink(record)
      } catch (error) {
        console.warn('暂存清理未完成，下次重试', error)
      } finally {
        this.#active.delete(id)
      }
    })
  }
}
