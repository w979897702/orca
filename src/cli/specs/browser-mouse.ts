import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import { withBrowserPageTarget } from './browser-page-target'

export const BROWSER_MOUSE_COMMAND_SPECS: CommandSpec[] = withBrowserPageTarget([
  {
    path: ['browser', 'mouse', 'click'],
    retiredPaths: [['mouse', 'click']],
    summary: 'Click at viewport CSS pixel coordinates',
    usage:
      'orca browser mouse click --x <n> --y <n> [--button <left|right|middle>] [--worktree <selector>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'x',
      'y',
      'button',
      'worktree',
      'expect-geometry',
      'mode',
      'hold-ms',
      'double-timing'
    ],
    notes: [
      '校验截图后在当前指针位置点击：orca browser mouse click --page <id> --expect-url <url> --expect-geometry <json> --mode <single|double> [--hold-ms <ms>] [--double-timing <json>]',
      'Coordinates are viewport CSS pixels, matching getBoundingClientRect() and desktop `orca screenshot` (divide high-DPI external Chromium screenshots by devicePixelRatio).'
    ]
  },
  {
    path: ['browser', 'mouse', 'move'],
    retiredPaths: [['mouse', 'move']],
    summary: 'Move mouse to viewport CSS pixel x,y coordinates',
    usage: 'orca browser mouse move --x <n> --y <n> [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'x', 'y', 'worktree'],
    notes: [
      'Coordinates are viewport CSS pixels, matching getBoundingClientRect() and desktop `orca browser screenshot` (divide high-DPI external Chromium screenshots by devicePixelRatio).'
    ]
  },
  {
    path: ['browser', 'mouse', 'down'],
    retiredPaths: [['mouse', 'down']],
    summary: 'Press mouse button (optionally at viewport CSS pixel x,y coordinates)',
    usage:
      'orca browser mouse down [--expect-geometry <json>] [--x <n> --y <n>] [--button <left|right|middle|back|forward>] [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'x', 'y', 'button', 'expect-geometry', 'worktree'],
    notes: [
      'For single clicks, prefer `orca browser mouse click --x <n> --y <n>` so press and release stay atomic.'
    ]
  },
  {
    path: ['browser', 'mouse', 'up'],
    retiredPaths: [['mouse', 'up']],
    summary: 'Release mouse button (optionally at viewport CSS pixel x,y coordinates)',
    usage:
      'orca browser mouse up [--x <n> --y <n>] [--button <left|right|middle|back|forward>] [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'x', 'y', 'button', 'worktree'],
    notes: [
      'For single clicks, prefer `orca browser mouse click --x <n> --y <n>` so press and release stay atomic.'
    ]
  },
  {
    path: ['browser', 'mouse', 'wheel'],
    retiredPaths: [['mouse', 'wheel']],
    summary: 'Scroll wheel',
    usage: 'orca browser mouse wheel --dy <n> [--dx <n>] [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dy', 'dx', 'worktree']
  }
])
