export function hostSessionHref(
  hostId: string,
  worktreeId: string,
  paneKey?: string,
  name?: string,
  executionHost?: string
): string {
  const query = [
    name !== undefined && `name=${encodeURIComponent(name)}`,
    executionHost && `executionHost=${encodeURIComponent(executionHost)}`,
    paneKey && `paneKey=${encodeURIComponent(paneKey)}`
  ]
    .filter(Boolean)
    .join('&')
  return `/h/${encodeURIComponent(hostId)}/session/${encodeURIComponent(worktreeId)}${query ? '?' + query : ''}`
}
