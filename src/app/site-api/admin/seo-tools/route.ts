import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { notifyIndexNow } from '@/lib/indexNow'
import { getCurrentUser, getPayloadClient, getPublishedWhere, getServerUrl, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateContentListCache } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import { buildSitemap } from '@/lib/sitemap'
import type { Article, Gallery, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可访问' }, { status: 403, headers: PRIVATE_NO_STORE })
  }

  const rate = checkRateLimit(request, 'admin:seo-tools:get', {
    limit: 60,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  const settings = await getSiteSettings()
  const key = (settings.indexNowKey || '').trim()
  const indexNowConfigured = Boolean(key && /^[A-Za-z0-9-]{8,128}$/.test(key))

  return NextResponse.json(
    {
      ok: true,
      sitemapUrl: `${getServerUrl()}/sitemap.xml`,
      indexNowConfigured,
      seoNoindex: settings.seoNoindex === true,
    },
    { headers: PRIVATE_NO_STORE },
  )
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: PRIVATE_NO_STORE })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可执行此操作' }, { status: 403, headers: PRIVATE_NO_STORE })
  }

  const rate = checkRateLimit(request, 'admin:seo-tools:post', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) =>
      raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {})(
      await request.json().catch(() => null),
    )) as { action?: 'refresh_sitemap' | 'push_indexnow'; scope?: 'latest' | 'all' }

    const payload = await getPayloadClient()

    if (body.action === 'refresh_sitemap') {
      invalidateContentListCache()
      try {
        revalidatePath('/sitemap.xml')
        revalidatePath('/robots.txt')
      } catch {
        // ignore outside request lifecycle
      }
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'refresh_sitemap',
        targetType: 'site-settings',
        targetCount: 1,
        summary: '手动刷新 Sitemap 与 robots.txt 缓存',
      })
      return NextResponse.json(
        { ok: true, message: 'Sitemap 缓存已刷新，下次访问 /sitemap.xml 将生成最新索引' },
        { headers: PRIVATE_NO_STORE },
      )
    }

    if (body.action === 'push_indexnow' || (!body.action && body.scope === 'all')) {
      const settings = await getSiteSettings()
      if (settings.seoNoindex === true) {
        return NextResponse.json(
          { error: '当前已开启全站 noindex，已阻止向搜索引擎推送' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }
      const key = (settings.indexNowKey || '').trim()
      if (!key || !/^[A-Za-z0-9-]{8,128}$/.test(key)) {
        return NextResponse.json(
          { error: '请先填写并保存有效的 IndexNow 密钥（8~128 位字母/数字/连字符）' },
          { status: 400, headers: PRIVATE_NO_STORE },
        )
      }

      const isAllScope = body.scope === 'all'
      let urlsToPush: string[]

      if (isAllScope) {
        const sitemapEntries = await buildSitemap(getServerUrl())
        urlsToPush = Array.from(
          new Set(sitemapEntries.map((entry) => entry.url.trim()).filter(Boolean)),
        ).slice(0, 10_000)
      } else {
        const publishedWhere = getPublishedWhere()
        const [videosRes, galleriesRes, articlesRes] = await Promise.all([
          payload.find({
            collection: 'videos',
            where: publishedWhere,
            sort: '-publishedAt',
            limit: 10,
            depth: 0,
            select: { slug: true } as never,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'galleries',
            where: publishedWhere,
            sort: '-publishedAt',
            limit: 10,
            depth: 0,
            select: { slug: true } as never,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'articles',
            where: publishedWhere,
            sort: '-publishedAt',
            limit: 10,
            depth: 0,
            select: { slug: true } as never,
            overrideAccess: true,
          }),
        ])

        urlsToPush = [
          '/',
          '/videos',
          '/photos',
          '/articles',
          ...(videosRes.docs as Video[]).map((v) => `/videos/${encodeURIComponent(v.slug)}`),
          ...(galleriesRes.docs as Gallery[]).map((g) => `/photos/${encodeURIComponent(g.slug)}`),
          ...(articlesRes.docs as Article[]).map((a) => `/articles/${encodeURIComponent(a.slug)}`),
        ]
      }

      const result = isAllScope
        ? await notifyIndexNow(urlsToPush, payload, { maxUrls: 10_000, timeoutMs: 15_000 })
        : await notifyIndexNow(urlsToPush, payload)

      if (result.pushed > 0) {
        await recordAdminAudit({
          payload,
          operator: user,
          action: 'indexnow_push',
          targetType: 'site-settings',
          targetCount: result.pushed,
          summary: isAllScope
            ? `手动全站推送 ${result.pushed} 条有效 Sitemap URL 至 IndexNow`
            : `手动推送 ${result.pushed} 条最新内容至 IndexNow`,
        })
        return NextResponse.json(
          {
            ok: true,
            scope: isAllScope ? 'all' : 'latest',
            pushed: result.pushed,
            message: isAllScope
              ? `已成功推送全站 ${result.pushed} 条有效链接至 IndexNow`
              : `已成功推送 ${result.pushed} 条最新 URL 至 IndexNow`,
          },
          { headers: PRIVATE_NO_STORE },
        )
      }

      const reasonMap: Record<string, string> = {
        localhost: '当前站点域名为本机/内网地址，IndexNow 仅支持公网域名推送',
        noindex: '当前已开启全站 noindex，已跳过推送',
        no_key: '未检测到有效的 IndexNow 密钥，请先保存设置',
        empty: '暂无可推送的已发布内容',
      }
      const errMsg =
        (result.skipped && reasonMap[result.skipped]) ||
        `IndexNow 推送未成功（${result.skipped || '网络异常'}），请稍后重试`
      return NextResponse.json({ error: errMsg }, { status: 400, headers: PRIVATE_NO_STORE })
    }

    return NextResponse.json({ error: '不支持的操作类型' }, { status: 400, headers: PRIVATE_NO_STORE })
  } catch (err) {
    console.error('[admin/seo-tools] error:', err)
    return NextResponse.json({ error: '操作失败，请稍后重试' }, { status: 500, headers: PRIVATE_NO_STORE })
  }
}
