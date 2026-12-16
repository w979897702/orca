import type { GitPushTarget } from '../../worktree/types'

export type DeliveryPushRequest = { worktreePath: string; pushTarget?: GitPushTarget }
export type DeliveryPush = {
  branch: string
  head: string
  remote: string
  destination: string
  publish: boolean
  proof: string
}
