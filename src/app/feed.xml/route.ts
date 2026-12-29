import { NextResponse } from 'next/server'

import { getMediaUrl, getPayloadClient, getPublishedWhere, getServerUrl, getSiteSettings, resolveAccessLevel } from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { isProtectedMediaDoc, isProtectedMediaUrl, toAbsoluteUrl } from '@/lib/seo'
import type { Article, Gallery, Media, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

const FEED_CACHE_TTL_MS = 5 * 60 * 1000
const FEED_STALE_MS = 15 * 60 * 1000

let lastKnownFeed: { baseUrl: string; xml: string } | null = null

function escapeXml(raw: string): string {
  // 剔除 XML 1.0 非法控制字符，避免单条内容异常导致整个 RSS Feed 解析失败
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

type FeedItem = {
  title: string
  link: string
  guid: string
  description: string
  category: string
  pubDateMs: number
  coverMediaId: number | null
  imageUrl?: string | null
  imageMime?: string | null
}

function extractMediaId(ref: unknown): number | null {
  if (typeof ref === 'number' && Number.isInteger(ref) && ref > 0) return ref
  if (ref && typeof ref === 'object' && 'id' in ref) {
    const id = Number((ref as { id?: unknown }).id)
    if (Number.isInteger(id) && id > 0) return id
  }
  return null
}

function inferImageMime(url: string, fallback?: string | null): string {
  if (fallback && /^image\/[a-z0-9.+-]+$/i.test(fallback)) return fallback
  const lower = url.toLowerCase().split('?')[0]
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.avif')) return 'image/avif'
  if (lower.endsWith('.gif')) return 'image/gif'
  return 'image/jpeg'
}

async function buildFeedXml(baseUrl: string): Promise<string> {
  const [payload, settings] = await Promise.all([getPayloadClient(), getSiteSettings()])
  const publishedWhere = getPublishedWhere()

  const [videosRes, galleriesRes, articlesRes] = await Promise.all([
    payload.find({
      collection: 'videos',
      where: publishedWhere,
      sort: '-publishedAt',
      limit: 15,
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, description: true, coverImage: true, publishedAt: true, createdAt: true } as never,
    }),
    payload.find({
      collection: 'galleries',
      where: publishedWhere,
      sort: '-publishedAt',
      limit: 15,
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, description: true, galleryType: true, accessLevel: true, isVip: true, freePreviewCount: true, coverImage: true, images: true, publishedAt: true, createdAt: true } as never,
    }),
    payload.find({
      collection: 'articles',
      where: publishedWhere,
      sort: '-publishedAt',
      limit: 15,
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, summary: true, coverImage: true, publishedAt: true, createdAt: true } as never,
    }),
  ])

  const items: FeedItem[] = []

  for (const v of videosRes.docs as Video[]) {
    const link = `${baseUrl}/videos/${encodeURIComponent(v.slug)}`
    items.push({
      title: v.title,
      link,
      guid: link,
      description: v.description || `观看视频：${v.title}`,
      category: '视频',
      pubDateMs: new Date(v.publishedAt || v.createdAt || Date.now()).getTime(),
      coverMediaId: extractMediaId(v.coverImage),
    })
  }

  for (const g of galleriesRes.docs as Gallery[]) {
    const link = `${baseUrl}/galleries/${encodeURIComponent(g.slug)}`
    const allowFallbackPreview =
      resolveAccessLevel(g) === 'public' || Number(g.freePreviewCount ?? 2) > 0
    const fallbackImageRef = allowFallbackPreview ? g.images?.[0]?.image : null
    items.push({
      title: g.title,
      link,
      guid: link,
      description: g.description || `浏览图集：${g.title}`,
      category: g.galleryType === 'portrait' ? '写真' : '图集',
      pubDateMs: new Date(g.publishedAt || g.createdAt || Date.now()).getTime(),
      coverMediaId: extractMediaId(g.coverImage) ?? extractMediaId(fallbackImageRef),
    })
  }

  for (const a of articlesRes.docs as Article[]) {
    const link = `${baseUrl}/articles/${encodeURIComponent(a.slug)}`
    items.push({
      title: a.title,
      link,
      guid: link,
      description: a.summary || `阅读文章：${a.title}`,
      category: '文章',
      pubDateMs: new Date(a.publishedAt || a.createdAt || Date.now()).getTime(),
      coverMediaId: extractMediaId(a.coverImage),
    })
  }

  items.sort((a, b) => b.pubDateMs - a.pubDateMs)
  const topItems = items.slice(0, 30)

  const coverIds = Array.from(
    new Set(topItems.map((i) => i.coverMediaId).filter((id): id is number => Boolean(id))),
  )
  if (coverIds.length > 0) {
    try {
      const mediaRes = await payload.find({
        collection: 'media',
        where: { id: { in: coverIds } },
        limit: coverIds.length,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      })
      const mediaMap = new Map<number, Media>()
      for (const m of mediaRes.docs as Media[]) {
        mediaMap.set(m.id, m)
      }
      for (const item of topItems) {
        if (!item.coverMediaId) continue
        const media = mediaMap.get(item.coverMediaId)
        if (!media || isProtectedMediaDoc(media)) continue
        const rawCover = getMediaUrl(media, 'card') || getMediaUrl(media, 'large') || getMediaUrl(media, 'original')
        const absCover = !isProtectedMediaUrl(rawCover) ? toAbsoluteUrl(rawCover, baseUrl) : null
        if (absCover) {
          item.imageUrl = absCover
          item.imageMime = inferImageMime(absCover, media.sizes?.card?.mimeType || media.mimeType)
        }
      }
    } catch {
      // 封面查询降级忽略，不影响 RSS 主体输出
    }
  }

  const siteName = settings.siteName || 'DCLILI'
  const siteDesc = settings.siteTagline || '视频、高清图集与深度文章综合内容平台'
  const lastBuildDate = new Date(topItems[0]?.pubDateMs || Date.now()).toUTCString()

  const itemsXml = topItems
    .map((item) => {
      const pubDate = new Date(Number.isFinite(item.pubDateMs) ? item.pubDateMs : Date.now()).toUTCString()
      const mediaLines = item.imageUrl
        ? [
            `      <enclosure url="${escapeXml(item.imageUrl)}" length="0" type="${escapeXml(item.imageMime || 'image/jpeg')}" />`,
            `      <media:thumbnail url="${escapeXml(item.imageUrl)}" />`,
          ]
        : []
      return [
        '    <item>',
        `      <title>${escapeXml(item.title)}</title>`,
        `      <link>${escapeXml(item.link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(item.guid)}</guid>`,
        `      <description>${escapeXml(item.description)}</description>`,
        `      <category>${escapeXml(item.category)}</category>`,
        `      <pubDate>${pubDate}</pubDate>`,
        ...mediaLines,
        '    </item>',
      ].join('\n')
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${escapeXml(siteName)}</title>
    <link>${escapeXml(`${baseUrl}/`)}</link>
    <description>${escapeXml(siteDesc)}</description>
    <language>zh-CN</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    <atom:link href="${escapeXml(`${baseUrl}/feed.xml`)}" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>`
}

function makeFeedResponse(xml: string) {
  return new NextResponse(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
    },
  })
}

export async function GET() {
  const baseUrl = getServerUrl()
  try {
    const xml = await getCachedOrCompute(
      `content:feed:${baseUrl}`,
      FEED_CACHE_TTL_MS,
      async () => {
        const generated = await buildFeedXml(baseUrl)
        lastKnownFeed = { baseUrl, xml: generated }
        return generated
      },
      { staleWhileRevalidateMs: FEED_STALE_MS },
    )
    return makeFeedResponse(xml)
  } catch (error) {
    console.error('[feed.xml] 生成失败:', error)
    if (lastKnownFeed && lastKnownFeed.baseUrl === baseUrl) {
      return makeFeedResponse(lastKnownFeed.xml)
    }
    return NextResponse.json(
      { error: 'RSS 订阅源生成失败' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
