import { NextResponse } from 'next/server'

import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }

  const rate = checkRateLimit(request, 'account:profile', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400 })
    }
    const body = rawBody as {
      nickname?: string
      bio?: string
    }

    const nickname = typeof body.nickname === 'string' ? body.nickname.trim() : ''
    const bio = typeof body.bio === 'string' ? body.bio.trim() : ''

    if (nickname.length > 32) {
      return NextResponse.json({ error: '昵称长度不能超过 32 个字符' }, { status: 400 })
    }
    if (bio.length > 300) {
      return NextResponse.json({ error: '个人简介不能超过 300 个字符' }, { status: 400 })
    }

    const payload = await getPayloadClient()
    const updated = await payload.update({
      collection: 'users',
      id: user.id,
      data: {
        nickname: nickname || user.email.split('@')[0],
        bio,
      },
      overrideAccess: true,
    })

    return NextResponse.json({
      ok: true,
      user: {
        id: updated.id,
        nickname: updated.nickname ?? null,
        bio: updated.bio ?? null,
      },
    })
  } catch (err) {
    console.error('[profile] update error:', err)
    return NextResponse.json({ error: '保存资料失败，请稍后重试' }, { status: 500 })
  }
}
