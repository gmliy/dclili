import { getServerUrl } from '@/lib/payload'
import { isBlockedPrivateHostAsync, isValidTelegramBotToken } from '@/lib/security'
import {
  maskSecret,
  readRuntimeWebhookSnapshot,
  writeRuntimeWebhookSnapshot,
  type RuntimeWebhookSnapshot,
} from '@/lib/secretVault'

export type EffectiveWebhookConfig = {
  configured: boolean
  enabled: boolean
  hasCredentials: boolean
  source: 'admin' | 'env' | 'none'
  telegramBotToken: string
  telegramChatId: string
  webhookUrl: string
  telegramConfigured: boolean
  genericConfigured: boolean
  maskedTelegramToken: string
  maskedWebhookUrl: string
}

export function getEffectiveWebhookConfig(): EffectiveWebhookConfig {
  const snap = readRuntimeWebhookSnapshot()
  const envTgToken = (process.env.ADMIN_TELEGRAM_BOT_TOKEN || '').trim()
  const envTgChatId = (process.env.ADMIN_TELEGRAM_CHAT_ID || '').trim()
  const envWebhookUrl = (process.env.ADMIN_WEBHOOK_URL || '').trim()

  const useAdmin = snap !== null
  const telegramBotToken = useAdmin ? snap.telegramBotToken || envTgToken : envTgToken
  const telegramChatId = useAdmin ? snap.telegramChatId || envTgChatId : envTgChatId
  const webhookUrl = useAdmin ? snap.webhookUrl || envWebhookUrl : envWebhookUrl

  const telegramConfigured = Boolean(telegramBotToken && telegramChatId)
  const genericConfigured = Boolean(webhookUrl && /^https?:\/\//i.test(webhookUrl))
  const hasCredentials = telegramConfigured || genericConfigured
  const enabled = useAdmin ? Boolean(snap.enabled && hasCredentials) : hasCredentials

  let source: 'admin' | 'env' | 'none' = 'none'
  if (hasCredentials) {
    const adminSupplied =
      useAdmin && Boolean(snap.telegramBotToken || snap.telegramChatId || snap.webhookUrl)
    source = adminSupplied ? 'admin' : 'env'
  }

  return {
    configured: enabled,
    enabled,
    hasCredentials,
    source,
    telegramBotToken,
    telegramChatId,
    webhookUrl,
    telegramConfigured,
    genericConfigured,
    maskedTelegramToken: maskSecret(telegramBotToken),
    maskedWebhookUrl: webhookUrl
      ? (() => {
          try {
            const u = new URL(webhookUrl)
            return `${u.origin}${u.pathname.slice(0, 12)}${u.pathname.length > 12 ? '•••' : ''}`
          } catch {
            return maskSecret(webhookUrl)
          }
        })()
      : '',
  }
}

export function saveRuntimeWebhookConfig(next: RuntimeWebhookSnapshot): EffectiveWebhookConfig {
  writeRuntimeWebhookSnapshot(next)
  return getEffectiveWebhookConfig()
}

/**
 * 向站长手机推送实时运维/运营告警（支持 Telegram Bot 与通用 Webhook，如飞书/钉钉/企业微信/自定义接口）。
 * 优先读取后台加密表单配置，留空字段回退 .env 环境变量。
 * 所有请求均设置 6 秒超时且异常静默捕获，绝不阻塞主业务流程。
 */
export async function sendAdminAlert(input: {
  title: string
  message?: string
  link?: string
}): Promise<void> {
  const cfg = getEffectiveWebhookConfig()
  if (!cfg.enabled) return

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

  if (cfg.telegramConfigured) {
    if (!isValidTelegramBotToken(cfg.telegramBotToken)) {
      console.error('[webhook] Invalid Telegram bot token format, skipping push')
    } else {
      tasks.push(
        fetch(`https://api.telegram.org/bot${cfg.telegramBotToken.trim()}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: cfg.telegramChatId,
            text: plainText,
            disable_web_page_preview: true,
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(6_000),
        }).catch((err) => {
          console.error('[webhook] Telegram push failed:', err)
        }),
      )
    }
  }

  if (cfg.genericConfigured) {
    tasks.push(
      (async () => {
        if (await isBlockedPrivateHostAsync(cfg.webhookUrl)) {
          console.error('[webhook] Blocked private/internal webhook URL')
          return
        }
        await fetch(cfg.webhookUrl, {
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
          redirect: 'error',
          signal: AbortSignal.timeout(6_000),
        })
      })().catch((err) => {
        console.error('[webhook] generic push failed:', err)
      }),
    )
  }

  await Promise.allSettled(tasks)
}
