export function localHtmlBrowserToken(url: string): string | null {
  if (typeof url !== 'string' || !/^http:\/\/(?:127\.0\.0\.1|localhost):18765\//i.test(url)) {
    return null
  }
  const parsed = URL.parse(url)
  const token = parsed?.pathname.split('/')[1]
  return token && /^[\w-]+$/.test(token) ? token : null
}
