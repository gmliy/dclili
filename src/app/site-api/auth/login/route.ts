import { NextResponse } from 'next/server'

import { shouldUseSecureCookie } from '@/lib/cookies'
import { getPayloadClient, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { verifyTurnstileToken } from '@/lib/turnstile'
import { formatAccountBanError, getAccountBanStatus } from '@/lib/userRestrictions'
import type { User } from '@/payload-types'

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

    const [payload, settings] = await Promise.all([getPayloadClient(), getSiteSettings()])
    const loginResult = await payload.login({
      collection: 'users',
      data: { email, password },
    })

    const loggedUser = loginResult.user as (User & { lockUntil?: string | null }) | undefined
    if (!loginResult.token || !loggedUser) {
      return NextResponse.json({ error: '邮箱或密码不正确' }, { status: 401, headers: NO_STORE_HEADERS })
    }

    // 校验账号封禁状态（到期后自动恢复登录）
    if (loggedUser.role !== 'admin') {
      const banStatus = getAccountBanStatus(loggedUser)
      if (banStatus.active) {
        return NextResponse.json(
          {
            ok: false,
            code: 'ACCOUNT_BANNED',
            bannedUntil: banStatus.until,
            isPermanent: banStatus.isPermanent,
            error: formatAccountBanError(banStatus),
          },
          { status: 403, headers: NO_STORE_HEADERS },
        )
      }
    }

    // 开启「注册需验证邮箱」时拦截未验证的非管理员账号（管理员不受影响，防止锁死后台）
    if (
      settings.requireEmailVerification === true &&
      loggedUser.role !== 'admin' &&
      loggedUser.emailVerified === false
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: 'EMAIL_NOT_VERIFIED',
          email: loggedUser.email,
          error: '该邮箱尚未完成验证，请前往邮箱点击验证链接，或点击下方重新发送验证邮件。',
        },
        { status: 403, headers: NO_STORE_HEADERS },
      )
    }

    const response = NextResponse.json(
      {
        ok: true,
        user: {
          id: loggedUser.id,
          email: loggedUser.email,
          nickname: loggedUser.nickname ?? null,
          role: loggedUser.role,
          emailVerified: loggedUser.emailVerified !== false,
        },
      },
      { headers: NO_STORE_HEADERS },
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
