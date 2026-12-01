import type { LocalHtmlFrameHost } from './mobile-local-html-frame'

// 纯 React Native 页面没有 iframe，沿用桌面串流。
export function useLocalHtmlFrameHost(): LocalHtmlFrameHost | null {
  return null
}
