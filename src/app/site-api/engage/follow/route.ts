import { NextResponse } from 'next/server'

import { withLock } from '@/lib/lock'
import { createNotification } from '@/lib/notifications'
import { getCurrentUser, getDisplayName, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateCreatorProfileCache, invalidateFollowingPingCache } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录后再关注作者' }, { status: 401 })
  }

  const rate = checkRateLimit(request, 'engage:follow', {
    limit: 30,
    windowMs: 60 * 1000,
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
    const body = rawBody as { authorId?: number }
    const authorId = Number(body.authorId)

    if (!Number.isInteger(authorId) || authorId <= 0) {
      return NextResponse.json({ error: '无效的作者参数' }, { status: 400 })
    }
    if (authorId === user.id) {
      return NextResponse.json({ error: '不能关注自己' }, { status: 400 })
    }

    return await withLock(`follow:${authorId}`, async () => {
      const payload = await getPayloadClient()
      const author = await payload
        .findByID({
          collection: 'users',
          id: authorId,
          depth: 0,
          select: {},
          overrideAccess: true,
        })
        .catch(() => null)

      if (!author) {
        return NextResponse.json({ error: '作者不存在' }, { status: 404 })
      }

      const uniqueKey = `${user.id}:${authorId}`
      const existing = await payload.find({
        collection: 'follows',
        where: { uniqueKey: { equals: uniqueKey } },
        limit: 1,
        pagination: false,
        depth: 0,
        select: {},
        overrideAccess: true,
      })

      let following = false
      if (existing.docs.length > 0) {
        await payload.delete({
          collection: 'follows',
          id: existing.docs[0].id,
          overrideAccess: true,
        })
        following = false
      } else {
        await payload.create({
          collection: 'follows',
          data: {
            follower: user.id,
            following: authorId,
            uniqueKey,
          },
          overrideAccess: true,
        })
        following = true

        const recentFollowNotif = await payload.find({
          collection: 'notifications',
          where: {
            and: [
              { recipient: { equals: authorId } },
              { actor: { equals: user.id } },
              { type: { equals: 'follow' } },
              { createdAt: { greater_than_equal: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString() } },
            ],
          },
          limit: 1,
          pagination: false,
          depth: 0,
          select: {},
          overrideAccess: true,
        })
        if (recentFollowNotif.docs.length === 0) {
          await createNotification({
            recipientId: authorId,
            actorId: user.id,
            type: 'follow',
            title: `${getDisplayName(user)} 关注了你`,
            message: '点击查看对方主页',
            link: `/r/${user.id}`,
          })
        }
      }

      const countRes = await payload.count({
        collection: 'follows',
        where: { following: { equals: authorId } },
        overrideAccess: true,
      })
      const nextCount = countRes.totalDocs

      await payload.update({
        collection: 'users',
        id: authorId,
        data: { followersCount: nextCount },
        overrideAccess: true,
      })

      invalidateCreatorProfileCache(authorId)
      invalidateFollowingPingCache(user.id)

      return NextResponse.json({ ok: true, following, followersCount: nextCount })
    })
  } catch (err) {
    console.error('[engage/follow] error:', err)
    return NextResponse.json({ error: '关注操作失败，请稍后重试' }, { status: 500 })
  }
}
