import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { getCurrentUser, getPayloadClient, getServerUrl } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { createPresignedS3GetUrl, isS3SignedUrlEnabled } from '@/lib/s3Presign'
import {
  forbiddenOriginResponse,
  isBlockedPrivateHostAsync,
  isSameOriginRequest,
} from '@/lib/security'
import type { Article, Gallery, Media, Series, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

type AuditCollection = 'videos' | 'galleries' | 'articles' | 'series'

type AuditIssueItem = {
  collection: AuditCollection
  id: number
  title: string
  status: string
  href: string
  adminUrl: string
  issues: string[]
  categories: Array<'missing_cover' | 'broken_media' | 'missing_source' | 'empty_content' | 'cover_404' | 'missing_seo'>
}

function extractId(rel: unknown): number | null {
  if (typeof rel === 'number' && Number.isInteger(rel) && rel > 0) return rel
  if (rel && typeof rel === 'object' && 'id' in rel) {
    const id = Number((rel as { id?: unknown }).id)
    if (Number.isInteger(id) && id > 0) return id
  }
  return null
}

function hasLexicalContent(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false
  const obj = node as Record<string, unknown>
  if (typeof obj.text === 'string' && obj.text.trim().length > 0) return true
  if (obj.type === 'upload' || obj.type === 'image') return true
  if (obj.root && hasLexicalContent(obj.root)) return true
  if (Array.isArray(obj.children)) {
    return obj.children.some((child) => hasLexicalContent(child))
  }
  return false
}


const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

async function safeProbeRequest(
  initialUrl: string,
  method: 'HEAD' | 'GET',
  extraHeaders?: Record<string, string>,
  maxRedirects = 5,
): Promise<{ res?: Response; blockedError?: string }> {
  let currentUrl = initialUrl
  let initialOrigin = ''
  try {
    initialOrigin = new URL(initialUrl).origin
  } catch {
    return { blockedError: '非法 URL' }
  }

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (hop > 0 && (await isBlockedPrivateHostAsync(currentUrl))) {
      return { blockedError: '重定向至内网地址已拦截' }
    }
    let headers = extraHeaders
    if (headers && 'cookie' in headers) {
      try {
        if (new URL(currentUrl).origin !== initialOrigin) {
          const { cookie: _dropped, ...rest } = headers
          headers = rest
        }
      } catch {
        return { blockedError: '无效的重定向地址' }
      }
    }
    const res = await fetch(currentUrl, {
      method,
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(5_000),
    })
    if (REDIRECT_STATUSES.has(res.status)) {
      const location = res.headers.get('location')
      if (!location) return { res }
      await res.body?.cancel().catch(() => {})
      if (hop === maxRedirects) {
        return { blockedError: '重定向次数过多' }
      }
      try {
        currentUrl = new URL(location, currentUrl).toString()
      } catch {
        return { blockedError: '无效的重定向地址' }
      }
      continue
    }
    return { res }
  }
  return { blockedError: '重定向次数过多' }
}

async function probeImageUrl(
  url: string,
  extraHeaders?: Record<string, string>,
): Promise<{ ok: boolean; status: number | null; error?: string }> {
  if (await isBlockedPrivateHostAsync(url)) {
    return { ok: true, status: null } // 内网/本地开发环境 URL 跳过外网探测避免误报
  }
  try {
    let attempt = await safeProbeRequest(url, 'HEAD', extraHeaders)
    if (attempt.blockedError || !attempt.res) {
      return { ok: false, status: null, error: attempt.blockedError || '请求被拦截' }
    }
    let res = attempt.res
    if (res.status === 405 || res.status === 501) {
      await res.body?.cancel().catch(() => {})
      attempt = await safeProbeRequest(url, 'GET', { ...(extraHeaders || {}), Range: 'bytes=0-0' })
      if (attempt.blockedError || !attempt.res) {
        return { ok: false, status: null, error: attempt.blockedError || '请求被拦截' }
      }
      res = attempt.res
    }
    await res.body?.cancel().catch(() => {})
    if (res.status >= 200 && res.status < 400) {
      return { ok: true, status: res.status }
    }
    return { ok: false, status: res.status, error: `HTTP ${res.status}` }
  } catch (err) {
    return {
      ok: false,
      status: null,
      error: err instanceof Error && err.name === 'TimeoutError' ? '连接超时' : '无法访问',
    }
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return forbiddenOriginResponse()

  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  if (user.role !== 'admin') return NextResponse.json({ error: '仅管理员可执行全站资源巡检' }, { status: 403 })

  const rl = checkRateLimit(request, 'admin:asset-audit', {
    limit: 6,
    windowMs: 60_000,
    keySuffix: `u:${user.id}`,
  })
  if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds)

  let body: { scope?: 'published' | 'all'; checkCoverHttp?: boolean; checkSeoGaps?: boolean } = {}
  try {
    const raw = (await request.json()) as unknown
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      body = raw as { scope?: 'published' | 'all'; checkCoverHttp?: boolean; checkSeoGaps?: boolean }
    }
  } catch {
    body = {}
  }

  const scope = body.scope === 'all' ? 'all' : 'published'
  const checkCoverHttp = Boolean(body.checkCoverHttp)
  const checkSeoGaps = Boolean(body.checkSeoGaps)
  const where = scope === 'published' ? { status: { equals: 'published' } } : undefined

  try {
    const payload = await getPayloadClient()
    const [videosRes, galleriesRes, articlesRes, seriesRes] = await Promise.all([
      payload.find({
        collection: 'videos',
        where,
        limit: 500,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, status: true, coverImage: true, videoUrl: true, sources: true, description: true, seoDescription: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'galleries',
        where,
        limit: 500,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, status: true, coverImage: true, images: true, description: true, seoDescription: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'articles',
        where,
        limit: 500,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, status: true, coverImage: true, content: true, summary: true, seoDescription: true } as never,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'series',
        where,
        limit: 200,
        pagination: false,
        depth: 0,
        select: { title: true, slug: true, status: true, coverImage: true, description: true, videos: true, galleries: true, articles: true } as never,
        overrideAccess: true,
      }),
    ])

    const videos = videosRes.docs as Video[]
    const galleries = galleriesRes.docs as Gallery[]
    const articles = articlesRes.docs as Article[]
    const seriesList = seriesRes.docs as Series[]

    // 收集所有引用的 Media ID 并一次性校验是否存在
    const mediaIds = new Set<number>()
    const addId = (rel: unknown) => {
      const id = extractId(rel)
      if (id) mediaIds.add(id)
    }
    for (const v of videos) addId(v.coverImage)
    for (const g of galleries) {
      addId(g.coverImage)
      for (const row of g.images || []) addId(row?.image)
    }
    for (const a of articles) addId(a.coverImage)
    for (const s of seriesList) addId(s.coverImage)

    const mediaMap = new Map<
      number,
      { url: string | null; filename: string | null; prefix: string | null; accessLevel: string | null }
    >()
    const allIds = Array.from(mediaIds)
    for (let i = 0; i < allIds.length; i += 300) {
      const chunk = allIds.slice(i, i + 300)
      const mRes = await payload.find({
        collection: 'media',
        where: { id: { in: chunk } },
        limit: chunk.length,
        pagination: false,
        depth: 0,
        select: { url: true, sizes: true, filename: true, prefix: true, accessLevel: true } as never,
        overrideAccess: true,
      })
      for (const m of mRes.docs as Array<Media & { prefix?: string | null }>) {
        const useCard = Boolean(m.sizes?.card?.url)
        const url = (useCard ? m.sizes?.card?.url : m.url) || null
        const filename = (useCard ? m.sizes?.card?.filename : m.filename) || m.filename || null
        mediaMap.set(m.id, {
          url,
          filename,
          prefix: typeof m.prefix === 'string' ? m.prefix : null,
          accessLevel: m.accessLevel || null,
        })
      }
    }

    // 可选：对前 60 张独立封面 URL 做并发 HTTP 404 探测
    const baseUrl = getServerUrl()
    const coverHttpStatus = new Map<number, { ok: boolean; error?: string }>()
    let httpProbedCount = 0

    if (checkCoverHttp) {
      const coverMediaIds: number[] = []
      const seenCover = new Set<number>()
      const collectCover = (rel: unknown) => {
        const id = extractId(rel)
        if (!id || seenCover.has(id)) return
        const rec = mediaMap.get(id)
        if (!rec?.url) return
        seenCover.add(id)
        coverMediaIds.push(id)
      }
      for (const v of videos) collectCover(v.coverImage)
      for (const g of galleries) collectCover(g.coverImage)
      for (const a of articles) collectCover(a.coverImage)
      for (const s of seriesList) collectCover(s.coverImage)

      const toProbe = coverMediaIds.slice(0, 60)
      httpProbedCount = toProbe.length
      const CONCURRENCY = 6
      let cursor = 0
      const s3SignedEnabled = isS3SignedUrlEnabled()
      const adminCookie = request.headers.get('cookie') || ''
      const normalizedBase = baseUrl.replace(/\/+$/, '')
      const workers = Array.from({ length: Math.min(CONCURRENCY, toProbe.length) }, async () => {
        while (cursor < toProbe.length) {
          const idx = cursor
          cursor += 1
          const mid = toProbe[idx]
          const rec = mediaMap.get(mid)
          const rawUrl = rec?.url
          if (!rawUrl) continue

          let probeTarget = ''
          let extraHeaders: Record<string, string> | undefined
          if (s3SignedEnabled && rec.filename) {
            const prefix =
              rec.prefix && rec.prefix.trim() ? `${rec.prefix.replace(/^\/+|\/+$/g, '')}/` : ''
            probeTarget = createPresignedS3GetUrl(`${prefix}${rec.filename}`) || ''
          }
          if (!probeTarget) {
            const isRelative = !rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')
            probeTarget = isRelative
              ? `${normalizedBase}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`
              : rawUrl
            const isSameOriginTarget =
              isRelative || probeTarget.startsWith(`${normalizedBase}/`) || probeTarget === normalizedBase
            if (isSameOriginTarget && adminCookie && (rec.accessLevel && rec.accessLevel !== 'public' || rawUrl.includes('/site-api/media/signed/'))) {
              extraHeaders = { cookie: adminCookie }
            }
          }

          const result = await probeImageUrl(probeTarget, extraHeaders)
          coverHttpStatus.set(mid, { ok: result.ok, error: result.error })
        }
      })
      await Promise.all(workers)
    }

    const items: AuditIssueItem[] = []
    const checkCover = (
      coverRel: unknown,
      issues: string[],
      categories: AuditIssueItem['categories'],
    ) => {
      const cid = extractId(coverRel)
      if (!cid) {
        issues.push('缺少封面图')
        categories.push('missing_cover')
        return
      }
      const media = mediaMap.get(cid)
      if (!media || !media.url) {
        issues.push(`封面媒体记录缺失或无文件地址（Media #${cid}）`)
        categories.push('broken_media')
        return
      }
      const probe = coverHttpStatus.get(cid)
      if (probe && !probe.ok) {
        issues.push(`封面链接异常（${probe.error || '404'}）`)
        categories.push('cover_404')
      }
    }

    for (const v of videos) {
      const issues: string[] = []
      const categories: AuditIssueItem['categories'] = []
      checkCover(v.coverImage, issues, categories)
      const hasPrimary = typeof v.videoUrl === 'string' && v.videoUrl.trim().length > 0
      const hasExtra = Array.isArray(v.sources) && v.sources.some((src) => typeof src?.url === 'string' && src.url.trim().length > 0)
      if (!hasPrimary && !hasExtra) {
        issues.push('缺少可播放视频源地址')
        categories.push('missing_source')
      }
      if (checkSeoGaps && !v.seoDescription?.trim() && !v.description?.trim()) {
        issues.push('缺少简介与 SEO 描述')
        categories.push('missing_seo')
      }
      if (issues.length > 0) {
        items.push({
          collection: 'videos',
          id: v.id,
          title: v.title || `视频 #${v.id}`,
          status: v.status || 'draft',
          href: `/videos/${encodeURIComponent(v.slug)}`,
          adminUrl: `/admin/collections/videos/${v.id}`,
          issues,
          categories,
        })
      }
    }

    for (const g of galleries) {
      const issues: string[] = []
      const categories: AuditIssueItem['categories'] = []
      checkCover(g.coverImage, issues, categories)
      const rows = Array.isArray(g.images) ? g.images : []
      if (rows.length === 0) {
        issues.push('图集没有任何图片（空图集）')
        categories.push('empty_content')
      } else {
        let brokenImgs = 0
        for (const row of rows) {
          const mid = extractId(row?.image)
          if (!mid || !mediaMap.get(mid)?.url) brokenImgs += 1
        }
        if (brokenImgs > 0) {
          issues.push(`图集内有 ${brokenImgs} 张图片记录缺失或失效`)
          categories.push('broken_media')
        }
      }
      if (checkSeoGaps && !g.seoDescription?.trim() && !g.description?.trim()) {
        issues.push('缺少简介与 SEO 描述')
        categories.push('missing_seo')
      }
      if (issues.length > 0) {
        items.push({
          collection: 'galleries',
          id: g.id,
          title: g.title || `图集 #${g.id}`,
          status: g.status || 'draft',
          href: `/photos/${encodeURIComponent(g.slug)}`,
          adminUrl: `/admin/collections/galleries/${g.id}`,
          issues,
          categories,
        })
      }
    }

    for (const a of articles) {
      const issues: string[] = []
      const categories: AuditIssueItem['categories'] = []
      checkCover(a.coverImage, issues, categories)
      if (!hasLexicalContent(a.content)) {
        issues.push('文章正文为空')
        categories.push('empty_content')
      }
      if (checkSeoGaps && !a.seoDescription?.trim() && !a.summary?.trim()) {
        issues.push('缺少摘要与 SEO 描述')
        categories.push('missing_seo')
      }
      if (issues.length > 0) {
        items.push({
          collection: 'articles',
          id: a.id,
          title: a.title || `文章 #${a.id}`,
          status: a.status || 'draft',
          href: `/articles/${encodeURIComponent(a.slug)}`,
          adminUrl: `/admin/collections/articles/${a.id}`,
          issues,
          categories,
        })
      }
    }

    for (const s of seriesList) {
      const issues: string[] = []
      const categories: AuditIssueItem['categories'] = []
      checkCover(s.coverImage, issues, categories)
      const totalItems =
        (Array.isArray(s.videos) ? s.videos.length : 0) +
        (Array.isArray(s.galleries) ? s.galleries.length : 0) +
        (Array.isArray(s.articles) ? s.articles.length : 0)
      if (totalItems === 0) {
        issues.push('专题未关联任何作品')
        categories.push('empty_content')
      }
      if (checkSeoGaps && !s.description?.trim()) {
        issues.push('缺少专题简介（SEO 描述）')
        categories.push('missing_seo')
      }
      if (issues.length > 0) {
        items.push({
          collection: 'series',
          id: s.id,
          title: s.title || `专题 #${s.id}`,
          status: s.status || 'draft',
          href: `/series/${encodeURIComponent(s.slug)}`,
          adminUrl: `/admin/collections/series/${s.id}`,
          issues,
          categories,
        })
      }
    }

    const scanned = videos.length + galleries.length + articles.length + seriesList.length
    const summary = {
      scanned,
      issueItems: items.length,
      missingCover: items.filter((i) => i.categories.includes('missing_cover') || i.categories.includes('broken_media')).length,
      missingSourceOrEmpty: items.filter((i) => i.categories.includes('missing_source') || i.categories.includes('empty_content')).length,
      cover404: items.filter((i) => i.categories.includes('cover_404')).length,
      missingSeo: items.filter((i) => i.categories.includes('missing_seo')).length,
      httpProbedCount,
    }

    void recordAdminAudit({
      payload,
      action: 'asset_audit.run',
      operator: user,
      targetType: 'all',
      targetCount: items.length,
      summary: `全站资源巡检（${scope === 'published' ? '仅已发布' : '全部内容'}）：扫描 ${scanned} 条，发现 ${items.length} 条异常`,
    })

    return NextResponse.json(
      { ok: true, scope, checkCoverHttp, checkSeoGaps, summary, items },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    console.error('[admin/asset-audit] error:', err)
    return NextResponse.json({ error: '全站资源巡检失败' }, { status: 500 })
  }
}
