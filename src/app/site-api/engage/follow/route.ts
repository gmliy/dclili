import { after, NextResponse } from 'next/server'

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

    const payload = await getPayloadClient()
    const author = (await payload
      .findByID({
        collection: 'users',
        id: authorId,
        depth: 0,
        select: { followersCount: true } as never,
        overrideAccess: true,
      })
      .catch(() => null)) as { followersCount?: number | null } | null

    if (!author) {
      return NextResponse.json({ error: '作者不存在' }, { status: 404 })
    }

    const uniqueKey = `${user.id}:${authorId}`
    const dbWithPool = payload.db as {
      pool?: {
        query: (
          sql: string,
          params?: unknown[],
        ) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>
      }
    }

    const scheduleFollowNotification = () => {
      const followerId = user.id
      const followerName = getDisplayName(user)
      after(async () => {
        try {
          const recentFollowNotif = await payload.find({
            collection: 'notifications',
            where: {
              and: [
                { recipient: { equals: authorId } },
                { actor: { equals: followerId } },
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
              actorId: followerId,
              type: 'follow',
              title: `${followerName} 关注了你`,
              message: '点击查看对方主页',
              link: `/r/${followerId}`,
            })
          }
        } catch {
          // 异步通知失败不影响关注主流程
        }
      })
    }

    if (dbWithPool?.pool?.query) {
      const deleted = await dbWithPool.pool.query(
        `DELETE FROM "follows" WHERE "unique_key" = $1 RETURNING "id"`,
        [uniqueKey],
      )
      let following = false
      let delta = 0
      if (deleted.rowCount && deleted.rowCount > 0) {
        following = false
        delta = -1
      } else {
        const inserted = await dbWithPool.pool.query(
          `INSERT INTO "follows" ("follower_id", "following_id", "unique_key", "created_at", "updated_at")
           VALUES ($1, $2, $3, NOW(), NOW())
           ON CONFLICT ("unique_key") DO NOTHING
           RETURNING "id"`,
          [user.id, authorId, uniqueKey],
        )
        following = true
        delta = inserted.rowCount && inserted.rowCount > 0 ? 1 : 0
        if (delta > 0) {
          scheduleFollowNotification()
        }
      }

      let nextCount = Math.max(0, (Number(author.followersCount) || 0) + delta)
      if (delta !== 0) {
        const updated = await dbWithPool.pool.query(
          `UPDATE "users"
           SET "followers_count" = GREATEST(0, COALESCE("followers_count", 0) + $1)
           WHERE "id" = $2
           RETURNING "followers_count"`,
          [delta, authorId],
        )
        const parsed = Number(updated.rows[0]?.followers_count)
        if (Number.isFinite(parsed)) nextCount = parsed
      }

      invalidateCreatorProfileCache(authorId)
      invalidateFollowingPingCache(user.id)
      return NextResponse.json({ ok: true, following, followersCount: nextCount })
    }

    return await withLock(`follow:${authorId}`, async () => {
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
      let delta = 0
      if (existing.docs.length > 0) {
        await payload.delete({
          collection: 'follows',
          id: existing.docs[0].id,
          overrideAccess: true,
        })
        following = false
        delta = -1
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
        delta = 1
        scheduleFollowNotification()
      }

      const nextCount = Math.max(0, (Number(author.followersCount) || 0) + delta)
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
