import { z } from 'zod'
import { createSessionTabsTabDeltaDecoder } from '../../../shared/remote-runtime/session-graph/session-tabs-tab-delta'
import type { RpcResponse } from '../../runtime/rpc/core'

export const Tabs = z.looseObject({
  worktree: z.string(),
  publicationEpoch: z.string(),
  snapshotVersion: z.number(),
  activeTabId: z.string().nullable(),
  tabs: z.array(z.looseObject({ id: z.string(), sessionId: z.string().optional() }))
})
export type Tabs = z.infer<typeof Tabs>
export const All = z.looseObject({ snapshots: z.array(Tabs) })
export const sessions = (tabs: Tabs) => tabs.tabs.flatMap((tab) => tab.sessionId ?? [])

export function collectTabFrames(
  subscribe: (reply: (response: RpcResponse) => void) => Promise<void>
) {
  const frames: Tabs[] = []
  const firstFrame = Promise.withResolvers<Tabs[]>()
  const tabDelta = createSessionTabsTabDeltaDecoder()
  void subscribe((response) => {
    if (!response.ok) {
      firstFrame.reject(new Error(response.error.message))
      return
    }
    const decoded = tabDelta.decode(response.result)
    if (!decoded.ok) {
      return
    }
    const frame = z.looseObject({ type: z.string() }).parse(decoded.result)
    if (frame.type === 'snapshot' || frame.type === 'updated') {
      frames.push(Tabs.parse(frame))
    }
    if (frame.type === 'snapshots') {
      frames.push(...All.parse(frame).snapshots)
    }
    if (frames.length > 0) {
      firstFrame.resolve(frames)
    }
  }).catch(firstFrame.reject)
  return firstFrame.promise
}
