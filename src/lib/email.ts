import crypto from 'node:crypto'
import nodemailer from 'nodemailer'

import { type EffectiveEmailConfig, getEffectiveEmailConfig } from '@/lib/integrations'

type SendEmailInput = {
  to: string
  subject: string
  html: string
  text: string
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

export async function sendEmail(input: SendEmailInput): Promise<void> {
  const cfg = await getEffectiveEmailConfig()
  const fromAddress = cfg.fromAddress
  if (!fromAddress) {
    throw new Error('发件人地址未配置，请在后台「服务集成」或 .env 中填写发件人邮箱')
  }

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
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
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
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
  })
}
