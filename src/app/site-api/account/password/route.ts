import { NextResponse } from 'next/server'

import { shouldUseSecureCookie } from '@/lib/cookies'
import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'account:password', {
    limit: 8,
    windowMs: 15 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400, headers: NO_STORE_HEADERS })
    }
    const body = rawBody as {
      currentPassword?: string
      newPassword?: string
    }

    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : ''
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''

    if (!currentPassword || currentPassword.length > 128) {
      return NextResponse.json({ error: '当前密码格式无效' }, { status: 400, headers: NO_STORE_HEADERS })
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      return NextResponse.json({ error: '新密码长度需在 8 到 128 位之间' }, { status: 400, headers: NO_STORE_HEADERS })
    }
    if (newPassword === currentPassword) {
      return NextResponse.json({ error: '新密码不能与当前密码相同' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    const payload = await getPayloadClient()

    // 先校验当前密码是否正确
    try {
      const verify = await payload.login({
        collection: 'users',
        data: {
          email: user.email,
          password: currentPassword,
        },
      })
      if (!verify.user || verify.user.id !== user.id) {
        return NextResponse.json({ error: '当前密码不正确' }, { status: 400, headers: NO_STORE_HEADERS })
      }
    } catch {
      return NextResponse.json({ error: '当前密码不正确' }, { status: 400, headers: NO_STORE_HEADERS })
    }

    await payload.update({
      collection: 'users',
      id: user.id,
      data: {
        password: newPassword,
      } as Record<string, unknown>,
      context: { allowPasswordChange: true },
      overrideAccess: true,
    })

    const response = NextResponse.json(
      { ok: true, message: '密码修改成功' },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )

    // 改密后重新签发最新会话 Cookie
    try {
      const refreshed = await payload.login({
        collection: 'users',
        data: {
          email: user.email,
          password: newPassword,
        },
      })
      if (refreshed.token) {
        response.cookies.set('payload-token', refreshed.token, {
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
          secure: shouldUseSecureCookie(request),
          maxAge: 60 * 60 * 24 * 7,
        })
      }
    } catch {
      // 若重签失败，提示清除旧 Cookie 以便重新登录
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
    console.error('[account/password] error:', err)
    return NextResponse.json({ error: '修改密码失败，请稍后重试' }, { status: 500, headers: NO_STORE_HEADERS })
  }
}
