import { NextResponse } from 'next/server'

import { hashVerificationToken } from '@/lib/emailVerification'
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

    const token = typeof (rawBody as { token?: unknown }).token === 'string'
      ? (rawBody as { token: string }).token.trim()
      : ''

    if (!token || token.length < 32 || token.length > 256) {
      return NextResponse.json(
        { error: '验证链接无效或缺少验证凭证，请重新发送验证邮件' },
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

    const payload = await getPayloadClient()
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
        { error: '验证链接已失效或已被使用，请重新发送验证邮件或直接登录' },
        { status: 400, headers: NO_STORE_HEADERS },
      )
    }

    if (target.emailVerifyExpiresAt) {
      const expMs = new Date(target.emailVerifyExpiresAt).getTime()
      if (Number.isFinite(expMs) && expMs < Date.now()) {
        return NextResponse.json(
          { error: '验证链接已过期（超过 24 小时），请在下方重新发送验证邮件' },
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
