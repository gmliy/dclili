import { NextResponse } from 'next/server'

import { recordDailyView } from '@/lib/dailyViews'
import { withLock } from '@/lib/lock'
import { getCurrentUser, getPayloadClient, isDocScheduledForFuture } from '@/lib/payload'
import { checkRateLimit } from '@/lib/rateLimit'
import { invalidateUserHistoryCache } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { TargetCollection } from '@/payload-types'

const VALID_TYPES: TargetCollection[] = ['videos', 'galleries', 'articles']

const TABLE_BY_COLLECTION: Record<TargetCollection, string> = {
  videos: 'videos',
  galleries: 'galleries',
  articles: 'articles',
}

async function incrementViewCountAtomically(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  targetType: TargetCollection,
  targetId: number,
  fallbackCurrent: number,
): Promise<number> {
  // 优先直接通过 PostgreSQL 连接池执行原子自增，避免 payload.update 刷新 updated_at 污染 SEO sitemap
  const dbWithPool = payload.db as {
    pool?: {
      query: (sql: string, params: unknown[]) => Promise<{ rows?: Array<{ view_count?: number | string }> }>
    }
  }
  const tableName = TABLE_BY_COLLECTION[targetType]
  if (dbWithPool?.pool?.query && tableName) {
    try {
      const sql = `UPDATE "${tableName}" SET "view_count" = COALESCE("view_count", 0) + 1 WHERE "id" = $1 RETURNING "view_count"`
      const result = await dbWithPool.pool.query(sql, [targetId])
      const nextVal = Number(result.rows?.[0]?.view_count)
      if (Number.isFinite(nextVal)) {
        return nextVal
      }
    } catch {
      // 底层直连异常时降级到 Payload 标准更新
    }
  }

  return withLock(`view:${targetType}:${targetId}`, async () => {
    const freshDoc = (await payload.findByID({
      collection: targetType,
      id: targetId,
      depth: 0,
      select: { viewCount: true } as never,
      overrideAccess: true,
    })) as { viewCount?: number }
    const count = (Number(freshDoc.viewCount ?? fallbackCurrent) || 0) + 1
    await payload.update({
      collection: targetType,
      id: targetId,
      data: { viewCount: count },
      context: { skipMediaAccessSync: true, skipIndexNow: true },
      overrideAccess: true,
    })
    return count
  })
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const startedAt = Date.now()
  let stage = 'request.json'
  let debugMeta: Record<string, unknown> = {}
  const slowWatchdog = setTimeout(() => {
    console.error('[engage/view] SLOW/STUCK >2500ms', {
      stage,
      elapsedMs: Date.now() - startedAt,
      ...debugMeta,
    })
  }, 2500)

  try {
    const rawBody = await request.json().catch(() => null)
    stage = 'getCurrentUser'
    const user = await getCurrentUser()
    debugMeta.userId = user?.id ?? null

    // 全局频率限制，防止恶意刷量写爆数据库（直连模式提高阈值避免多人共享桶导致统计失效）
    const globalRate = checkRateLimit(request, 'engage:view:global', {
      limit: 60,
      directLimit: 600,
      windowMs: 60 * 1000,
      ...(user ? { keySuffix: `u:${user.id}` } : {}),
    })
    if (!globalRate.allowed) {
      return NextResponse.json({ ok: true, skipped: true })
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400 })
    }
    const body = rawBody as {
      targetType?: TargetCollection
      targetId?: number
      progressOnly?: boolean
      historyOnly?: boolean
      progressSeconds?: number
      durationSeconds?: number
    }

    const targetType = body.targetType
    const targetId = Number(body.targetId)
    const progressOnly = body.progressOnly === true
    const historyOnly = body.historyOnly === true
    const skipViewIncrement = progressOnly || historyOnly
    debugMeta = { ...debugMeta, targetType, targetId, historyOnly, progressOnly }
    const rawProgress = Number(body.progressSeconds)
    const progressSeconds =
      Number.isFinite(rawProgress) && rawProgress >= 0 ? Math.min(86_400, Math.floor(rawProgress)) : null
    const rawDuration = Number(body.durationSeconds)
    const durationSeconds =
      Number.isFinite(rawDuration) && rawDuration > 0 ? Math.min(86_400, Math.floor(rawDuration)) : null

    if (!targetType || !VALID_TYPES.includes(targetType) || !Number.isInteger(targetId) || targetId <= 0) {
      return NextResponse.json({ error: '无效参数' }, { status: 400 })
    }

    stage = 'getPayloadClient'
    const payload = await getPayloadClient()
    stage = 'findByID'
    const doc = (await payload
      .findByID({
        collection: targetType,
        id: targetId,
        depth: 0,
        select: { status: true, publishedAt: true, viewCount: true } as never,
        overrideAccess: true,
      })
      .catch(() => null)) as { status?: string; publishedAt?: string | null; viewCount?: number } | null

    if (!doc || doc.status !== 'published' || isDocScheduledForFuture(doc)) {
      return NextResponse.json({ error: '内容不存在' }, { status: 404 })
    }

    if (skipViewIncrement && !user) {
      return NextResponse.json({ ok: true, skipped: true })
    }

    // 仅正式浏览计数时消耗单条防刷桶，避免足迹/播放进度同步误占浏览量计数窗口
    const perItemAllowed = skipViewIncrement
      ? false
      : checkRateLimit(request, `engage:view:${targetType}:${targetId}`, {
          limit: 1,
          directLimit: 20,
          windowMs: 60 * 1000,
          ...(user ? { keySuffix: `u:${user.id}` } : {}),
        }).allowed

    stage = 'tasks'
    const initialViewCount = Number(doc.viewCount) || 0
    const viewTask =
      !skipViewIncrement && perItemAllowed
        ? incrementViewCountAtomically(payload, targetType, targetId, initialViewCount)
        : Promise.resolve(initialViewCount)

    const dailyViewTask =
      !skipViewIncrement && perItemAllowed
        ? recordDailyView(payload, targetType)
        : Promise.resolve()

    // 若用户已登录，优先使用单条 PostgreSQL 原子 UPSERT 写入浏览足迹，彻底消除 find+update 串行开销与进程锁竞争
    const historyTask = user
      ? (async () => {
          const uniqueKey = `${user.id}:${targetType}:${targetId}`
          const nowIso = new Date().toISOString()
          const dbWithPool = payload.db as {
            pool?: { query: (sql: string, params: unknown[]) => Promise<unknown> }
          }
          let upserted = false
          if (dbWithPool?.pool?.query) {
            try {
              stage = 'history:pool.query'
              await dbWithPool.pool.query(
                `INSERT INTO "view_history"
                   ("user_id", "target_type", "target_id", "unique_key", "last_viewed_at", "progress_seconds", "duration_seconds", "created_at", "updated_at")
                 VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
                 ON CONFLICT ("unique_key") DO UPDATE
                 SET "last_viewed_at" = EXCLUDED."last_viewed_at",
                     "progress_seconds" = COALESCE(EXCLUDED."progress_seconds", "view_history"."progress_seconds"),
                     "duration_seconds" = COALESCE(EXCLUDED."duration_seconds", "view_history"."duration_seconds"),
                     "updated_at" = NOW()`,
                [user.id, targetType, targetId, uniqueKey, nowIso, progressSeconds, durationSeconds],
              )
              upserted = true
            } catch (sqlErr) {
              console.warn('[engage/view] history upsert fallback:', sqlErr instanceof Error ? sqlErr.message : sqlErr)
              // 底层直连或缺少唯一索引时安全降级到 Payload 标准读写路径
            }
          }
          if (!upserted) {
            stage = 'history:withLock'
            await withLock(`history:${user.id}:${targetType}:${targetId}`, async () => {
              const progressPatch = {
                ...(progressSeconds !== null ? { progressSeconds } : {}),
                ...(durationSeconds !== null ? { durationSeconds } : {}),
              }
              stage = 'history:payload.find'
              const existing = await payload.find({
                collection: 'view-history',
                where: { uniqueKey: { equals: uniqueKey } },
                limit: 1,
                pagination: false,
                depth: 0,
                select: {},
                overrideAccess: true,
              })
              if (existing.docs.length > 0) {
                stage = 'history:payload.update'
                await payload.update({
                  collection: 'view-history',
                  id: existing.docs[0].id,
                  data: { lastViewedAt: nowIso, ...progressPatch },
                  overrideAccess: true,
                })
              } else {
                stage = 'history:payload.create'
                await payload.create({
                  collection: 'view-history',
                  data: {
                    user: user.id,
                    targetType,
                    targetId,
                    uniqueKey,
                    lastViewedAt: nowIso,
                    ...progressPatch,
                  },
                  overrideAccess: true,
                })
              }
            })
          }
          invalidateUserHistoryCache(user.id)
        })()
      : Promise.resolve()

    const [nextViewCount] = await Promise.all([viewTask, dailyViewTask, historyTask])
    stage = 'done'

    return NextResponse.json({ ok: true, viewCount: nextViewCount })
  } catch (err) {
    console.error('[engage/view] error:', err)
    return NextResponse.json({ ok: false }, { status: 500 })
  } finally {
    clearTimeout(slowWatchdog)
  }
}
