import { expect, it } from 'vitest'
import { getDefaultPersistedState } from '../../../shared/orca-profiles/constants'
import type { PersistedUIState } from '../../../shared/orca-profiles/persisted-ui-state-types'
import { getPersistedUI } from './ui-state-read'
import { updatePersistedUI } from './ui-state-update'

function setup() {
  const state = getDefaultPersistedState('/profile')
  const update = (updates: Partial<PersistedUIState>) =>
    updatePersistedUI(
      {
        state,
        removeRetainedBlob: () => {},
        setActiveView: () => false,
        getUI: () => state.ui,
        scheduleSave: () => {},
        notifyUIChanged: () => {}
      },
      updates
    )
  const read = () => getPersistedUI(state, state.ui.activeView)

  return { state, read, update }
}

it('saves a usage machine pick, clears it with null, and drops junk to follow', () => {
  const { state, read, update } = setup()
  expect(read().usageMachine).toBeNull()
  update({ usageMachine: 'runtime:build-box' })
  update({ statusBarUsageMode: 'verbose' })
  expect(read().usageMachine).toBe('runtime:build-box')
  update({ usageMachine: null })
  expect(read().usageMachine).toBeNull()

  for (const junk of ['ssh:box', 'nonsense', 42]) {
    Reflect.set(state.ui, 'usageMachine', junk)
    expect(read().usageMachine).toBeNull()
  }
})

it('摘要窗口默认每周，独立保存偏好，非法读写均恢复默认', () => {
  const { state, read, update } = setup()
  expect(read().statusBarUsageWindow).toBe('weekly')
  expect(read().usagePercentageDisplay).toBe('used')
  update({ usagePercentageDisplay: 'remaining' })
  for (const statusBarUsageWindow of ['5h', 'weekly', 'tightest'] as const) {
    update({ statusBarUsageWindow })
    update({ statusBarUsageMode: 'verbose' })
    expect(read().statusBarUsageWindow).toBe(statusBarUsageWindow)
    expect(read().usagePercentageDisplay).toBe('remaining')
  }
  const invalid: Partial<PersistedUIState> = {}
  Reflect.set(invalid, 'statusBarUsageWindow', 'unknown')
  update(invalid)
  expect(state.ui.statusBarUsageWindow).toBe('weekly')
  Reflect.set(state.ui, 'statusBarUsageWindow', 42)
  expect(read().statusBarUsageWindow).toBe('weekly')
  delete state.ui.statusBarUsageWindow
  expect(read().statusBarUsageWindow).toBe('weekly')
})
