import { NextResponse } from 'next/server'

import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { invalidateUnreadCountCache } from '@/lib/runtimeCache'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }

  const limit = checkRateLimit(request, 'notifications-delete', {
    limit: 60,
    windowMs: 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!limit.allowed) {
    return rateLimitExceededResponse(limit.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as {
      id?: number
      clearRead?: boolean
    }

    const payload = await getPayloadClient()

    if (body.clearRead) {
      const result = await payload.delete({
        collection: 'notifications',
        where: {
          and: [{ recipient: { equals: user.id } }, { read: { equals: true } }],
        },
        overrideAccess: true,
      })

      invalidateUnreadCountCache(user.id)
      return NextResponse.json({ ok: true, deleted: result.docs.length })
    }

    const notificationId = Number(body.id)
    if (!Number.isInteger(notificationId) || notificationId <= 0) {
      return NextResponse.json({ error: '无效的通知 ID' }, { status: 400 })
    }

    const existing = await payload.find({
      collection: 'notifications',
      where: {
        and: [{ id: { equals: notificationId } }, { recipient: { equals: user.id } }],
      },
      limit: 1,
      pagination: false,
      depth: 0,
      select: { id: true } as never,
      overrideAccess: true,
    })

    if (existing.docs.length === 0) {
      return NextResponse.json({ error: '通知不存在' }, { status: 404 })
    }

    await payload.delete({
      collection: 'notifications',
      id: notificationId,
      overrideAccess: true,
    })

    invalidateUnreadCountCache(user.id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[notifications/delete] error:', err)
    return NextResponse.json({ error: '删除通知失败，请稍后重试' }, { status: 500 })
  }
}
