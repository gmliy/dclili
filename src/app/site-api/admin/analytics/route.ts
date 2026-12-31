import { NextResponse } from 'next/server'

import {
  buildAccessFilterWhere,
  getCurrentUser,
  getDisplayName,
  getPayloadClient,
  getPublishedWhere,
  getVipRemainingDays,
} from '@/lib/payload'
import { queryDailyViewTotals } from '@/lib/dailyViews'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { getCachedOrCompute, setCachedValue } from '@/lib/runtimeCache'
import type { Article, Gallery, Order, User, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

function toCnDateKey(ms: number): string {
  return new Date(ms + 8 * 3600_000).toISOString().slice(0, 10)
}

type DailyTrendPoint = {
  date: string
  label: string
  newUsers: number
  paidOrders: number
  cnyCents: number
  usdCents: number
  publishedVideos: number
  publishedGalleries: number
  publishedArticles: number
  publishedTotal: number
  activeViews: number
}

type PgPoolLike = {
  pool?: {
    query: (
      sql: string,
      params?: unknown[],
    ) => Promise<{ rows?: Array<Record<string, unknown>> }>
  }
}

const ALLOWED_TREND_DAYS = new Set([7, 14, 30, 90])

function parseTrendDays(raw: string | null): number {
  const cleaned = (raw || '').trim().replace(/d$/i, '')
  const n = Number.parseInt(cleaned || '14', 10)
  return ALLOWED_TREND_DAYS.has(n) ? n : 14
}

async function getVipRenewalStats(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
): Promise<{ totalPayingUsers: number; repeatPayingUsers: number; renewalRate: number }> {
  const dbWithPool = payload.db as PgPoolLike
  if (dbWithPool?.pool?.query) {
    try {
      const res = await dbWithPool.pool.query(
        `SELECT COUNT(*)::bigint AS "totalPayingUsers", COUNT(*) FILTER (WHERE cnt >= 2)::bigint AS "repeatPayingUsers" FROM (SELECT "user_id", COUNT(*) AS cnt FROM "orders" WHERE "status" = 'paid' AND "user_id" IS NOT NULL GROUP BY "user_id") t`,
      )
      const totalPayingUsers = Number(res.rows?.[0]?.totalPayingUsers ?? 0) || 0
      const repeatPayingUsers = Number(res.rows?.[0]?.repeatPayingUsers ?? 0) || 0
      const renewalRate =
        totalPayingUsers > 0 ? Math.round((repeatPayingUsers / totalPayingUsers) * 1000) / 10 : 0
      return { totalPayingUsers, repeatPayingUsers, renewalRate }
    } catch {
      // 降级使用 Payload API
    }
  }
  const allPaidOrdersRes = await payload.find({
    collection: 'orders',
    where: { status: { equals: 'paid' } },
    limit: 5000,
    pagination: false,
    depth: 0,
    select: { user: true } as never,
    overrideAccess: true,
  })
  const orderCountByUser = new Map<number, number>()
  for (const o of allPaidOrdersRes.docs as Array<{ user?: number | { id?: number } | null }>) {
    const uid =
      typeof o.user === 'number'
        ? o.user
        : o.user && typeof o.user === 'object' && typeof o.user.id === 'number'
          ? o.user.id
          : null
    if (!uid || uid <= 0) continue
    orderCountByUser.set(uid, (orderCountByUser.get(uid) || 0) + 1)
  }
  const totalPayingUsers = orderCountByUser.size
  let repeatPayingUsers = 0
  for (const cnt of orderCountByUser.values()) {
    if (cnt >= 2) repeatPayingUsers += 1
  }
  const renewalRate =
    totalPayingUsers > 0 ? Math.round((repeatPayingUsers / totalPayingUsers) * 1000) / 10 : 0
  return { totalPayingUsers, repeatPayingUsers, renewalRate }
}

async function getOrdersAndTrendStats(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  nowMs: number,
  since7dMs: number,
  since30dMs: number,
  trendDays: number,
): Promise<{
  orders7d: { count: number; cnyCents: number; usdCents: number }
  orders30d: { count: number; cnyCents: number; usdCents: number }
  views7d: number
  views30d: number
  dailyTrend: DailyTrendPoint[]
  vipRenewal: { totalPayingUsers: number; repeatPayingUsers: number; renewalRate: number }
}> {
  const ordersWindowIso = new Date(nowMs - Math.max(trendDays, 30) * 24 * 60 * 60 * 1000).toISOString()
  const trendWindowIso = new Date(nowMs - (trendDays + 1) * 24 * 60 * 60 * 1000).toISOString()
  const viewsWindowDays = Math.max(trendDays, 30)
  const viewsWindowIso = new Date(nowMs - (viewsWindowDays + 1) * 24 * 60 * 60 * 1000).toISOString()
  const startDayKey30 = toCnDateKey(nowMs - (viewsWindowDays - 1) * 24 * 3600_000)
  const dayKey7Start = toCnDateKey(nowMs - 6 * 24 * 3600_000)
  const dayKey30Start = toCnDateKey(nowMs - 29 * 24 * 3600_000)
  const nowIso = new Date(nowMs).toISOString()
  const since7dIso = new Date(since7dMs).toISOString()
  const since30dIso = new Date(since30dMs).toISOString()

  const dayMap = new Map<string, DailyTrendPoint>()
  const dailyTrend: DailyTrendPoint[] = []
  for (let offset = trendDays - 1; offset >= 0; offset -= 1) {
    const key = toCnDateKey(nowMs - offset * 24 * 3600_000)
    const pt: DailyTrendPoint = {
      date: key,
      label: key.slice(5),
      newUsers: 0,
      paidOrders: 0,
      cnyCents: 0,
      usdCents: 0,
      publishedVideos: 0,
      publishedGalleries: 0,
      publishedArticles: 0,
      publishedTotal: 0,
      activeViews: 0,
    }
    dayMap.set(key, pt)
    dailyTrend.push(pt)
  }

  const dbWithPool = payload.db as PgPoolLike
  if (dbWithPool?.pool?.query) {
    try {
      const endDayKey = dailyTrend[dailyTrend.length - 1]?.date || toCnDateKey(nowMs)
      const [
        vipRenewal,
        ordersSummaryRes,
        dailyOrdersRes,
        dailyUsersRes,
        dailyPubRes,
        dailyViewsRes,
        recordedDailyViews,
      ] = await Promise.all([
        getVipRenewalStats(payload),
        dbWithPool.pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE COALESCE("paid_at", "created_at") >= $1)::bigint AS "cnt7",
             COALESCE(SUM("amount_cents") FILTER (WHERE COALESCE("paid_at", "created_at") >= $1 AND "currency" IS DISTINCT FROM 'USD'), 0)::bigint AS "cny7",
             COALESCE(SUM("amount_cents") FILTER (WHERE COALESCE("paid_at", "created_at") >= $1 AND "currency" = 'USD'), 0)::bigint AS "usd7",
             COUNT(*) FILTER (WHERE COALESCE("paid_at", "created_at") >= $2)::bigint AS "cnt30",
             COALESCE(SUM("amount_cents") FILTER (WHERE COALESCE("paid_at", "created_at") >= $2 AND "currency" IS DISTINCT FROM 'USD'), 0)::bigint AS "cny30",
             COALESCE(SUM("amount_cents") FILTER (WHERE COALESCE("paid_at", "created_at") >= $2 AND "currency" = 'USD'), 0)::bigint AS "usd30"
           FROM "orders"
           WHERE "status" = 'paid' AND COALESCE("paid_at", "created_at") >= $2`,
          [since7dIso, since30dIso],
        ),
        dbWithPool.pool.query(
          `SELECT
             TO_CHAR((COALESCE("paid_at", "created_at") AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day",
             COUNT(*)::bigint AS "cnt",
             COALESCE(SUM("amount_cents") FILTER (WHERE "currency" IS DISTINCT FROM 'USD'), 0)::bigint AS "cny",
             COALESCE(SUM("amount_cents") FILTER (WHERE "currency" = 'USD'), 0)::bigint AS "usd"
           FROM "orders"
           WHERE "status" = 'paid' AND COALESCE("paid_at", "created_at") >= $1 AND COALESCE("paid_at", "created_at") <= $2
           GROUP BY 1`,
          [trendWindowIso, nowIso],
        ),
        dbWithPool.pool.query(
          `SELECT
             TO_CHAR(("created_at" AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day",
             COUNT(*)::bigint AS "cnt"
           FROM "users"
           WHERE "created_at" >= $1 AND "created_at" <= $2
           GROUP BY 1`,
          [trendWindowIso, nowIso],
        ),
        dbWithPool.pool.query(
          `SELECT "day", "kind", COUNT(*)::bigint AS "cnt"
           FROM (
             SELECT TO_CHAR((COALESCE("published_at", "created_at") AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day", 'v' AS "kind"
               FROM "videos"
               WHERE "status" = 'published' AND COALESCE("published_at", "created_at") >= $1 AND COALESCE("published_at", "created_at") <= $2
             UNION ALL
             SELECT TO_CHAR((COALESCE("published_at", "created_at") AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day", 'g' AS "kind"
               FROM "galleries"
               WHERE "status" = 'published' AND COALESCE("published_at", "created_at") >= $1 AND COALESCE("published_at", "created_at") <= $2
             UNION ALL
             SELECT TO_CHAR((COALESCE("published_at", "created_at") AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day", 'a' AS "kind"
               FROM "articles"
               WHERE "status" = 'published' AND COALESCE("published_at", "created_at") >= $1 AND COALESCE("published_at", "created_at") <= $2
           ) u
           GROUP BY 1, 2`,
          [trendWindowIso, nowIso],
        ),
        dbWithPool.pool.query(
          `SELECT
             TO_CHAR(("last_viewed_at" AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS "day",
             COUNT(*)::bigint AS "cnt"
           FROM "view_history"
           WHERE "last_viewed_at" >= $1 AND "last_viewed_at" <= $2
           GROUP BY 1`,
          [viewsWindowIso, nowIso],
        ),
        queryDailyViewTotals(payload, startDayKey30, endDayKey),
      ])

      for (const r of dailyUsersRes.rows || []) {
        const bucket = dayMap.get(String(r.day || ''))
        if (bucket) bucket.newUsers = Number(r.cnt ?? 0) || 0
      }
      for (const r of dailyOrdersRes.rows || []) {
        const bucket = dayMap.get(String(r.day || ''))
        if (bucket) {
          bucket.paidOrders = Number(r.cnt ?? 0) || 0
          bucket.cnyCents = Number(r.cny ?? 0) || 0
          bucket.usdCents = Number(r.usd ?? 0) || 0
        }
      }
      for (const r of dailyPubRes.rows || []) {
        const bucket = dayMap.get(String(r.day || ''))
        if (!bucket) continue
        const cnt = Number(r.cnt ?? 0) || 0
        if (r.kind === 'v') bucket.publishedVideos = cnt
        else if (r.kind === 'g') bucket.publishedGalleries = cnt
        else if (r.kind === 'a') bucket.publishedArticles = cnt
        bucket.publishedTotal = bucket.publishedVideos + bucket.publishedGalleries + bucket.publishedArticles
      }
      const mergedViewsByDay = new Map<string, number>()
      for (const r of dailyViewsRes.rows || []) {
        const dayKey = String(r.day || '')
        if (!dayKey) continue
        const cnt = Number(r.cnt ?? 0) || 0
        mergedViewsByDay.set(dayKey, cnt)
        const bucket = dayMap.get(dayKey)
        if (bucket) bucket.activeViews = cnt
      }
      for (const [dayKey, cnt] of recordedDailyViews.entries()) {
        const nextVal = Math.max(mergedViewsByDay.get(dayKey) ?? 0, cnt)
        mergedViewsByDay.set(dayKey, nextVal)
        const bucket = dayMap.get(dayKey)
        if (bucket) bucket.activeViews = nextVal
      }
      let views7d = 0
      let views30d = 0
      for (const [dayKey, cnt] of mergedViewsByDay.entries()) {
        if (dayKey >= dayKey30Start && dayKey <= endDayKey) {
          views30d += cnt
          if (dayKey >= dayKey7Start) views7d += cnt
        }
      }

      const sRow = ordersSummaryRes.rows?.[0] || {}
      return {
        orders7d: {
          count: Number(sRow.cnt7 ?? 0) || 0,
          cnyCents: Number(sRow.cny7 ?? 0) || 0,
          usdCents: Number(sRow.usd7 ?? 0) || 0,
        },
        orders30d: {
          count: Number(sRow.cnt30 ?? 0) || 0,
          cnyCents: Number(sRow.cny30 ?? 0) || 0,
          usdCents: Number(sRow.usd30 ?? 0) || 0,
        },
        views7d,
        views30d,
        dailyTrend,
        vipRenewal,
      }
    } catch {
      // 底层直连异常时降级到 Payload ORM 聚合
    }
  }

  const fallbackEndDayKey = dailyTrend[dailyTrend.length - 1]?.date || toCnDateKey(nowMs)
  const [recentOrdersRes, recentUsersRes, vipRenewal, pubVideosRes, pubGalleriesRes, pubArticlesRes, recentViewsRes, fallbackRecordedDailyViews] =
    await Promise.all([
      payload.find({
        collection: 'orders',
        where: {
          and: [
            { status: { equals: 'paid' } },
            {
              or: [
                { paidAt: { greater_than_equal: ordersWindowIso } },
                { createdAt: { greater_than_equal: ordersWindowIso } },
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
        collection: 'users',
        where: { createdAt: { greater_than_equal: trendWindowIso } },
        limit: 10000,
        pagination: false,
        depth: 0,
        select: { createdAt: true } as never,
        overrideAccess: true,
      }),
      getVipRenewalStats(payload),
      payload.find({
        collection: 'videos',
        where: {
          and: [
            { status: { equals: 'published' } },
            {
              or: [
                {
                  and: [
                    { publishedAt: { greater_than_equal: trendWindowIso } },
                    { publishedAt: { less_than_equal: nowIso } },
                  ],
                },
                {
                  and: [
                    { publishedAt: { exists: false } },
                    { createdAt: { greater_than_equal: trendWindowIso } },
                    { createdAt: { less_than_equal: nowIso } },
                  ],
                },
              ],
            },
          ],
        },
        limit: 5000,
        pagination: false,
        depth: 0,
        select: { publishedAt: true, createdAt: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'galleries',
        where: {
          and: [
            { status: { equals: 'published' } },
            {
              or: [
                {
                  and: [
                    { publishedAt: { greater_than_equal: trendWindowIso } },
                    { publishedAt: { less_than_equal: nowIso } },
                  ],
                },
                {
                  and: [
                    { publishedAt: { exists: false } },
                    { createdAt: { greater_than_equal: trendWindowIso } },
                    { createdAt: { less_than_equal: nowIso } },
                  ],
                },
              ],
            },
          ],
        },
        limit: 5000,
        pagination: false,
        depth: 0,
        select: { publishedAt: true, createdAt: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'articles',
        where: {
          and: [
            { status: { equals: 'published' } },
            {
              or: [
                {
                  and: [
                    { publishedAt: { greater_than_equal: trendWindowIso } },
                    { publishedAt: { less_than_equal: nowIso } },
                  ],
                },
                {
                  and: [
                    { publishedAt: { exists: false } },
                    { createdAt: { greater_than_equal: trendWindowIso } },
                    { createdAt: { less_than_equal: nowIso } },
                  ],
                },
              ],
            },
          ],
        },
        limit: 5000,
        pagination: false,
        depth: 0,
        select: { publishedAt: true, createdAt: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'view-history',
        where: { lastViewedAt: { greater_than_equal: viewsWindowIso } },
        limit: 10000,
        pagination: false,
        depth: 0,
        select: { lastViewedAt: true } as never,
        overrideAccess: true,
      }),
      queryDailyViewTotals(payload, startDayKey30, fallbackEndDayKey),
    ])

  const fbViewsByDay = new Map<string, number>()
  for (const vh of recentViewsRes.docs as Array<{ lastViewedAt?: string }>) {
    const ms = vh.lastViewedAt ? new Date(vh.lastViewedAt).getTime() : NaN
    if (!Number.isFinite(ms) || ms > nowMs) continue
    const dayKey = toCnDateKey(ms)
    fbViewsByDay.set(dayKey, (fbViewsByDay.get(dayKey) ?? 0) + 1)
    const bucket = dayMap.get(dayKey)
    if (bucket) bucket.activeViews += 1
  }
  for (const [dayKey, cnt] of fallbackRecordedDailyViews.entries()) {
    const nextVal = Math.max(fbViewsByDay.get(dayKey) ?? 0, cnt)
    fbViewsByDay.set(dayKey, nextVal)
    const bucket = dayMap.get(dayKey)
    if (bucket) bucket.activeViews = nextVal
  }
  let views7d = 0
  let views30d = 0
  for (const [dayKey, cnt] of fbViewsByDay.entries()) {
    if (dayKey >= dayKey30Start && dayKey <= fallbackEndDayKey) {
      views30d += cnt
      if (dayKey >= dayKey7Start) views7d += cnt
    }
  }

  for (const u of recentUsersRes.docs as Array<{ createdAt?: string }>) {
    const ms = u.createdAt ? new Date(u.createdAt).getTime() : NaN
    if (!Number.isFinite(ms)) continue
    const bucket = dayMap.get(toCnDateKey(ms))
    if (bucket) bucket.newUsers += 1
  }

  const addPublishedDocs = (
    docs: Array<{ publishedAt?: string | null; createdAt?: string }>,
    field: 'publishedVideos' | 'publishedGalleries' | 'publishedArticles',
  ) => {
    for (const d of docs) {
      const raw = d.publishedAt || d.createdAt
      const ms = raw ? new Date(raw).getTime() : NaN
      if (!Number.isFinite(ms) || ms > nowMs) continue
      const bucket = dayMap.get(toCnDateKey(ms))
      if (bucket) {
        bucket[field] += 1
        bucket.publishedTotal += 1
      }
    }
  }
  addPublishedDocs(pubVideosRes.docs as Array<{ publishedAt?: string | null; createdAt?: string }>, 'publishedVideos')
  addPublishedDocs(pubGalleriesRes.docs as Array<{ publishedAt?: string | null; createdAt?: string }>, 'publishedGalleries')
  addPublishedDocs(pubArticlesRes.docs as Array<{ publishedAt?: string | null; createdAt?: string }>, 'publishedArticles')

  const orders7d = { count: 0, cnyCents: 0, usdCents: 0 }
  const orders30d = { count: 0, cnyCents: 0, usdCents: 0 }
  for (const order of recentOrdersRes.docs as Order[]) {
    const amount = Number(order.amountCents ?? 0)
    const validAmount = Number.isFinite(amount) ? amount : 0
    const effectivePaidAt = order.paidAt || order.createdAt
    const paidMs = effectivePaidAt ? new Date(effectivePaidAt).getTime() : NaN
    if (Number.isFinite(paidMs)) {
      if (paidMs >= since30dMs) {
        orders30d.count += 1
        if (order.currency === 'USD') orders30d.usdCents += validAmount
        else orders30d.cnyCents += validAmount
      }
      if (paidMs >= since7dMs) {
        orders7d.count += 1
        if (order.currency === 'USD') orders7d.usdCents += validAmount
        else orders7d.cnyCents += validAmount
      }
      const bucket = dayMap.get(toCnDateKey(paidMs))
      if (bucket) {
        bucket.paidOrders += 1
        if (order.currency === 'USD') bucket.usdCents += validAmount
        else bucket.cnyCents += validAmount
      }
    }
  }

  return {
    orders7d,
    orders30d,
    views7d,
    views30d,
    dailyTrend,
    vipRenewal,
  }
}

async function getEngagementTotals(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
): Promise<{
  totalViews: number
  totalLikes: number
  totalBookmarks: number
  totalComments: number
  byType: { videos: number; galleries: number; articles: number }
}> {
  const dbWithPool = payload.db as {
    pool?: {
      query: (
        sql: string,
        params?: unknown[],
      ) => Promise<{
        rows?: Array<{
          views?: string | number
          likes?: string | number
          bookmarks?: string | number
          cnt?: string | number
        }>
      }>
    }
  }
  if (dbWithPool?.pool?.query) {
    try {
      const pubCond = `"status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW())`
      const [vRes, gRes, aRes, cRes] = await Promise.all([
        dbWithPool.pool.query(`SELECT COALESCE(SUM("view_count"), 0)::bigint AS "views", COALESCE(SUM("like_count"), 0)::bigint AS "likes", COALESCE(SUM("bookmark_count"), 0)::bigint AS "bookmarks" FROM "videos" WHERE ${pubCond}`),
        dbWithPool.pool.query(`SELECT COALESCE(SUM("view_count"), 0)::bigint AS "views", COALESCE(SUM("like_count"), 0)::bigint AS "likes", COALESCE(SUM("bookmark_count"), 0)::bigint AS "bookmarks" FROM "galleries" WHERE ${pubCond}`),
        dbWithPool.pool.query(`SELECT COALESCE(SUM("view_count"), 0)::bigint AS "views", COALESCE(SUM("like_count"), 0)::bigint AS "likes", COALESCE(SUM("bookmark_count"), 0)::bigint AS "bookmarks" FROM "articles" WHERE ${pubCond}`),
        dbWithPool.pool.query(`SELECT COUNT(*)::bigint AS "cnt" FROM "comments" WHERE "approved" = true`),
      ])
      const vViews = Number(vRes.rows?.[0]?.views ?? 0) || 0
      const gViews = Number(gRes.rows?.[0]?.views ?? 0) || 0
      const aViews = Number(aRes.rows?.[0]?.views ?? 0) || 0
      const totalLikes =
        (Number(vRes.rows?.[0]?.likes ?? 0) || 0) +
        (Number(gRes.rows?.[0]?.likes ?? 0) || 0) +
        (Number(aRes.rows?.[0]?.likes ?? 0) || 0)
      const totalBookmarks =
        (Number(vRes.rows?.[0]?.bookmarks ?? 0) || 0) +
        (Number(gRes.rows?.[0]?.bookmarks ?? 0) || 0) +
        (Number(aRes.rows?.[0]?.bookmarks ?? 0) || 0)
      const totalComments = Number(cRes.rows?.[0]?.cnt ?? 0) || 0
      return {
        totalViews: vViews + gViews + aViews,
        totalLikes,
        totalBookmarks,
        totalComments,
        byType: { videos: vViews, galleries: gViews, articles: aViews },
      }
    } catch {
      // 降级返回 0，避免阻塞看板
    }
  }
  return { totalViews: 0, totalLikes: 0, totalBookmarks: 0, totalComments: 0, byType: { videos: 0, galleries: 0, articles: 0 } }
}

type ChannelDistribution = {
  published: number
  draft: number
  scheduled: number
  publicCount: number
  loginCount: number
  vipCount: number
}

async function getContentDistribution(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
): Promise<{ videos: ChannelDistribution; galleries: ChannelDistribution; articles: ChannelDistribution }> {
  const empty = (): ChannelDistribution => ({
    published: 0,
    draft: 0,
    scheduled: 0,
    publicCount: 0,
    loginCount: 0,
    vipCount: 0,
  })
  const dbWithPool = payload.db as PgPoolLike
  if (dbWithPool?.pool?.query) {
    try {
      const queryOne = async (table: 'videos' | 'galleries' | 'articles'): Promise<ChannelDistribution> => {
        const res = await dbWithPool.pool!.query(
          `SELECT
             COUNT(*) FILTER (WHERE "status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW()))::bigint AS "published",
             COUNT(*) FILTER (WHERE "status" = 'draft')::bigint AS "draft",
             COUNT(*) FILTER (WHERE "status" = 'published' AND "published_at" > NOW())::bigint AS "scheduled",
             COUNT(*) FILTER (WHERE "status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW()) AND ("access_level" = 'vip' OR ("access_level" IS NULL AND "is_vip" = true)))::bigint AS "vipCount",
             COUNT(*) FILTER (WHERE "status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW()) AND "access_level" = 'login')::bigint AS "loginCount",
             COUNT(*) FILTER (WHERE "status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW()) AND ("access_level" = 'public' OR ("access_level" IS NULL AND COALESCE("is_vip", false) = false)))::bigint AS "publicCount"
           FROM "${table}"`,
        )
        const r = res.rows?.[0] || {}
        return {
          published: Number(r.published ?? 0) || 0,
          draft: Number(r.draft ?? 0) || 0,
          scheduled: Number(r.scheduled ?? 0) || 0,
          publicCount: Number(r.publicCount ?? 0) || 0,
          loginCount: Number(r.loginCount ?? 0) || 0,
          vipCount: Number(r.vipCount ?? 0) || 0,
        }
      }
      const [videos, galleries, articles] = await Promise.all([
        queryOne('videos'),
        queryOne('galleries'),
        queryOne('articles'),
      ])
      return { videos, galleries, articles }
    } catch {
      // 降级返回空分布
    }
  }
  return { videos: empty(), galleries: empty(), articles: empty() }
}



type PeriodMetrics = {
  newUsers: number
  paidOrders: number
  cnyCents: number
  usdCents: number
  publishedTotal: number
}

type RevenueBreakdown = {
  byProvider: Array<{ provider: string; count: number; cnyCents: number; usdCents: number }>
  byPlan: Array<{ planName: string; count: number; cnyCents: number; usdCents: number }>
}

async function getPreviousPeriodAndBreakdown(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  nowMs: number,
  trendDays: number,
): Promise<{ previous: PeriodMetrics; revenueBreakdown: RevenueBreakdown }> {
  // 与 dailyTrend（北京时间 UTC+8 自然日）对齐，保证周期环比与渠道/套餐营收结构口径一致
  const firstDayKey = toCnDateKey(nowMs - (trendDays - 1) * 24 * 60 * 60 * 1000)
  const currStartMs = Date.parse(`${firstDayKey}T00:00:00+08:00`)
  const prevStartMs = currStartMs - trendDays * 24 * 60 * 60 * 1000
  const currStartIso = new Date(currStartMs).toISOString()
  const prevStartIso = new Date(prevStartMs).toISOString()
  const nowIso = new Date(nowMs).toISOString()

  const emptyPrev: PeriodMetrics = { newUsers: 0, paidOrders: 0, cnyCents: 0, usdCents: 0, publishedTotal: 0 }
  const emptyBreakdown: RevenueBreakdown = { byProvider: [], byPlan: [] }

  const dbWithPool = payload.db as PgPoolLike
  if (dbWithPool?.pool?.query) {
    try {
      const [prevUsersRes, prevOrdersRes, prevPubRes, provRes, planRes] = await Promise.all([
        dbWithPool.pool.query(
          `SELECT COUNT(*)::bigint AS "cnt" FROM "users" WHERE "created_at" >= $1 AND "created_at" < $2`,
          [prevStartIso, currStartIso],
        ),
        dbWithPool.pool.query(
          `SELECT
             COUNT(*)::bigint AS "cnt",
             COALESCE(SUM("amount_cents") FILTER (WHERE "currency" IS DISTINCT FROM 'USD'), 0)::bigint AS "cny",
             COALESCE(SUM("amount_cents") FILTER (WHERE "currency" = 'USD'), 0)::bigint AS "usd"
           FROM "orders"
           WHERE "status" = 'paid' AND COALESCE("paid_at", "created_at") >= $1 AND COALESCE("paid_at", "created_at") < $2`,
          [prevStartIso, currStartIso],
        ),
        dbWithPool.pool.query(
          `SELECT COUNT(*)::bigint AS "cnt" FROM (
             SELECT "id" FROM "videos" WHERE "status" = 'published' AND COALESCE("published_at", "created_at") >= $1 AND COALESCE("published_at", "created_at") < $2
             UNION ALL
             SELECT "id" FROM "galleries" WHERE "status" = 'published' AND COALESCE("published_at", "created_at") >= $1 AND COALESCE("published_at", "created_at") < $2
             UNION ALL
             SELECT "id" FROM "articles" WHERE "status" = 'published' AND COALESCE("published_at", "created_at") >= $1 AND COALESCE("published_at", "created_at") < $2
           ) u`,
          [prevStartIso, currStartIso],
        ),
        dbWithPool.pool.query(
          `SELECT
             COALESCE(NULLIF(TRIM("provider"::text), ''), 'other') AS "provider",
             COUNT(*)::bigint AS "cnt",
             COALESCE(SUM("amount_cents") FILTER (WHERE "currency" IS DISTINCT FROM 'USD'), 0)::bigint AS "cny",
             COALESCE(SUM("amount_cents") FILTER (WHERE "currency" = 'USD'), 0)::bigint AS "usd"
           FROM "orders"
           WHERE "status" = 'paid' AND COALESCE("paid_at", "created_at") >= $1 AND COALESCE("paid_at", "created_at") <= $2
           GROUP BY 1
           ORDER BY "cnt" DESC`,
          [currStartIso, nowIso],
        ),
        dbWithPool.pool.query(
          `SELECT
             COALESCE(NULLIF(TRIM("plan_name"), ''), 'VIP 会员') AS "planName",
             COUNT(*)::bigint AS "cnt",
             COALESCE(SUM("amount_cents") FILTER (WHERE "currency" IS DISTINCT FROM 'USD'), 0)::bigint AS "cny",
             COALESCE(SUM("amount_cents") FILTER (WHERE "currency" = 'USD'), 0)::bigint AS "usd"
           FROM "orders"
           WHERE "status" = 'paid' AND COALESCE("paid_at", "created_at") >= $1 AND COALESCE("paid_at", "created_at") <= $2
           GROUP BY 1
           ORDER BY "cnt" DESC
           LIMIT 12`,
          [currStartIso, nowIso],
        ),
      ])

      return {
        previous: {
          newUsers: Number(prevUsersRes.rows?.[0]?.cnt ?? 0) || 0,
          paidOrders: Number(prevOrdersRes.rows?.[0]?.cnt ?? 0) || 0,
          cnyCents: Number(prevOrdersRes.rows?.[0]?.cny ?? 0) || 0,
          usdCents: Number(prevOrdersRes.rows?.[0]?.usd ?? 0) || 0,
          publishedTotal: Number(prevPubRes.rows?.[0]?.cnt ?? 0) || 0,
        },
        revenueBreakdown: {
          byProvider: (provRes.rows || []).map((r) => ({
            provider: String(r.provider || 'other'),
            count: Number(r.cnt ?? 0) || 0,
            cnyCents: Number(r.cny ?? 0) || 0,
            usdCents: Number(r.usd ?? 0) || 0,
          })),
          byPlan: (planRes.rows || []).map((r) => ({
            planName: String(r.planName || 'VIP 会员'),
            count: Number(r.cnt ?? 0) || 0,
            cnyCents: Number(r.cny ?? 0) || 0,
            usdCents: Number(r.usd ?? 0) || 0,
          })),
        },
      }
    } catch (err) {
      // 降级返回空对比与分布，避免阻塞看板
      console.warn('[admin/analytics] period/breakdown SQL fallback:', err)
    }
  }
  return { previous: emptyPrev, revenueBreakdown: emptyBreakdown }
}

/**
 * 运营数据与排期看板接口：
 * - 近 7 天 / 30 天注册与订单收入统计、兑换码核销率
 * - 热门 VIP 内容排行
 * - 未来 30 天定时发布排期队列
 * - 7 天内即将到期 VIP 会员清单
 */
const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (user.role !== 'admin') {
    return NextResponse.json(
      { error: '仅管理员可访问运营看板' },
      { status: 403, headers: PRIVATE_NO_STORE },
    )
  }

  try {
    const url = new URL(request.url)
    const trendDays = parseTrendDays(url.searchParams.get('days') || url.searchParams.get('range'))
    const forceFresh = url.searchParams.get('fresh') === '1'

    const rate = checkRateLimit(request, forceFresh ? 'admin:analytics:fresh' : 'admin:analytics:get', {
      limit: forceFresh ? 15 : 60,
      windowMs: 10 * 60 * 1000,
      keySuffix: `u:${user.id}`,
    })
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds)
    }

    const computeAnalyticsPayload = async () => {
    const payload = await getPayloadClient()
    const now = new Date()
    const nowIso = now.toISOString()
    const since7dMs = now.getTime() - 7 * 24 * 60 * 60 * 1000
    const since30dMs = now.getTime() - 30 * 24 * 60 * 60 * 1000
    const since7dIso = new Date(since7dMs).toISOString()
    const since30dIso = new Date(since30dMs).toISOString()
    const next7dIso = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
    const publishedWhere = getPublishedWhere()
    const vipFilter = buildAccessFilterWhere('vip')!

    const [
      users7d,
      users30d,
      orderStats,
      codesTotal,
      codesUsed,
      codesUnused,
      codesDisabled,
      schedVideos,
      schedGalleries,
      schedArticles,
      expiringVipsRes,
      topVipVideos,
      topVipGalleries,
      topVipArticles,
      topAllVideos,
      topAllGalleries,
      topAllArticles,
      topLikedVideos,
      topLikedGalleries,
      topLikedArticles,
      topBookmarkedVideos,
      topBookmarkedGalleries,
      topBookmarkedArticles,
      engagementTotals,
      contentDistribution,
      periodExtras,
      recentPaidOrdersRes,
    ] = await Promise.all([
      payload.count({
        collection: 'users',
        where: { createdAt: { greater_than_equal: since7dIso } },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'users',
        where: { createdAt: { greater_than_equal: since30dIso } },
        overrideAccess: true,
      }),
      getOrdersAndTrendStats(payload, now.getTime(), since7dMs, since30dMs, trendDays),
      payload.count({ collection: 'redeem-codes', overrideAccess: true }),
      payload.count({
        collection: 'redeem-codes',
        where: { status: { equals: 'used' } },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'redeem-codes',
        where: { status: { equals: 'unused' } },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'redeem-codes',
        where: { status: { equals: 'disabled' } },
        overrideAccess: true,
      }),
      payload.find({
        collection: 'videos',
        where: {
          and: [
            { status: { equals: 'published' } },
            { publishedAt: { greater_than: nowIso } },
          ],
        },
        sort: 'publishedAt',
        limit: 30,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, publishedAt: true, accessLevel: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'galleries',
        where: {
          and: [
            { status: { equals: 'published' } },
            { publishedAt: { greater_than: nowIso } },
          ],
        },
        sort: 'publishedAt',
        limit: 30,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, publishedAt: true, accessLevel: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'articles',
        where: {
          and: [
            { status: { equals: 'published' } },
            { publishedAt: { greater_than: nowIso } },
          ],
        },
        sort: 'publishedAt',
        limit: 30,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, publishedAt: true, accessLevel: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'users',
        where: {
          and: [
            { role: { equals: 'vip' } },
            { vipExpiresAt: { greater_than: nowIso } },
            { vipExpiresAt: { less_than_equal: next7dIso } },
          ],
        },
        sort: 'vipExpiresAt',
        limit: 50,
        pagination: false,
        depth: 0,
        select: { email: true, nickname: true, vipExpiresAt: true, role: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'videos',
        where: {
          and: [publishedWhere, vipFilter],
        } as never,
        sort: '-viewCount',
        limit: 5,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'galleries',
        where: {
          and: [publishedWhere, vipFilter],
        } as never,
        sort: '-viewCount',
        limit: 5,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'articles',
        where: {
          and: [publishedWhere, vipFilter],
        } as never,
        sort: '-viewCount',
        limit: 5,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'videos',
        where: publishedWhere,
        sort: '-viewCount',
        limit: 10,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'galleries',
        where: publishedWhere,
        sort: '-viewCount',
        limit: 10,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'articles',
        where: publishedWhere,
        sort: '-viewCount',
        limit: 10,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'videos',
        where: publishedWhere,
        sort: '-likeCount',
        limit: 10,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'galleries',
        where: publishedWhere,
        sort: '-likeCount',
        limit: 10,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'articles',
        where: publishedWhere,
        sort: '-likeCount',
        limit: 10,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'videos',
        where: publishedWhere,
        sort: '-bookmarkCount',
        limit: 10,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'galleries',
        where: publishedWhere,
        sort: '-bookmarkCount',
        limit: 10,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'articles',
        where: publishedWhere,
        sort: '-bookmarkCount',
        limit: 10,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, accessLevel: true, isVip: true, viewCount: true, likeCount: true, bookmarkCount: true } as never,
        overrideAccess: true,
      }),
      getEngagementTotals(payload),
      getContentDistribution(payload),
      getPreviousPeriodAndBreakdown(payload, now.getTime(), trendDays),
      payload.find({
        collection: 'orders',
        where: { status: { equals: 'paid' } },
        sort: '-createdAt',
        limit: 80,
        pagination: false,
        depth: 1,
        select: {
          orderNo: true,
          user: true,
          planName: true,
          amountCents: true,
          currency: true,
          provider: true,
          paidAt: true,
          createdAt: true,
        } as never,
        overrideAccess: true,
      }),
    ])
    const { orders7d, orders30d } = orderStats

    const scheduledQueue = [
      ...(schedVideos.docs as Video[]).map((v) => ({
        id: v.id,
        type: 'videos' as const,
        title: v.title,
        accessLevel: v.accessLevel || 'public',
        publishedAt: v.publishedAt || '',
        adminUrl: `/admin/collections/videos/${v.id}`,
      })),
      ...(schedGalleries.docs as Gallery[]).map((g) => ({
        id: g.id,
        type: 'galleries' as const,
        title: g.title,
        accessLevel: g.accessLevel || 'public',
        publishedAt: g.publishedAt || '',
        adminUrl: `/admin/collections/galleries/${g.id}`,
      })),
      ...(schedArticles.docs as Article[]).map((a) => ({
        id: a.id,
        type: 'articles' as const,
        title: a.title,
        accessLevel: a.accessLevel || 'public',
        publishedAt: a.publishedAt || '',
        adminUrl: `/admin/collections/articles/${a.id}`,
      })),
    ].sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime())

    const expiringVips = (expiringVipsRes.docs as User[]).map((u) => ({
      id: u.id,
      name: getDisplayName(u),
      email: u.email,
      vipExpiresAt: u.vipExpiresAt || '',
      daysLeft: getVipRemainingDays(u) ?? 0,
      adminUrl: `/admin/collections/users/${u.id}`,
    }))

    const topVipContent = [
      ...(topVipVideos.docs as Video[]).map((v) => ({
        id: v.id,
        type: 'videos' as const,
        title: v.title,
        href: `/videos/${encodeURIComponent(v.slug)}`,
        adminUrl: `/admin/collections/videos/${v.id}`,
        viewCount: Number(v.viewCount || 0),
        likeCount: Number(v.likeCount || 0),
        bookmarkCount: Number(v.bookmarkCount || 0),
      })),
      ...(topVipGalleries.docs as Gallery[]).map((g) => ({
        id: g.id,
        type: 'galleries' as const,
        title: g.title,
        href: `/photos/${encodeURIComponent(g.slug)}`,
        adminUrl: `/admin/collections/galleries/${g.id}`,
        viewCount: Number(g.viewCount || 0),
        likeCount: Number(g.likeCount || 0),
        bookmarkCount: Number(g.bookmarkCount || 0),
      })),
      ...(topVipArticles.docs as Article[]).map((a) => ({
        id: a.id,
        type: 'articles' as const,
        title: a.title,
        href: `/articles/${encodeURIComponent(a.slug)}`,
        adminUrl: `/admin/collections/articles/${a.id}`,
        viewCount: Number(a.viewCount || 0),
        likeCount: Number(a.likeCount || 0),
        bookmarkCount: Number(a.bookmarkCount || 0),
      })),
    ]
      .sort((a, b) => b.viewCount - a.viewCount)
      .slice(0, 8)

    const topAllContent = [
      ...(topAllVideos.docs as Video[]).map((v) => ({
        id: v.id,
        type: 'videos' as const,
        title: v.title,
        href: `/videos/${encodeURIComponent(v.slug)}`,
        adminUrl: `/admin/collections/videos/${v.id}`,
        accessLevel: v.accessLevel || (v.isVip ? 'vip' : 'public'),
        viewCount: Number(v.viewCount || 0),
        likeCount: Number(v.likeCount || 0),
        bookmarkCount: Number(v.bookmarkCount || 0),
      })),
      ...(topAllGalleries.docs as Gallery[]).map((g) => ({
        id: g.id,
        type: 'galleries' as const,
        title: g.title,
        href: `/photos/${encodeURIComponent(g.slug)}`,
        adminUrl: `/admin/collections/galleries/${g.id}`,
        accessLevel: g.accessLevel || (g.isVip ? 'vip' : 'public'),
        viewCount: Number(g.viewCount || 0),
        likeCount: Number(g.likeCount || 0),
        bookmarkCount: Number(g.bookmarkCount || 0),
      })),
      ...(topAllArticles.docs as Article[]).map((a) => ({
        id: a.id,
        type: 'articles' as const,
        title: a.title,
        href: `/articles/${encodeURIComponent(a.slug)}`,
        adminUrl: `/admin/collections/articles/${a.id}`,
        accessLevel: a.accessLevel || (a.isVip ? 'vip' : 'public'),
        viewCount: Number(a.viewCount || 0),
        likeCount: Number(a.likeCount || 0),
        bookmarkCount: Number(a.bookmarkCount || 0),
      })),
    ].sort((a, b) => b.viewCount - a.viewCount || b.likeCount - a.likeCount)

    const topLikedContent = [
      ...(topLikedVideos.docs as Video[]).map((v) => ({
        id: v.id,
        type: 'videos' as const,
        title: v.title,
        href: `/videos/${encodeURIComponent(v.slug)}`,
        adminUrl: `/admin/collections/videos/${v.id}`,
        accessLevel: v.accessLevel || (v.isVip ? 'vip' : 'public'),
        viewCount: Number(v.viewCount || 0),
        likeCount: Number(v.likeCount || 0),
        bookmarkCount: Number(v.bookmarkCount || 0),
      })),
      ...(topLikedGalleries.docs as Gallery[]).map((g) => ({
        id: g.id,
        type: 'galleries' as const,
        title: g.title,
        href: `/photos/${encodeURIComponent(g.slug)}`,
        adminUrl: `/admin/collections/galleries/${g.id}`,
        accessLevel: g.accessLevel || (g.isVip ? 'vip' : 'public'),
        viewCount: Number(g.viewCount || 0),
        likeCount: Number(g.likeCount || 0),
        bookmarkCount: Number(g.bookmarkCount || 0),
      })),
      ...(topLikedArticles.docs as Article[]).map((a) => ({
        id: a.id,
        type: 'articles' as const,
        title: a.title,
        href: `/articles/${encodeURIComponent(a.slug)}`,
        adminUrl: `/admin/collections/articles/${a.id}`,
        accessLevel: a.accessLevel || (a.isVip ? 'vip' : 'public'),
        viewCount: Number(a.viewCount || 0),
        likeCount: Number(a.likeCount || 0),
        bookmarkCount: Number(a.bookmarkCount || 0),
      })),
    ].sort((a, b) => b.likeCount - a.likeCount || b.viewCount - a.viewCount)

    const redeemRate =
      codesTotal.totalDocs > 0 ? Math.round((codesUsed.totalDocs / codesTotal.totalDocs) * 1000) / 10 : 0

    const recentPaidOrders = (recentPaidOrdersRes.docs as Order[])
      .slice()
      .sort((a, b) => {
        const ta = new Date(a.paidAt || a.createdAt).getTime()
        const tb = new Date(b.paidAt || b.createdAt).getTime()
        return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0) || b.id - a.id
      })
      .slice(0, 50)
      .map((o) => {
        const u = typeof o.user === 'object' && o.user ? (o.user as User) : null
        return {
          id: o.id,
          orderNo: o.orderNo || `#${o.id}`,
          userLabel: u ? getDisplayName(u) : typeof o.user === 'number' ? `UID:${o.user}` : '未知用户',
          userEmail: u?.email || '',
          planName: o.planName || 'VIP 会员',
          amountCents: Number(o.amountCents || 0),
          currency: o.currency || 'CNY',
          provider: o.provider || '',
          paidAt: o.paidAt || o.createdAt,
          adminUrl: `/admin/collections/orders/${o.id}`,
        }
      })

    const todayPt = orderStats.dailyTrend[orderStats.dailyTrend.length - 1] ?? null
    const yesterdayPt =
      orderStats.dailyTrend.length >= 2
        ? orderStats.dailyTrend[orderStats.dailyTrend.length - 2]
        : null

    return {
        ok: true,
        todaySummary: todayPt
          ? {
              date: todayPt.date,
              newUsers: todayPt.newUsers,
              newUsersDelta: todayPt.newUsers - (yesterdayPt?.newUsers ?? 0),
              paidOrders: todayPt.paidOrders,
              paidOrdersDelta: todayPt.paidOrders - (yesterdayPt?.paidOrders ?? 0),
              cnyCents: todayPt.cnyCents,
              usdCents: todayPt.usdCents,
              publishedTotal: todayPt.publishedTotal,
              publishedDelta: todayPt.publishedTotal - (yesterdayPt?.publishedTotal ?? 0),
              publishedVideos: todayPt.publishedVideos,
              publishedGalleries: todayPt.publishedGalleries,
              publishedArticles: todayPt.publishedArticles,
              activeViews: todayPt.activeViews,
              activeViewsDelta: todayPt.activeViews - (yesterdayPt?.activeViews ?? 0),
            }
          : null,
        recentPaidOrders,
        conversion: {
          users7d: users7d.totalDocs,
          users30d: users30d.totalDocs,
          views7d: orderStats.views7d,
          views30d: orderStats.views30d,
          orders7d,
          orders30d,
          codesTotal: codesTotal.totalDocs,
          codesUsed: codesUsed.totalDocs,
          codesUnused: codesUnused.totalDocs,
          codesDisabled: codesDisabled.totalDocs,
          redeemRate,
          vipRenewal: orderStats.vipRenewal,
        },
        engagementTotals,
        contentDistribution,
        trendDays,
        dailyTrend: orderStats.dailyTrend,
        scheduledQueue,
        expiringVips,
        topVipContent,
        topAllContent,
        topLikedContent,
        topBookmarkedContent: [
          ...(topBookmarkedVideos.docs as Video[]).map((v) => ({
            id: v.id,
            type: 'videos' as const,
            title: v.title,
            href: `/videos/${encodeURIComponent(v.slug)}`,
            adminUrl: `/admin/collections/videos/${v.id}`,
            accessLevel: v.accessLevel || (v.isVip ? 'vip' : 'public'),
            viewCount: Number(v.viewCount || 0),
            likeCount: Number(v.likeCount || 0),
            bookmarkCount: Number(v.bookmarkCount || 0),
          })),
          ...(topBookmarkedGalleries.docs as Gallery[]).map((g) => ({
            id: g.id,
            type: 'galleries' as const,
            title: g.title,
            href: `/photos/${encodeURIComponent(g.slug)}`,
            adminUrl: `/admin/collections/galleries/${g.id}`,
            accessLevel: g.accessLevel || (g.isVip ? 'vip' : 'public'),
            viewCount: Number(g.viewCount || 0),
            likeCount: Number(g.likeCount || 0),
            bookmarkCount: Number(g.bookmarkCount || 0),
          })),
          ...(topBookmarkedArticles.docs as Article[]).map((a) => ({
            id: a.id,
            type: 'articles' as const,
            title: a.title,
            href: `/articles/${encodeURIComponent(a.slug)}`,
            adminUrl: `/admin/collections/articles/${a.id}`,
            accessLevel: a.accessLevel || (a.isVip ? 'vip' : 'public'),
            viewCount: Number(a.viewCount || 0),
            likeCount: Number(a.likeCount || 0),
            bookmarkCount: Number(a.bookmarkCount || 0),
          })),
        ].sort((a, b) => b.bookmarkCount - a.bookmarkCount || b.viewCount - a.viewCount),
        periodComparison: {
          days: trendDays,
          current: orderStats.dailyTrend.reduce(
            (acc, pt) => ({
              newUsers: acc.newUsers + pt.newUsers,
              paidOrders: acc.paidOrders + pt.paidOrders,
              cnyCents: acc.cnyCents + pt.cnyCents,
              usdCents: acc.usdCents + pt.usdCents,
              publishedTotal: acc.publishedTotal + pt.publishedTotal,
            }),
            { newUsers: 0, paidOrders: 0, cnyCents: 0, usdCents: 0, publishedTotal: 0 },
          ),
          previous: periodExtras.previous,
        },
        revenueBreakdown: periodExtras.revenueBreakdown,
      }
    }

    const cacheKey = `admin:analytics:${trendDays}`
    let body
    if (forceFresh) {
      body = await computeAnalyticsPayload()
      setCachedValue(cacheKey, body, 20_000, { staleWhileRevalidateMs: 40_000 })
    } else {
      body = await getCachedOrCompute(cacheKey, 20_000, computeAnalyticsPayload, {
        staleWhileRevalidateMs: 40_000,
      })
    }

    return NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    console.error('[admin/analytics] error:', err)
    return NextResponse.json({ error: '获取运营数据看板失败' }, { status: 500, headers: PRIVATE_NO_STORE })
  }
}
