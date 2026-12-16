import type { DocWatchEntry } from './doc-watch-model'
import type { WorkflowPreset } from './workflow-preset'

function linkName(url: URL) {
  const host = url.hostname
  const matches = (domain: string) => host === domain || host.endsWith(`.${domain}`)
  if (url.href.toLowerCase().includes('qse')) {
    return 'QSE 缺陷'
  }
  if (matches('feishu.cn') || matches('larksuite.com') || matches('doubao.com')) {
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

function parseUrl(value: string) {
  try {
    return new URL(value)
  } catch {
    return null
  }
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
      const parsed = parseUrl(url)
      if (!parsed) {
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
  const workflowPreset: WorkflowPreset = 'quick_fix'
  return { title, resources, workflowPreset }
}

// 环境中手工命名的资料优先于正文里提取的同一链接。
export function workStageResources(description: string, attached: { name: string; url: string }[]) {
  const byUrl = new Map<string, { name: string; url: string; primary: boolean }>()
  function add(raw: string, url: URL, title?: string) {
    const kind = linkName(url)
    const name = title && title !== kind ? title : (byUrl.get(url.href)?.name ?? kind)
    byUrl.set(url.href, {
      name,
      url: raw,
      primary:
        kind === '飞书文档' ||
        kind === 'Figma 设计稿' ||
        /技术方案|tech design|设计方案|架构方案/i.test(name)
    })
  }
  for (const line of description.split(/\r?\n/)) {
    // 未绑定工作区时，保留 resource add 单行写入的标题和完整链接。
    const match = /^(.+?)[:：]\s*(https?:\/\/\S+)$/iu.exec(line.trim())
    if (match && !/https?:\/\//i.test(match[1]) && !/[,，;；]https?:\/\//i.test(match[2])) {
      const url = parseUrl(match[2])
      if (url) {
        add(match[2], url, match[1].trim())
        continue
      }
    }
    replaceLinks(line, (url, parsed) => {
      add(url, parsed)
      return ''
    })
  }
  for (const { name, url } of attached) {
    add(url, new URL(url), name)
  }
  return [...byUrl.values()].sort((a, b) => Number(b.primary) - Number(a.primary))
}

export function isTechSpecTitle(name: string) {
  return (
    !/\bPRD\b/i.test(name) &&
    /技术方案|技术设计|\btech(?:nical)?[\s_-]+(?:spec(?:ification)?s?|design)\b/i.test(name)
  )
}

export function extractWatchableWorkDocs(
  description: string,
  resources: { name: string; url: string; kind?: string }[] = []
) {
  const kinds = new Map(resources.map(({ url, kind }) => [new URL(url).href, kind]))
  const excluded = new Set<string>()
  const docs = new Map<
    string,
    Pick<DocWatchEntry, 'url' | 'name' | 'kind' | 'fileKey' | 'nodeId'>
  >()
  // 仅监听时识别正文的 Markdown 标签，保留展示用的原始资料。
  const labelled = description.replace(
    /\[([^\]\n]+)\]\(<?(https?:\/\/[^\s)>]+)>?\)/gi,
    '\n$1：$2\n'
  )
  for (const { url, name } of workStageResources(labelled, resources)) {
    const parsed = new URL(url)
    if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password || parsed.port) {
      continue
    }
    const path = parsed.pathname
    if (/(^|\.)(feishu\.cn|larksuite\.com|doubao\.com)$/.test(parsed.hostname)) {
      const token = path.match(/^\/(docx|wiki)\/([a-zA-Z0-9]+)\/?$/)
      if (!token) {
        continue
      }
      const canonical = `https://${parsed.hostname}/${token[1]}/${token[2]}`
      const kind = kinds.get(parsed.href)
      if (kind === 'tech_spec' || (!kind && isTechSpecTitle(name))) {
        excluded.add(canonical)
      }
      docs.set(canonical, { name, url: canonical, kind: 'feishu' })
    } else if (/(^|\.)figma\.com$/.test(parsed.hostname)) {
      const fileKey = path.match(
        /^\/(?:design|file|proto|board|slides)\/([a-zA-Z0-9]+)(?:\/|$)/
      )?.[1]
      if (!fileKey) {
        continue
      }
      const nodeId = parsed.searchParams.get('node-id')?.replace(/(\d)-(\d)/g, '$1:$2')
      if (nodeId && !/^\d+:\d+$/.test(nodeId)) {
        continue
      }
      const canonical = `https://www.figma.com/design/${fileKey}${nodeId ? `?node-id=${nodeId.replace(':', '-')}` : ''}`
      docs.set(canonical, { name, url: canonical, kind: 'figma', fileKey, nodeId })
    }
  }
  return [...docs.values()].filter((doc) => !excluded.has(doc.url))
}
