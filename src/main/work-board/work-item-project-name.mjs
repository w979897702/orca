const MAX_PROJECT_NAME_LENGTH = 72

export function workItemProjectName(item) {
  const identifier = /^WORK-(\d+)$/i.exec(String(item?.identifier || ''))
  if (!identifier) {
    throw new Error('Work Item 编号无效，无法生成 Codex 项目名称')
  }
  const suffix = `-${identifier[1]}`
  const title = String(item?.title || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  const available = MAX_PROJECT_NAME_LENGTH - suffix.length
  let prefix = ''
  for (const character of title) {
    if (prefix.length + character.length > available) {
      break
    }
    prefix += character
  }
  const name = prefix.replace(/-+$/g, '') || 'work'
  return `${name}${suffix}`
}
