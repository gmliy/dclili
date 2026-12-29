import crypto from 'node:crypto'
import nodemailer from 'nodemailer'
import type { EmailAdapter, SendEmailOptions } from 'payload'

import { type EffectiveEmailConfig, getEffectiveEmailConfig } from '@/lib/integrations'
import { escapeHtml } from '@/lib/security'

type SendEmailInput = {
  to: string | string[]
  subject: string
  html?: string
  text?: string
  from?: string
  replyTo?: string
}

let cachedTransporter: ReturnType<typeof nodemailer.createTransport> | null = null
let cachedTransporterKey = ''

export function resetEmailTransporter(): void {
  cachedTransporter = null
  cachedTransporterKey = ''
}

export async function isEmailConfigured(): Promise<boolean> {
  const cfg = await getEffectiveEmailConfig()
  return cfg.configured
}

function getSmtpTransporter(cfg: EffectiveEmailConfig) {
  const passHash = crypto.createHash('sha256').update(cfg.smtpPass).digest('hex').slice(0, 16)
  const key = `${cfg.smtpHost}|${cfg.smtpPort}|${cfg.smtpSecure}|${cfg.smtpUser}|${passHash}`
  if (cachedTransporter && cachedTransporterKey === key) {
    return cachedTransporter
  }

  cachedTransporter = nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpSecure,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    auth: {
      user: cfg.smtpUser,
      pass: cfg.smtpPass,
    },
  })
  cachedTransporterKey = key
  return cachedTransporter
}

function normalizeRecipients(to: SendEmailOptions['to'] | string | string[]): string[] {
  if (!to) return []
  const list = Array.isArray(to) ? to : [to]
  const out: string[] = []
  for (const item of list) {
    if (typeof item === 'string') {
      const trimmed = item.trim()
      if (trimmed) out.push(trimmed)
    } else if (item && typeof item === 'object' && 'address' in item && typeof item.address === 'string') {
      const trimmed = item.address.trim()
      if (trimmed) out.push(trimmed)
    }
  }
  return out
}

export async function verifyEmailConnection(): Promise<{
  ok: boolean
  provider: 'resend' | 'smtp' | 'none'
  latencyMs: number
  message: string
}> {
  const startedAt = Date.now()
  const cfg = await getEffectiveEmailConfig()
  if (!cfg.configured) {
    return {
      ok: false,
      provider: 'none',
      latencyMs: Date.now() - startedAt,
      message: '尚未配置发信服务，请先填写 SMTP 参数或 Resend API Key 并保存',
    }
  }

  if (cfg.provider === 'resend') {
    try {
      const res = await fetch('https://api.resend.com/domains', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
        },
        signal: AbortSignal.timeout(10_000),
      })
      const latencyMs = Date.now() - startedAt
      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 160)
        return {
          ok: false,
          provider: 'resend',
          latencyMs,
          message: `Resend 鉴权失败 (HTTP ${res.status})${detail ? `：${detail}` : ''}`,
        }
      }
      return {
        ok: true,
        provider: 'resend',
        latencyMs,
        message: `Resend API 连接验证通过（耗时 ${latencyMs}ms，发件人：${cfg.fromAddress}）`,
      }
    } catch (err) {
      return {
        ok: false,
        provider: 'resend',
        latencyMs: Date.now() - startedAt,
        message: `Resend 连接超时或网络异常：${err instanceof Error ? err.message.slice(0, 160) : '未知错误'}`,
      }
    }
  }

  try {
    const transporter = getSmtpTransporter(cfg)
    await transporter.verify()
    const latencyMs = Date.now() - startedAt
    return {
      ok: true,
      provider: 'smtp',
      latencyMs,
      message: `SMTP 握手与登录验证通过（${cfg.smtpHost}:${cfg.smtpPort}，${cfg.smtpSecure ? 'SSL/TLS' : 'STARTTLS'}，耗时 ${latencyMs}ms）`,
    }
  } catch (err) {
    return {
      ok: false,
      provider: 'smtp',
      latencyMs: Date.now() - startedAt,
      message: `SMTP 验证失败：${err instanceof Error ? err.message.slice(0, 200) : '连接被拒绝或认证失败'}`,
    }
  }
}

export async function sendEmail(input: SendEmailInput): Promise<void> {
  const cfg = await getEffectiveEmailConfig()
  const fromAddress = input.from?.trim() || cfg.fromAddress
  if (!fromAddress) {
    throw new Error('发件人地址未配置，请在后台「服务集成」或 .env 中填写发件人邮箱')
  }

  const recipients = normalizeRecipients(input.to)
  if (recipients.length === 0) {
    throw new Error('缺少有效的收件人邮箱地址')
  }

  const html = input.html || (input.text ? `<p>${escapeHtml(input.text).replace(/\n/g, '<br />')}</p>` : '')
  const text = input.text || (input.html ? input.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '')

  // 优先支持 Resend HTTP API（若配置了 Resend API Key）
  if (cfg.provider === 'resend' && cfg.resendApiKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: recipients,
        subject: input.subject,
        html,
        text,
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    })

    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new Error(`Resend 发信失败 (${res.status}): ${detail}`)
    }
    return
  }

  if (cfg.provider !== 'smtp') {
    throw new Error('发信服务未配置，请在后台「服务集成」填写 SMTP 或 Resend 参数')
  }

  // 标准 SMTP 发信（兼容 QQ 邮箱、腾讯企业邮、163、Gmail、SES 等）
  const transporter = getSmtpTransporter(cfg)
  await transporter.sendMail({
    from: fromAddress,
    to: recipients.join(', '),
    subject: input.subject,
    html,
    text,
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
  })
}

export async function sendEmailVerificationMail({
  to,
  siteName,
  verifyUrl,
  ttlHours = 24,
}: {
  to: string
  siteName: string
  verifyUrl: string
  ttlHours?: number
}): Promise<void> {
  const safeSiteName = escapeHtml(siteName)
  const safeUrl = escapeHtml(verifyUrl)

  await sendEmail({
    to,
    subject: `验证你的 ${siteName} 注册邮箱`,
    text: `你好，\n\n感谢注册 ${siteName}。请在 ${ttlHours} 小时内点击以下链接完成邮箱验证：\n${verifyUrl}\n\n如果这不是你本人操作，请直接忽略此邮件。`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', sans-serif; max-width: 520px; margin: 0 auto; padding: 28px 24px; color: #111111; background: #ffffff; border: 1px solid #ebebeb; border-radius: 10px;">
        <p style="margin: 0 0 8px; font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; color: #737373;">${safeSiteName}</p>
        <h2 style="margin: 0 0 14px; font-size: 20px; font-weight: 600; color: #111111;">验证你的注册邮箱</h2>
        <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.7; color: #404040;">
          感谢注册 ${safeSiteName}。请点击下方按钮完成邮箱验证，验证链接在 ${ttlHours} 小时内有效：
        </p>
        <p style="margin: 24px 0;">
          <a href="${safeUrl}" style="display: inline-block; background: #111111; color: #ffffff; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-size: 14px; font-weight: 500;">
            立即验证邮箱
          </a>
        </p>
        <p style="margin: 0 0 8px; font-size: 12px; color: #737373;">
          如果按钮无法点击，请复制以下链接到浏览器打开：
        </p>
        <p style="margin: 0 0 20px; font-size: 12px; line-height: 1.6; word-break: break-all; color: #525252;">
          ${safeUrl}
        </p>
        <hr style="border: 0; border-top: 1px solid #ebebeb; margin: 20px 0 14px;" />
        <p style="margin: 0; font-size: 12px; color: #8a8a8a;">
          如非本人注册操作，请直接忽略此邮件。
        </p>
      </div>
    `,
  })
}

/**
 * Payload CMS 3.x 动态 EmailAdapter：
 * 实时读取后台「服务与密钥设置」与 .env 中的 SMTP / Resend 参数，
 * 使 Payload 原生 /admin/forgot 与 payload.sendEmail() 无需重启即可使用最新发信配置。
 */
export function createPayloadEmailAdapter(): EmailAdapter {
  const defaultFrom = (process.env.SMTP_FROM || process.env.SMTP_USER || 'noreply@dclili.local').trim()
  return () => ({
    name: 'dclili-dynamic-email',
    defaultFromAddress: defaultFrom,
    defaultFromName: 'DCLILI',
    sendEmail: async (message: SendEmailOptions) => {
      const recipients = normalizeRecipients(message.to)
      const html = typeof message.html === 'string' ? message.html : undefined
      const text = typeof message.text === 'string' ? message.text : undefined
      const from =
        typeof message.from === 'string'
          ? message.from
          : message.from && typeof message.from === 'object' && 'address' in message.from
            ? message.from.name
              ? `${message.from.name} <${message.from.address}>`
              : message.from.address
            : undefined
      const replyTo =
        typeof message.replyTo === 'string'
          ? message.replyTo
          : message.replyTo && typeof message.replyTo === 'object' && 'address' in message.replyTo
            ? message.replyTo.address
            : undefined

      await sendEmail({
        to: recipients,
        subject: message.subject || 'DCLILI 系统通知',
        html,
        text,
        from,
        replyTo,
      })
    },
  })
}
