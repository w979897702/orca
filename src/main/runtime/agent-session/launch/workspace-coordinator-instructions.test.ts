import { expect, it } from 'vitest'
import {
  coordinatorTurnUpdate,
  workspaceCoordinatorInstructions
} from './workspace-coordinator-instructions'

it('已绑定主对话接收指令，解绑撤回角色，派发 worker 始终按原职责执行', () => {
  const record = { sessionId: 'main', providerHandleChain: [] }
  const key = 'orca:chat:main'
  const current = workspaceCoordinatorInstructions(record, key, () => false)
  expect(current).toContain('worker-start --agent codex')
  expect(workspaceCoordinatorInstructions(record, undefined, () => false)).toBeNull()
  expect(workspaceCoordinatorInstructions(record, 'orca:chat:peer', () => false)).toBeNull()
  expect(workspaceCoordinatorInstructions(record, key, () => true)).toBeNull()
  const receipt = coordinatorTurnUpdate(current)?.instructionsKey
  expect(coordinatorTurnUpdate(current, receipt)).toBeNull()
  expect(coordinatorTurnUpdate(null, receipt)?.text).toContain('普通会话')
})
