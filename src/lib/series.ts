import {
  fetchArticlesForList,
  fetchGalleriesForList,
  fetchVideosForList,
  getMediaUrl,
  getPayloadClient,
  getPublishedWhere,
  isDocScheduledForFuture,
} from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import type { Article, Gallery, Media, Series, TargetCollection, Video } from '@/payload-types'

type SeriesSummaryItem = {
  id: number
  title: string
  slug: string
  description: string
  coverUrl: string | null
  featured: boolean
  videoCount: number
  galleryCount: number
  articleCount: number
  totalCount: number
  updatedAt: string
}

type SeriesMemberEntry = {
  type: TargetCollection
  id: number
  title: string
  slug: string
  href: string
}

export type RelatedSeriesBlock = {
  id: number
  title: string
  slug: string
  description: string
  items: SeriesMemberEntry[]
}

function isPublishedDoc(doc: unknown): boolean {
  if (!doc || typeof doc !== 'object') return false
  const d = doc as { status?: string; publishedAt?: string | null }
  return d.status === 'published' && !isDocScheduledForFuture(d)
}

function extractRelationIds(list: unknown): number[] {
  if (!Array.isArray(list)) return []
  const ids: number[] = []
  for (const item of list) {
    const id =
      typeof item === 'number'
        ? item
        : item && typeof item === 'object' && 'id' in item
          ? Number((item as { id?: unknown }).id)
          : NaN
    if (Number.isInteger(id) && id > 0 && !ids.includes(id)) {
      ids.push(id)
    }
  }
  return ids
}

function extractSingleId(ref: unknown): number | null {
  if (typeof ref === 'number' && Number.isInteger(ref) && ref > 0) return ref
  if (ref && typeof ref === 'object' && 'id' in ref) {
    const id = Number((ref as { id?: unknown }).id)
    if (Number.isInteger(id) && id > 0) return id
  }
  return null
}

type SlimContentDoc = {
  id: number
  title?: string
  slug?: string
  status?: string
  publishedAt?: string | null
}

export async function fetchPublishedSeriesList(limit = 24): Promise<SeriesSummaryItem[]> {
  return getCachedOrCompute(
    `content:series:list:${limit}`,
    60_000,
    async () => {
      const payload = await getPayloadClient()
      // depth:0 避免将专题下所有图集的完整 images[] 数组和文章完整富文本 JSON 拉入内存
      const res = await payload.find({
        collection: 'series',
        where: { status: { equals: 'published' } },
        sort: ['-featured', 'sortOrder', '-updatedAt'],
        limit,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      })
      const docs = res.docs as Series[]
      if (docs.length === 0) return []

      const coverIds = new Set<number>()
      const videoIds = new Set<number>()
      const galleryIds = new Set<number>()
      const articleIds = new Set<number>()

      for (const s of docs) {
        const cid = extractSingleId(s.coverImage)
        if (cid) coverIds.add(cid)
        for (const id of extractRelationIds(s.videos)) videoIds.add(id)
        for (const id of extractRelationIds(s.galleries)) galleryIds.add(id)
        for (const id of extractRelationIds(s.articles)) articleIds.add(id)
      }

      const publishedWhere = getPublishedWhere()
      const [coversRes, videosRes, galleriesRes, articlesRes] = await Promise.all([
        coverIds.size > 0
          ? payload.find({
              collection: 'media',
              where: { id: { in: Array.from(coverIds) } },
              limit: coverIds.size,
              pagination: false,
              depth: 0,
              overrideAccess: true,
            })
          : Promise.resolve({ docs: [] as Media[] }),
        videoIds.size > 0
          ? payload.find({
              collection: 'videos',
              where: { and: [{ id: { in: Array.from(videoIds) } }, publishedWhere] },
              limit: videoIds.size,
              pagination: false,
              depth: 0,
              select: { status: true, publishedAt: true } as never,
              overrideAccess: true,
            })
          : Promise.resolve({ docs: [] as SlimContentDoc[] }),
        galleryIds.size > 0
          ? payload.find({
              collection: 'galleries',
              where: { and: [{ id: { in: Array.from(galleryIds) } }, publishedWhere] },
              limit: galleryIds.size,
              pagination: false,
              depth: 0,
              select: { status: true, publishedAt: true } as never,
              overrideAccess: true,
            })
          : Promise.resolve({ docs: [] as SlimContentDoc[] }),
        articleIds.size > 0
          ? payload.find({
              collection: 'articles',
              where: { and: [{ id: { in: Array.from(articleIds) } }, publishedWhere] },
              limit: articleIds.size,
              pagination: false,
              depth: 0,
              select: { status: true, publishedAt: true } as never,
              overrideAccess: true,
            })
          : Promise.resolve({ docs: [] as SlimContentDoc[] }),
      ])

      const coverMap = new Map((coversRes.docs as Media[]).map((m) => [m.id, m]))
      const pubVideoSet = new Set(
        (videosRes.docs as SlimContentDoc[]).filter(isPublishedDoc).map((d) => d.id),
      )
      const pubGallerySet = new Set(
        (galleriesRes.docs as SlimContentDoc[]).filter(isPublishedDoc).map((d) => d.id),
      )
      const pubArticleSet = new Set(
        (articlesRes.docs as SlimContentDoc[]).filter(isPublishedDoc).map((d) => d.id),
      )

      return docs.map((s) => {
        const coverId = extractSingleId(s.coverImage)
        const coverMedia = coverId ? coverMap.get(coverId) ?? null : null
        const videoCount = extractRelationIds(s.videos).filter((id) => pubVideoSet.has(id)).length
        const galleryCount = extractRelationIds(s.galleries).filter((id) => pubGallerySet.has(id)).length
        const articleCount = extractRelationIds(s.articles).filter((id) => pubArticleSet.has(id)).length
        return {
          id: s.id,
          title: s.title,
          slug: s.slug,
          description: s.description || '',
          coverUrl: getMediaUrl(coverMedia, 'card') || getMediaUrl(coverMedia, 'thumbnail'),
          featured: Boolean(s.featured),
          videoCount,
          galleryCount,
          articleCount,
          totalCount: videoCount + galleryCount + articleCount,
          updatedAt: s.updatedAt,
        }
      })
    },
    { staleWhileRevalidateMs: 120_000 },
  )
}

export async function fetchSeriesBySlug(slug: string): Promise<{
  series: Series
  videos: Video[]
  galleries: Gallery[]
  articles: Article[]
} | null> {
  const normalized = slug.trim()
  if (!normalized) return null

  return getCachedOrCompute(
    `content:series:detail:${normalized}`,
    60_000,
    async () => {
      const payload = await getPayloadClient()
      const res = await payload.find({
        collection: 'series',
        where: {
          and: [{ slug: { equals: normalized } }, { status: { equals: 'published' } }],
        },
        limit: 1,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      })
      const series = res.docs[0] as Series | undefined
      if (!series) return null

      const coverId = extractSingleId(series.coverImage)
      const videoIds = extractRelationIds(series.videos)
      const galleryIds = extractRelationIds(series.galleries)
      const articleIds = extractRelationIds(series.articles)
      const publishedWhere = getPublishedWhere()

      // 使用精简列表字段投影并发查询，避免将图集内所有原图 Media 对象或文章正文全部拉入内存
      const [coverMedia, videosRes, galleriesRes, articlesRes] = await Promise.all([
        coverId
          ? payload
              .findByID({ collection: 'media', id: coverId, depth: 0, overrideAccess: true })
              .catch(() => null)
          : Promise.resolve(null),
        videoIds.length > 0
          ? fetchVideosForList({
              where: { and: [{ id: { in: videoIds } }, publishedWhere] },
              limit: videoIds.length,
              pagination: false,
            })
          : Promise.resolve({ docs: [] as Video[] }),
        galleryIds.length > 0
          ? fetchGalleriesForList({
              where: { and: [{ id: { in: galleryIds } }, publishedWhere] },
              limit: galleryIds.length,
              pagination: false,
            })
          : Promise.resolve({ docs: [] as Gallery[] }),
        articleIds.length > 0
          ? fetchArticlesForList({
              where: { and: [{ id: { in: articleIds } }, publishedWhere] },
              limit: articleIds.length,
              pagination: false,
            })
          : Promise.resolve({ docs: [] as Article[] }),
      ])

      if (coverMedia) {
        series.coverImage = coverMedia as Media
      }

      const videoMap = new Map((videosRes.docs as Video[]).map((v) => [v.id, v]))
      const galleryMap = new Map((galleriesRes.docs as Gallery[]).map((g) => [g.id, g]))
      const articleMap = new Map((articlesRes.docs as Article[]).map((a) => [a.id, a]))

      const videos = videoIds.map((id) => videoMap.get(id)).filter((v): v is Video => Boolean(v))
      const galleries = galleryIds.map((id) => galleryMap.get(id)).filter((g): g is Gallery => Boolean(g))
      const articles = articleIds.map((id) => articleMap.get(id)).filter((a): a is Article => Boolean(a))

      return { series, videos, galleries, articles }
    },
    { staleWhileRevalidateMs: 120_000 },
  )
}

export async function fetchSeriesContainingItem(
  collection: TargetCollection,
  itemId: number,
): Promise<RelatedSeriesBlock[]> {
  return getCachedOrCompute(
    `content:series:by-item:${collection}:${itemId}`,
    60_000,
    async () => {
      const payload = await getPayloadClient()
      // depth:0 + 轻量 select 投影，避免详情页因专题关联把大量图集图片数组和文章正文拉入内存
      const res = await payload.find({
        collection: 'series',
        where: {
          and: [
            { status: { equals: 'published' } },
            { [collection]: { in: [itemId] } },
          ],
        } as never,
        sort: ['-featured', 'sortOrder', '-updatedAt'],
        limit: 3,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      })

      const docs = res.docs as Series[]
      if (docs.length === 0) return []

      const videoIds = new Set<number>()
      const galleryIds = new Set<number>()
      const articleIds = new Set<number>()
      for (const s of docs) {
        for (const id of extractRelationIds(s.videos)) videoIds.add(id)
        for (const id of extractRelationIds(s.galleries)) galleryIds.add(id)
        for (const id of extractRelationIds(s.articles)) articleIds.add(id)
      }

      const publishedWhere = getPublishedWhere()
      const [videosRes, galleriesRes, articlesRes] = await Promise.all([
        videoIds.size > 0
          ? payload.find({
              collection: 'videos',
              where: { and: [{ id: { in: Array.from(videoIds) } }, publishedWhere] },
              limit: videoIds.size,
              pagination: false,
              depth: 0,
              select: { title: true, slug: true, status: true, publishedAt: true } as never,
              overrideAccess: true,
            })
          : Promise.resolve({ docs: [] as SlimContentDoc[] }),
        galleryIds.size > 0
          ? payload.find({
              collection: 'galleries',
              where: { and: [{ id: { in: Array.from(galleryIds) } }, publishedWhere] },
              limit: galleryIds.size,
              pagination: false,
              depth: 0,
              select: { title: true, slug: true, status: true, publishedAt: true } as never,
              overrideAccess: true,
            })
          : Promise.resolve({ docs: [] as SlimContentDoc[] }),
        articleIds.size > 0
          ? payload.find({
              collection: 'articles',
              where: { and: [{ id: { in: Array.from(articleIds) } }, publishedWhere] },
              limit: articleIds.size,
              pagination: false,
              depth: 0,
              select: { title: true, slug: true, status: true, publishedAt: true } as never,
              overrideAccess: true,
            })
          : Promise.resolve({ docs: [] as SlimContentDoc[] }),
      ])

      const videoMap = new Map(
        (videosRes.docs as SlimContentDoc[]).filter(isPublishedDoc).map((d) => [d.id, d]),
      )
      const galleryMap = new Map(
        (galleriesRes.docs as SlimContentDoc[]).filter(isPublishedDoc).map((d) => [d.id, d]),
      )
      const articleMap = new Map(
        (articlesRes.docs as SlimContentDoc[]).filter(isPublishedDoc).map((d) => [d.id, d]),
      )

      return docs
        .map((s) => {
          const items: SeriesMemberEntry[] = []
          for (const id of extractRelationIds(s.videos)) {
            const v = videoMap.get(id)
            if (v?.slug && v.title) {
              items.push({
                type: 'videos',
                id: v.id,
                title: v.title,
                slug: v.slug,
                href: `/videos/${encodeURIComponent(v.slug)}`,
              })
            }
          }
          for (const id of extractRelationIds(s.galleries)) {
            const g = galleryMap.get(id)
            if (g?.slug && g.title) {
              items.push({
                type: 'galleries',
                id: g.id,
                title: g.title,
                slug: g.slug,
                href: `/galleries/${encodeURIComponent(g.slug)}`,
              })
            }
          }
          for (const id of extractRelationIds(s.articles)) {
            const a = articleMap.get(id)
            if (a?.slug && a.title) {
              items.push({
                type: 'articles',
                id: a.id,
                title: a.title,
                slug: a.slug,
                href: `/articles/${encodeURIComponent(a.slug)}`,
              })
            }
          }
          return {
            id: s.id,
            title: s.title,
            slug: s.slug,
            description: s.description || '',
            items,
          }
        })
        .filter((b) => b.items.length > 0)
    },
    { staleWhileRevalidateMs: 120_000 },
  )
}
