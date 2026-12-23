// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { FetchLoopbackResource } from '../../../../src/shared/rpc-contract/browser/browser-loopback-resource'
import { loadMobileLocalHtml } from './mobile-local-html-loader'
import type { LocalHtmlRpcClient } from './mobile-loopback-resource'

const url = 'http://localhost:18765/report.html'

function files(resources: Record<string, string>): LocalHtmlRpcClient {
  return {
    async sendRequest(_method, params) {
      const { url, offset, length } = FetchLoopbackResource.parse(params)
      const body = resources[new URL(url).pathname]
      if (body === undefined) {
        return { id: '1', ok: true, result: { status: 404 } }
      }
      const chunk = body.slice(offset, offset + length)
      return {
        id: '1',
        ok: true,
        result: {
          status: 206,
          bytesRead: chunk.length,
          totalSize: body.length,
          contentBase64: btoa(chunk),
          eof: offset + chunk.length === body.length
        }
      }
    }
  }
}

it('9 MB 内联文档保留原始标签字节，在作者脚本前插入隔离策略', async () => {
  const image = "<IMG src='data:image/webp;base64," + 'A'.repeat(36000) + "'>"
  const html =
    '<!DOCTYPE html><html lang="zh"><head><title>A &amp; B</title><script>void 0</script></head><body>' +
    image.repeat(250) +
    '</body></html>'
  const preview = await loadMobileLocalHtml(
    files({ '/report.html': html }),
    'inline',
    url,
    new AbortController().signal
  )
  expect(preview.title).toBe('A & B')
  expect(
    preview.html.startsWith(
      '<!DOCTYPE html><html lang="zh"><head><base href="about:srcdoc"><meta http-equiv="Content-Security-Policy"'
    )
  ).toBe(true)
  const beforeScript = preview.html.slice(0, preview.html.indexOf('<script>'))
  expect(beforeScript).toContain("connect-src 'none'")
  expect(beforeScript).toContain("base-uri 'none'")
  expect(preview.html.includes('<meta name="viewport"')).toBe(true)
  expect(preview.html.endsWith(image.repeat(250) + '</body></html>')).toBe(true)
})

it('注释里的伪 head 不会截获安全策略，CSS 相对路径仍会替换', async () => {
  const html =
    '<!-- <head> --><html><head><style>body{background:url(./sky.webp)}</style></head><body></body></html>'
  const preview = await loadMobileLocalHtml(
    files({ '/report.html': html, '/sky.webp': 'sky' }),
    'css',
    url,
    new AbortController().signal,
    { createObjectURL: () => 'blob:sky', revokeObjectURL: () => {} }
  )
  const doc = new DOMParser().parseFromString(preview.html, 'text/html')
  expect(doc.head.querySelector('meta[http-equiv]')?.getAttribute('content')).toContain(
    "script-src 'unsafe-inline' data: blob:"
  )
  expect(doc.querySelector('style')?.textContent).toContain('blob:sky')
  preview.revoke()
})

it.each([
  ['<base href="/assets/">', 'photo.webp'],
  ['', 'assets/photo.webp'],
  ['', 'http://localhost:18765/assets/photo.webp']
])('保留同源资源改写和回收，移除原 base（%s %s）', async (base, image) => {
  const html =
    '<html><head>' +
    base +
    '<meta name="viewport" content="width=500"></head><body><img src="' +
    image +
    '#thumb"></body></html>'
  const revoked: string[] = []
  const preview = await loadMobileLocalHtml(
    files({ '/report.html': html, '/assets/photo.webp': 'image' }),
    image,
    url,
    new AbortController().signal,
    {
      createObjectURL: async (blob) => 'blob:' + (await blob.text()),
      revokeObjectURL: (href) => revoked.push(href)
    }
  )
  const doc = new DOMParser().parseFromString(preview.html, 'text/html')
  expect(doc.querySelector('img')?.getAttribute('src')).toBe('blob:image#thumb')
  expect(doc.querySelectorAll('base')).toHaveLength(1)
  expect(doc.querySelector('base')?.getAttribute('href')).toBe('about:srcdoc')
  expect(doc.querySelector('meta[http-equiv]')?.getAttribute('content')).toContain(
    "default-src 'none'"
  )
  expect(doc.querySelectorAll('meta[name=viewport]')).toHaveLength(1)
  preview.revoke()
  expect(revoked).toEqual(['blob:image'])
})
