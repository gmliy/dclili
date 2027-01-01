import { after, NextResponse } from 'next/server'

import { isEmailConfigured, sendOtpEmail } from '@/lib/email'
import { checkOtpCooldown, issueOtp, normalizeOtpEmail } from '@/lib/otp'
import { getPayloadClient, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { findMatchedBlockedEmailDomain, forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const ipRate = checkRateLimit(request, 'auth:register-otp', {
    limit: 10,
    directLimit: 60,
    windowMs: 15 * 60 * 1000,
  })
  if (!ipRate.allowed) {
    return rateLimitExceededResponse(ipRate.retryAfterSeconds)
  }

  try {
    const settings = await getSiteSettings()
    if (settings.allowRegistration === false) {
      return NextResponse.json(
        { error: '站点当前已暂停新用户注册，请联系管理员' },
        { status: 403, headers: NO_STORE_HEADERS },
      )
    }

    if (settings.requireEmailVerification !== true) {
      return NextResponse.json(
        { error: '当前站点未开启注册邮箱验证，可直接提交注册' },
        { status: 400, headers: NO_STORE_HEADERS },
      )
    }

    if (!(await isEmailConfigured())) {
      return NextResponse.json(
        { error: '站点已开启注册邮箱验证，但尚未配置发信服务（SMTP / Resend），请联系管理员' },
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

    if (findMatchedBlockedEmailDomain(email, settings.blockedEmailDomains)) {
      return NextResponse.json(
        { error: '暂不支持使用该邮箱域名注册，请更换常用邮箱后重试' },
        { status: 403, headers: NO_STORE_HEADERS },
      )
    }

    const emailRate = checkRateLimit(request, 'auth:register-otp:email', {
      limit: 5,
      windowMs: 15 * 60 * 1000,
      keySuffix: `email:${email}`,
    })
    if (!emailRate.allowed) {
      return rateLimitExceededResponse(emailRate.retryAfterSeconds)
    }

    const cooldown = checkOtpCooldown('register', email)
    if (!cooldown.allowed) {
      return rateLimitExceededResponse(cooldown.retryAfterSeconds)
    }

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const payload = await getPayloadClient()
    const existing = await payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      pagination: false,
      depth: 0,
      select: { id: true } as never,
      overrideAccess: true,
    })

    if (existing.docs.length > 0) {
      return NextResponse.json(
        { error: '该邮箱已被注册，请直接登录' },
        { status: 409, headers: NO_STORE_HEADERS },
      )
    }

    const issued = issueOtp('register', email)
    if (!issued.ok) {
      return rateLimitExceededResponse(issued.retryAfterSeconds)
    }

    const siteName = settings.siteName || 'DCLILI'
    after(async () => {
      try {
        await sendOtpEmail({
          to: email,
          purpose: 'register',
          siteName,
          code: issued.code,
          ttlMinutes: issued.expiresInMinutes,
        })
      } catch (mailErr) {
        console.error('[auth/send-register-otp] async sendOtpEmail failed:', mailErr)
      }
    })

    return NextResponse.json(
      {
        ok: true,
        cooldownSeconds: issued.cooldownSeconds,
        expiresInMinutes: issued.expiresInMinutes,
        message: '验证码已发送至您的收件箱，10 分钟内有效。',
      },
      { headers: NO_STORE_HEADERS },
    )
  } catch (err) {
    console.error('[auth/send-register-otp] error:', err)
    return NextResponse.json(
      { error: '发送验证码失败，请稍后重试' },
      { status: 500, headers: NO_STORE_HEADERS },
    )
  }
}
