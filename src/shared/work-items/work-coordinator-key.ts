export function workspaceCoordinatorKey(kind: 'terminal' | 'chat', entityId: string): string {
  return `orca:${kind}:${entityId}`
}

export function coordinatorNeedsAttention(state: string | undefined): boolean {
  return state === 'blocked' || state === 'waiting' || state === 'permission' || state === 'failed'
}

export function matchesWorkCoordinator(
  key: string,
  kind: 'terminal' | 'chat',
  entityId: string | undefined,
  providerSessionId?: string
): boolean {
  return (
    key === providerSessionId ||
    (entityId !== undefined &&
      (key === entityId || key === workspaceCoordinatorKey(kind, entityId)))
  )
}
