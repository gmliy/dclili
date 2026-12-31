import { after, NextResponse } from 'next/server'

import { isEmailConfigured, sendEmail } from '@/lib/email'
import { getPayloadClient, getServerUrl, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { escapeHtml, forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const ipRate = checkRateLimit(request, 'auth:forgot', {
    limit: 5,
    directLimit: 50,
    windowMs: 15 * 60 * 1000,
  })
  if (!ipRate.allowed) {
    return rateLimitExceededResponse(ipRate.retryAfterSeconds)
  }

  const noStoreHeaders = { 'Cache-Control': 'private, no-store' }

  try {
    if (!(await isEmailConfigured())) {
      return NextResponse.json(
        { error: '站点尚未配置发信服务（SMTP / Resend），请联系管理员在后台重置密码' },
        { status: 503, headers: noStoreHeaders },
      )
    }

    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400, headers: noStoreHeaders })
    }
    const body = rawBody as {
      email?: string
      turnstileToken?: string
    }

    const email = (typeof body.email === 'string' ? body.email : '').trim().toLowerCase()
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: '请输入有效的邮箱地址' }, { status: 400, headers: noStoreHeaders })
    }

    const emailRate = checkRateLimit(request, 'auth:forgot:email', {
      limit: 5,
      windowMs: 15 * 60 * 1000,
      keySuffix: `email:${email}`,
    })
    if (!emailRate.allowed) {
      return rateLimitExceededResponse(emailRate.retryAfterSeconds)
    }

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400, headers: noStoreHeaders })
    }

    const [payload, settings] = await Promise.all([getPayloadClient(), getSiteSettings()])
    const siteName = settings.siteName || 'DCLILI'
    const serverUrl = getServerUrl()

    let token: string | null = null
    try {
      token = await payload.forgotPassword({
        collection: 'users',
        data: { email },
        disableEmail: true,
      })
    } catch {
      // 不向外部暴露邮箱是否已注册，统一返回成功提示
      token = null
    }

    if (token) {
      const resetUrl = `${serverUrl}/reset-password?token=${encodeURIComponent(token)}`
      const safeResetUrl = escapeHtml(resetUrl)
      const safeSiteName = escapeHtml(siteName)
      after(async () => {
        try {
          await sendEmail({
            to: email,
            subject: `重置你的 ${siteName} 登录密码`,
            text: `你好，\n\n你正在申请重置 ${siteName} 的登录密码。请点击以下链接设置新密码（链接 1 小时内有效）：\n${resetUrl}\n\n如果这不是你本人操作，请直接忽略此邮件，你的密码不会被修改。`,
            html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', sans-serif; max-width: 520px; margin: 0 auto; padding: 28px 24px; color: #111111; background: #ffffff; border: 1px solid #ebebeb; border-radius: 10px;">
            <p style="margin: 0 0 8px; font-size: 12px; letter-spacing: 0.12em; color: #737373;">${safeSiteName}</p>
            <h2 style="margin: 0 0 14px; font-size: 20px; font-weight: 600; color: #111111;">重置登录密码</h2>
            <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.7; color: #404040;">
              我们收到了你的密码重置请求。请点击下方按钮设置新密码，该链接在 <strong>1 小时</strong> 内有效：
            </p>
            <p style="margin: 24px 0;">
              <a href="${safeResetUrl}" style="display: inline-block; background: #111111; color: #ffffff; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-size: 14px; font-weight: 500;">
                立即重置密码
              </a>
            </p>
            <p style="margin: 0 0 8px; font-size: 12px; color: #737373;">
              如果按钮无法点击，请复制以下链接到浏览器打开：
            </p>
            <p style="margin: 0 0 20px; font-size: 12px; line-height: 1.6; word-break: break-all; color: #525252;">
              ${safeResetUrl}
            </p>
            <hr style="border: 0; border-top: 1px solid #ebebeb; margin: 20px 0 14px;" />
            <p style="margin: 0; font-size: 12px; color: #8a8a8a;">
              如非本人操作，请直接忽略本邮件，你的账号密码不会发生任何变化。
            </p>
          </div>
        `,
          })
        } catch (mailErr) {
          console.error('[auth/forgot-password] async sendEmail failed:', mailErr)
        }
      })
    }

    return NextResponse.json(
      {
        ok: true,
        message: '如果该邮箱已注册，重置密码邮件已发送，请注意查收（含垃圾邮件箱）。',
      },
      { headers: noStoreHeaders },
    )
  } catch (err) {
    console.error('[auth/forgot-password] error:', err)
    return NextResponse.json(
      { error: '发送重置邮件失败，请稍后重试' },
      { status: 500, headers: noStoreHeaders },
    )
  }
}
