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

async function syncBookmarkCountWithoutTouchingUpdatedAt(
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
        `UPDATE "${tableName}" SET "bookmark_count" = $1 WHERE "id" = $2`,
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
    data: { bookmarkCount: nextCount },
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
    return NextResponse.json({ error: '请先登录后再收藏' }, { status: 401 })
  }

  const rate = checkRateLimit(request, 'engage:bookmark', {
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
      folder?: string
      mode?: 'watch_later'
    }

    const targetType = body.targetType
    const targetId = Number(body.targetId)
    const rawFolder = typeof body.folder === 'string' ? body.folder.trim().slice(0, 32) : ''
    const isWatchLater = body.mode === 'watch_later'
    const targetFolder = rawFolder || (isWatchLater ? '稍后再看' : '默认收藏')

    if (!targetType || !VALID_TYPES.includes(targetType) || !Number.isInteger(targetId) || targetId <= 0) {
      return NextResponse.json({ error: '无效的内容参数' }, { status: 400 })
    }

    return await withLock(`bookmark:${targetType}:${targetId}`, async () => {
      const payload = await getPayloadClient()
      const targetDoc = (await payload
        .findByID({
          collection: targetType,
          id: targetId,
          depth: 0,
          select: { slug: true, status: true, publishedAt: true, bookmarkCount: true } as never,
          overrideAccess: true,
        })
        .catch(() => null)) as { slug?: string | null; status?: string; publishedAt?: string | null; bookmarkCount?: number } | null

      if (
        !targetDoc ||
        ((targetDoc.status !== 'published' || isDocScheduledForFuture(targetDoc)) &&
          user.role !== 'admin')
      ) {
        return NextResponse.json({ error: '内容不存在' }, { status: 404 })
      }

      const uniqueKey = `${user.id}:${targetType}:${targetId}`
      const existing = await payload.find({
        collection: 'bookmarks',
        where: { uniqueKey: { equals: uniqueKey } },
        limit: 1,
        pagination: false,
        depth: 0,
        select: { id: true, folder: true } as never,
        overrideAccess: true,
      })

      let bookmarked = false
      if (existing.docs.length > 0) {
        const currentDoc = existing.docs[0] as { id: number; folder?: string | null }
        if (isWatchLater && currentDoc.folder !== targetFolder) {
          await payload.update({
            collection: 'bookmarks',
            id: currentDoc.id,
            data: { folder: targetFolder },
            overrideAccess: true,
          })
          bookmarked = true
        } else {
          await payload.delete({
            collection: 'bookmarks',
            id: currentDoc.id,
            overrideAccess: true,
          })
          bookmarked = false
        }
      } else {
        await payload.create({
          collection: 'bookmarks',
          data: {
            user: user.id,
            targetType,
            targetId,
            uniqueKey,
            folder: targetFolder,
          },
          overrideAccess: true,
        })
        bookmarked = true
      }

      const countRes = await payload.count({
        collection: 'bookmarks',
        where: {
          and: [{ targetType: { equals: targetType } }, { targetId: { equals: targetId } }],
        },
        overrideAccess: true,
      })
      const nextCount = countRes.totalDocs

      await syncBookmarkCountWithoutTouchingUpdatedAt(payload, targetType, targetId, nextCount)
      invalidateContentDetailCache(targetType, targetDoc.slug)

      return NextResponse.json({ ok: true, bookmarked, bookmarkCount: nextCount })
    })
  } catch (err) {
    console.error('[engage/bookmark] error:', err)
    return NextResponse.json({ error: '操作失败，请稍后重试' }, { status: 500 })
  }
}
