import { NextResponse } from 'next/server'

import { shouldUseSecureCookie } from '@/lib/cookies'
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
    limit: 10,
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
      token?: string
      password?: string
      turnstileToken?: string
    }

    const token = (typeof body.token === 'string' ? body.token : '').trim()
    const password = typeof body.password === 'string' ? body.password : ''

    if (!token || token.length > 512) {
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

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    if (password.length < 8 || password.length > 128) {
      return NextResponse.json({ error: '新密码长度需在 8 到 128 位之间' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const payload = await getPayloadClient()
    const result = await payload.resetPassword({
      collection: 'users',
      data: {
        token,
        password,
      },
      overrideAccess: true,
    })

    let nextToken = result.token || null
    const resetUser = result.user as { id?: number; email?: string; sessionVersion?: number } | undefined
    if (resetUser?.id) {
      // 确保 sessionVersion 递增，使旧设备上的登录态立即失效
      const currentVersion = Number(resetUser.sessionVersion ?? 0)
      const nextVersion = (Number.isFinite(currentVersion) ? currentVersion : 0) + 1
      await payload
        .update({
          collection: 'users',
          id: resetUser.id,
          data: { sessionVersion: nextVersion },
          overrideAccess: true,
        })
        .catch(() => null)

      if (resetUser.email) {
        const relogin = await payload
          .login({
            collection: 'users',
            data: { email: resetUser.email, password },
          })
          .catch(() => null)
        nextToken = relogin?.token || null
      } else {
        nextToken = null
      }
    }

    const response = NextResponse.json(
      {
        ok: true,
        message: '密码已重置成功，请使用新密码登录。',
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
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
    return NextResponse.json({ error: '重置链接已过期或无效，请重新申请找回密码' }, { status: 400, headers: NO_STORE_HEADERS })
  }
}
