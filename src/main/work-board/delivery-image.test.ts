import { mkdtemp, rm, writeFile, symlink, truncate } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { expect, it } from 'vitest'
import { openWorkBoard } from './work-board-service.mjs'

it('仅返回本 Work 登记的、签名与扩展名匹配的限量普通图片', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'orca-delivery-image-'))
  const board = await openWorkBoard(
    root,
    {},
    { legacyPath: path.join(root, 'absent.db'), configPaths: [] }
  )
  try {
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP439AAAASBAgCFVE/wAAAAAElFTkSuQmCC'
    const image = path.join(root, '验收.png')
    const fake = path.join(root, '文本.png')
    const wrong = path.join(root, '错配.jpg')
    const large = path.join(root, '大图.png')
    await writeFile(image, Buffer.from(png, 'base64'))
    await writeFile(fake, '文本内容')
    await writeFile(wrong, Buffer.from(png, 'base64'))
    await writeFile(large, '')
    await truncate(large, 15 * 1024 * 1024 + 1)
    const { id } = board.workItems.createItem({ title: '已登记' })
    const other = board.workItems.createItem({ title: '无验收图' })
    board.workItems.setDelivery(id, {
      uiEvidence: [image, fake, wrong, large].map((path) => ({ path }))
    })
    await expect(board.readDeliveryImage(other.id, image)).rejects.toThrow('未在该工作项')
    await expect(board.readDeliveryImage(id, fake)).rejects.toThrow('文件内容不符')
    await expect(board.readDeliveryImage(id, wrong)).rejects.toThrow('文件内容不符')
    await expect(board.readDeliveryImage(id, large)).rejects.toThrow('超过')
    await expect(board.readDeliveryImage(id, image)).resolves.toEqual({
      dataUrl: `data:image/png;base64,${png}`,
      mimeType: 'image/png',
      bytes: 69
    })
    expect(() =>
      board.workItems.setDelivery(id, {
        uiEvidence: [{ path: `${path.join(root, 'dir') + path.sep}..${path.sep}验收.png` }]
      })
    ).toThrow('绝对路径')
    if (process.platform !== 'win32') {
      await rm(image)
      await symlink(wrong, image)
      await expect(board.readDeliveryImage(id, image)).rejects.toThrow('普通文件')
    }
  } finally {
    board.store.close()
    await rm(root, { recursive: true, force: true })
  }
})
