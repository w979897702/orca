import { BROWSER_MOUSE_HANDLERS } from './browser-mouse-handlers'
import type { CommandHandler } from '../dispatch/dispatch'
import { getFlagOrStdinPayload } from '../arguments/flag-or-stdin-payload'
import { resolveRepoPathArgument } from '../projects/repo-path-arguments'
import { printBrowserResult } from './browser-result-output'
import {
  getOptionalStringFlagAllowingEmpty,
  getRequiredStringFlag,
  getRequiredStringFlagAllowingEmpty
} from '../arguments/flags'
import { getBrowserCommandTarget } from './browser-command-target'
import { readDragEnds } from './browser-older-host-replies'
import {
  getOptionalElementTargetFlag,
  getRequiredElementTargetFlag
} from './browser-interact-flags'

const checkHandler =
  (checked: boolean): CommandHandler =>
  async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.check', {
      element,
      checked,
      ...target
    })
    printBrowserResult(result, json, (v) =>
      v.checked ? `Checked ${element}` : `Unchecked ${element}`
    )
  }

export const BROWSER_INTERACT_HANDLERS: Record<string, CommandHandler> = {
  click: async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.click', { element, ...target })
    printBrowserResult(result, json, (v) => `Clicked ${v.clicked}`)
  },
  dblclick: async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call<unknown>('browser.dblclick', { element, ...target })
    printBrowserResult(result, json, () => `Double-clicked ${element}`)
  },
  fill: async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const value = await getFlagOrStdinPayload(flags, 'value', { trimTrailingNewline: true })
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.fill', {
      element,
      value,
      ...target
    })
    printBrowserResult(result, json, (v) => `Filled ${v.filled}`)
  },
  type: async ({ flags, client, cwd, json }) => {
    const input = getRequiredStringFlag(flags, 'input')
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.type', { input, ...target })
    printBrowserResult(result, json, () => 'Typed input')
  },
  select: async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const value = getRequiredStringFlagAllowingEmpty(flags, 'value')
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.select', {
      element,
      value,
      ...target
    })
    printBrowserResult(result, json, (v) => `Selected ${v.selected}`)
  },
  check: checkHandler(true),
  uncheck: checkHandler(false),
  focus: async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.focus', { element, ...target })
    printBrowserResult(result, json, (v) => `Focused ${v.focused}`)
  },
  clear: async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.clear', { element, ...target })
    printBrowserResult(result, json, (v) => `Cleared ${v.cleared}`)
  },
  'select-all': async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.selectAll', {
      element,
      ...target
    })
    printBrowserResult(result, json, (v) => `Selected all in ${v.selected}`)
  },
  keypress: async ({ flags, client, cwd, json }) => {
    const key = getRequiredStringFlag(flags, 'key')
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.keypress', {
      key,
      ...target
    })
    printBrowserResult(result, json, (v) => `Pressed ${v.pressed}`)
  },
  hover: async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.hover', { element, ...target })
    printBrowserResult(result, json, (v) => `Hovered ${v.hovered}`)
  },
  drag: async ({ flags, client, cwd, json }) => {
    const from = getRequiredStringFlag(flags, 'from')
    const to = getRequiredStringFlag(flags, 'to')
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.drag', { from, to, ...target })
    printBrowserResult(result, json, (v) => {
      const ends = readDragEnds(v)
      return `Dragged ${ends.from} → ${ends.to}`
    })
  },
  upload: async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const filesStr = getRequiredStringFlag(flags, 'files')
    const files = filesStr
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean)
      // A paired runtime's pages read workspace-relative or server paths, so those pass as typed.
      .map((f) => (client.isRemote ? f : resolveRepoPathArgument(f, cwd, false)))
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call('browser.upload', {
      element,
      files,
      ...target
    })
    printBrowserResult(
      result,
      json,
      (v) =>
        `Uploaded ${v.uploaded} file(s)${v.frameUrl ? ` to a file input in ${v.frameUrl}` : ''}`
    )
  },
  scrollintoview: async ({ flags, client, cwd, json }) => {
    const element = getRequiredElementTargetFlag(flags)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call<unknown>('browser.scrollIntoView', { element, ...target })
    printBrowserResult(result, json, () => `Scrolled ${element} into view`)
  },
  get: async ({ flags, client, cwd, json }) => {
    const what = getRequiredStringFlag(flags, 'what')
    const element = getOptionalElementTargetFlag(flags)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call<unknown>('browser.get', {
      what,
      selector: element,
      ...target
    })
    printBrowserResult(result, json, (v) =>
      typeof v === 'string' ? v : JSON.stringify(v, null, 2)
    )
  },
  is: async ({ flags, client, cwd, json }) => {
    const what = getRequiredStringFlag(flags, 'what')
    const element = getRequiredElementTargetFlag(flags)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call<unknown>('browser.is', {
      what,
      selector: element,
      ...target
    })
    printBrowserResult(result, json, (v) => String(readElementState(v, what)))
  },
  inserttext: async ({ flags, client, cwd, json }) => {
    const text = getRequiredStringFlag(flags, 'text')
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call<unknown>('browser.keyboardInsertText', { text, ...target })
    printBrowserResult(result, json, () => 'Text inserted')
  },
  ...BROWSER_MOUSE_HANDLERS,
  find: async ({ flags, client, cwd, json }) => {
    const locator = getRequiredStringFlag(flags, 'locator')
    const value = getRequiredStringFlag(flags, 'value')
    const action = getRequiredStringFlag(flags, 'action')
    const text = getOptionalStringFlagAllowingEmpty(flags, 'text')
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call<unknown>('browser.find', {
      locator,
      value,
      action,
      text,
      ...target
    })
    // Effects print under the result, so the JSON body leaves them out.
    printBrowserResult(result, json, (v) =>
      JSON.stringify(v, (key, value: unknown) => (key === 'effects' ? undefined : value), 2)
    )
  },
  download: async ({ flags, client, cwd, json }) => {
    const selector = getRequiredStringFlag(flags, 'selector')
    const path = resolveRepoPathArgument(
      getRequiredStringFlag(flags, 'path'),
      cwd,
      client.isRemote,
      'Remote browser download'
    )
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call<unknown>('browser.download', { selector, path, ...target })
    printBrowserResult(result, json, () => `Downloaded to ${path}`)
  },
  highlight: async ({ flags, client, cwd, json }) => {
    const selector = getRequiredStringFlag(flags, 'selector')
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call<unknown>('browser.highlight', { selector, ...target })
    printBrowserResult(result, json, () => `Highlighted ${selector}`)
  }
}

// Why: the helper answers `{ [what]: boolean, origin }`; printing the object showed `[object Object]`.
function readElementState(result: unknown, what: string): unknown {
  const state = typeof result === 'object' && result ? Reflect.get(result, what) : undefined
  return typeof state === 'boolean' ? state : result
}
