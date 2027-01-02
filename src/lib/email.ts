import crypto from 'node:crypto'
import nodemailer from 'nodemailer'
import type { EmailAdapter, SendEmailOptions } from 'payload'

import { type EffectiveEmailConfig, getEffectiveEmailConfig } from '@/lib/integrations'
import { type OtpPurpose, OTP_TTL_MINUTES } from '@/lib/otp'
import { isSafeEmailAddress } from '@/lib/reportLabels'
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
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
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

function sanitizeEmailHeader(raw: string): string {
  return raw.replace(/[\r\n\x00-\x1f\x7f]+/g, ' ').trim()
}

function normalizeRecipients(to: SendEmailOptions['to'] | string | string[]): string[] {
  if (!to) return []
  const list = Array.isArray(to) ? to : [to]
  const out: string[] = []
  for (const item of list) {
    if (typeof item === 'string') {
      const trimmed = item.trim()
      if (trimmed && !/[\r\n\x00-\x1f\x7f]/.test(trimmed)) out.push(trimmed)
    } else if (item && typeof item === 'object' && 'address' in item && typeof item.address === 'string') {
      const trimmed = item.address.trim()
      if (trimmed && !/[\r\n\x00-\x1f\x7f]/.test(trimmed)) out.push(trimmed)
    }
  }
  return out
}

export function formatFriendlyEmailError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '')
  const lower = raw.toLowerCase()
  const shortRaw = raw.replace(/\s+/g, ' ').trim().slice(0, 140)

  if (lower.includes('535') || lower.includes('invalid login') || lower.includes('authentication failed') || lower.includes('auth')) {
    return `邮箱账号或授权码认证失败（535）：QQ / 163 邮箱请使用「客户端授权码」而非网页登录密码，Gmail 请使用「应用专用密码」。原始信息：${shortRaw}`
  }
  if (lower.includes('wrong version number') || lower.includes('ssl') || lower.includes('tls') || lower.includes('self-signed')) {
    return `加密传输模式与端口不匹配：465 端口请选择「强制 SSL/TLS」，587 端口请选择「STARTTLS / 非 SSL」。原始信息：${shortRaw}`
  }
  if (lower.includes('econnrefused') || lower.includes('enotfound') || lower.includes('eai_again')) {
    return `无法连接到发信服务器：请核对 SMTP 服务器域名和端口号是否正确，并确认服务器防火墙放行 465/587 出站端口。原始信息：${shortRaw}`
  }
  if (lower.includes('etimedout') || lower.includes('timeout') || lower.includes('esocket')) {
    return `连接发信服务器超时：部分云主机默认封禁 25 端口，建议改用 465 (SSL) / 587 (STARTTLS) 或改用 Resend API 发信。原始信息：${shortRaw}`
  }
  if (lower.includes('550') || lower.includes('553') || lower.includes('sender') || lower.includes('mail from')) {
    return `发件人地址被邮局拒绝（550/553）：请确保「发件人邮箱 (From)」与「SMTP 登录账号」完全一致。原始信息：${shortRaw}`
  }
  return shortRaw || '连接被拒绝或认证失败，请核对发信参数'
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
          message: `Resend API 密钥无效或无权限 (HTTP ${res.status})，请核对以 re_ 开头的密钥及发件域名验证状态${detail ? `：${detail}` : ''}`,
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
        message: `Resend 连接超时或网络异常：${formatFriendlyEmailError(err)}`,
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
      message: formatFriendlyEmailError(err),
    }
  }
}

export async function sendEmail(input: SendEmailInput): Promise<void> {
  const cfg = await getEffectiveEmailConfig()
  const fromAddress = sanitizeEmailHeader(input.from?.trim() || cfg.fromAddress || '')
  if (!fromAddress) {
    throw new Error('发件人地址未配置，请在后台「服务集成」或 .env 中填写发件人邮箱')
  }

  const recipients = normalizeRecipients(input.to)
  if (recipients.length === 0) {
    throw new Error('缺少有效的收件人邮箱地址')
  }

  const subject = sanitizeEmailHeader(input.subject || 'DCLILI 系统通知')
  const replyTo = input.replyTo ? sanitizeEmailHeader(input.replyTo) : undefined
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
        subject,
        html,
        text,
        ...(replyTo ? { reply_to: replyTo } : {}),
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
  try {
    await transporter.sendMail({
      from: fromAddress,
      to: recipients.join(', '),
      subject,
      html,
      text,
      ...(replyTo ? { replyTo } : {}),
    })
  } catch (err) {
    throw new Error(formatFriendlyEmailError(err))
  }
}

export function buildOtpEmailContent({
  purpose,
  siteName,
  code,
  ttlMinutes = OTP_TTL_MINUTES,
}: {
  purpose: OtpPurpose
  siteName: string
  code: string
  ttlMinutes?: number
}): { subject: string; html: string; text: string } {
  const cleanSiteName = (siteName || 'DCLILI').trim() || 'DCLILI'
  const cleanCode = code.trim()
  const safeSiteName = escapeHtml(cleanSiteName)
  const safeCode = escapeHtml(cleanCode)
  const year = new Date().getFullYear()

  const copyMap: Record<
    OtpPurpose,
    {
      subject: string
      heading: string
      description: string
      textLead: string
    }
  > = {
    register: {
      subject: `【${cleanSiteName}】您的注册验证码：${cleanCode}`,
      heading: '注册邮箱验证码',
      description: '请在注册页面输入下方 6 位数字验证码以完成账号创建。',
      textLead: `您正在注册 ${cleanSiteName} 账号，本次邮箱验证码为：${cleanCode}`,
    },
    'verify-email': {
      subject: `【${cleanSiteName}】您的邮箱验证码：${cleanCode}`,
      heading: '邮箱验证激活码',
      description: '请在页面中输入下方 6 位数字验证码以激活您的绑定邮箱。',
      textLead: `您正在验证 ${cleanSiteName} 账号邮箱，本次验证码为：${cleanCode}`,
    },
    'reset-password': {
      subject: `【${cleanSiteName}】您的重置密码验证码：${cleanCode}`,
      heading: '重置密码验证码',
      description: '请在找回密码页面输入下方 6 位数字验证码以设置新密码。',
      textLead: `您正在申请重置 ${cleanSiteName} 登录密码，本次验证码为：${cleanCode}`,
    },
  }

  const copy = copyMap[purpose]
  const text = [
    copy.textLead,
    '',
    `验证码：${cleanCode}`,
    '',
    `该验证码 ${ttlMinutes} 分钟内有效，请勿向任何人泄露。`,
    '如非本人操作，请忽略此邮件。',
    '',
    `— ${cleanSiteName}`,
  ].join('\n')

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(copy.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F5F5F7; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; background-color: #F5F5F7; margin: 0; padding: 0;">
    <tr>
      <td align="center" style="padding: 36px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; max-width: 480px; background-color: #FFFFFF; border: 1px solid #E5E7EB; border-radius: 12px; border-collapse: separate;">
          <tr>
            <td style="padding: 32px 32px 20px 32px; border-bottom: 1px solid #F0F0F2;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif; font-size: 13px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: #111111; line-height: 1.4;">
                ${safeSiteName}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 32px 32px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;">
              <h1 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 600; color: #111111; line-height: 1.35; letter-spacing: -0.01em;">
                ${escapeHtml(copy.heading)}
              </h1>
              <p style="margin: 0 0 24px 0; font-size: 14px; color: #52525B; line-height: 1.6;">
                ${escapeHtml(copy.description)}
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; background-color: #F5F5F7; border: 1px solid #E5E7EB; border-radius: 10px; border-collapse: separate;">
                <tr>
                  <td align="center" style="padding: 22px 16px;">
                    <div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; padding-left: 8px; font-variant-numeric: tabular-nums; color: #111111; line-height: 1.2;">
                      ${safeCode}
                    </div>
                  </td>
                </tr>
              </table>
              <p style="margin: 24px 0 0 0; font-size: 12px; color: #71717A; line-height: 1.75;">
                该验证码在 <strong style="color: #111111; font-weight: 600;">${ttlMinutes} 分钟</strong>内有效，请勿向任何人泄露。如非本人操作，请忽略此邮件。
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 16px 32px; border-top: 1px solid #F0F0F2; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif; font-size: 11px; color: #A1A1AA; line-height: 1.5;">
              &copy; ${year} ${safeSiteName}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  return { subject: copy.subject, html, text }
}

export async function sendOtpEmail({
  to,
  purpose,
  siteName,
  code,
  ttlMinutes = OTP_TTL_MINUTES,
}: {
  to: string
  purpose: OtpPurpose
  siteName: string
  code: string
  ttlMinutes?: number
}): Promise<void> {
  const { subject, html, text } = buildOtpEmailContent({
    purpose,
    siteName,
    code,
    ttlMinutes,
  })
  await sendEmail({
    to,
    subject,
    html,
    text,
  })
}

function sanitizePublicHttpUrl(raw?: string | null, fallback = 'https://gitxx.xyz'): string {
  const candidate = (raw || '').trim()
  if (candidate && !/[\r\n\x00-\x1f\x7f]/.test(candidate)) {
    try {
      const parsed = new URL(candidate)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString()
      }
    } catch {
      // fallback
    }
  }
  return fallback
}

function formatMultilineHtml(raw: string): string {
  return escapeHtml(raw).replace(/\r\n|\r|\n/g, '<br />')
}

export type ReportReplyEmailParams = {
  siteName: string
  siteUrl: string
  actionUrl?: string | null
  actionLabel?: string | null
  recipientName?: string | null
  isOnlineMessage: boolean
  reasonLabel: string
  replyContent?: string | null
  originalMessage?: string | null
  submittedAt?: string | null
  targetSummary?: string | null
}

export function buildReportReplyEmailContent(
  params: ReportReplyEmailParams,
): { subject: string; html: string; text: string } {
  const cleanSiteName = sanitizeEmailHeader(params.siteName || 'DCLILI') || 'DCLILI'
  const cleanReasonLabel = sanitizeEmailHeader(params.reasonLabel || (params.isOnlineMessage ? '在线留言' : '内容反馈'))
  const cleanRecipientName = sanitizeEmailHeader(params.recipientName || '')
  const cleanTargetSummary = (params.targetSummary || '').trim()
  const cleanSubmittedAt = sanitizeEmailHeader(params.submittedAt || '')
  const cleanReply =
    (params.replyContent || '').trim() ||
    (params.isOnlineMessage
      ? '您的留言我们已收到并完成处理，感谢您与我们联系。'
      : '您的反馈我们已核查并完成处理，感谢您对平台内容质量的帮助与支持。')
  const cleanOriginal = (params.originalMessage || '').trim()
  const safeSiteUrl = sanitizePublicHttpUrl(params.siteUrl)
  const safeActionUrl = sanitizePublicHttpUrl(params.actionUrl, safeSiteUrl)
  const cleanActionLabel = sanitizeEmailHeader(params.actionLabel || `访问 ${cleanSiteName}`) || `访问 ${cleanSiteName}`

  const heading = params.isOnlineMessage
    ? `您的${cleanReasonLabel}已收到回复`
    : '您的反馈已处理'
  const subject = sanitizeEmailHeader(`【${cleanSiteName}】${heading}`)
  const originalLabel = params.isOnlineMessage ? '您的原始留言' : '您的原始反馈'
  const greeting = cleanRecipientName ? `${cleanRecipientName}，您好：` : '您好：'
  const year = new Date().getFullYear()

  const safeSiteNameHtml = escapeHtml(cleanSiteName)
  const safeHeadingHtml = escapeHtml(heading)
  const safeReasonHtml = escapeHtml(cleanReasonLabel)
  const safeGreetingHtml = escapeHtml(greeting)
  const safeReplyHtml = formatMultilineHtml(cleanReply)
  const safeOriginalHtml = cleanOriginal ? formatMultilineHtml(cleanOriginal) : ''
  const safeSubmittedAtHtml = escapeHtml(cleanSubmittedAt)
  const safeTargetSummaryHtml = escapeHtml(cleanTargetSummary)
  const safeActionUrlHtml = escapeHtml(safeActionUrl)
  const safeActionLabelHtml = escapeHtml(cleanActionLabel)

  const textLines: string[] = [
    `${cleanSiteName} · ${heading}`,
    `反馈类型：${cleanReasonLabel}`,
    ...(cleanTargetSummary ? [`关联内容：${cleanTargetSummary}`] : []),
    '',
    greeting,
    '',
    '【官方回复】',
    cleanReply,
  ]
  if (cleanOriginal || cleanSubmittedAt) {
    textLines.push('', `【${originalLabel}${cleanSubmittedAt ? ` · ${cleanSubmittedAt}` : ''}】`)
    if (cleanOriginal) textLines.push(cleanOriginal)
  }
  textLines.push(
    '',
    `${cleanActionLabel}：${safeActionUrl}`,
    '',
    '此邮件由系统自动发送，请勿直接回复。',
    `— ${cleanSiteName}`,
  )
  const text = textLines.join('\n')

  const originalQuoteBlock =
    safeOriginalHtml || safeSubmittedAtHtml
      ? `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; margin-top: 20px; border-collapse: collapse;">
                <tr>
                  <td style="border-left: 3px solid #D4D4D8; padding: 2px 0 2px 14px;">
                    <div style="font-size: 11px; font-weight: 600; color: #71717A; line-height: 1.5; margin: 0 0 6px 0;">
                      ${escapeHtml(originalLabel)}${safeSubmittedAtHtml ? ` &middot; ${safeSubmittedAtHtml}` : ''}
                    </div>
                    ${
                      safeOriginalHtml
                        ? `<div style="font-size: 13px; color: #52525B; line-height: 1.7; word-break: break-word;">${safeOriginalHtml}</div>`
                        : ''
                    }
                  </td>
                </tr>
              </table>`
      : ''

  const targetMetaBlock = safeTargetSummaryHtml
    ? `<p style="margin: 0 0 18px 0; font-size: 13px; color: #71717A; line-height: 1.5;">关联内容：<span style="color: #27272A;">${safeTargetSummaryHtml}</span></p>`
    : ''

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F5F5F7; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; background-color: #F5F5F7; margin: 0; padding: 0;">
    <tr>
      <td align="center" style="padding: 36px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; max-width: 520px; background-color: #FFFFFF; border: 1px solid #E5E7EB; border-radius: 12px; border-collapse: separate;">
          <tr>
            <td style="padding: 28px 32px 20px 32px; border-bottom: 1px solid #F0F0F2;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif; font-size: 13px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: #111111; line-height: 1.4;">
                ${safeSiteNameHtml}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 32px 32px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;">
              <div style="margin: 0 0 12px 0;">
                <span style="display: inline-block; padding: 3px 10px; font-size: 11px; font-weight: 600; letter-spacing: 0.02em; color: #3F3F46; background-color: #F4F4F5; border: 1px solid #E4E4E7; border-radius: 999px; line-height: 1.5;">
                  ${safeReasonHtml}
                </span>
              </div>
              <h1 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 600; color: #111111; line-height: 1.35; letter-spacing: -0.01em;">
                ${safeHeadingHtml}
              </h1>
              ${targetMetaBlock}
              <p style="margin: 0 0 16px 0; font-size: 14px; color: #52525B; line-height: 1.65;">
                ${safeGreetingHtml}
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; background-color: #FAFAFA; border: 1px solid #E5E7EB; border-radius: 10px; border-collapse: separate;">
                <tr>
                  <td style="padding: 18px 20px;">
                    <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #71717A; line-height: 1.4; margin: 0 0 8px 0;">
                      官方回复
                    </div>
                    <div style="font-size: 14px; color: #111111; line-height: 1.75; word-break: break-word;">
                      ${safeReplyHtml}
                    </div>
                  </td>
                </tr>
              </table>${originalQuoteBlock}
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top: 26px;">
                <tr>
                  <td align="center" style="border-radius: 8px; background-color: #111111;">
                    <a href="${safeActionUrlHtml}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 11px 22px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif; font-size: 13px; font-weight: 600; color: #FFFFFF; text-decoration: none; line-height: 1.2;">
                      ${safeActionLabelHtml}
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 16px 32px; border-top: 1px solid #F0F0F2; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif; font-size: 11px; color: #A1A1AA; line-height: 1.6;">
              此邮件由系统自动发送，请勿直接回复。<br />
              &copy; ${year} ${safeSiteNameHtml}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  return { subject, html, text }
}

export async function sendReportReplyEmail(
  params: ReportReplyEmailParams & { to: string },
): Promise<void> {
  const recipient = params.to.trim()
  if (!isSafeEmailAddress(recipient)) {
    throw new Error('收件人邮箱格式无效')
  }
  const { subject, html, text } = buildReportReplyEmailContent(params)
  await sendEmail({
    to: recipient,
    subject,
    html,
    text,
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
