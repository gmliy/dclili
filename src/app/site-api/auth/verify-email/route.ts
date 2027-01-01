import { NextResponse } from 'next/server'

import { hashVerificationToken } from '@/lib/emailVerification'
import { isValidOtpCode, normalizeOtpEmail, verifyOtp } from '@/lib/otp'
import { getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const ipRate = checkRateLimit(request, 'auth:verify-email', {
    limit: 15,
    directLimit: 60,
    windowMs: 15 * 60 * 1000,
  })
  if (!ipRate.allowed) {
    return rateLimitExceededResponse(ipRate.retryAfterSeconds)
  }

  try {
    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const body = rawBody as { email?: unknown; code?: unknown; token?: unknown }
    const email = normalizeOtpEmail(typeof body.email === 'string' ? body.email : '')
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    const token = typeof body.token === 'string' ? body.token.trim() : ''

    const payload = await getPayloadClient()

    // 新流程：邮箱 + 6 位数字验证码激活存量未验证账号
    if (email || code) {
      if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json({ error: '请输入有效的邮箱地址' }, { status: 400, headers: NO_STORE_HEADERS })
      }
      if (!isValidOtpCode(code)) {
        return NextResponse.json({ error: '请输入 6 位数字验证码' }, { status: 400, headers: NO_STORE_HEADERS })
      }

      const emailRate = checkRateLimit(request, 'auth:verify-email:email', {
        limit: 10,
        windowMs: 15 * 60 * 1000,
        keySuffix: `email:${email}`,
      })
      if (!emailRate.allowed) {
        return rateLimitExceededResponse(emailRate.retryAfterSeconds)
      }

      const otpCheck = verifyOtp('verify-email', email, code)
      if (!otpCheck.ok) {
        return NextResponse.json(
          { error: otpCheck.error, code: otpCheck.reason },
          { status: 400, headers: NO_STORE_HEADERS },
        )
      }

      const matched = await payload.find({
        collection: 'users',
        where: { email: { equals: email } },
        limit: 1,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      })

      const target = matched.docs[0] as
        | { id: number; email?: string; emailVerified?: boolean | null }
        | undefined

      if (!target) {
        return NextResponse.json(
          { error: '验证码无效或已过期，请重新获取' },
          { status: 400, headers: NO_STORE_HEADERS },
        )
      }

      await payload.update({
        collection: 'users',
        id: target.id,
        data: {
          emailVerified: true,
          emailVerifiedAt: new Date().toISOString(),
          emailVerifyTokenHash: null,
          emailVerifyExpiresAt: null,
        } as Record<string, unknown>,
        overrideAccess: true,
      })

      return NextResponse.json(
        {
          ok: true,
          email: target.email || email,
          message: '邮箱验证成功！现在可以使用该邮箱正常登录。',
        },
        { headers: NO_STORE_HEADERS },
      )
    }

    // 兼容历史验证链接 token
    if (!token || token.length < 32 || token.length > 256) {
      return NextResponse.json(
        { error: '验证凭证无效或已缺失，请使用 6 位邮箱验证码完成验证' },
        { status: 400, headers: NO_STORE_HEADERS },
      )
    }

    const tokenHash = hashVerificationToken(token)
    const tokenRate = checkRateLimit(request, 'auth:verify-email:tok', {
      limit: 10,
      windowMs: 15 * 60 * 1000,
      keySuffix: `tok:${tokenHash.slice(0, 16)}`,
    })
    if (!tokenRate.allowed) {
      return rateLimitExceededResponse(tokenRate.retryAfterSeconds)
    }

    const matched = await payload.find({
      collection: 'users',
      where: {
        emailVerifyTokenHash: { equals: tokenHash },
      },
      limit: 1,
      pagination: false,
      depth: 0,
      overrideAccess: true,
    })

    const target = matched.docs[0] as
      | { id: number; email?: string; emailVerified?: boolean | null; emailVerifyExpiresAt?: string | null }
      | undefined

    if (!target) {
      return NextResponse.json(
        { error: '验证链接已失效或已被使用，请使用 6 位邮箱验证码完成验证' },
        { status: 400, headers: NO_STORE_HEADERS },
      )
    }

    if (target.emailVerifyExpiresAt) {
      const expMs = new Date(target.emailVerifyExpiresAt).getTime()
      if (Number.isFinite(expMs) && expMs < Date.now()) {
        return NextResponse.json(
          { error: '验证链接已过期，请在下方获取 6 位数字验证码完成激活' },
          { status: 400, headers: NO_STORE_HEADERS },
        )
      }
    }

    await payload.update({
      collection: 'users',
      id: target.id,
      data: {
        emailVerified: true,
        emailVerifiedAt: new Date().toISOString(),
        emailVerifyTokenHash: null,
        emailVerifyExpiresAt: null,
      } as Record<string, unknown>,
      overrideAccess: true,
    })

    return NextResponse.json(
      {
        ok: true,
        email: target.email || null,
        message: '邮箱验证成功！现在可以使用该邮箱正常登录。',
      },
      { headers: NO_STORE_HEADERS },
    )
  } catch (err) {
    console.error('[auth/verify-email] error:', err)
    return NextResponse.json(
      { error: '邮箱验证失败，请稍后重试' },
      { status: 500, headers: NO_STORE_HEADERS },
    )
  }
}
