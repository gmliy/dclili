import { NextResponse } from 'next/server'

import { shouldUseSecureCookie } from '@/lib/cookies'
import { isValidOtpCode, normalizeOtpEmail, verifyOtp } from '@/lib/otp'
import { getPayloadClient } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const ipRate = checkRateLimit(request, 'auth:reset', {
    limit: 12,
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
    const body = rawBody as {
      email?: string
      code?: string
      token?: string
      password?: string
      turnstileToken?: string
    }

    const email = normalizeOtpEmail(typeof body.email === 'string' ? body.email : '')
    const code = (typeof body.code === 'string' ? body.code : '').trim()
    const token = (typeof body.token === 'string' ? body.token : '').trim()
    const password = typeof body.password === 'string' ? body.password : ''

    if (password.length < 8 || password.length > 128) {
      return NextResponse.json({ error: '新密码长度需在 8 到 128 位之间' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const payload = await getPayloadClient()

    // 主流程：6 位数字验证码（OTP）重置密码
    if (email || code || !token) {
      if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json({ error: '请输入有效的邮箱地址' }, { status: 400, headers: NO_STORE_HEADERS })
      }
      if (!isValidOtpCode(code)) {
        return NextResponse.json({ error: '请输入 6 位数字验证码' }, { status: 400, headers: NO_STORE_HEADERS })
      }

      const emailRate = checkRateLimit(request, 'auth:reset:email', {
        limit: 10,
        windowMs: 15 * 60 * 1000,
        keySuffix: `email:${email}`,
      })
      if (!emailRate.allowed) {
        return rateLimitExceededResponse(emailRate.retryAfterSeconds)
      }

      const otpCheck = verifyOtp('reset-password', email, code)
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
        select: { id: true, email: true, sessionVersion: true } as never,
        overrideAccess: true,
      })

      const target = matched.docs[0] as
        | { id: number | string; email?: string; sessionVersion?: number | null }
        | undefined

      if (!target) {
        return NextResponse.json(
          { error: '验证码无效或已过期，请重新获取' },
          { status: 400, headers: NO_STORE_HEADERS },
        )
      }

      // Users.beforeChange 在写入新密码时自动递增 sessionVersion 并清空 sessions: []
      await payload.update({
        collection: 'users',
        id: target.id,
        data: {
          password,
          sessions: [],
          resetPasswordToken: null,
          resetPasswordExpiration: null,
        } as Record<string, unknown>,
        context: { allowPasswordChange: true },
        overrideAccess: true,
      })

      // 兜底直接清空 users_sessions 表中的历史会话记录，确保旧设备立刻失效
      const pool = (
        payload.db as unknown as {
          pool?: { query: (sql: string, params: unknown[]) => Promise<unknown> }
        }
      ).pool
      if (pool?.query) {
        await pool.query('DELETE FROM "users_sessions" WHERE "_parent_id" = $1', [target.id]).catch(() => {})
      }

      const response = NextResponse.json(
        {
          ok: true,
          message: '密码已重置成功，旧设备登录态已全部失效，请使用新密码登录。',
        },
        { headers: NO_STORE_HEADERS },
      )
      response.cookies.set('payload-token', '', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: shouldUseSecureCookie(request),
        maxAge: 0,
      })
      return response
    }

    // 兼容存量邮件重置链接（历史未过期链接）
    if (token.length > 512) {
      return NextResponse.json({ error: '重置凭证无效或已缺失，请重新申请找回密码' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const tokenRate = checkRateLimit(request, 'auth:reset:tok', {
      limit: 8,
      windowMs: 15 * 60 * 1000,
      keySuffix: `tok:${token.slice(0, 16)}`,
    })
    if (!tokenRate.allowed) {
      return rateLimitExceededResponse(tokenRate.retryAfterSeconds)
    }

    const result = await payload.resetPassword({
      collection: 'users',
      data: {
        token,
        password,
      },
      overrideAccess: true,
    })

    const nextToken = result.token || null
    const response = NextResponse.json(
      {
        ok: true,
        message: '密码已重置成功，请使用新密码登录。',
      },
      { headers: NO_STORE_HEADERS },
    )

    if (nextToken) {
      response.cookies.set('payload-token', nextToken, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: shouldUseSecureCookie(request),
        maxAge: 60 * 60 * 24 * 7,
      })
    } else {
      response.cookies.set('payload-token', '', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: shouldUseSecureCookie(request),
        maxAge: 0,
      })
    }

    return response
  } catch (err) {
    console.error('[auth/reset-password] error:', err)
    return NextResponse.json(
      { error: '验证码或重置凭证已过期或无效，请重新申请找回密码' },
      { status: 400, headers: NO_STORE_HEADERS },
    )
  }
}
