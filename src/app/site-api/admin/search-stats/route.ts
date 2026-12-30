import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { getCurrentUser, getPayloadClient, getSiteSettings, parseHotSearchKeywords } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { getCachedOrCompute, invalidateAdminSearchStatsCache, invalidateSiteSettingsCache, setCachedValue } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import {
  addSearchBlacklistKeyword,
  getSearchBlacklist,
  isBlockedSearchKeyword,
  removeSearchBlacklistKeyword,
} from '@/lib/searchBlacklist'
import type { SearchLog } from '@/payload-types'

export const dynamic = 'force-dynamic'

const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

const ALLOWED_DAYS = new Set([7, 14, 30, 90])

function parseDays(raw: string | null): number {
  const n = Number.parseInt(raw || '30', 10)
  return ALLOWED_DAYS.has(n) ? n : 30
}

function sanitizeDisplayKeyword(raw: unknown): string {
  const cleaned = String(raw || '').replace(/\uFFFD+/g, '').replace(/\s+/g, ' ').trim()
  return Array.from(cleaned).slice(0, 60).join('')
}

function getCnPeriodStartIso(days: number, nowMs = Date.now()): string {
  const firstDayKey = new Date(nowMs - (days - 1) * 24 * 60 * 60 * 1000 + 8 * 3600_000)
    .toISOString()
    .slice(0, 10)
  return new Date(Date.parse(`${firstDayKey}T00:00:00+08:00`)).toISOString()
}

type KeywordAgg = {
  keyword: string
  displayKeyword: string
  count: number
  zeroCount: number
  totalResults: number
  lastSearchedAt: string
}

type PgPoolLike = {
  pool?: {
    query: (
      sql: string,
      params?: unknown[],
    ) => Promise<{ rows?: Array<Record<string, unknown>> }>
  }
}

async function aggregateSearchStats(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  sinceIso: string,
  hotSet: Set<string>,
) {
  const dbWithPool = payload.db as PgPoolLike
  if (dbWithPool?.pool?.query) {
    try {
      const [summaryRes, topRes, zeroRes] = await Promise.all([
        dbWithPool.pool.query(
          `SELECT
             COUNT(*)::bigint AS "totalSearches",
             COUNT(*) FILTER (WHERE COALESCE("result_count", 0) = 0 OR "has_results" = false)::bigint AS "zeroResultSearches",
             COUNT(DISTINCT LOWER(TRIM("keyword")))::bigint AS "uniqueKeywords"
           FROM "search_logs"
           WHERE "created_at" >= $1 AND NULLIF(TRIM("keyword"), '') IS NOT NULL`,
          [sinceIso],
        ),
        dbWithPool.pool.query(
          `SELECT
             LOWER(TRIM("keyword")) AS "kw",
             (ARRAY_AGG(NULLIF(TRIM("display_keyword"), '') ORDER BY "created_at" DESC))[1] AS "displayKeyword",
             COUNT(*)::bigint AS "cnt",
             COUNT(*) FILTER (WHERE COALESCE("result_count", 0) = 0 OR "has_results" = false)::bigint AS "zeroCnt",
             COALESCE(SUM(GREATEST(COALESCE("result_count", 0), 0)), 0)::bigint AS "totalResults",
             MAX("created_at") AS "lastSearchedAt"
           FROM "search_logs"
           WHERE "created_at" >= $1 AND NULLIF(TRIM("keyword"), '') IS NOT NULL
           GROUP BY LOWER(TRIM("keyword"))
           ORDER BY "cnt" DESC, "lastSearchedAt" DESC
           LIMIT 60`,
          [sinceIso],
        ),
        dbWithPool.pool.query(
          `SELECT
             LOWER(TRIM("keyword")) AS "kw",
             (ARRAY_AGG(NULLIF(TRIM("display_keyword"), '') ORDER BY "created_at" DESC))[1] AS "displayKeyword",
             COUNT(*)::bigint AS "cnt",
             COUNT(*) FILTER (WHERE COALESCE("result_count", 0) = 0 OR "has_results" = false)::bigint AS "zeroCnt",
             MAX("created_at") AS "lastSearchedAt"
           FROM "search_logs"
           WHERE "created_at" >= $1 AND NULLIF(TRIM("keyword"), '') IS NOT NULL
           GROUP BY LOWER(TRIM("keyword"))
           HAVING COUNT(*) FILTER (WHERE COALESCE("result_count", 0) = 0 OR "has_results" = false) > 0
           ORDER BY "zeroCnt" DESC, "lastSearchedAt" DESC
           LIMIT 60`,
          [sinceIso],
        ),
      ])

      const totalSearches = Number(summaryRes.rows?.[0]?.totalSearches ?? 0) || 0
      const zeroResultSearches = Number(summaryRes.rows?.[0]?.zeroResultSearches ?? 0) || 0
      const uniqueKeywords = Number(summaryRes.rows?.[0]?.uniqueKeywords ?? 0) || 0
      const zeroResultRate =
        totalSearches > 0 ? Math.round((zeroResultSearches / totalSearches) * 1000) / 10 : 0

      const toIso = (val: unknown) =>
        val instanceof Date ? val.toISOString() : typeof val === 'string' ? val : ''

      const topKeywords = (topRes.rows || [])
        .filter((r) => !isBlockedSearchKeyword(String(r.displayKeyword || r.kw || '')))
        .slice(0, 20)
        .map((r) => {
          const kw = sanitizeDisplayKeyword(r.kw)
          const cnt = Math.max(1, Number(r.cnt ?? 0) || 0)
          const totalRes = Number(r.totalResults ?? 0) || 0
          return {
            keyword: sanitizeDisplayKeyword(r.displayKeyword) || kw,
            count: cnt,
            avgResults: Math.round(totalRes / cnt),
            zeroCount: Number(r.zeroCnt ?? 0) || 0,
            lastSearchedAt: toIso(r.lastSearchedAt),
            isHot: hotSet.has(kw),
          }
        })

      const zeroResultKeywords = (zeroRes.rows || [])
        .filter((r) => !isBlockedSearchKeyword(String(r.displayKeyword || r.kw || '')))
        .slice(0, 20)
        .map((r) => {
          const kw = sanitizeDisplayKeyword(r.kw)
          return {
            keyword: sanitizeDisplayKeyword(r.displayKeyword) || kw,
            zeroCount: Number(r.zeroCnt ?? 0) || 0,
            totalCount: Number(r.cnt ?? 0) || 0,
            lastSearchedAt: toIso(r.lastSearchedAt),
          }
        })

      return {
        summary: {
          totalSearches,
          zeroResultSearches,
          zeroResultRate,
          uniqueKeywords,
        },
        topKeywords,
        zeroResultKeywords,
      }
    } catch {
      // 底层直连异常时降级到 Payload ORM 聚合
    }
  }

  const logsRes = await payload.find({
    collection: 'search-logs',
    where: { createdAt: { greater_than_equal: sinceIso } },
    sort: '-createdAt',
    limit: 5000,
    pagination: false,
    depth: 0,
    select: {
      keyword: true,
      displayKeyword: true,
      resultCount: true,
      hasResults: true,
      createdAt: true,
    } as never,
    overrideAccess: true,
  })

  const docs = logsRes.docs as SearchLog[]
  const map = new Map<string, KeywordAgg>()
  let totalSearches = 0
  let zeroResultSearches = 0

  for (const row of docs) {
    const key = (row.keyword || '').trim().toLowerCase()
    if (!key || isBlockedSearchKeyword(row.displayKeyword || key)) continue
    totalSearches += 1
    const resCount = Math.max(0, Number(row.resultCount ?? 0) || 0)
    const isZero = resCount === 0 || row.hasResults === false
    if (isZero) zeroResultSearches += 1

    const existing = map.get(key)
    if (!existing) {
      map.set(key, {
        keyword: key,
        displayKeyword: (row.displayKeyword || key).trim(),
        count: 1,
        zeroCount: isZero ? 1 : 0,
        totalResults: resCount,
        lastSearchedAt: row.createdAt,
      })
    } else {
      existing.count += 1
      if (isZero) existing.zeroCount += 1
      existing.totalResults += resCount
      if (row.createdAt > existing.lastSearchedAt) {
        existing.lastSearchedAt = row.createdAt
        existing.displayKeyword = (row.displayKeyword || existing.displayKeyword).trim()
      }
    }
  }

  const allAgg = Array.from(map.values())
  const topKeywords = [...allAgg]
    .sort((a, b) => b.count - a.count || b.lastSearchedAt.localeCompare(a.lastSearchedAt))
    .slice(0, 20)
    .map((item) => ({
      keyword: item.displayKeyword,
      count: item.count,
      avgResults: Math.round(item.totalResults / Math.max(1, item.count)),
      zeroCount: item.zeroCount,
      lastSearchedAt: item.lastSearchedAt,
      isHot: hotSet.has(item.keyword),
    }))

  const zeroResultKeywords = allAgg
    .filter((item) => item.zeroCount > 0)
    .sort((a, b) => b.zeroCount - a.zeroCount || b.lastSearchedAt.localeCompare(a.lastSearchedAt))
    .slice(0, 20)
    .map((item) => ({
      keyword: item.displayKeyword,
      zeroCount: item.zeroCount,
      totalCount: item.count,
      lastSearchedAt: item.lastSearchedAt,
    }))

  const zeroResultRate =
    totalSearches > 0 ? Math.round((zeroResultSearches / totalSearches) * 1000) / 10 : 0

  return {
    summary: {
      totalSearches,
      zeroResultSearches,
      zeroResultRate,
      uniqueKeywords: map.size,
    },
    topKeywords,
    zeroResultKeywords,
  }
}

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401, headers: ADMIN_NO_STORE_HEADERS })
  if (user.role !== 'admin') return NextResponse.json({ error: '仅管理员可访问' }, { status: 403, headers: ADMIN_NO_STORE_HEADERS })

  const rate = checkRateLimit(request, 'admin:search-stats:get', {
    limit: 60,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) return rateLimitExceededResponse(rate.retryAfterSeconds)

  try {
    const url = new URL(request.url)
    const days = parseDays(url.searchParams.get('days'))
    const forceFresh = url.searchParams.get('fresh') === '1'
    const rate = checkRateLimit(
      request,
      forceFresh ? 'admin:search-stats:fresh' : 'admin:search-stats:get',
      {
        limit: forceFresh ? 20 : 60,
        windowMs: 10 * 60 * 1000,
        keySuffix: `u:${user.id}`,
      },
    )
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds)
    }
    const computeStats = async () => {
      // 与 analytics 及 export-csv 保持一致：按北京时间 UTC+8 自然日 0 点起算
      const sinceIso = getCnPeriodStartIso(days)
      const [payload, settings] = await Promise.all([getPayloadClient(), getSiteSettings()])
      const hotKeywords = parseHotSearchKeywords(settings.hotSearchKeywords)
      const hotSet = new Set(hotKeywords.map((k) => k.toLowerCase()))
      return aggregateSearchStats(payload, sinceIso, hotSet)
    }

    const cacheKey = `admin:search-stats:${days}`
    let stats
    if (forceFresh) {
      stats = await computeStats()
      setCachedValue(cacheKey, stats, 20_000, { staleWhileRevalidateMs: 40_000 })
    } else {
      stats = await getCachedOrCompute(cacheKey, 20_000, computeStats, {
        staleWhileRevalidateMs: 40_000,
      })
    }

    return NextResponse.json(
      {
        ok: true,
        days,
        blacklist: getSearchBlacklist(),
        ...stats,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    console.error('[admin/search-stats] GET error:', err)
    return NextResponse.json({ error: '获取站内搜索统计失败' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return forbiddenOriginResponse()

  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  if (user.role !== 'admin') return NextResponse.json({ error: '仅管理员可执行此操作' }, { status: 403 })

  const rl = checkRateLimit(request, 'admin:search-stats', {
    limit: 30,
    windowMs: 60_000,
    keySuffix: `u:${user.id}`,
  })
  if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds)

  const rawBody = await request.json().catch(() => null)
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: '请求格式错误' }, { status: 400 })
  }
  const body = rawBody as { action?: string; keyword?: string; olderThanDays?: number }

  const payload = await getPayloadClient()

  if (body.action === 'promoteToHot') {
    const kw = Array.from(sanitizeDisplayKeyword(body.keyword)).slice(0, 40).join('')
    if (!kw) return NextResponse.json({ error: '关键词不能为空' }, { status: 400 })

    const settings = await getSiteSettings()
    const current = parseHotSearchKeywords(settings.hotSearchKeywords)
    if (current.some((item) => item.toLowerCase() === kw.toLowerCase())) {
      return NextResponse.json({ ok: true, alreadyExists: true, hotKeywords: current })
    }

    const next = [kw, ...current].slice(0, 12)
    await payload.updateGlobal({
      slug: 'site-settings',
      data: {
        hotSearchKeywords: next.join(', '),
      },
      overrideAccess: true,
    })
    invalidateSiteSettingsCache()
    invalidateAdminSearchStatsCache()

    void recordAdminAudit({
      payload,
      action: 'site.hot_keyword.add',
      operator: user,
      targetType: 'site-settings',
      targetCount: 1,
      summary: `将搜索热词「${kw}」加入前台推荐热词`,
    })

    return NextResponse.json({ ok: true, alreadyExists: false, hotKeywords: next })
  }

  if (body.action === 'deleteKeyword' || body.action === 'blacklistKeyword') {
    const rawKw = String(typeof body.keyword === 'string' ? body.keyword : '').trim().slice(0, 80)
    const normalizedKw = rawKw.toLowerCase()
    if (!normalizedKw) return NextResponse.json({ error: '关键词不能为空' }, { status: 400 })

    const deleted = await payload.delete({
      collection: 'search-logs',
      where: {
        or: [
          { keyword: { equals: normalizedKw } },
          { displayKeyword: { equals: rawKw } },
        ],
      },
      overrideAccess: true,
    })
    const deletedCount = Array.isArray(deleted.docs) ? deleted.docs.length : 0

    let blacklist = getSearchBlacklist()
    if (body.action === 'blacklistKeyword') {
      blacklist = addSearchBlacklistKeyword(normalizedKw)
    }
    invalidateAdminSearchStatsCache()

    void recordAdminAudit({
      payload,
      action: body.action === 'blacklistKeyword' ? 'search_logs.blacklist' : 'search_logs.delete_keyword',
      operator: user,
      targetType: 'search-logs',
      targetCount: Math.max(1, deletedCount),
      summary:
        body.action === 'blacklistKeyword'
          ? `拉黑搜索词「${rawKw}」并删除 ${deletedCount} 条历史记录`
          : `删除搜索词「${rawKw}」的 ${deletedCount} 条历史记录`,
    })

    return NextResponse.json({ ok: true, deletedCount, blacklist })
  }

  if (body.action === 'unblacklistKeyword') {
    const rawKw = String(typeof body.keyword === 'string' ? body.keyword : '').trim().slice(0, 80)
    if (!rawKw) return NextResponse.json({ error: '关键词不能为空' }, { status: 400 })
    const blacklist = removeSearchBlacklistKeyword(rawKw)
    invalidateAdminSearchStatsCache()
    return NextResponse.json({ ok: true, blacklist })
  }

  if (body.action === 'clearOld') {
    const olderThanDays = Math.max(0, Math.min(365, Number(body.olderThanDays ?? 90) || 0))
    const cutoffIso =
      olderThanDays > 0
        ? new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000).toISOString()
        : new Date().toISOString()

    const deleted = await payload.delete({
      collection: 'search-logs',
      where: { createdAt: { less_than_equal: cutoffIso } },
      overrideAccess: true,
    })
    const deletedCount = Array.isArray(deleted.docs) ? deleted.docs.length : 0
    invalidateAdminSearchStatsCache()

    void recordAdminAudit({
      payload,
      action: 'search_logs.clear',
      operator: user,
      targetType: 'search-logs',
      targetCount: deletedCount,
      summary:
        olderThanDays > 0
          ? `清理 ${olderThanDays} 天前的站内搜索日志（共 ${deletedCount} 条）`
          : `清空全部站内搜索日志（共 ${deletedCount} 条）`,
    })

    return NextResponse.json({ ok: true, deletedCount })
  }

  return NextResponse.json({ error: '不支持的操作类型' }, { status: 400 })
}
