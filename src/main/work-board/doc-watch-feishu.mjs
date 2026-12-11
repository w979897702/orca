import { resolveWatchCli, watchJson } from './doc-watch-cli.mjs'

export async function feishuClient() {
  const run = await resolveWatchCli('lark-cli')
  const call = (args) => watchJson(run, [...args, '--as', 'user'])
  let hasHistory = false
  try {
    const { stdout } = await run(['docs', '+history-list', '--help'])
    hasHistory = stdout.includes('--doc ') && stdout.includes('--page-size')
  } catch (error) {
    if (!/unknown command|unrecognized command|command not found/i.test(error.message)) {
      throw error
    }
  }
  return { call, hasHistory }
}

async function documentVersion(client, entry, token) {
  if (client.hasHistory) {
    const history = await client.call([
      'docs',
      '+history-list',
      '--doc',
      entry.url,
      '--page-size',
      '1'
    ])
    const rev = history.entries?.[0]
    if (rev?.revision_id == null) {
      throw new Error('飞书未返回正文修订号')
    }
    return { version: String(rev.revision_id), versionKind: 'revision_id', editedAt: rev.edit_time }
  }
  const result = await client.call([
    'drive',
    'metas',
    'batch_query',
    '--data',
    JSON.stringify({ request_docs: [{ doc_token: token, doc_type: 'docx' }] })
  ])
  const meta = result.metas?.[0]
  const time = meta?.latest_modify_time
  if (!/^\d+$/.test(String(time))) {
    throw new Error('飞书未返回文档修改时间')
  }
  return {
    version: String(time),
    versionKind: 'latest_modify_time',
    editedAt: new Date(Number(time) * 1000).toISOString(),
    title: meta.title
  }
}

export async function readFeishu(entry, client, hash) {
  if (!entry.docToken) {
    const info = await client.call(['drive', '+inspect', '--url', entry.url])
    if (!info.type) {
      throw new Error('无法识别飞书资料类型')
    }
    if (info.type !== 'docx') {
      return { unsupported: true }
    }
    if (!info.token) {
      throw new Error('飞书未返回文档 token')
    }
    entry.docToken = info.token
    if (entry.name === '飞书文档' && info.title) {
      entry.name = info.title
    }
  }
  const revision = await documentVersion(client, entry, entry.docToken)
  const comments = [],
    pages = new Set()
  let cursor
  do {
    const page = await client.call([
      'drive',
      'file.comments',
      'list',
      '--params',
      JSON.stringify({
        file_token: entry.docToken,
        file_type: 'docx',
        is_solved: false,
        page_size: 100,
        page_token: cursor
      })
    ])
    for (const c of page.items ?? []) {
      if (!c.is_solved) {
        comments.push([
          c.comment_id,
          c.update_time,
          c.reply_list?.replies?.map((r) => [r.reply_id, r.update_time, r.content])
        ])
      }
    }
    cursor = page.has_more ? page.page_token : undefined
    if (page.has_more && (!cursor || pages.has(cursor))) {
      throw new Error('飞书评论分页游标无效')
    }
    pages.add(cursor)
  } while (cursor)
  comments.sort(([a], [b]) => String(a).localeCompare(String(b)))
  return {
    title: revision.title,
    editedAt: revision.editedAt,
    latest: {
      version: revision.version,
      versionKind: revision.versionKind,
      comments: hash(comments)
    }
  }
}
