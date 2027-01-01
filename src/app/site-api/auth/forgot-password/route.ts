import { after, NextResponse } from 'next/server'

import { isEmailConfigured, sendOtpEmail } from '@/lib/email'
import {
  checkOtpCooldown,
  issueOtp,
  markOtpCooldown,
  normalizeOtpEmail,
  OTP_COOLDOWN_SECONDS,
  OTP_TTL_MINUTES,
} from '@/lib/otp'
import { getPayloadClient, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const ipRate = checkRateLimit(request, 'auth:forgot', {
    limit: 10,
    directLimit: 50,
    windowMs: 15 * 60 * 1000,
  })
  if (!ipRate.allowed) {
    return rateLimitExceededResponse(ipRate.retryAfterSeconds)
  }

  try {
    if (!(await isEmailConfigured())) {
      return NextResponse.json(
        { error: '站点尚未配置发信服务（SMTP / Resend），请联系管理员在后台重置密码' },
        { status: 503, headers: NO_STORE_HEADERS },
      )
    }

    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400, headers: NO_STORE_HEADERS })
    }
    const body = rawBody as {
      email?: string
      turnstileToken?: string
    }

    const email = normalizeOtpEmail(typeof body.email === 'string' ? body.email : '')
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: '请输入有效的邮箱地址' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const emailRate = checkRateLimit(request, 'auth:forgot:email', {
      limit: 5,
      windowMs: 15 * 60 * 1000,
      keySuffix: `email:${email}`,
    })
    if (!emailRate.allowed) {
      return rateLimitExceededResponse(emailRate.retryAfterSeconds)
    }

    const cooldown = checkOtpCooldown('reset-password', email)
    if (!cooldown.allowed) {
      return rateLimitExceededResponse(cooldown.retryAfterSeconds)
    }

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const [payload, settings] = await Promise.all([getPayloadClient(), getSiteSettings()])
    const siteName = settings.siteName || 'DCLILI'

    const matched = await payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      pagination: false,
      depth: 0,
      select: { id: true, email: true } as never,
      overrideAccess: true,
    })

    const target = matched.docs[0] as { id: number | string; email?: string } | undefined

    if (target?.email) {
      const issued = issueOtp('reset-password', target.email)
      if (issued.ok) {
        const recipientEmail = target.email
        after(async () => {
          try {
            await sendOtpEmail({
              to: recipientEmail,
              purpose: 'reset-password',
              siteName,
              code: issued.code,
              ttlMinutes: issued.expiresInMinutes,
            })
          } catch (mailErr) {
            console.error('[auth/forgot-password] async sendOtpEmail failed:', mailErr)
          }
        })
      }
    } else {
      // 防邮箱枚举：未注册邮箱同样记录 60 秒冷却，响应内容与耗时行为保持一致
      markOtpCooldown('reset-password', email)
    }

    return NextResponse.json(
      {
        ok: true,
        cooldownSeconds: OTP_COOLDOWN_SECONDS,
        expiresInMinutes: OTP_TTL_MINUTES,
        message: '如该邮箱已注册，验证码已发送至您的收件箱',
      },
      { headers: NO_STORE_HEADERS },
    )
  } catch (err) {
    console.error('[auth/forgot-password] error:', err)
    return NextResponse.json(
      { error: '发送验证码失败，请稍后重试' },
      { status: 500, headers: NO_STORE_HEADERS },
    )
  }
}
