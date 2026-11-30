export async function sendWebhookNotification(
  webhookUrl: string,
  { title, body }: { title: string; body: string }
): Promise<void> {
  const url = URL.parse(webhookUrl)
  if (url?.protocol !== 'https:' && url?.protocol !== 'http:') {
    return
  }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, body, group: 'Orca', level: 'timeSensitive' }),
      signal: AbortSignal.timeout(5000)
    })
    if (!response.ok) {
      console.warn('[notifications] Webhook 推送失败，HTTP', response.status)
    }
    await response.body?.cancel()
  } catch (error) {
    // Bark 的设备密钥在 URL 中，只记录错误类型。
    console.warn('[notifications] Webhook 请求失败', error instanceof Error ? error.name : '')
  }
}
