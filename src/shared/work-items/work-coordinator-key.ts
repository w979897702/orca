export function workCoordinatorKey(content: string) {
  return (
    /^- Orca 主控：`((?:orca:(?:chat|terminal):)?[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})`。/m.exec(
      content
    )?.[1] ?? null
  )
}

export function matchesWorkCoordinator(
  key: string,
  kind: 'terminal' | 'chat',
  entityId: string | undefined,
  providerSessionId?: string
): boolean {
  return (
    key === providerSessionId ||
    (entityId !== undefined && (key === entityId || key === `orca:${kind}:${entityId}`))
  )
}
