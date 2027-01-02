import type { MetadataRoute } from 'next'

import { getPayloadClient, getPublishedWhere, getServerUrl } from '@/lib/payload'
import { isReservedCategorySlug } from '@/lib/reservedSlugs'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { getCategoryChannelStats, getTagChannelStats } from '@/lib/taxonomyStats'

export const dynamic = 'force-dynamic'

const SITEMAP_CACHE_TTL_MS = 5 * 60 * 1000
const SITEMAP_STALE_MS = 15 * 60 * 1000
const MAX_SITEMAP_URLS = 50_000

type SitemapDoc = {
  slug: string
  updatedAt?: string | null
  author?: number | { id?: number } | null
  noIndex?: boolean | null
}

let lastKnownSitemap: { baseUrl: string; data: MetadataRoute.Sitemap } | null = null

async function forEachSitemapPage(
  collection: 'videos' | 'galleries' | 'articles' | 'categories' | 'tags',
  onlyPublished: boolean,
  maxDocs: number,
  onPage: (docs: SitemapDoc[]) => boolean | void,
): Promise<void> {
  const payload = await getPayloadClient()
  const pageSize = 500
  const maxPages = Math.ceil(maxDocs / pageSize)
  const publishedWhere = onlyPublished ? getPublishedWhere() : undefined
  let page = 1

  while (page <= maxPages) {
    const res = await payload.find({
      collection,
      ...(publishedWhere ? { where: publishedWhere } : {}),
      limit: pageSize,
      page,
      depth: 0,
      select: (onlyPublished
        ? { slug: true, updatedAt: true, author: true, noIndex: true }
        : { slug: true, updatedAt: true, noIndex: true }) as never,
      overrideAccess: true,
    })
    if (res.docs.length > 0) {
      const shouldContinue = onPage(res.docs as SitemapDoc[])
      if (shouldContinue === false) break
    }
    if (!res.hasNextPage) break
    page += 1
  }
}

function extractAuthorId(author: SitemapDoc['author']): number | null {
  if (typeof author === 'number' && Number.isFinite(author) && author > 0) return author
  if (author && typeof author === 'object' && typeof author.id === 'number' && author.id > 0) {
    return author.id
  }
  return null
}

async function buildSitemap(baseUrl: string): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, changeFrequency: 'daily', priority: 1 },
    { url: `${baseUrl}/explore`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${baseUrl}/videos`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${baseUrl}/photos`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${baseUrl}/articles`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${baseUrl}/series`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${baseUrl}/creators`, changeFrequency: 'daily', priority: 0.8 },
    { url: `${baseUrl}/categories`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${baseUrl}/tags`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${baseUrl}/photos/models`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${baseUrl}/videos/models`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${baseUrl}/vip`, changeFrequency: 'weekly', priority: 0.6 },
    { url: `${baseUrl}/about`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${baseUrl}/contact`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${baseUrl}/privacy`, changeFrequency: 'monthly', priority: 0.3 },
    { url: `${baseUrl}/terms`, changeFrequency: 'monthly', priority: 0.3 },
    { url: `${baseUrl}/dmca`, changeFrequency: 'monthly', priority: 0.3 },
  ]
  const staticFallback = entries.slice()

  try {
    const channelLatest: Record<'videos' | 'galleries' | 'articles' | 'series' | 'global', string | undefined> = {
      videos: undefined,
      galleries: undefined,
      articles: undefined,
      series: undefined,
      global: undefined,
    }
    const trackChannelLatest = (
      channel: 'videos' | 'galleries' | 'articles' | 'series',
      updatedAt?: string | null,
    ) => {
      if (!updatedAt) return
      if (!channelLatest[channel] || updatedAt > channelLatest[channel]!) {
        channelLatest[channel] = updatedAt
      }
      if (!channelLatest.global || updatedAt > channelLatest.global) {
        channelLatest.global = updatedAt
      }
    }

    const creatorLatestMap = new Map<number, string | undefined>()
    const recordCreator = (doc: SitemapDoc) => {
      const id = extractAuthorId(doc.author)
      if (!id) return
      const existing = creatorLatestMap.get(id)
      if (!existing || (doc.updatedAt && doc.updatedAt > existing)) {
        creatorLatestMap.set(id, doc.updatedAt || undefined)
      }
    }

    const collectContentEntries = async (
      collection: 'videos' | 'galleries' | 'articles',
      pathPrefix: string,
    ): Promise<MetadataRoute.Sitemap> => {
      const bucket: MetadataRoute.Sitemap = []
      await forEachSitemapPage(collection, true, 15000, (docs) => {
        for (const doc of docs) {
          if (!doc.slug || doc.noIndex === true) continue
          recordCreator(doc)
          trackChannelLatest(collection, doc.updatedAt)
          bucket.push({
            url: `${baseUrl}/${pathPrefix}/${encodeURIComponent(doc.slug)}`,
            lastModified: doc.updatedAt || undefined,
            changeFrequency: 'weekly',
            priority: 0.8,
          })
        }
      })
      return bucket
    }

    // 三大内容频道并行分页扫描，缩短冷启动 Sitemap 生成耗时，再按固定顺序合并并受总上限约束
    const [videoEntries, galleryEntries, articleEntries] = await Promise.all([
      collectContentEntries('videos', 'videos'),
      collectContentEntries('galleries', 'photos'),
      collectContentEntries('articles', 'articles'),
    ])
    for (const bucket of [videoEntries, galleryEntries, articleEntries]) {
      for (const item of bucket) {
        if (entries.length >= MAX_SITEMAP_URLS) break
        entries.push(item)
      }
      if (entries.length >= MAX_SITEMAP_URLS) break
    }

    if (entries.length < MAX_SITEMAP_URLS) {
      const payload = await getPayloadClient()
      const [catStats, tagStats] = await Promise.all([
        getCategoryChannelStats().catch(() => null),
        getTagChannelStats().catch(() => null),
      ])
      const activeCatSlugs = catStats
        ? new Set(catStats.filter((c) => c.total > 0).map((c) => c.slug))
        : null
      const activeTagSlugs = tagStats
        ? new Set(tagStats.filter((t) => t.total > 0).map((t) => t.slug))
        : null
      const seriesEntries: MetadataRoute.Sitemap = []
      const categoryEntries: MetadataRoute.Sitemap = []
      const tagEntries: MetadataRoute.Sitemap = []
      await Promise.all([
        payload
          .find({
            collection: 'series',
            where: { status: { equals: 'published' } },
            limit: 500,
            pagination: false,
            depth: 0,
            select: { slug: true, updatedAt: true, noIndex: true } as never,
            overrideAccess: true,
          })
          .then((seriesRes) => {
            for (const doc of seriesRes.docs as SitemapDoc[]) {
              if (!doc.slug || doc.noIndex === true) continue
              trackChannelLatest('series', doc.updatedAt)
              seriesEntries.push({
                url: `${baseUrl}/series/${encodeURIComponent(doc.slug)}`,
                lastModified: doc.updatedAt || undefined,
                changeFrequency: 'weekly',
                priority: 0.75,
              })
            }
          }),
        forEachSitemapPage('categories', false, 1000, (docs) => {
          for (const doc of docs) {
            if (!doc.slug || doc.noIndex === true || isReservedCategorySlug(doc.slug)) continue
            if (activeCatSlugs && !activeCatSlugs.has(doc.slug)) continue
            categoryEntries.push({
              url: `${baseUrl}/${encodeURIComponent(doc.slug)}`,
              lastModified: doc.updatedAt || undefined,
              changeFrequency: 'weekly',
              priority: 0.6,
            })
          }
        }),
        forEachSitemapPage('tags', false, 3000, (docs) => {
          for (const doc of docs) {
            if (!doc.slug || doc.noIndex === true) continue
            if (activeTagSlugs && !activeTagSlugs.has(doc.slug)) continue
            tagEntries.push({
              url: `${baseUrl}/tags/${encodeURIComponent(doc.slug)}`,
              lastModified: doc.updatedAt || undefined,
              changeFrequency: 'weekly',
              priority: 0.6,
            })
          }
        }),
      ])
      for (const item of [...seriesEntries, ...categoryEntries, ...tagEntries]) {
        if (entries.length >= MAX_SITEMAP_URLS) break
        entries.push(item)
      }
    }

    for (const [authorId, lastModified] of creatorLatestMap.entries()) {
      if (entries.length >= MAX_SITEMAP_URLS) break
      entries.push({
        url: `${baseUrl}/r/${authorId}`,
        lastModified,
        changeFrequency: 'weekly',
        priority: 0.6,
      })
    }

    // 将真实最新内容更新时间回填至首页与各频道入口，提升搜索引擎抓取鲜度信号
    const channelLastModMap: Record<string, string | undefined> = {
      [`${baseUrl}/`]: channelLatest.global,
      [`${baseUrl}/explore`]: channelLatest.global,
      [`${baseUrl}/videos`]: channelLatest.videos,
      [`${baseUrl}/videos/models`]: channelLatest.videos,
      [`${baseUrl}/photos`]: channelLatest.galleries,
      [`${baseUrl}/photos/models`]: channelLatest.galleries,
      [`${baseUrl}/articles`]: channelLatest.articles,
      [`${baseUrl}/series`]: channelLatest.series,
      [`${baseUrl}/creators`]: channelLatest.global,
    }
    for (let i = 0; i < staticFallback.length; i += 1) {
      const lm = channelLastModMap[entries[i].url]
      if (lm) entries[i].lastModified = lm
    }

    lastKnownSitemap = { baseUrl, data: entries }
    return entries
  } catch {
    return lastKnownSitemap && lastKnownSitemap.baseUrl === baseUrl ? lastKnownSitemap.data : staticFallback
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getServerUrl()
  return getCachedOrCompute(
    `content:sitemap:${baseUrl}`,
    SITEMAP_CACHE_TTL_MS,
    () => buildSitemap(baseUrl),
    { staleWhileRevalidateMs: SITEMAP_STALE_MS },
  )
}
