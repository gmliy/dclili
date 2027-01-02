import type { Where } from 'payload'
import { NextResponse } from 'next/server'

import { getCachedCategories, getCurrentUser, getDisplayName, getPayloadClient, getPublishedWhere } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { extractReportContactEmail, maskEmailAddress } from '@/lib/reportLabels'
import { getCachedOrCompute, setCachedValue } from '@/lib/runtimeCache'
import type { Article, Comment, Gallery, Order, Report, User, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

async function getPaidOrderStats(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
): Promise<{ paidOrders: number; revenueCnyCents: number; revenueUsdCents: number }> {
  const dbWithPool = payload.db as {
    pool?: {
      query: (
        sql: string,
        params: unknown[],
      ) => Promise<{ rows?: Array<{ currency?: string; cnt?: string | number; total?: string | number }> }>
    }
  }
  if (dbWithPool?.pool?.query) {
    try {
      const sql =
        'SELECT "currency", COUNT(*)::bigint AS "cnt", COALESCE(SUM("amount_cents"), 0)::bigint AS "total" FROM "orders" WHERE "status" = $1 GROUP BY "currency"'
      const result = await dbWithPool.pool.query(sql, ['paid'])
      let paidOrders = 0
      let revenueCnyCents = 0
      let revenueUsdCents = 0
      for (const row of result.rows || []) {
        const cnt = Number(row.cnt ?? 0)
        const total = Number(row.total ?? 0)
        if (Number.isFinite(cnt)) paidOrders += cnt
        if (Number.isFinite(total)) {
          if (row.currency === 'USD') revenueUsdCents += total
          else revenueCnyCents += total
        }
      }
      return { paidOrders, revenueCnyCents, revenueUsdCents }
    } catch {
      // 底层直连异常时降级到 Payload 分页汇总
    }
  }

  let paidOrders = 0
  let revenueCnyCents = 0
  let revenueUsdCents = 0
  let page = 1
  while (page <= 50) {
    const res = await payload.find({
      collection: 'orders',
      where: { status: { equals: 'paid' } },
      limit: 500,
      page,
      depth: 0,
      select: { amountCents: true, currency: true } as never,
      overrideAccess: true,
    })
    paidOrders = res.totalDocs
    for (const order of res.docs as Order[]) {
      const amount = Number(order.amountCents ?? 0)
      if (!Number.isFinite(amount)) continue
      if (order.currency === 'USD') revenueUsdCents += amount
      else revenueCnyCents += amount
    }
    if (!res.hasNextPage) break
    page += 1
  }
  return { paidOrders, revenueCnyCents, revenueUsdCents }
}

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (user.role !== 'admin') {
    return NextResponse.json(
      { error: '仅管理员可访问运营数据' },
      { status: 403, headers: PRIVATE_NO_STORE },
    )
  }

  try {
    const reqUrl = new URL(request.url)
    const forceFresh = reqUrl.searchParams.get('fresh') === '1'
    const rate = checkRateLimit(request, forceFresh ? 'admin:overview:fresh' : 'admin:overview:get', {
      limit: forceFresh ? 20 : 60,
      windowMs: 10 * 60 * 1000,
      keySuffix: `u:${user.id}`,
    })
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds)
    }
    const computeOverview = async () => {
    const payload = await getPayloadClient()
    const nowIso = new Date().toISOString()
    const publishedWhere = getPublishedWhere(nowIso)
    const scheduledWhere: Where = {
      and: [
        { status: { equals: 'published' } },
        { publishedAt: { greater_than: nowIso } },
      ],
    }

    const [
      usersCount,
      vipCount,
      videosCount,
      galleriesCount,
      articlesCount,
      scheduledVideosCount,
      scheduledGalleriesCount,
      scheduledArticlesCount,
      draftVideosRes,
      draftGalleriesRes,
      draftArticlesRes,
      pendingCommentsRes,
      pendingReportsRes,
      handledReportsRes,
      reportAuditRes,
      paidOrderStats,
      categoriesRes,
    ] = await Promise.all([
      payload.count({ collection: 'users', overrideAccess: true }),
      payload.count({
        collection: 'users',
        where: {
          and: [
            { role: { equals: 'vip' } },
            {
              or: [
                { vipExpiresAt: { exists: false } },
                { vipExpiresAt: { greater_than: nowIso } },
              ],
            },
          ],
        },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'videos',
        where: publishedWhere,
        overrideAccess: true,
      }),
      payload.count({
        collection: 'galleries',
        where: publishedWhere,
        overrideAccess: true,
      }),
      payload.count({
        collection: 'articles',
        where: publishedWhere,
        overrideAccess: true,
      }),
      payload.count({
        collection: 'videos',
        where: scheduledWhere,
        overrideAccess: true,
      }),
      payload.count({
        collection: 'galleries',
        where: scheduledWhere,
        overrideAccess: true,
      }),
      payload.count({
        collection: 'articles',
        where: scheduledWhere,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'videos',
        where: { status: { equals: 'draft' } },
        sort: '-createdAt',
        limit: 30,
        depth: 1,
        select: {
          title: true,
          slug: true,
          quality: true,
          duration: true,
          author: true,
          createdAt: true,
        } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'galleries',
        where: { status: { equals: 'draft' } },
        sort: '-createdAt',
        limit: 30,
        depth: 1,
        select: {
          title: true,
          slug: true,
          galleryType: true,
          imageCount: true,
          author: true,
          createdAt: true,
        } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'articles',
        where: { status: { equals: 'draft' } },
        sort: '-createdAt',
        limit: 30,
        depth: 1,
        select: {
          title: true,
          slug: true,
          summary: true,
          author: true,
          createdAt: true,
        } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'comments',
        where: { approved: { equals: false } },
        sort: '-createdAt',
        limit: 50,
        depth: 1,
        select: {
          targetType: true,
          targetId: true,
          content: true,
          user: true,
          createdAt: true,
        } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'reports',
        where: { status: { equals: 'pending' } },
        sort: '-createdAt',
        limit: 50,
        depth: 1,
        select: {
          targetType: true,
          targetId: true,
          reason: true,
          details: true,
          reporter: true,
          createdAt: true,
        } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'reports',
        where: { status: { in: ['resolved', 'dismissed'] } },
        sort: '-updatedAt',
        limit: 50,
        depth: 1,
        select: {
          targetType: true,
          targetId: true,
          reason: true,
          details: true,
          status: true,
          reporter: true,
          createdAt: true,
          updatedAt: true,
        } as never,
        overrideAccess: true,
      }),
      payload
        .find({
          collection: 'admin-audit-logs',
          where: { action: { in: ['moderate_report_resolve', 'moderate_report_dismiss'] } },
          sort: '-createdAt',
          limit: 100,
          pagination: false,
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => ({ docs: [] })),
      getPaidOrderStats(payload),
      getCachedCategories(),
    ])

    const { paidOrders, revenueCnyCents, revenueUsdCents } = paidOrderStats

    const drafts = [
      ...(draftVideosRes.docs as Video[]).map((v) => ({
        id: v.id,
        type: 'videos' as const,
        title: v.title,
        slug: v.slug,
        meta: `${v.quality || '1080P'}${v.duration ? ` · ${v.duration}` : ''}`,
        authorName: getDisplayName(v.author as User | number | null),
        createdAt: v.createdAt,
        adminUrl: `/admin/collections/videos/${v.id}`,
      })),
      ...(draftGalleriesRes.docs as Gallery[]).map((g) => ({
        id: g.id,
        type: 'galleries' as const,
        title: g.title,
        slug: g.slug,
        meta: `${g.galleryType === 'portrait' ? '人像写真' : '精选图集'} · ${typeof g.imageCount === 'number' ? g.imageCount : Array.isArray(g.images) ? g.images.length : 0} 张`,
        authorName: getDisplayName(g.author as User | number | null),
        createdAt: g.createdAt,
        adminUrl: `/admin/collections/galleries/${g.id}`,
      })),
      ...(draftArticlesRes.docs as Article[]).map((a) => ({
        id: a.id,
        type: 'articles' as const,
        title: a.title,
        slug: a.slug,
        meta: a.summary ? a.summary.slice(0, 48) : '文章草稿',
        authorName: getDisplayName(a.author as User | number | null),
        createdAt: a.createdAt,
        adminUrl: `/admin/collections/articles/${a.id}`,
      })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

    const pendingComments = (pendingCommentsRes.docs as Comment[]).map((c) => ({
      id: c.id,
      targetType: c.targetType,
      targetId: c.targetId,
      content: c.content,
      authorName: getDisplayName(c.user as User | number | null),
      createdAt: c.createdAt,
      adminUrl: `/admin/collections/comments/${c.id}`,
    }))

    const pendingReports = (pendingReportsRes.docs as Report[]).map((r) => {
      const reporterObj = r.reporter && typeof r.reporter === 'object' ? (r.reporter as User) : null
      const reporterId = reporterObj
        ? reporterObj.id
        : typeof r.reporter === 'number'
          ? r.reporter
          : null
      const contactEmail = extractReportContactEmail(r.details, reporterObj?.email)
      return {
        id: r.id,
        targetType: r.targetType,
        targetId: r.targetId,
        reason: r.reason,
        details: r.details || '',
        reporterId,
        reporterName: r.reporter ? getDisplayName(r.reporter as User | number | null) : '访客',
        contactEmail,
        maskedContactEmail: contactEmail ? maskEmailAddress(contactEmail) : null,
        createdAt: r.createdAt,
        adminUrl: `/admin/collections/reports/${r.id}`,
        targetAdminUrl: r.targetId > 0 ? `/admin/collections/${r.targetType}/${r.targetId}` : '',
      }
    })

    const reportNoteMap = new Map<number, { note: string; operatorEmail: string; handledAt: string }>()
    for (const log of (reportAuditRes.docs || []) as Array<{
      summary?: string
      details?: string | null
      operatorEmail?: string | null
      createdAt?: string
    }>) {
      let parsedReportId: number | null = null
      let parsedNote = ''
      if (log.details) {
        try {
          const obj = JSON.parse(log.details) as { reportId?: number; reportIds?: number[]; note?: string }
          if (typeof obj.note === 'string') parsedNote = obj.note
          if (typeof obj.reportId === 'number') parsedReportId = obj.reportId
          if (Array.isArray(obj.reportIds)) {
            for (const rid of obj.reportIds) {
              if (!reportNoteMap.has(rid)) {
                reportNoteMap.set(rid, {
                  note: parsedNote,
                  operatorEmail: log.operatorEmail || 'admin',
                  handledAt: log.createdAt || '',
                })
              }
            }
          }
        } catch {
          // ignore non-json
        }
      }
      if (!parsedReportId && log.summary) {
        const m = log.summary.match(/#(\d+)/)
        if (m) parsedReportId = Number(m[1])
      }
      if (parsedReportId && !reportNoteMap.has(parsedReportId)) {
        reportNoteMap.set(parsedReportId, {
          note: parsedNote,
          operatorEmail: log.operatorEmail || 'admin',
          handledAt: log.createdAt || '',
        })
      }
    }

    const handledReports = (handledReportsRes.docs as Report[]).map((r) => {
      const meta = reportNoteMap.get(r.id)
      const reporterId =
        r.reporter && typeof r.reporter === 'object'
          ? r.reporter.id
          : typeof r.reporter === 'number'
            ? r.reporter
            : null
      return {
        id: r.id,
        targetType: r.targetType,
        targetId: r.targetId,
        reason: r.reason,
        details: r.details || '',
        status: r.status === 'dismissed' ? ('dismissed' as const) : ('resolved' as const),
        reporterId,
        reporterName: r.reporter ? getDisplayName(r.reporter as User | number | null) : '访客',
        createdAt: r.createdAt,
        updatedAt: r.updatedAt || r.createdAt,
        handledNote: meta?.note || '',
        handledBy: meta?.operatorEmail || '',
        adminUrl: `/admin/collections/reports/${r.id}`,
        targetAdminUrl: r.targetId > 0 ? `/admin/collections/${r.targetType}/${r.targetId}` : '',
      }
    })

    const categories = categoriesRes.map((cat) => ({
      id: cat.id,
      name: cat.name || String(cat.id),
    }))

    return {
      ok: true,
      stats: {
        users: usersCount.totalDocs,
        activeVips: vipCount.totalDocs,
        videos: videosCount.totalDocs,
        galleries: galleriesCount.totalDocs,
        articles: articlesCount.totalDocs,
        scheduledTotal:
          scheduledVideosCount.totalDocs +
          scheduledGalleriesCount.totalDocs +
          scheduledArticlesCount.totalDocs,
        pendingDrafts:
          draftVideosRes.totalDocs + draftGalleriesRes.totalDocs + draftArticlesRes.totalDocs,
        pendingComments: pendingCommentsRes.totalDocs,
        pendingReports: pendingReportsRes.totalDocs,
        paidOrders,
        revenueCnyCents,
        revenueUsdCents,
      },
      drafts,
      pendingComments,
      pendingReports,
      handledReports,
      categories,
    }
    }

    let overviewData
    if (forceFresh) {
      overviewData = await computeOverview()
      setCachedValue('admin:overview', overviewData, 15_000, { staleWhileRevalidateMs: 30_000 })
    } else {
      overviewData = await getCachedOrCompute('admin:overview', 15_000, computeOverview, {
        staleWhileRevalidateMs: 30_000,
      })
    }

    return NextResponse.json(overviewData, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    console.error('[admin/overview] error:', err)
    return NextResponse.json({ error: '获取运营概览数据失败' }, { status: 500, headers: PRIVATE_NO_STORE })
  }
}
