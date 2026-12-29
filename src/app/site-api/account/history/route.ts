import { NextResponse } from 'next/server'

import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateUserHistoryCache } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { TargetCollection } from '@/payload-types'

const VALID_TYPES: TargetCollection[] = ['videos', 'galleries', 'articles']

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }

  const rate = checkRateLimit(request, 'account:history:delete', {
    limit: 30,
    windowMs: 5 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as {
      clearAll?: boolean
      targetType?: TargetCollection
      targetId?: number
    }

    const payload = await getPayloadClient()

    if (body.clearAll) {
      const deleted = await payload.delete({
        collection: 'view-history',
        where: { user: { equals: user.id } },
        overrideAccess: true,
      })
      invalidateUserHistoryCache(user.id)
      return NextResponse.json({ ok: true, deleted: deleted.docs.length })
    }

    const targetType = body.targetType
    const targetId = Number(body.targetId)
    if (!targetType || !VALID_TYPES.includes(targetType) || !Number.isInteger(targetId) || targetId <= 0) {
      return NextResponse.json({ error: '无效的历史记录参数' }, { status: 400 })
    }

    const uniqueKey = `${user.id}:${targetType}:${targetId}`
    const deleted = await payload.delete({
      collection: 'view-history',
      where: {
        and: [{ user: { equals: user.id } }, { uniqueKey: { equals: uniqueKey } }],
      },
      overrideAccess: true,
    })

    invalidateUserHistoryCache(user.id)
    return NextResponse.json({ ok: true, deleted: deleted.docs.length })
  } catch (err) {
    console.error('[account/history DELETE] error:', err)
    return NextResponse.json({ error: '清理浏览足迹失败，请稍后重试' }, { status: 500 })
  }
}
