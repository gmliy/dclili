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
import { getCurrentUser, getPayloadClient, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const ipRate = checkRateLimit(request, 'auth:resend-verify', {
    limit: 10,
    directLimit: 40,
    windowMs: 15 * 60 * 1000,
  })
  if (!ipRate.allowed) {
    return rateLimitExceededResponse(ipRate.retryAfterSeconds)
  }

  try {
    if (!(await isEmailConfigured())) {
      return NextResponse.json(
        { error: '站点尚未配置发信服务（SMTP / Resend），请联系管理员处理' },
        { status: 503, headers: NO_STORE_HEADERS },
      )
    }

    const rawBody = await request.json().catch(() => null)
    const body = (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {}) as {
      email?: string
      turnstileToken?: string
    }

    const currentUser = await getCurrentUser()
    const email = normalizeOtpEmail(
      typeof body.email === 'string' && body.email.trim()
        ? body.email
        : currentUser?.email || '',
    )

    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: '请输入有效的邮箱地址' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const emailRate = checkRateLimit(request, 'auth:resend-verify:email', {
      limit: 5,
      windowMs: 15 * 60 * 1000,
      keySuffix: `email:${email}`,
    })
    if (!emailRate.allowed) {
      return rateLimitExceededResponse(emailRate.retryAfterSeconds)
    }

    const cooldown = checkOtpCooldown('verify-email', email)
    if (!cooldown.allowed) {
      return rateLimitExceededResponse(cooldown.retryAfterSeconds)
    }

    // 未登录请求需校验 Turnstile，防止匿名邮箱轰炸
    if (!currentUser || currentUser.email.toLowerCase() !== email) {
      const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
      if (!check.ok) {
        return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400, headers: NO_STORE_HEADERS })
      }
    }

    const [payload, settings] = await Promise.all([getPayloadClient(), getSiteSettings()])
    const matched = await payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      pagination: false,
      depth: 0,
      select: { id: true, email: true, emailVerified: true } as never,
      overrideAccess: true,
    })

    const target = matched.docs[0] as
      | { id: number; email: string; emailVerified?: boolean | null }
      | undefined

    // 仅对存在且尚未验证的账号发信；对未登录请求不暴露邮箱是否存在或状态
    if (target && target.emailVerified === false) {
      const issued = issueOtp('verify-email', target.email)
      if (issued.ok) {
        const siteName = settings.siteName || 'DCLILI'
        const recipientEmail = target.email
        after(async () => {
          try {
            await sendOtpEmail({
              to: recipientEmail,
              purpose: 'verify-email',
              siteName,
              code: issued.code,
              ttlMinutes: issued.expiresInMinutes,
            })
          } catch (mailErr) {
            console.error('[auth/resend-verification] async sendOtpEmail failed:', mailErr)
          }
        })
      }
    } else if (currentUser && target && target.id === currentUser.id && target.emailVerified !== false) {
      return NextResponse.json(
        { ok: true, alreadyVerified: true, message: '当前邮箱已完成验证，无需重复验证。' },
        { headers: NO_STORE_HEADERS },
      )
    } else {
      markOtpCooldown('verify-email', email)
    }

    return NextResponse.json(
      {
        ok: true,
        cooldownSeconds: OTP_COOLDOWN_SECONDS,
        expiresInMinutes: OTP_TTL_MINUTES,
        message: '如该邮箱存在待验证账号，6 位验证码已发送至您的收件箱，10 分钟内有效。',
      },
      { headers: NO_STORE_HEADERS },
    )
  } catch (err) {
    console.error('[auth/resend-verification] error:', err)
    return NextResponse.json(
      { error: '发送验证码失败，请稍后重试' },
      { status: 500, headers: NO_STORE_HEADERS },
    )
  }
}
