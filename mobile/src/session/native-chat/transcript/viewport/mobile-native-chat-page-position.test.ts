// @vitest-environment happy-dom
import { createElement, createRef, useImperativeHandle } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, onTestFinished } from 'vitest'
import {
  MobileNativeChatScrollMotion,
  trackMobileNativeChatPageScroll
} from './mobile-native-chat-scroll-motion'
import {
  forgetMobileNativeChatPlace,
  savedMobileNativeChatDrawn,
  useMobileNativeChatPlaceKeeper
} from './use-mobile-native-chat-place-keeper'

function openReader() {
  const s = document.createElement('div')
  const rows = document.createElement('div')
  rows.setAttribute('data-chat-rows', '')
  s.append(rows)
  const layout = { height: 100, footer: 0, viewport: 100, scope: 'page-A' }
  const rect = (top: number, height: number) => new DOMRect(0, top, 300, height)
  s.getBoundingClientRect = () => rect(0, layout.viewport)
  Object.defineProperties(s, {
    clientHeight: { get: () => layout.viewport },
    scrollHeight: { get: () => rows.childElementCount * layout.height + layout.footer }
  })
  const row = (key: string) => {
    const el = document.createElement('div')
    el.setAttribute('data-testid', `chat-row:${key}`)
    el.getBoundingClientRect = () =>
      rect(Array.from(rows.children).indexOf(el) * layout.height - s.scrollTop, layout.height)
    return el
  }
  rows.append(row('a'), row('b'), row('c'), row('d'))
  const reading = rows.children[1]!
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
      layoutKey: String(layout.height),
      rowKeys: { scope: layout.scope, placement: sameKey, current: sameKey }
    }
  }
  const latest = { current: committed() }
  const { motion, detach } = trackMobileNativeChatPageScroll(s)
  let following = true
  let readerMoves = 0
  let atRest = true
  const handle = createRef<ReturnType<typeof useMobileNativeChatPlaceKeeper>>()
  function Reader() {
    const keeper = useMobileNativeChatPlaceKeeper({
      setDrawn: () => {},
      latest,
      isFollowing: () => following,
      mayCorrect: () => atRest,
      write: (node, offset) => motion.write(node, offset),
      onEndDistance: (distance) => {
        readerMoves++
        following = distance === 0
      },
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
    detach()
    forgetMobileNativeChatPlace('page-A')
    forgetMobileNativeChatPlace('page-B')
  })
  const reconcile = () => {
    latest.current = committed()
    handle.current!.keepPlace(s, motion)
  }
  const wheelTo = (top: number) => {
    s.dispatchEvent(new WheelEvent('wheel', { deltaY: top - s.scrollTop }))
    s.scrollTop = top
    reconcile()
  }
  return {
    s,
    rows,
    row,
    reading,
    layout,
    reconcile,
    wheelTo,
    moving() {
      atRest = false
    },
    captureWindow() {
      handle.current!.captureWindow(s)
    },
    following: () => following,
    readerMoves: () => readerMoves
  }
}

it('顶部插行和裁行在惯性中立即补偿，保留手动滚动的位移', () => {
  const { s, rows, row, reading, layout, reconcile, wheelTo, moving, captureWindow } = openReader()
  reconcile()
  expect(s.scrollTop).toBe(300)
  layout.footer = 40
  layout.viewport = 90
  reconcile()
  expect(s.scrollTop).toBe(350)

  // 窗口在贴底时请求扩绘，提交前读者开始上翻。
  captureWindow()
  moving()
  rows.prepend(row('older'))
  wheelTo(120)
  expect([s.scrollTop, reading.getBoundingClientRect().top]).toEqual([220, -20])
  rows.append(row('e'))
  layout.footer = 200
  reconcile()
  expect([s.scrollTop, reading.getBoundingClientRect().top]).toEqual([220, -20])

  rows.firstElementChild!.remove()
  wheelTo(230)
  expect([s.scrollTop, reading.getBoundingClientRect().top]).toEqual([130, -30])
  layout.height = 115
  reconcile()
  expect([s.scrollTop, reading.getBoundingClientRect().top]).toEqual([145, -30])
})

it('布局位移、无方向的触摸和底部回弹都保持贴底，重新打开时仍显示最新消息', () => {
  const { s, layout, reconcile, following, readerMoves } = openReader()
  reconcile()
  s.scrollTop = 180
  reconcile()
  s.dispatchEvent(new TouchEvent('touchstart', { touches: [] }))
  s.scrollTop = 280
  reconcile()
  s.dispatchEvent(new TouchEvent('touchend', { touches: [] }))
  s.scrollTop = 325
  reconcile()
  s.scrollTop = 300
  reconcile()
  expect([readerMoves(), following(), s.scrollTop]).toEqual([0, true, 300])
  expect(savedMobileNativeChatDrawn(layout.scope)).toBeNull()
  layout.scope = 'page-B'
  reconcile()
  layout.scope = 'page-A'
  layout.footer = 60
  reconcile()
  expect([following(), s.scrollTop]).toEqual([true, 360])
})

it('手动上翻的位置跨会话和空列表恢复，回到底部后清除', () => {
  const { s, layout, rows, reconcile, wheelTo, following, readerMoves } = openReader()
  reconcile()
  wheelTo(120)
  expect([following(), readerMoves()]).toEqual([false, 1])
  const saved = savedMobileNativeChatDrawn(layout.scope)
  expect(saved?.firstKey).toBe('a')

  layout.scope = 'page-B'
  reconcile()
  expect([following(), s.scrollTop]).toEqual([true, 300])

  layout.scope = 'page-A'
  reconcile()
  expect([following(), s.scrollTop]).toEqual([false, 120])
  layout.scope = 'page-B'
  reconcile()
  layout.scope = 'page-A'
  const messages = Array.from(rows.children)
  rows.replaceChildren()
  layout.footer = 500
  wheelTo(200)
  expect(readerMoves()).toBe(1)
  expect(savedMobileNativeChatDrawn(layout.scope)).toEqual(saved)
  rows.append(...messages)
  layout.footer = 0
  // DOM 恰好落在恢复目标上，无需程序写入，残留的向上位移也不能算作读者输入。
  s.scrollTop = 120
  reconcile()
  expect([following(), s.scrollTop, readerMoves()]).toEqual([false, 120, 1])
  wheelTo(300)
  expect(savedMobileNativeChatDrawn(layout.scope)).toBeNull()
  layout.scope = 'page-B'
  reconcile()
  layout.scope = 'page-A'
  reconcile()
  expect([following(), s.scrollTop]).toEqual([true, 300])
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
