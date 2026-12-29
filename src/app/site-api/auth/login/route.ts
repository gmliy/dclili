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

  const ipRate = checkRateLimit(request, 'auth:login', {
    limit: 10,
    directLimit: 100,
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
      password?: string
      turnstileToken?: string
    }

    const email = (typeof body.email === 'string' ? body.email : '').trim().toLowerCase()
    const password = typeof body.password === 'string' ? body.password : ''

    if (!email || !password) {
      return NextResponse.json({ error: '请输入邮箱和密码' }, { status: 400, headers: NO_STORE_HEADERS })
    }
    if (email.length > 254 || password.length > 128) {
      return NextResponse.json({ error: '邮箱或密码不正确' }, { status: 401, headers: NO_STORE_HEADERS })
    }

    const emailRate = checkRateLimit(request, 'auth:login:email', {
      limit: 10,
      windowMs: 15 * 60 * 1000,
      keySuffix: `email:${email}`,
    })
    if (!emailRate.allowed) {
      return rateLimitExceededResponse(emailRate.retryAfterSeconds)
    }

    const check = await verifyTurnstileToken(body.turnstileToken, getClientIp(request))
    if (!check.ok) {
      return NextResponse.json({ error: check.error || '人机验证失败' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const payload = await getPayloadClient()
    const loginResult = await payload.login({
      collection: 'users',
      data: { email, password },
    })

    if (!loginResult.token || !loginResult.user) {
      return NextResponse.json({ error: '邮箱或密码不正确' }, { status: 401, headers: NO_STORE_HEADERS })
    }

    const response = NextResponse.json(
      {
        ok: true,
        user: {
          id: loginResult.user.id,
          email: loginResult.user.email,
          nickname: loginResult.user.nickname ?? null,
          role: loginResult.user.role,
        },
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )

    response.cookies.set('payload-token', loginResult.token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: shouldUseSecureCookie(request),
      maxAge: 60 * 60 * 24 * 7,
    })

    return response
  } catch {
    return NextResponse.json({ error: '邮箱或密码不正确' }, { status: 401, headers: NO_STORE_HEADERS })
  }
}
