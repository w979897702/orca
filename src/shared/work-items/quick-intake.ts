import type { WorkflowPreset } from './workflow-preset'

function linkName(url: URL) {
  const host = url.hostname
  const matches = (domain: string) => host === domain || host.endsWith(`.${domain}`)
  if (url.href.toLowerCase().includes('qse')) {
    return 'QSE 缺陷'
  }
  if (matches('feishu.cn') || matches('larksuite.com')) {
    return '飞书文档'
  }
  if (matches('figma.com')) {
    return 'Figma 设计稿'
  }
  if (matches('github.com')) {
    return 'GitHub 链接'
  }
  return host
}

function replaceLinks(rawText: string, replace: (url: string, parsed: URL) => string) {
  return rawText.replace(
    /https?:\/\/(?:(?![,;]https?:\/\/)[^\s<>"'`【】《》，、。；！？（）])+/gi,
    (match) => {
      let url = match.replace(/[.,;!?\]]+$/, '')
      const trailing = url.match(/\)+$/)?.[0].length ?? 0
      if (trailing) {
        const unmatched = Math.max(0, url.split(')').length - url.split('(').length)
        url = url.slice(0, url.length - Math.min(trailing, unmatched))
      }
      let parsed: URL
      try {
        parsed = new URL(url)
      } catch {
        return match
      }
      return replace(url, parsed) + match.slice(url.length)
    }
  )
}

export function removeQuickIntakeLink(rawText: string, link: string) {
  return replaceLinks(rawText, (url) => (url === link ? '' : url))
}

export function parseQuickIntakeInput(rawText: string) {
  const links = new Map<string, { name: string; url: string }>()
  const text = replaceLinks(rawText, (url, parsed) => {
    links.set(url, { name: linkName(parsed), url })
    return ''
  })
  const resources = [...links.values()]
  const title =
    text
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*[-*•]+\s*/, '').trim())
      .find((line) => /[\p{L}\p{N}]/u.test(line)) ??
    resources[0]?.name ??
    ''
  const workflowPreset: WorkflowPreset =
    resources.some((link) => link.name === 'QSE 缺陷') ||
    /\bbugs?\b|修复|闪退|报错|异常/i.test(rawText)
      ? 'quick_fix'
      : 'standard'
  return { title, resources, workflowPreset }
}

// 环境中手工命名的资料优先于正文里提取的同一链接。
export function workStageResources(description: string, attached: { name: string; url: string }[]) {
  const byUrl = new Map<string, { name: string; url: string; primary: boolean }>()
  for (const resource of [...parseQuickIntakeInput(description).resources, ...attached]) {
    const url = new URL(resource.url)
    const kind = linkName(url)
    byUrl.set(url.href, {
      ...resource,
      primary: kind === '飞书文档' || kind === 'Figma 设计稿'
    })
  }
  return [...byUrl.values()].sort((a, b) => Number(b.primary) - Number(a.primary))
}
