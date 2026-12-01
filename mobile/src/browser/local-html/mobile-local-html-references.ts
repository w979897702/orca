type RewriteUrl = (url: string, stylesheet?: boolean) => string

// 略过注释和字符串，保留 data URL 中的逗号及带引号文件名中的括号。
const CSS_TOKENS =
  /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\burl\(\s*(?:"((?:\\[\s\S]|[^"\\])*)"|'((?:\\[\s\S]|[^'\\])*)'|((?:\\[\s\S]|[^()'"\\])*?))\s*\)/gi

function unescapeCssUrl(value: string) {
  return value.replace(
    /\\(?:([0-9a-f]{1,6})[ \t\r\n\f]?|(\r\n|[\s\S]))/gi,
    (_, hex: string | undefined, literal: string) => {
      if (!hex) {
        return /[\r\n\f]/.test(literal) ? '' : literal
      }
      const code = Number.parseInt(hex, 16)
      return code && code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD'
    }
  )
}

export function rewriteLocalCss(css: string, rewrite: RewriteUrl) {
  return css.replace(CSS_TOKENS, (token, double?: string, single?: string, bare?: string) => {
    const value = double ?? single ?? bare
    if (value === undefined) {
      return token
    }
    const url = unescapeCssUrl(value)
    const next = rewrite(url)
    return next === url ? token : 'url(' + JSON.stringify(next) + ')'
  })
}

function rewriteSrcset(value: string, rewrite: RewriteUrl) {
  // srcset 先读到空白才结束 URL；候选之间的逗号不能拆开 data: 的载荷。
  const candidates = /([,\t\n\f\r ]*)([^\t\n\f\r ]+)/gy
  let result = ''
  let end = 0
  for (let match = candidates.exec(value); match; match = candidates.exec(value)) {
    const token = match[2]
    const url = token.replace(/,+$/, '')
    result += match[1] + rewrite(url) + token.slice(url.length)
    end = candidates.lastIndex
    if (url === token) {
      const comma = value.indexOf(',', end)
      const next = comma === -1 ? value.length : comma + 1
      result += value.slice(end, next)
      end = candidates.lastIndex = next
    }
  }
  return result + value.slice(end)
}

export function rewriteLocalHtmlReferences(root: Document | DocumentFragment, rewrite: RewriteUrl) {
  const attrs = [
    ['img[src], video[src], audio[src], source[src], script[src]', 'src'],
    ['video[poster]', 'poster'],
    ['link[rel~="stylesheet" i][href]', 'href']
  ] as const
  for (const [selector, attr] of attrs) {
    for (const element of root.querySelectorAll(selector)) {
      const previous = element.getAttribute(attr)!
      const next = rewrite(previous, attr === 'href')
      if (next !== previous) {
        element.setAttribute(attr, next)
      }
    }
  }
  for (const element of root.querySelectorAll('img[srcset], source[srcset]')) {
    element.setAttribute('srcset', rewriteSrcset(element.getAttribute('srcset')!, rewrite))
  }
  for (const element of root.querySelectorAll('style')) {
    element.textContent = rewriteLocalCss(element.textContent ?? '', rewrite)
  }
  for (const element of root.querySelectorAll('[style]')) {
    element.setAttribute('style', rewriteLocalCss(element.getAttribute('style')!, rewrite))
  }
  for (const template of root.querySelectorAll('template')) {
    rewriteLocalHtmlReferences(template.content, rewrite)
  }
}
