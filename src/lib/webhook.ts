import { getServerUrl } from '@/lib/payload'

function isWebhookConfigured(): boolean {
  const hasTelegram = Boolean(
    process.env.ADMIN_TELEGRAM_BOT_TOKEN?.trim() && process.env.ADMIN_TELEGRAM_CHAT_ID?.trim(),
  )
  const hasGeneric = Boolean(process.env.ADMIN_WEBHOOK_URL?.trim())
  return hasTelegram || hasGeneric
}

/**
 * 向站长手机推送实时运维/运营告警（支持 Telegram Bot 与通用 Webhook，如飞书/钉钉/企业微信/自定义接口）。
 * 所有请求均设置 6 秒超时且异常静默捕获，绝不阻塞主业务流程。
 */
export async function sendAdminAlert(input: {
  title: string
  message?: string
  link?: string
}): Promise<void> {
  if (!isWebhookConfigured()) return

  const baseUrl = getServerUrl()
  const fullLink =
    input.link && input.link.startsWith('/')
      ? `${baseUrl}${input.link}`
      : input.link || ''

  const textLines = [
    `[dclili] ${input.title}`,
    ...(input.message ? [input.message] : []),
    ...(fullLink ? [`链接: ${fullLink}`] : []),
  ]
  const plainText = textLines.join('\n')

  const tasks: Promise<unknown>[] = []

  // 1. Telegram Bot 推送
  const tgToken = process.env.ADMIN_TELEGRAM_BOT_TOKEN?.trim()
  const tgChatId = process.env.ADMIN_TELEGRAM_CHAT_ID?.trim()
  if (tgToken && tgChatId) {
    tasks.push(
      fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: tgChatId,
          text: plainText,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(6_000),
      }).catch((err) => {
        console.error('[webhook] Telegram push failed:', err)
      }),
    )
  }

  // 2. 通用 Webhook 推送（兼容飞书/钉钉/企微/Bark/自建接收端）
  const webhookUrl = process.env.ADMIN_WEBHOOK_URL?.trim()
  if (webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
    tasks.push(
      fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msg_type: 'text',
          msgtype: 'text',
          title: input.title,
          message: input.message || '',
          link: fullLink,
          content: { text: plainText },
          text: { content: plainText },
        }),
        signal: AbortSignal.timeout(6_000),
      }).catch((err) => {
        console.error('[webhook] generic push failed:', err)
      }),
    )
  }

  await Promise.allSettled(tasks)
}
