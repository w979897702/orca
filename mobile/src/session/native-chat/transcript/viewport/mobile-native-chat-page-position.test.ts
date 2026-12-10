// @vitest-environment happy-dom
import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import type { ScrollViewProps } from 'react-native'
import { expect, it, onTestFinished, vi } from 'vitest'
import { MobileNativeChatScrollMotion } from './mobile-native-chat-scroll-motion'
import {
  createFakePageListScroller,
  makeChatTestMessage,
  PageListTestHarness,
  type FakePageListScroller
} from './mobile-native-chat-page-list-test-fake'
import {
  forgetMobileNativeChatPlace,
  savedMobileNativeChatDrawn
} from './use-mobile-native-chat-place-keeper'

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }))
let active: FakePageListScroller
let onScroll: ScrollViewProps['onScroll']
vi.mock('./MobileNativeChatPageScroll', () => ({
  MobileNativeChatPageScroll: (props: ScrollViewProps & { ref?: React.Ref<unknown> }) => {
    onScroll = props.onScroll
    const handle = { getScrollableNode: () => active, getInnerViewNode: () => null }
    if (typeof props.ref === 'function') {
      props.ref(handle)
    } else if (props.ref) {
      props.ref.current = handle
    }
    return createElement('ScrollView', null, props.children)
  }
}))

function openReader(webkit = false) {
  vi.useFakeTimers()
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    webkit ? 'AppleWebKit Safari' : 'Chromium'
  )
  const keys = ['a', 'b', 'c', 'd']
  active = createFakePageListScroller({
    viewHeight: 100,
    initialKeys: keys,
    initialHeights: keys.map(() => 100),
    getOnScroll: () => onScroll
  })
  let renderer: ReactTestRenderer
  let follows = () => true
  const render = (scope: string, ids: string[]) => {
    const view = createElement(PageListTestHarness, {
      key: scope,
      scope,
      rows: ids.map((id) => makeChatTestMessage(id)),
      onFollowing: (fn) => {
        follows = fn
      }
    })
    act(() => {
      if (renderer) {
        renderer.update(view)
      } else {
        renderer = create(view)
      }
    })
  }
  render('page-A', keys)
  onTestFinished(() => {
    act(() => renderer.unmount())
    forgetMobileNativeChatPlace('page-A')
    forgetMobileNativeChatPlace('page-B')
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  const move = (offset: number) =>
    act(() => {
      active.scrollTop = offset
      active.triggerScroll()
    })
  const contact = (pressed: boolean) =>
    act(() => {
      active.dispatch(pressed ? 'touchstart' : 'touchend', { touches: pressed ? [{}] : [] })
    })
  const layout = (ids: string[], heights: number[], scope = 'page-A') => {
    active.setHeights(heights, ids)
    render(scope, ids)
  }
  return {
    s: active,
    keys,
    move,
    contact,
    layout,
    follows: () => follows(),
    settle: () =>
      act(() => {
        vi.advanceTimersByTime(600)
      })
  }
}

it('惯性中顶部补行和裁行保持阅读位置', () => {
  const r = openReader()
  r.move(-180)
  r.layout(['older', ...r.keys], [100, 100, 100, 100, 100])
  expect(r.s.scrollTop).toBe(-180)
  r.move(-170)
  r.layout(r.keys, [100, 100, 100, 100])
  expect([r.s.scrollTop, r.follows()]).toEqual([-170, false])
})

it('Android 无位移触摸、布局增长及底部回弹后继续贴底', () => {
  const r = openReader()
  r.contact(true)
  r.move(15)
  r.move(0)
  r.contact(false)
  r.layout([...r.keys, 'e'], [100, 100, 100, 100, 100])
  expect([r.s.scrollTop, r.follows()]).toEqual([0, true])
})

it('Android 连续惯性位移保持脱离贴底直到滑回末尾', () => {
  const r = openReader()
  r.move(-0.4)
  expect(r.follows()).toBe(false)
  r.move(-80)
  r.move(-120)
  r.settle()
  expect([r.s.scrollTop, r.follows()]).toEqual([-120, false])
  r.move(0)
  expect(r.follows()).toBe(true)
})

it('iOS 保留触摸首帧、反向微调和松手后的惯性', () => {
  const r = openReader(true)
  r.contact(true)
  r.move(-0.25)
  expect(r.follows()).toBe(false)
  r.move(-90)
  r.move(-85)
  r.contact(false)
  r.move(-100)
  r.settle()
  expect([r.s.scrollTop, r.follows()]).toEqual([-100, false])
})

it('iOS 底部回弹期间布局变动保留阅读锚点', () => {
  const r = openReader(true)
  r.move(-80)
  r.settle()
  const saved = savedMobileNativeChatDrawn('page-A')
  expect(saved).toBeTruthy()
  r.move(25)
  r.layout(r.keys, [100, 100, 100, 120])
  expect([r.s.scrollTop, r.follows()]).toEqual([25, false])
  expect(savedMobileNativeChatDrawn('page-A')).toEqual(saved)
})

it('iOS 顶部回弹期间不纠正偏移，回到边界后可继续补行', () => {
  const r = openReader(true)
  r.move(-300)
  r.move(-325)
  r.layout(r.keys, [100, 100, 100, 100])
  expect(r.s.scrollTop).toBe(-325)
  r.move(-300)
  r.layout(['older', ...r.keys], [100, 100, 100, 100, 100])
  expect([r.s.scrollTop, r.follows()]).toEqual([-300, false])
})

it('阅读位置跨空列表和会话恢复，回到底部后清除', () => {
  const r = openReader()
  r.move(-180)
  expect(savedMobileNativeChatDrawn('page-A')).toBeTruthy()
  r.layout([], [], 'page-B')
  r.layout(r.keys, [100, 100, 100, 100], 'page-B')
  expect([r.s.scrollTop, r.follows()]).toEqual([0, true])
  r.layout(r.keys, [100, 100, 100, 100], 'page-A')
  expect([r.s.scrollTop, r.follows()]).toEqual([-180, false])
  r.move(0)
  expect(savedMobileNativeChatDrawn('page-A')).toBeNull()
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
