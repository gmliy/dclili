import { NextResponse } from 'next/server'

import { withLock } from '@/lib/lock'
import { getCurrentUser, getPayloadClient, isDocScheduledForFuture } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateContentDetailCache } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { TargetCollection } from '@/payload-types'

const VALID_TYPES: TargetCollection[] = ['videos', 'galleries', 'articles']

const TABLE_BY_COLLECTION: Record<TargetCollection, string> = {
  videos: 'videos',
  galleries: 'galleries',
  articles: 'articles',
}

async function syncLikeCountWithoutTouchingUpdatedAt(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  targetType: TargetCollection,
  targetId: number,
  nextCount: number,
) {
  const dbWithPool = payload.db as {
    pool?: {
      query: (sql: string, params: unknown[]) => Promise<unknown>
    }
  }
  const tableName = TABLE_BY_COLLECTION[targetType]
  if (dbWithPool?.pool?.query && tableName) {
    try {
      await dbWithPool.pool.query(
        `UPDATE "${tableName}" SET "like_count" = $1 WHERE "id" = $2`,
        [nextCount, targetId],
      )
      return
    } catch {
      // 底层直连异常时降级到 Payload 标准更新
    }
  }

  await payload.update({
    collection: targetType,
    id: targetId,
    data: { likeCount: nextCount },
    context: { skipMediaAccessSync: true, skipIndexNow: true },
    overrideAccess: true,
  })
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录后再点赞' }, { status: 401 })
  }

  const rate = checkRateLimit(request, 'engage:like', {
    limit: 60,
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
    const body = rawBody as {
      targetType?: TargetCollection
      targetId?: number
    }

    const targetType = body.targetType
    const targetId = Number(body.targetId)

    if (!targetType || !VALID_TYPES.includes(targetType) || !Number.isInteger(targetId) || targetId <= 0) {
      return NextResponse.json({ error: '无效的内容参数' }, { status: 400 })
    }

    const payload = await getPayloadClient()
    const targetDoc = (await payload
      .findByID({
        collection: targetType,
        id: targetId,
        depth: 0,
        select: { slug: true, status: true, publishedAt: true, likeCount: true } as never,
        overrideAccess: true,
      })
      .catch(() => null)) as { slug?: string | null; status?: string; publishedAt?: string | null; likeCount?: number } | null

    if (
      !targetDoc ||
      ((targetDoc.status !== 'published' || isDocScheduledForFuture(targetDoc)) &&
        user.role !== 'admin')
    ) {
      return NextResponse.json({ error: '内容不存在' }, { status: 404 })
    }

    const uniqueKey = `${user.id}:${targetType}:${targetId}`
    const dbWithPool = payload.db as {
      pool?: {
        query: (
          sql: string,
          params?: unknown[],
        ) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>
      }
    }
    const tableName = TABLE_BY_COLLECTION[targetType]

    if (dbWithPool?.pool?.query && tableName) {
      const deleted = await dbWithPool.pool.query(
        `DELETE FROM "likes" WHERE "unique_key" = $1 RETURNING "id"`,
        [uniqueKey],
      )
      let liked = false
      let delta = 0
      if (deleted.rowCount && deleted.rowCount > 0) {
        liked = false
        delta = -1
      } else {
        const inserted = await dbWithPool.pool.query(
          `INSERT INTO "likes" ("user_id", "target_type", "target_id", "unique_key", "created_at", "updated_at")
           VALUES ($1, $2, $3, $4, NOW(), NOW())
           ON CONFLICT ("unique_key") DO NOTHING
           RETURNING "id"`,
          [user.id, targetType, targetId, uniqueKey],
        )
        liked = true
        delta = inserted.rowCount && inserted.rowCount > 0 ? 1 : 0
      }

      let nextCount = Math.max(0, (Number(targetDoc.likeCount) || 0) + delta)
      if (delta !== 0) {
        const updated = await dbWithPool.pool.query(
          `UPDATE "${tableName}"
           SET "like_count" = GREATEST(0, COALESCE("like_count", 0) + $1)
           WHERE "id" = $2
           RETURNING "like_count"`,
          [delta, targetId],
        )
        const parsed = Number(updated.rows[0]?.like_count)
        if (Number.isFinite(parsed)) nextCount = parsed
      }

      invalidateContentDetailCache(targetType, targetDoc.slug)
      return NextResponse.json({ ok: true, liked, likeCount: nextCount })
    }

    return await withLock(`like:${targetType}:${targetId}`, async () => {
      const existing = await payload.find({
        collection: 'likes',
        where: { uniqueKey: { equals: uniqueKey } },
        limit: 1,
        pagination: false,
        depth: 0,
        select: {},
        overrideAccess: true,
      })

      let liked = false
      let delta = 0
      if (existing.docs.length > 0) {
        await payload.delete({
          collection: 'likes',
          id: existing.docs[0].id,
          overrideAccess: true,
        })
        liked = false
        delta = -1
      } else {
        await payload.create({
          collection: 'likes',
          data: {
            user: user.id,
            targetType,
            targetId,
            uniqueKey,
          },
          overrideAccess: true,
        })
        liked = true
        delta = 1
      }

      const nextCount = Math.max(0, (Number(targetDoc.likeCount) || 0) + delta)
      await syncLikeCountWithoutTouchingUpdatedAt(payload, targetType, targetId, nextCount)
      invalidateContentDetailCache(targetType, targetDoc.slug)

      return NextResponse.json({ ok: true, liked, likeCount: nextCount })
    })
  } catch (err) {
    console.error('[engage/like] error:', err)
    return NextResponse.json({ error: '操作失败，请稍后重试' }, { status: 500 })
  }
}
