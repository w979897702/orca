// @vitest-environment happy-dom
import { createElement, createRef, useImperativeHandle } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, onTestFinished } from 'vitest'
import { MobileNativeChatScrollMotion } from './mobile-native-chat-scroll-motion'
import {
  forgetMobileNativeChatPlace,
  useMobileNativeChatPlaceKeeper
} from './use-mobile-native-chat-place-keeper'

it('跟随时随内容和视口贴底，离开后只补偿阅读锚点上方的布局变化', () => {
  const s = document.createElement('div')
  const rows = document.createElement('div')
  rows.setAttribute('data-chat-rows', '')
  s.append(rows)
  let height = 100
  let footer = 0
  let viewport = 100
  const rect = (top: number, height: number) => new DOMRect(0, top, 300, height)
  s.getBoundingClientRect = () => rect(0, viewport)
  Object.defineProperties(s, {
    clientHeight: { get: () => viewport },
    scrollHeight: { get: () => rows.childElementCount * height + footer }
  })
  const row = (key: string) => {
    const el = document.createElement('div')
    el.setAttribute('data-testid', `chat-row:${key}`)
    el.getBoundingClientRect = () =>
      rect(Array.from(rows.children).indexOf(el) * height - s.scrollTop, height)
    return el
  }
  rows.append(row('a'), row('b'), row('c'), row('d'))
  const reading = rows.children[1]!
  const scope = 'page-position'
  const committed = () => {
    const keys = Array.from(rows.children, (el) =>
      el.getAttribute('data-testid')!.slice('chat-row:'.length)
    )
    const sameKey = (key: string) => key
    return {
      first: 0,
      n: keys.length,
      keys,
      indexOf: new Map(keys.map((key, index) => [key, index])),
      layoutKey: String(height),
      rowKeys: { scope, placement: sameKey, current: sameKey }
    }
  }
  const latest = { current: committed() }
  const motion = new MobileNativeChatScrollMotion(0, false)
  let following = true
  let atRest = true
  const handle = createRef<ReturnType<typeof useMobileNativeChatPlaceKeeper>>()
  function Reader() {
    const keeper = useMobileNativeChatPlaceKeeper({
      latest,
      isFollowing: () => following,
      mayCorrect: () => atRest,
      write: (node, offset) => motion.write(node, offset),
      onPlaceRestored: (_scope, atTail) => {
        following = atTail
      }
    })
    useImperativeHandle(handle, () => keeper)
    return null
  }
  let renderer: ReactTestRenderer
  act(() => {
    renderer = create(createElement(Reader))
  })
  onTestFinished(() => {
    act(() => renderer.unmount())
    forgetMobileNativeChatPlace(scope)
  })
  const layout = (readerDelta = 0) => {
    latest.current = committed()
    handle.current!.keepPlace(s, readerDelta)
  }

  layout()
  expect(s.scrollTop).toBe(300)
  footer = 40
  viewport = 90
  layout()
  expect(s.scrollTop).toBe(350)

  following = false
  atRest = false
  s.scrollTop = 120
  layout(-230)
  expect(reading.getBoundingClientRect().top).toBe(-20)
  rows.append(row('e'))
  footer = 200
  layout()
  expect([s.scrollTop, reading.getBoundingClientRect().top]).toEqual([120, -20])

  // 布局补偿等待惯性结束期间，用户又向下滑了 10px。
  rows.prepend(row('older'))
  layout()
  s.scrollTop += 10
  layout(10)
  expect(s.scrollTop).toBe(130)
  atRest = true
  layout()
  expect([s.scrollTop, reading.getBoundingClientRect().top]).toEqual([230, -30])
  height = 115
  layout()
  expect([s.scrollTop, reading.getBoundingClientRect().top]).toEqual([260, -30])
})

it('连续程序写入只确认已到达的滚动位置，合并或重复事件不改变跟随意图', () => {
  const s = { scrollTop: 0, scrollHeight: 600, clientHeight: 100 }
  const motion = new MobileNativeChatScrollMotion(0, false)
  for (let offset = 20; offset <= 320; offset += 20) {
    motion.write(s, offset)
  }
  const movement = (top: number) => motion.scrolled(top, 500).by
  expect([movement(20), movement(20), movement(240), movement(320), movement(320)]).toEqual([
    'own',
    'none',
    'own',
    'own',
    'none'
  ])
  expect(movement(319.75)).toBe('reader')
  motion.write(s, 1000)
  expect(s.scrollTop).toBe(500)
  expect(movement(500)).toBe('own')
  s.scrollHeight = 900
  motion.write(s, s.scrollHeight)
  // 回写事件送达前，视口变高使浏览器把偏移限制在新的底部。
  expect(motion.scrolled(750, 750).by).toBe('layout')
})
