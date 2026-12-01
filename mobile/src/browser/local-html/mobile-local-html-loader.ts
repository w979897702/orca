import { mapWithConcurrencyUntilFailure } from '../../../../src/shared/concurrency/map-with-concurrency'
import { isLoopbackHttpUrl } from '../../../../src/shared/workspace/ports/localhost-worktree-labels'
import { downloadLoopbackResource, type LocalHtmlRpcClient } from './mobile-loopback-resource'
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

export async function loadMobileLocalHtml(
  client: LocalHtmlRpcClient,
  hostId: string,
  url: string,
  signal: AbortSignal,
  objectUrls: LocalHtmlObjectUrls = URL
) {
  if (!isLoopbackHttpUrl(url)) {
    throw new Error('只允许预览本机 HTML')
  }
  const target = new URL(url)
  target.hash = ''
  const main = await downloadLoopbackResource(client, hostId, target.href, signal)
  if (!main) {
    throw new Error('找不到 HTML 文件')
  }
  const origin = new URL(main.responseUrl).origin
  const doc = new DOMParser().parseFromString(await resourceText(main.blob), 'text/html')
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
