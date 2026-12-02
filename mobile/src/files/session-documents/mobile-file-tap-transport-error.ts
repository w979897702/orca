const FILE_TAP_TIMEOUT_PATTERN = /timed?\s*out|\bETIMEDOUT\b/i
const RAW_TRANSPORT_DETAIL_PATTERN =
  /\n|\bat \S+ \(|\(node:|\b[a-z]+_(error|not_found|failed)\b|\b[a-z]+\.[a-zA-Z]+\b/

export function fileTapTransportErrorMessage(error: unknown, pathText: string): string | undefined {
  const raw = (
    error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  ).trim()
  if (FILE_TAP_TIMEOUT_PATTERN.test(raw)) {
    return pathText ? `Timed out opening ${pathText}` : 'Timed out waiting for the host'
  }
  return !raw || RAW_TRANSPORT_DETAIL_PATTERN.test(raw) || raw.length > 160 ? undefined : raw
}
