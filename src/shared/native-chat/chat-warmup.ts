export type ChatWarmup = {
  sessionId: string
  workspaceId: string
  tabId: string
  epoch: string
  token: string
  at: number
  cancel?: boolean
}
