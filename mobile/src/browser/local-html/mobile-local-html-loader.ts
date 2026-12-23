import { mapWithConcurrencyUntilFailure } from '../../../../src/shared/concurrency/map-with-concurrency'
import { decodeHtmlEntities } from '../../../../src/shared/text/html-entities'
import { isLoopbackHttpUrl } from '../../../../src/shared/workspace/ports/localhost-worktree-labels'
import { translate } from '../../i18n/mobile-i18n'
import {
  downloadLoopbackResource,
  type LocalHtmlProgress,
  type LocalHtmlRpcClient
} from './mobile-loopback-resource'
import { rewriteLocalCss, rewriteLocalHtmlReferences } from './mobile-local-html-references'

export const LOCAL_HTML_CSP = [
  "default-src 'none'",
  'img-src data: blob:',
  'media-src data: blob:',
  "style-src 'unsafe-inline' data: blob:",
  'font-src data: blob:',
  "script-src 'unsafe-inline' data: blob:",
  "connect-src 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "base-uri 'none'"
].join('; ')

export type LocalHtmlObjectUrls = {
  createObjectURL: (blob: Blob) => string | Promise<string>
  revokeObjectURL: (url: string) => void
}

function localReference(value: string, base: string, origin: string) {
  if (!value.trim() || /^(?:#|data:|blob:)/i.test(value.trim())) {
    return null
  }
  try {
    const url = new URL(value, base)
    if (url.origin !== origin || !isLoopbackHttpUrl(url.href)) {
      return null
    }
    const hash = url.hash
    url.hash = ''
    return { href: url.href, hash }
  } catch {
    return null
  }
}

function resourceText(blob: Blob) {
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(blob.type)?.[1]
  return charset
    ? blob.arrayBuffer().then((bytes) => new TextDecoder(charset).decode(bytes))
    : blob.text()
}

type Asset = { blob: Blob; base: string; css?: string; dependencies: Set<string> }

// 只接受文档起点的简单声明和根标签，避免把策略插到注释、属性或脚本里的假 head 中。
const DOCUMENT_START =
  /^[\t\n\f\r ]*(?:<!doctype[\t\n\f\r ]+html[\t\n\f\r ]*>[\t\n\f\r ]*)?(?:<html(?:[\t\n\f\r ]+(?:lang|dir|class|id|data-[\w-]+)=(?:"[^"<>]*"|'[^'<>]*'|[\w-]+))*[\t\n\f\r ]*>[\t\n\f\r ]*)?(?:<head[\t\n\f\r ]*>|(?=<(?:meta|title|style|body)\b))/i

function inlineDocument(html: string) {
  const header = html.slice(0, 16_384)
  const start = DOCUMENT_START.exec(header)?.[0]
  if (start === undefined || /<base\b|\bsrcset\s*=|\bstyle\s*=\s*["'][^"'<>]*&/i.test(html)) {
    return null
  }
  // 绝对地址也可能指向同一主机。仅跳过确定无需替换的引用，其他语法交给原解析器。
  const references = /\b(?:(?:src|poster|href)\s*=\s*|url\(\s*)["']?\s*/gi
  for (const match of html.matchAll(references)) {
    const at = match.index + match[0].length
    const value = html.slice(at, at + 2048)
    if (/^(?:data:|blob:|#)/i.test(value)) {
      continue
    }
    const absolute = /^https?:\/\/[^\\\s&"'<>)]{1,2000}(?=["'\s>)]|$)/i.exec(value)?.[0]
    if (!absolute || isLoopbackHttpUrl(absolute)) {
      return null
    }
  }
  const title = /<title\s*>([^<]*)<\/title\s*>/i.exec(header)?.[1] ?? ''
  const viewport = /<meta\b[^<>]*\bname\s*=\s*["']?viewport\b/i.test(header)
    ? ''
    : '<meta name="viewport" content="width=device-width, initial-scale=1">'
  const policy =
    '<base href="about:srcdoc"><meta http-equiv="Content-Security-Policy" content="' +
    LOCAL_HTML_CSP +
    '">'
  return {
    html: start + policy + viewport + html.slice(start.length),
    title: decodeHtmlEntities(title).trim().replace(/\s+/g, ' '),
    revoke() {}
  }
}

export async function loadMobileLocalHtml(
  client: LocalHtmlRpcClient,
  hostId: string,
  url: string,
  signal: AbortSignal,
  objectUrls: LocalHtmlObjectUrls = URL,
  onProgress?: (progress: LocalHtmlProgress) => void
) {
  if (!isLoopbackHttpUrl(url)) {
    throw new Error('只允许预览本机 HTML')
  }
  const target = new URL(url)
  target.hash = ''
  const main = await downloadLoopbackResource(client, hostId, target.href, signal, onProgress)
  if (!main) {
    throw new Error(
      translate('browser.localHtml.notFound', 'The HTML file was not found on the host.')
    )
  }
  const source = await resourceText(main.blob)
  signal.throwIfAborted()
  const inline = inlineDocument(source)
  if (inline) {
    return inline
  }
  const origin = new URL(main.responseUrl).origin
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const base = doc.querySelector('base[href]')?.getAttribute('href')
  const documentBase = base ? new URL(base, main.responseUrl).href : main.responseUrl

  const needed = new Set<string>()
  const stylesheets = new Set<string>()
  const assets = new Map<string, Asset>()
  function discover(baseUrl: string, dependencies?: Set<string>) {
    return (value: string, stylesheet = false) => {
      const ref = localReference(value, baseUrl, origin)
      if (ref) {
        needed.add(ref.href)
        if (stylesheet) {
          stylesheets.add(ref.href)
        }
        dependencies?.add(ref.href)
      }
      return value
    }
  }
  rewriteLocalHtmlReferences(doc, discover(documentBase))
  const visited = new Set<string>()
  for (;;) {
    const batch = [...needed].filter((href) => !visited.has(href))
    if (!batch.length) {
      break
    }
    await mapWithConcurrencyUntilFailure(batch, 4, async (href) => {
      visited.add(href)
      const read = await downloadLoopbackResource(client, hostId, href, signal)
      if (!read) {
        return
      }
      const asset: Asset = { blob: read.blob, base: read.responseUrl, dependencies: new Set() }
      if (stylesheets.has(href) || /^text\/css(?:;|$)/i.test(read.contentType)) {
        asset.css = await resourceText(read.blob)
        rewriteLocalCss(asset.css, discover(asset.base, asset.dependencies))
      }
      assets.set(href, asset)
    })
  }

  const published = new Map<string, string>()
  const visiting = new Set<string>()
  function replacement(baseUrl: string) {
    return (value: string) => {
      const ref = localReference(value, baseUrl, origin)
      const blobUrl = ref && published.get(ref.href)
      return blobUrl ? blobUrl + ref.hash : value
    }
  }
  async function publish(href: string) {
    const asset = assets.get(href)
    if (!asset || published.has(href) || visiting.has(href)) {
      return
    }
    visiting.add(href)
    for (const dependency of asset.dependencies) {
      await publish(dependency)
    }
    signal.throwIfAborted()
    const blob =
      asset.css === undefined
        ? asset.blob
        : new Blob([rewriteLocalCss(asset.css, replacement(asset.base))], {
            type: 'text/css;charset=utf-8'
          })
    published.set(href, await objectUrls.createObjectURL(blob))
    visiting.delete(href)
  }
  function revoke() {
    for (const href of published.values()) {
      objectUrls.revokeObjectURL(href)
    }
    published.clear()
  }
  try {
    for (const href of assets.keys()) {
      await publish(href)
    }
    signal.throwIfAborted()
    rewriteLocalHtmlReferences(doc, replacement(documentBase))
    for (const element of doc.querySelectorAll('base')) {
      element.remove()
    }
    const inertBase = doc.createElement('base')
    inertBase.href = 'about:srcdoc'
    const policy = doc.createElement('meta')
    policy.httpEquiv = 'Content-Security-Policy'
    policy.content = LOCAL_HTML_CSP
    doc.head.prepend(inertBase, policy)
    if (!doc.querySelector('meta[name="viewport" i]')) {
      const viewport = doc.createElement('meta')
      viewport.name = 'viewport'
      viewport.content = 'width=device-width, initial-scale=1'
      policy.after(viewport)
    }
    const doctype = doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) : ''
    return { html: doctype + doc.documentElement.outerHTML, title: doc.title, revoke }
  } catch (error) {
    revoke()
    throw error
  }
}
