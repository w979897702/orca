import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const BROWSER_MOUSE_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['mouse', 'move'],
    summary: 'Move mouse to x,y coordinates',
    usage: 'orca mouse move --x <n> --y <n> [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'x', 'y', 'worktree']
  },
  {
    path: ['mouse', 'down'],
    summary: 'Press mouse button',
    usage:
      'orca mouse down [--expect-geometry <json>] [--button <left|right|middle|back|forward>] [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'button', 'expect-geometry', 'worktree']
  },
  {
    path: ['mouse', 'click'],
    summary: '校验页面和几何后，在当前指针位置执行左键单击或双击',
    usage:
      'orca mouse click --page <id> --expect-url <url> --expect-geometry <json> --mode <single|double> [--hold-ms <ms>] [--double-timing <json>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'expect-geometry',
      'mode',
      'hold-ms',
      'double-timing',
      'worktree'
    ]
  },
  {
    path: ['mouse', 'up'],
    summary: 'Release mouse button',
    usage:
      'orca mouse up [--button <left|right|middle|back|forward>] [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'button', 'worktree']
  },
  {
    path: ['mouse', 'wheel'],
    summary: 'Scroll wheel',
    usage: 'orca mouse wheel --dy <n> [--dx <n>] [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dy', 'dx', 'worktree']
  }
]
