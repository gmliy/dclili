import { NextResponse } from 'next/server'
import { csvEscape } from '@/lib/csv'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { isBlockedSearchKeyword } from '@/lib/searchBlacklist'

import {
  getCurrentUser,
  getDisplayName,
  getPayloadClient,
  getPublishedWhere,
  getVipRemainingDays,
} from '@/lib/payload'
import type { Where } from 'payload'
import type { AdminAuditLog, Article, Gallery, Order, SearchLog, User, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

function buildCsvResponse(filename: string, header: string[], rows: unknown[][]) {
  const lines = [header.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))]
  const content = `\uFEFF${lines.join('\r\n')}`
  return new NextResponse(content, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: ADMIN_NO_STORE_HEADERS })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可导出运营数据' }, { status: 403, headers: ADMIN_NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'admin:export-csv', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const { searchParams } = new URL(request.url)
    const exportType = searchParams.get('type') || 'orders_30d'
    const payload = await getPayloadClient()
    const now = new Date()
    const toCnDateKey = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10)
    const dateStamp = toCnDateKey(now.getTime())
    const getCnPeriodStartIso = (days: number) => {
      const firstDayKey = toCnDateKey(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000)
      return new Date(Date.parse(`${firstDayKey}T00:00:00+08:00`)).toISOString()
    }

    if (exportType === 'orders_30d' || exportType === 'orders') {
      const rawDays = Number.parseInt(searchParams.get('days') || '30', 10)
      const days = [7, 14, 30, 90].includes(rawDays) ? rawDays : 30
      const onlyPaid = searchParams.get('status') === 'paid'
      const sinceIso = getCnPeriodStartIso(days)
      const sinceMs = Date.parse(sinceIso)
      const res = await payload.find({
        collection: 'orders',
        where: onlyPaid
          ? {
              and: [
                { status: { equals: 'paid' } },
                {
                  or: [
                    { paidAt: { greater_than_equal: sinceIso } },
                    { createdAt: { greater_than_equal: sinceIso } },
                  ],
                },
              ],
            }
          : { createdAt: { greater_than_equal: sinceIso } },
        // PostgreSQL ORDER BY paid_at DESC 默认 NULLS FIRST，按 -createdAt 拉取后再在内存中按 paidAt || createdAt 稳定降序
        sort: '-createdAt',
        limit: 5000,
        pagination: false,
        depth: 1,
        select: {
          orderNo: true,
          user: true,
          planName: true,
          amountCents: true,
          currency: true,
          provider: true,
          status: true,
          durationDays: true,
          createdAt: true,
          paidAt: true,
        } as never,
        overrideAccess: true,
      })

      const filteredOrders = onlyPaid
        ? (res.docs as Order[])
            .filter((o) => {
              const ts = Date.parse(o.paidAt || o.createdAt || '')
              return Number.isFinite(ts) && ts >= sinceMs
            })
            .sort((a, b) => {
              const ta = Date.parse(a.paidAt || a.createdAt || '') || 0
              const tb = Date.parse(b.paidAt || b.createdAt || '') || 0
              return tb - ta || b.id - a.id
            })
        : (res.docs as Order[])

      const rows = filteredOrders.map((o) => {
        const u = typeof o.user === 'object' && o.user ? (o.user as User) : null
        return [
          o.orderNo || o.id,
          u?.email || (typeof o.user === 'number' ? `UID:${o.user}` : ''),
          o.planName || '',
          ((Number(o.amountCents || 0)) / 100).toFixed(2),
          o.currency || 'CNY',
          o.provider || '',
          o.status || '',
          o.durationDays ?? '',
          o.createdAt || '',
          o.paidAt || '',
        ]
      })

      return buildCsvResponse(
        `dclili-${onlyPaid ? 'paid-orders' : 'orders'}-${days}d-${dateStamp}.csv`,
        ['订单号', '用户邮箱', '套餐名称', '金额', '币种', '支付通道', '状态', '有效天数', '创建时间', '支付时间'],
        rows,
      )
    }

    if (exportType === 'search_stats') {
      const rawDays = Number.parseInt(searchParams.get('days') || '30', 10)
      const days = [7, 14, 30, 90].includes(rawDays) ? rawDays : 30
      const sinceIso = getCnPeriodStartIso(days)

      const dbWithPool = payload.db as {
        pool?: {
          query: (sql: string, params?: unknown[]) => Promise<{ rows?: Array<Record<string, unknown>> }>
        }
      }
      let rows: unknown[][] | null = null
      if (dbWithPool?.pool?.query) {
        try {
          const sqlRes = await dbWithPool.pool.query(
            `SELECT
               LOWER(TRIM("keyword")) AS "kw",
               MAX(COALESCE(NULLIF(TRIM("display_keyword"), ''), TRIM("keyword"))) AS "display",
               COUNT(*)::bigint AS "cnt",
               COUNT(*) FILTER (WHERE COALESCE("result_count", 0) = 0 OR "has_results" = false)::bigint AS "zeroCnt",
               ROUND(AVG(GREATEST(COALESCE("result_count", 0), 0)))::bigint AS "avgRes",
               MAX("created_at") AS "lastAt"
             FROM "search_logs"
             WHERE "created_at" >= $1 AND TRIM(COALESCE("keyword", '')) <> ''
             GROUP BY 1
             ORDER BY "cnt" DESC
             LIMIT 2000`,
            [sinceIso],
          )
          rows = (sqlRes.rows || [])
            .filter((r) => !isBlockedSearchKeyword(String(r.display || r.kw || '')))
            .map((r) => [
              String(r.display || r.kw || ''),
              Number(r.cnt ?? 0) || 0,
              Number(r.zeroCnt ?? 0) || 0,
              Number(r.avgRes ?? 0) || 0,
              r.lastAt ? new Date(String(r.lastAt)).toISOString() : '',
            ])
        } catch {
          rows = null
        }
      }

      if (!rows) {
        const logsRes = await payload.find({
          collection: 'search-logs',
          where: { createdAt: { greater_than_equal: sinceIso } },
          sort: '-createdAt',
          limit: 5000,
          pagination: false,
          depth: 0,
          select: { keyword: true, displayKeyword: true, resultCount: true, hasResults: true, createdAt: true } as never,
          overrideAccess: true,
        })

        const agg = new Map<string, { display: string; count: number; zero: number; totalRes: number; lastAt: string }>()
        for (const row of logsRes.docs as SearchLog[]) {
          const key = (row.keyword || '').trim().toLowerCase()
          if (!key || isBlockedSearchKeyword(row.displayKeyword || key)) continue
          const resCount = Math.max(0, Number(row.resultCount ?? 0) || 0)
          const isZero = resCount === 0 || row.hasResults === false
          const existing = agg.get(key)
          if (!existing) {
            agg.set(key, {
              display: (row.displayKeyword || key).trim(),
              count: 1,
              zero: isZero ? 1 : 0,
              totalRes: resCount,
              lastAt: row.createdAt,
            })
          } else {
            existing.count += 1
            if (isZero) existing.zero += 1
            existing.totalRes += resCount
            if (row.createdAt > existing.lastAt) existing.lastAt = row.createdAt
          }
        }

        rows = Array.from(agg.values())
          .sort((a, b) => b.count - a.count)
          .map((item) => [
            item.display,
            item.count,
            item.zero,
            Math.round(item.totalRes / Math.max(1, item.count)),
            item.lastAt,
          ])
      }

      return buildCsvResponse(
        `dclili-search-stats-${days}d-${dateStamp}.csv`,
        ['搜索关键词', '搜索次数', '零结果次数', '平均命中数', '最近搜索时间'],
        rows,
      )
    }

    if (exportType === 'top_content') {
      const publishedWhere = getPublishedWhere()
      const [videosRes, galleriesRes, articlesRes] = await Promise.all([
        payload.find({
          collection: 'videos',
          where: publishedWhere,
          sort: '-viewCount',
          limit: 50,
          pagination: false,
          depth: 0,
          select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true, publishedAt: true } as never,
          overrideAccess: true,
        }),
        payload.find({
          collection: 'galleries',
          where: publishedWhere,
          sort: '-viewCount',
          limit: 50,
          pagination: false,
          depth: 0,
          select: { title: true, slug: true, galleryType: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true, publishedAt: true } as never,
          overrideAccess: true,
        }),
        payload.find({
          collection: 'articles',
          where: publishedWhere,
          sort: '-viewCount',
          limit: 50,
          pagination: false,
          depth: 0,
          select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true, publishedAt: true } as never,
          overrideAccess: true,
        }),
      ])

      const combined = [
        ...(videosRes.docs as Video[]).map((v) => ({
          type: '视频',
          title: v.title,
          level: v.accessLevel || (v.isVip ? 'vip' : 'public'),
          views: v.viewCount ?? 0,
          likes: v.likeCount ?? 0,
          bookmarks: v.bookmarkCount ?? 0,
          publishedAt: v.publishedAt || '',
          path: `/videos/${encodeURIComponent(v.slug)}`,
        })),
        ...(galleriesRes.docs as Gallery[]).map((g) => ({
          type: g.galleryType === 'portrait' ? '写真' : '图集',
          title: g.title,
          level: g.accessLevel || (g.isVip ? 'vip' : 'public'),
          views: g.viewCount ?? 0,
          likes: g.likeCount ?? 0,
          bookmarks: g.bookmarkCount ?? 0,
          publishedAt: g.publishedAt || '',
          path: `/galleries/${encodeURIComponent(g.slug)}`,
        })),
        ...(articlesRes.docs as Article[]).map((a) => ({
          type: '文章',
          title: a.title,
          level: a.accessLevel || (a.isVip ? 'vip' : 'public'),
          views: a.viewCount ?? 0,
          likes: a.likeCount ?? 0,
          bookmarks: a.bookmarkCount ?? 0,
          publishedAt: a.publishedAt || '',
          path: `/articles/${encodeURIComponent(a.slug)}`,
        })),
      ].sort((a, b) => b.views - a.views)

      return buildCsvResponse(
        `dclili-top-content-${dateStamp}.csv`,
        ['频道', '标题', '权限等级', '浏览量', '点赞数', '收藏数', '发布时间', '访问路径'],
        combined.map((c) => [c.type, c.title, c.level, c.views, c.likes, c.bookmarks, c.publishedAt, c.path]),
      )
    }

    if (exportType === 'expiring_vips') {
      const nowIso = now.toISOString()
      const next30dIso = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString()
      const res = await payload.find({
        collection: 'users',
        where: {
          and: [
            { role: { equals: 'vip' } },
            { vipExpiresAt: { greater_than: nowIso } },
            { vipExpiresAt: { less_than_equal: next30dIso } },
          ],
        },
        sort: 'vipExpiresAt',
        limit: 500,
        pagination: false,
        depth: 0,
        select: { email: true, nickname: true, vipExpiresAt: true, role: true } as never,
        overrideAccess: true,
      })

      const rows = (res.docs as User[]).map((u) => [
        u.id,
        getDisplayName(u),
        u.email,
        u.vipExpiresAt || '',
        getVipRemainingDays(u) ?? 0,
      ])

      return buildCsvResponse(
        `dclili-expiring-vips-30d-${dateStamp}.csv`,
        ['用户ID', '昵称', '邮箱', 'VIP到期时间', '剩余天数'],
        rows,
      )
    }

    if (exportType === 'daily_trend') {
      const rawDays = Number.parseInt(searchParams.get('days') || '14', 10)
      const days = [7, 14, 30, 90].includes(rawDays) ? rawDays : 14
      const nowMs = now.getTime()
      const nowIso = now.toISOString()
      const trendWindowIso = getCnPeriodStartIso(days)

      type DayRow = {
        date: string
        newUsers: number
        paidOrders: number
        cnyCents: number
        usdCents: number
        videos: number
        galleries: number
        articles: number
      }
      const dayMap = new Map<string, DayRow>()
      const orderedDays: DayRow[] = []
      for (let offset = days - 1; offset >= 0; offset -= 1) {
        const key = toCnDateKey(nowMs - offset * 24 * 3600_000)
        const item: DayRow = {
          date: key,
          newUsers: 0,
          paidOrders: 0,
          cnyCents: 0,
          usdCents: 0,
          videos: 0,
          galleries: 0,
          articles: 0,
        }
        dayMap.set(key, item)
        orderedDays.push(item)
      }

      const dbWithPool = payload.db as {
        pool?: {
          query: (sql: string, params?: unknown[]) => Promise<{ rows?: Array<Record<string, unknown>> }>
        }
      }
      let sqlDone = false
      if (dbWithPool?.pool?.query) {
        try {
          const [uRes, oRes, pRes] = await Promise.all([
            dbWithPool.pool.query(
              `SELECT TO_CHAR(("created_at" AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day", COUNT(*)::bigint AS "cnt"
               FROM "users" WHERE "created_at" >= $1 AND "created_at" <= $2 GROUP BY 1`,
              [trendWindowIso, nowIso],
            ),
            dbWithPool.pool.query(
              `SELECT TO_CHAR((COALESCE("paid_at", "created_at") AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day",
                      COUNT(*)::bigint AS "cnt",
                      COALESCE(SUM("amount_cents") FILTER (WHERE "currency" IS DISTINCT FROM 'USD'), 0)::bigint AS "cny",
                      COALESCE(SUM("amount_cents") FILTER (WHERE "currency" = 'USD'), 0)::bigint AS "usd"
               FROM "orders" WHERE "status" = 'paid' AND COALESCE("paid_at", "created_at") >= $1 AND COALESCE("paid_at", "created_at") <= $2 GROUP BY 1`,
              [trendWindowIso, nowIso],
            ),
            dbWithPool.pool.query(
              `SELECT "day", "kind", COUNT(*)::bigint AS "cnt"
               FROM (
                 SELECT TO_CHAR((COALESCE("published_at", "created_at") AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day", 'v' AS "kind"
                   FROM "videos" WHERE "status" = 'published' AND COALESCE("published_at", "created_at") >= $1 AND COALESCE("published_at", "created_at") <= $2
                 UNION ALL
                 SELECT TO_CHAR((COALESCE("published_at", "created_at") AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day", 'g' AS "kind"
                   FROM "galleries" WHERE "status" = 'published' AND COALESCE("published_at", "created_at") >= $1 AND COALESCE("published_at", "created_at") <= $2
                 UNION ALL
                 SELECT TO_CHAR((COALESCE("published_at", "created_at") AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day", 'a' AS "kind"
                   FROM "articles" WHERE "status" = 'published' AND COALESCE("published_at", "created_at") >= $1 AND COALESCE("published_at", "created_at") <= $2
               ) u GROUP BY 1, 2`,
              [trendWindowIso, nowIso],
            ),
          ])
          for (const r of uRes.rows || []) {
            const b = dayMap.get(String(r.day || ''))
            if (b) b.newUsers = Number(r.cnt ?? 0) || 0
          }
          for (const r of oRes.rows || []) {
            const b = dayMap.get(String(r.day || ''))
            if (b) {
              b.paidOrders = Number(r.cnt ?? 0) || 0
              b.cnyCents = Number(r.cny ?? 0) || 0
              b.usdCents = Number(r.usd ?? 0) || 0
            }
          }
          for (const r of pRes.rows || []) {
            const b = dayMap.get(String(r.day || ''))
            if (!b) continue
            const cnt = Number(r.cnt ?? 0) || 0
            if (r.kind === 'v') b.videos = cnt
            else if (r.kind === 'g') b.galleries = cnt
            else if (r.kind === 'a') b.articles = cnt
          }
          sqlDone = true
        } catch {
          // 降级到 Payload ORM 统计
        }
      }

      if (!sqlDone) {
        const [uRes, oRes, vRes, gRes, aRes] = await Promise.all([
          payload.find({
            collection: 'users',
            where: { createdAt: { greater_than_equal: trendWindowIso } },
            limit: 5000,
            pagination: false,
            depth: 0,
            select: { createdAt: true } as never,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'orders',
            where: {
              and: [
                { status: { equals: 'paid' } },
                {
                  or: [
                    { paidAt: { greater_than_equal: trendWindowIso } },
                    { createdAt: { greater_than_equal: trendWindowIso } },
                  ],
                },
              ],
            },
            limit: 5000,
            pagination: false,
            depth: 0,
            select: { amountCents: true, currency: true, paidAt: true, createdAt: true } as never,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'videos',
            where: { and: [{ status: { equals: 'published' } }, { or: [{ and: [{ publishedAt: { greater_than_equal: trendWindowIso } }, { publishedAt: { less_than_equal: nowIso } }] }, { and: [{ publishedAt: { exists: false } }, { createdAt: { greater_than_equal: trendWindowIso } }, { createdAt: { less_than_equal: nowIso } }] }] }] },
            limit: 5000,
            pagination: false,
            depth: 0,
            select: { publishedAt: true, createdAt: true } as never,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'galleries',
            where: { and: [{ status: { equals: 'published' } }, { or: [{ and: [{ publishedAt: { greater_than_equal: trendWindowIso } }, { publishedAt: { less_than_equal: nowIso } }] }, { and: [{ publishedAt: { exists: false } }, { createdAt: { greater_than_equal: trendWindowIso } }, { createdAt: { less_than_equal: nowIso } }] }] }] },
            limit: 5000,
            pagination: false,
            depth: 0,
            select: { publishedAt: true, createdAt: true } as never,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'articles',
            where: { and: [{ status: { equals: 'published' } }, { or: [{ and: [{ publishedAt: { greater_than_equal: trendWindowIso } }, { publishedAt: { less_than_equal: nowIso } }] }, { and: [{ publishedAt: { exists: false } }, { createdAt: { greater_than_equal: trendWindowIso } }, { createdAt: { less_than_equal: nowIso } }] }] }] },
            limit: 5000,
            pagination: false,
            depth: 0,
            select: { publishedAt: true, createdAt: true } as never,
            overrideAccess: true,
          }),
        ])
        const nowMsVal = now.getTime()
        for (const u of uRes.docs as Array<{ createdAt?: string }>) {
          const ms = u.createdAt ? new Date(u.createdAt).getTime() : NaN
          if (!Number.isFinite(ms)) continue
          const b = dayMap.get(toCnDateKey(ms))
          if (b) b.newUsers += 1
        }
        for (const o of oRes.docs as Order[]) {
          const effectivePaidAt = o.paidAt || o.createdAt
          const ms = effectivePaidAt ? new Date(effectivePaidAt).getTime() : NaN
          if (!Number.isFinite(ms)) continue
          const b = dayMap.get(toCnDateKey(ms))
          if (b) {
            b.paidOrders += 1
            const amt = Number(o.amountCents ?? 0) || 0
            if (o.currency === 'USD') b.usdCents += amt
            else b.cnyCents += amt
          }
        }
        const addPub = (docs: Array<{ publishedAt?: string | null; createdAt?: string }>, key: 'videos' | 'galleries' | 'articles') => {
          for (const d of docs) {
            const raw = d.publishedAt || d.createdAt
            const ms = raw ? new Date(raw).getTime() : NaN
            if (!Number.isFinite(ms) || ms > nowMsVal) continue
            const b = dayMap.get(toCnDateKey(ms))
            if (b) b[key] += 1
          }
        }
        addPub(vRes.docs as Array<{ publishedAt?: string | null; createdAt?: string }>, 'videos')
        addPub(gRes.docs as Array<{ publishedAt?: string | null; createdAt?: string }>, 'galleries')
        addPub(aRes.docs as Array<{ publishedAt?: string | null; createdAt?: string }>, 'articles')
      }

      return buildCsvResponse(
        `dclili-daily-trend-${days}d-${dateStamp}.csv`,
        ['日期（北京时间）', '新增用户', '成交订单', '人民币营收（元）', '美元营收（USD）', '发布视频', '发布图集', '发布文章', '当日总发布'],
        orderedDays.map((d) => [
          d.date,
          d.newUsers,
          d.paidOrders,
          (d.cnyCents / 100).toFixed(2),
          (d.usdCents / 100).toFixed(2),
          d.videos,
          d.galleries,
          d.articles,
          d.videos + d.galleries + d.articles,
        ]),
      )
    }

    if (exportType === 'audit_logs') {
      const actionFilter = (searchParams.get('action') || '').trim().slice(0, 80)
      const keyword = (searchParams.get('q') || '').trim().slice(0, 100)
      const startDate = (searchParams.get('startDate') || '').trim()
      const endDate = (searchParams.get('endDate') || '').trim()
      const conditions: Where[] = []
      if (actionFilter) {
        conditions.push({ action: { equals: actionFilter } })
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
        conditions.push({ createdAt: { greater_than_equal: new Date(`${startDate}T00:00:00+08:00`).toISOString() } })
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        conditions.push({ createdAt: { less_than_equal: new Date(`${endDate}T23:59:59.999+08:00`).toISOString() } })
      }
      if (keyword) {
        conditions.push({
          or: [
            { summary: { contains: keyword } },
            { operatorEmail: { contains: keyword } },
            { details: { contains: keyword } },
          ],
        })
      }
      const where: Where | undefined =
        conditions.length > 1 ? { and: conditions } : conditions.length === 1 ? conditions[0] : undefined
      const logsRes = await payload.find({
        collection: 'admin-audit-logs',
        ...(where ? { where } : {}),
        sort: '-createdAt',
        limit: 2000,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      })
      const rows = (logsRes.docs as AdminAuditLog[]).map((doc) => [
        doc.createdAt || '',
        doc.operatorEmail || 'admin',
        doc.action || '',
        doc.targetType || '',
        typeof doc.targetCount === 'number' ? doc.targetCount : 1,
        doc.summary || '',
        doc.details || '',
      ])
      return buildCsvResponse(
        `dclili-audit-logs-${dateStamp}.csv`,
        ['操作时间', '操作人', '操作类型', '目标集合', '影响数量', '操作摘要', '详细参数'],
        rows,
      )
    }

    return NextResponse.json({ error: '不支持的导出类型' }, { status: 400, headers: ADMIN_NO_STORE_HEADERS })
  } catch (err) {
    console.error('[admin/export-csv] error:', err)
    return NextResponse.json({ error: '导出 CSV 失败，请稍后重试' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
  }
}
