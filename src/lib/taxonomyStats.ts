import { getDisplayName, getMediaUrl, getPayloadClient, getPublishedWhere, resolveAccessLevel } from '@/lib/payload'
import {
  getTaxonomyStatsEntry,
  getTaxonomyStatsEpoch,
  getTaxonomyStatsInFlight,
  invalidateTaxonomyStatsCache,
  setTaxonomyStatsEntry,
  setTaxonomyStatsInFlight,
} from '@/lib/runtimeCache'
import type { Article, Category, Gallery, Media, Tag, User, Video } from '@/payload-types'

export type TagChannelStat = {
  id: number
  slug: string
  name: string
  description: string
  videos: number
  galleries: number
  articles: number
  total: number
}

type CategoryChannelStat = {
  id: number
  slug: string
  name: string
  description: string
  isFeatured: boolean
  sortOrder: number
  videos: number
  galleries: number
  articles: number
  total: number
  coverUrl: string
}

type GalleryModelStat = {
  id: number
  name: string
  bio: string
  avatarUrl: string
  coverUrl: string
  setsCount: number
  photosCount: number
}

type VideoModelStat = {
  id: number
  name: string
  bio: string
  avatarUrl: string
  coverUrl: string
  videosCount: number
  totalViews: number
  latestDuration: string
}

type PgPoolLike = {
  pool?: {
    query: (
      sql: string,
      params?: unknown[],
    ) => Promise<{ rows?: Array<Record<string, unknown>> }>
  }
}

const CACHE_TTL_MS = 180_000

export { invalidateTaxonomyStatsCache }

async function withStatsCache<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const now = Date.now()
  const hit = getTaxonomyStatsEntry<T>(key)
  if (hit && hit.expiresAt > now) {
    return hit.data
  }
  const startRefresh = (): Promise<T> => {
    const pending = getTaxonomyStatsInFlight<T>(key)
    if (pending) return pending
    const epochAtStart = getTaxonomyStatsEpoch()
    const promise = fetcher()
      .then((data) => {
        setTaxonomyStatsEntry(key, data, CACHE_TTL_MS, undefined, epochAtStart)
        return data
      })
      .finally(() => {
        if (getTaxonomyStatsInFlight<T>(key) === promise) {
          setTaxonomyStatsInFlight(key, null)
        }
      })
    setTaxonomyStatsInFlight(key, promise)
    return promise
  }
  if (hit && hit.staleUntil && hit.staleUntil > now) {
    void startRefresh().catch(() => {
      // 后台聚合刷新偶发失败时保留旧统计值
    })
    return hit.data
  }
  return startRefresh()
}

function extractRelationId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (value && typeof value === 'object' && 'id' in value) {
    const id = Number((value as { id?: unknown }).id)
    if (Number.isFinite(id) && id > 0) return id
  }
  return null
}

function extractRelationIds(items: unknown): number[] {
  if (!Array.isArray(items)) return []
  const ids: number[] = []
  for (const item of items) {
    const id = extractRelationId(item)
    if (id !== null) ids.push(id)
  }
  return ids
}

async function fetchMediaMapByIds(ids: Iterable<number>): Promise<Map<number, Media>> {
  const uniqueIds = Array.from(new Set(ids)).filter((id) => Number.isFinite(id) && id > 0)
  const map = new Map<number, Media>()
  if (uniqueIds.length === 0) return map

  const payload = await getPayloadClient()
  const chunkSize = 100
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize)
    const res = await payload.find({
      collection: 'media',
      where: { id: { in: chunk } },
      limit: chunk.length,
      pagination: false,
      depth: 0,
      select: { url: true, filename: true, sizes: true, accessLevel: true, prefix: true } as never,
      overrideAccess: true,
    })
    for (const doc of res.docs as Media[]) {
      map.set(doc.id, doc)
    }
  }
  return map
}

async function fetchUsersMapByIds(ids: Iterable<number>): Promise<Map<number, User>> {
  const uniqueIds = Array.from(new Set(ids)).filter((id) => Number.isFinite(id) && id > 0)
  const map = new Map<number, User>()
  if (uniqueIds.length === 0) return map

  const payload = await getPayloadClient()
  const chunkSize = 100
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize)
    const res = await payload.find({
      collection: 'users',
      where: { id: { in: chunk } },
      limit: chunk.length,
      pagination: false,
      depth: 0,
      select: { nickname: true, email: true, bio: true, avatar: true } as never,
      overrideAccess: true,
    })
    for (const doc of res.docs as User[]) {
      map.set(doc.id, doc)
    }
  }
  return map
}

/**
 * 逐页流式遍历已发布文档：每批仅驻留 200 条记录，处理完立刻释放，
 * 避免全量拼装大数组导致 Node.js 聚合期间内存峰值飙升。
 */
async function forEachPublishedPage<T>(
  collection: 'videos' | 'galleries' | 'articles',
  options: {
    sort?: string
    select?: Record<string, boolean>
    maxPages?: number
  },
  onPage: (docs: T[]) => void,
): Promise<void> {
  const payload = await getPayloadClient()
  const pageSize = 200
  const maxPages = options.maxPages ?? 25
  const publishedWhere = getPublishedWhere()
  let page = 1

  while (page <= maxPages) {
    const res = await payload.find({
      collection,
      where: publishedWhere,
      limit: pageSize,
      page,
      depth: 0,
      ...(options.sort ? { sort: options.sort } : {}),
      ...(options.select ? { select: options.select as never } : {}),
    })
    if (res.docs.length > 0) {
      onPage(res.docs as T[])
    }
    if (!res.hasNextPage) break
    page += 1
  }
}

export async function getTagChannelStats(): Promise<TagChannelStat[]> {
  return withStatsCache('tag-channel-stats', async () => {
    const payload = await getPayloadClient()

    const tagsRes = await payload.find({
      collection: 'tags',
      limit: 500,
      pagination: false,
      sort: 'name',
      depth: 0,
      select: { slug: true, name: true, description: true } as never,
    })

    const map = new Map<number, TagChannelStat>()
    for (const raw of tagsRes.docs as Tag[]) {
      map.set(raw.id, {
        id: raw.id,
        slug: raw.slug,
        name: raw.name,
        description: raw.description || '',
        videos: 0,
        galleries: 0,
        articles: 0,
        total: 0,
      })
    }

    if (map.size === 0) return []

    const dbWithPool = payload.db as PgPoolLike
    if (dbWithPool?.pool?.query) {
      try {
        const pubCond = `"status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW())`
        const res = await dbWithPool.pool.query(
          `SELECT "tag_id",
                  SUM(CASE WHEN "kind" = 'v' THEN "cnt" ELSE 0 END)::bigint AS "videos",
                  SUM(CASE WHEN "kind" = 'g' THEN "cnt" ELSE 0 END)::bigint AS "galleries",
                  SUM(CASE WHEN "kind" = 'a' THEN "cnt" ELSE 0 END)::bigint AS "articles"
           FROM (
             SELECT r."tags_id" AS "tag_id", 'v' AS "kind", COUNT(DISTINCT r."parent_id")::bigint AS "cnt"
               FROM "videos_rels" r INNER JOIN "videos" t ON t."id" = r."parent_id"
               WHERE r."tags_id" IS NOT NULL AND t.${pubCond}
               GROUP BY r."tags_id"
             UNION ALL
             SELECT r."tags_id" AS "tag_id", 'g' AS "kind", COUNT(DISTINCT r."parent_id")::bigint AS "cnt"
               FROM "galleries_rels" r INNER JOIN "galleries" t ON t."id" = r."parent_id"
               WHERE r."tags_id" IS NOT NULL AND t.${pubCond}
               GROUP BY r."tags_id"
             UNION ALL
             SELECT r."tags_id" AS "tag_id", 'a' AS "kind", COUNT(DISTINCT r."parent_id")::bigint AS "cnt"
               FROM "articles_rels" r INNER JOIN "articles" t ON t."id" = r."parent_id"
               WHERE r."tags_id" IS NOT NULL AND t.${pubCond}
               GROUP BY r."tags_id"
           ) u
           GROUP BY "tag_id"`,
        )
        for (const r of res.rows || []) {
          const tagId = Number(r.tag_id ?? 0)
          const row = map.get(tagId)
          if (!row) continue
          const v = Number(r.videos ?? 0) || 0
          const g = Number(r.galleries ?? 0) || 0
          const a = Number(r.articles ?? 0) || 0
          row.videos = v
          row.galleries = g
          row.articles = a
          row.total = v + g + a
        }
        return Array.from(map.values())
      } catch {
        // 底层直连异常时自动降级到 Payload ORM 分页统计
      }
    }

    await Promise.all([
      forEachPublishedPage<Video>('videos', { select: { tags: true } }, (docs) => {
        for (const v of docs) {
          for (const tagId of extractRelationIds(v.tags)) {
            const row = map.get(tagId)
            if (row) {
              row.videos += 1
              row.total += 1
            }
          }
        }
      }),
      forEachPublishedPage<Gallery>('galleries', { select: { tags: true } }, (docs) => {
        for (const g of docs) {
          for (const tagId of extractRelationIds(g.tags)) {
            const row = map.get(tagId)
            if (row) {
              row.galleries += 1
              row.total += 1
            }
          }
        }
      }),
      forEachPublishedPage<Article>('articles', { select: { tags: true } }, (docs) => {
        for (const a of docs) {
          for (const tagId of extractRelationIds(a.tags)) {
            const row = map.get(tagId)
            if (row) {
              row.articles += 1
              row.total += 1
            }
          }
        }
      }),
    ])

    return Array.from(map.values())
  })
}

export async function getCategoryChannelStats(): Promise<CategoryChannelStat[]> {
  return withStatsCache('category-channel-stats', async () => {
    const payload = await getPayloadClient()

    const catsRes = await payload.find({
      collection: 'categories',
      limit: 500,
      pagination: false,
      sort: ['-isFeatured', '-sortOrder', 'name'],
      depth: 0,
      select: {
        slug: true,
        name: true,
        description: true,
        isFeatured: true,
        sortOrder: true,
      } as never,
    })

    const map = new Map<
      number,
      CategoryChannelStat & {
        coverMediaId: number | null
        videoCoverId: number | null
        galleryCoverId: number | null
        articleCoverId: number | null
      }
    >()
    for (const raw of catsRes.docs as Category[]) {
      const parsedOrder = Number(raw.sortOrder ?? 0)
      map.set(raw.id, {
        id: raw.id,
        slug: raw.slug,
        name: raw.name,
        description: raw.description || '',
        isFeatured: raw.isFeatured === true,
        sortOrder: Number.isFinite(parsedOrder) ? parsedOrder : 0,
        videos: 0,
        galleries: 0,
        articles: 0,
        total: 0,
        coverUrl: '',
        coverMediaId: null,
        videoCoverId: null,
        galleryCoverId: null,
        articleCoverId: null,
      })
    }

    if (map.size === 0) return []

    const fallbackGalleryByCat = new Map<number, number>()
    let sqlCategoryAggDone = false
    const dbWithPool = payload.db as PgPoolLike
    if (dbWithPool?.pool?.query) {
      try {
        const pubCond = `t."status" = 'published' AND (t."published_at" IS NULL OR t."published_at" <= NOW())`
        const [countsRes, vCoversRes, gCoversRes, aCoversRes] = await Promise.all([
          dbWithPool.pool.query(
            `SELECT "cat_id",
                    SUM(CASE WHEN "kind" = 'v' THEN "cnt" ELSE 0 END)::bigint AS "videos",
                    SUM(CASE WHEN "kind" = 'g' THEN "cnt" ELSE 0 END)::bigint AS "galleries",
                    SUM(CASE WHEN "kind" = 'a' THEN "cnt" ELSE 0 END)::bigint AS "articles"
             FROM (
               SELECT r."categories_id" AS "cat_id", 'v' AS "kind", COUNT(DISTINCT r."parent_id")::bigint AS "cnt"
                 FROM "videos_rels" r INNER JOIN "videos" t ON t."id" = r."parent_id"
                 WHERE r."categories_id" IS NOT NULL AND ${pubCond}
                 GROUP BY r."categories_id"
               UNION ALL
               SELECT r."categories_id" AS "cat_id", 'g' AS "kind", COUNT(DISTINCT r."parent_id")::bigint AS "cnt"
                 FROM "galleries_rels" r INNER JOIN "galleries" t ON t."id" = r."parent_id"
                 WHERE r."categories_id" IS NOT NULL AND ${pubCond}
                 GROUP BY r."categories_id"
               UNION ALL
               SELECT r."categories_id" AS "cat_id", 'a' AS "kind", COUNT(DISTINCT r."parent_id")::bigint AS "cnt"
                 FROM "articles_rels" r INNER JOIN "articles" t ON t."id" = r."parent_id"
                 WHERE r."categories_id" IS NOT NULL AND ${pubCond}
                 GROUP BY r."categories_id"
             ) u
             GROUP BY "cat_id"`,
          ),
          dbWithPool.pool.query(
            `SELECT DISTINCT ON (r."categories_id") r."categories_id" AS "cat_id", t."cover_image_id" AS "cover_id"
             FROM "videos_rels" r INNER JOIN "videos" t ON t."id" = r."parent_id"
             WHERE r."categories_id" IS NOT NULL AND t."cover_image_id" IS NOT NULL AND ${pubCond}
             ORDER BY r."categories_id", COALESCE(t."published_at", t."created_at") DESC, t."id" DESC`,
          ),
          dbWithPool.pool.query(
            `SELECT DISTINCT ON (r."categories_id") r."categories_id" AS "cat_id", t."cover_image_id" AS "cover_id"
             FROM "galleries_rels" r INNER JOIN "galleries" t ON t."id" = r."parent_id"
             WHERE r."categories_id" IS NOT NULL AND t."cover_image_id" IS NOT NULL AND ${pubCond}
             ORDER BY r."categories_id", COALESCE(t."published_at", t."created_at") DESC, t."id" DESC`,
          ),
          dbWithPool.pool.query(
            `SELECT DISTINCT ON (r."categories_id") r."categories_id" AS "cat_id", t."cover_image_id" AS "cover_id"
             FROM "articles_rels" r INNER JOIN "articles" t ON t."id" = r."parent_id"
             WHERE r."categories_id" IS NOT NULL AND t."cover_image_id" IS NOT NULL AND ${pubCond}
             ORDER BY r."categories_id", COALESCE(t."published_at", t."created_at") DESC, t."id" DESC`,
          ),
        ])
        for (const r of countsRes.rows || []) {
          const row = map.get(Number(r.cat_id ?? 0))
          if (!row) continue
          const v = Number(r.videos ?? 0) || 0
          const g = Number(r.galleries ?? 0) || 0
          const a = Number(r.articles ?? 0) || 0
          row.videos = v
          row.galleries = g
          row.articles = a
          row.total = v + g + a
        }
        for (const r of vCoversRes.rows || []) {
          const row = map.get(Number(r.cat_id ?? 0))
          const cid = Number(r.cover_id ?? 0)
          if (row && cid > 0) row.videoCoverId = cid
        }
        for (const r of gCoversRes.rows || []) {
          const row = map.get(Number(r.cat_id ?? 0))
          const cid = Number(r.cover_id ?? 0)
          if (row && cid > 0) row.galleryCoverId = cid
        }
        for (const r of aCoversRes.rows || []) {
          const row = map.get(Number(r.cat_id ?? 0))
          const cid = Number(r.cover_id ?? 0)
          if (row && cid > 0) row.articleCoverId = cid
        }
        sqlCategoryAggDone = true
      } catch {
        // 底层直连异常时降级到 Payload ORM 分页统计
      }
    }

    if (!sqlCategoryAggDone) await Promise.all([
      forEachPublishedPage<Video>(
        'videos',
        { sort: '-publishedAt', select: { categories: true, coverImage: true } },
        (docs) => {
          for (const v of docs) {
            const coverId = extractRelationId(v.coverImage)
            for (const catId of extractRelationIds(v.categories)) {
              const row = map.get(catId)
              if (row) {
                row.videos += 1
                row.total += 1
                if (!row.videoCoverId && coverId) row.videoCoverId = coverId
              }
            }
          }
        },
      ),
      forEachPublishedPage<Gallery>(
        'galleries',
        {
          sort: '-publishedAt',
          select: { categories: true, coverImage: true, accessLevel: true, freePreviewCount: true },
        },
        (docs) => {
          for (const g of docs) {
            const canFallbackFirst =
              resolveAccessLevel(g) === 'public' || Number(g.freePreviewCount ?? 2) > 0
            const coverId = extractRelationId(g.coverImage)
            for (const catId of extractRelationIds(g.categories)) {
              const row = map.get(catId)
              if (row) {
                row.galleries += 1
                row.total += 1
                if (!row.galleryCoverId && coverId) {
                  row.galleryCoverId = coverId
                } else if (!row.galleryCoverId && canFallbackFirst && !fallbackGalleryByCat.has(catId)) {
                  fallbackGalleryByCat.set(catId, g.id)
                }
              }
            }
          }
        },
      ),
      forEachPublishedPage<Article>(
        'articles',
        { sort: '-publishedAt', select: { categories: true, coverImage: true } },
        (docs) => {
          for (const a of docs) {
            const coverId = extractRelationId(a.coverImage)
            for (const catId of extractRelationIds(a.categories)) {
              const row = map.get(catId)
              if (row) {
                row.articles += 1
                row.total += 1
                if (!row.articleCoverId && coverId) row.articleCoverId = coverId
              }
            }
          }
        },
      ),
    ])

    for (const row of map.values()) {
      row.coverMediaId = row.videoCoverId ?? row.galleryCoverId ?? row.articleCoverId
    }

    // 仅对仍缺少封面的分类，按需补查对应单个历史图集的首图，避免全站 JOIN galleries_images
    const fallbackGalleryIds = new Set<number>()
    for (const [catId, galleryId] of fallbackGalleryByCat.entries()) {
      const row = map.get(catId)
      if (row && !row.coverMediaId) {
        fallbackGalleryIds.add(galleryId)
      }
    }
    if (fallbackGalleryIds.size > 0) {
      const ids = Array.from(fallbackGalleryIds)
      const fallbackRes = await payload.find({
        collection: 'galleries',
        where: { id: { in: ids } },
        limit: ids.length,
        pagination: false,
        depth: 0,
        select: { images: true } as never,
        overrideAccess: true,
      })
      const firstImageByGallery = new Map<number, number>()
      for (const rawDoc of fallbackRes.docs as Array<{
        id: number
        images?: Array<{ image?: number | { id?: number } | null }> | null
      }>) {
        const firstId = extractRelationId(Array.isArray(rawDoc.images) ? rawDoc.images[0]?.image : null)
        if (firstId) firstImageByGallery.set(rawDoc.id, firstId)
      }
      for (const [catId, galleryId] of fallbackGalleryByCat.entries()) {
        const row = map.get(catId)
        if (row && !row.coverMediaId) {
          const firstId = firstImageByGallery.get(galleryId)
          if (firstId) row.coverMediaId = firstId
        }
      }
    }

    // 仅批量查询各分类唯一封面图，避免全量加载无关媒体
    const neededMediaIds = Array.from(map.values())
      .map((r) => r.coverMediaId)
      .filter((id): id is number => id !== null)
    const mediaMap = await fetchMediaMapByIds(neededMediaIds)

    return Array.from(map.values())
      .map(
        ({ coverMediaId, videoCoverId: _v, galleryCoverId: _g, articleCoverId: _a, ...rest }) => ({
          ...rest,
          coverUrl: coverMediaId ? getMediaUrl(mediaMap.get(coverMediaId), 'card') || '' : '',
        }),
      )
      .sort(
        (a, b) =>
          Number(b.isFeatured) - Number(a.isFeatured) ||
          b.sortOrder - a.sortOrder ||
          a.name.localeCompare(b.name, 'zh-CN'),
      )
  })
}

export async function getGalleryModelsStats(): Promise<GalleryModelStat[]> {
  return withStatsCache('gallery-models-stats', async () => {
    const acc = new Map<
      number,
      { setsCount: number; photosCount: number; coverMediaId: number | null }
    >()
    const needCountFallback: Array<{ galleryId: number; authorId: number }> = []
    const fallbackCoverGalleryByAuthor = new Map<number, number>()

    let sqlDone = false
    const payload = await getPayloadClient()
    const dbWithPool = payload.db as PgPoolLike
    if (dbWithPool?.pool?.query) {
      try {
        const pubCond = `"status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW())`
        const [aggRes, coversRes, missingCountRes] = await Promise.all([
          dbWithPool.pool.query(
            `SELECT "author_id",
                    COUNT(*)::bigint AS "setsCount",
                    COALESCE(SUM(CASE WHEN "image_count" > 0 THEN "image_count" ELSE 0 END), 0)::bigint AS "photosCount"
             FROM "galleries"
             WHERE "author_id" IS NOT NULL AND ${pubCond}
             GROUP BY "author_id"`,
          ),
          dbWithPool.pool.query(
            `SELECT DISTINCT ON ("author_id") "author_id", "cover_image_id"
             FROM "galleries"
             WHERE "author_id" IS NOT NULL AND "cover_image_id" IS NOT NULL AND ${pubCond}
             ORDER BY "author_id", COALESCE("published_at", "created_at") DESC, "id" DESC`,
          ),
          dbWithPool.pool.query(
            `SELECT "id", "author_id"
             FROM "galleries"
             WHERE "author_id" IS NOT NULL AND ("image_count" IS NULL OR "image_count" <= 0) AND ${pubCond}
             LIMIT 500`,
          ),
        ])
        for (const r of aggRes.rows || []) {
          const authorId = Number(r.author_id ?? 0)
          if (!authorId) continue
          acc.set(authorId, {
            setsCount: Number(r.setsCount ?? 0) || 0,
            photosCount: Number(r.photosCount ?? 0) || 0,
            coverMediaId: null,
          })
        }
        for (const r of coversRes.rows || []) {
          const row = acc.get(Number(r.author_id ?? 0))
          const cid = Number(r.cover_image_id ?? 0)
          if (row && cid > 0) row.coverMediaId = cid
        }
        for (const r of missingCountRes.rows || []) {
          const gid = Number(r.id ?? 0)
          const aid = Number(r.author_id ?? 0)
          if (gid > 0 && aid > 0) needCountFallback.push({ galleryId: gid, authorId: aid })
        }
        sqlDone = true
      } catch {
        acc.clear()
        needCountFallback.length = 0
      }
    }

    if (!sqlDone) await forEachPublishedPage<Gallery>(
      'galleries',
      {
        sort: '-publishedAt',
        select: { author: true, coverImage: true, imageCount: true, accessLevel: true, freePreviewCount: true },
      },
      (docs) => {
        for (const g of docs) {
          const authorId = extractRelationId(g.author)
          if (!authorId) continue

          const canFallbackFirst =
            resolveAccessLevel(g) === 'public' || Number(g.freePreviewCount ?? 2) > 0
          const coverId = extractRelationId(g.coverImage)
          const hasCount = typeof g.imageCount === 'number' && g.imageCount > 0
          const photos = hasCount ? g.imageCount! : 0
          if (!hasCount) {
            needCountFallback.push({ galleryId: g.id, authorId })
          }

          const existing = acc.get(authorId)
          if (existing) {
            existing.setsCount += 1
            existing.photosCount += photos
            if (!existing.coverMediaId && coverId) {
              existing.coverMediaId = coverId
            } else if (!existing.coverMediaId && canFallbackFirst && !fallbackCoverGalleryByAuthor.has(authorId)) {
              fallbackCoverGalleryByAuthor.set(authorId, g.id)
            }
          } else {
            acc.set(authorId, {
              setsCount: 1,
              photosCount: photos,
              coverMediaId: coverId,
            })
            if (!coverId && canFallbackFirst) {
              fallbackCoverGalleryByAuthor.set(authorId, g.id)
            }
          }
        }
      },
    )

    // 仅对历史未回填 imageCount 或缺少封面的极少数图集补查 images
    const fallbackIds = new Set<number>()
    for (const item of needCountFallback) fallbackIds.add(item.galleryId)
    for (const [authorId, galleryId] of fallbackCoverGalleryByAuthor.entries()) {
      const row = acc.get(authorId)
      if (row && !row.coverMediaId) fallbackIds.add(galleryId)
    }

    if (fallbackIds.size > 0) {
      const payload = await getPayloadClient()
      const ids = Array.from(fallbackIds)
      const countByGallery = new Map<number, number>()
      const firstImgByGallery = new Map<number, number>()
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200)
        const res = await payload.find({
          collection: 'galleries',
          where: { id: { in: chunk } },
          limit: chunk.length,
          pagination: false,
          depth: 0,
          select: { images: true } as never,
          overrideAccess: true,
        })
        for (const rawDoc of res.docs as Array<{
          id: number
          images?: Array<{ image?: number | { id?: number } | null }> | null
        }>) {
          const imgs = Array.isArray(rawDoc.images) ? rawDoc.images : []
          countByGallery.set(rawDoc.id, imgs.length)
          const firstId = extractRelationId(imgs[0]?.image)
          if (firstId) firstImgByGallery.set(rawDoc.id, firstId)
        }
      }
      for (const item of needCountFallback) {
        const row = acc.get(item.authorId)
        const cnt = countByGallery.get(item.galleryId)
        if (row && typeof cnt === 'number') row.photosCount += cnt
      }
      for (const [authorId, galleryId] of fallbackCoverGalleryByAuthor.entries()) {
        const row = acc.get(authorId)
        if (row && !row.coverMediaId) {
          const firstId = firstImgByGallery.get(galleryId)
          if (firstId) row.coverMediaId = firstId
        }
      }
    }

    const userMap = await fetchUsersMapByIds(acc.keys())
    const mediaIds = new Set<number>()
    for (const [authorId, item] of acc.entries()) {
      if (item.coverMediaId) mediaIds.add(item.coverMediaId)
      const avatarId = extractRelationId(userMap.get(authorId)?.avatar)
      if (avatarId) mediaIds.add(avatarId)
    }
    const mediaMap = await fetchMediaMapByIds(mediaIds)

    const results: GalleryModelStat[] = []
    for (const [authorId, item] of acc.entries()) {
      const user = userMap.get(authorId)
      if (!user) continue
      const cover = item.coverMediaId ? getMediaUrl(mediaMap.get(item.coverMediaId), 'card') || '' : ''
      const avatarId = extractRelationId(user.avatar)
      const avatar = (avatarId ? getMediaUrl(mediaMap.get(avatarId), 'thumbnail') : null) || cover
      results.push({
        id: user.id,
        name: getDisplayName(user),
        bio: user.bio || '平面与人像摄影出镜',
        avatarUrl: avatar || '',
        coverUrl: cover || avatar || '',
        setsCount: item.setsCount,
        photosCount: item.photosCount,
      })
    }

    return results
  })
}

export async function getVideoModelsStats(): Promise<VideoModelStat[]> {
  return withStatsCache('video-models-stats', async () => {
    const acc = new Map<
      number,
      {
        videosCount: number
        totalViews: number
        latestDuration: string
        coverMediaId: number | null
      }
    >()

    let sqlDone = false
    const payload = await getPayloadClient()
    const dbWithPool = payload.db as PgPoolLike
    if (dbWithPool?.pool?.query) {
      try {
        const pubCond = `"status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW())`
        const [aggRes, latestRes, coversRes] = await Promise.all([
          dbWithPool.pool.query(
            `SELECT "author_id",
                    COUNT(*)::bigint AS "videosCount",
                    COALESCE(SUM("view_count"), 0)::bigint AS "totalViews"
             FROM "videos"
             WHERE "author_id" IS NOT NULL AND ${pubCond}
             GROUP BY "author_id"`,
          ),
          dbWithPool.pool.query(
            `SELECT DISTINCT ON ("author_id") "author_id", "duration"
             FROM "videos"
             WHERE "author_id" IS NOT NULL AND ${pubCond}
             ORDER BY "author_id", COALESCE("published_at", "created_at") DESC, "id" DESC`,
          ),
          dbWithPool.pool.query(
            `SELECT DISTINCT ON ("author_id") "author_id", "cover_image_id"
             FROM "videos"
             WHERE "author_id" IS NOT NULL AND "cover_image_id" IS NOT NULL AND ${pubCond}
             ORDER BY "author_id", COALESCE("published_at", "created_at") DESC, "id" DESC`,
          ),
        ])
        for (const r of aggRes.rows || []) {
          const authorId = Number(r.author_id ?? 0)
          if (!authorId) continue
          acc.set(authorId, {
            videosCount: Number(r.videosCount ?? 0) || 0,
            totalViews: Number(r.totalViews ?? 0) || 0,
            latestDuration: '—',
            coverMediaId: null,
          })
        }
        for (const r of latestRes.rows || []) {
          const row = acc.get(Number(r.author_id ?? 0))
          if (row && typeof r.duration === 'string' && r.duration.trim()) {
            row.latestDuration = r.duration.trim()
          }
        }
        for (const r of coversRes.rows || []) {
          const row = acc.get(Number(r.author_id ?? 0))
          const cid = Number(r.cover_image_id ?? 0)
          if (row && cid > 0) row.coverMediaId = cid
        }
        sqlDone = true
      } catch {
        acc.clear()
      }
    }

    if (!sqlDone) await forEachPublishedPage<Video>(
      'videos',
      { sort: '-publishedAt', select: { author: true, coverImage: true, viewCount: true, duration: true } },
      (docs) => {
        for (const v of docs) {
          const authorId = extractRelationId(v.author)
          if (!authorId) continue

          const coverId = extractRelationId(v.coverImage)
          const views = Number(v.viewCount ?? 0)

          const existing = acc.get(authorId)
          if (existing) {
            existing.videosCount += 1
            existing.totalViews += views
            if (!existing.coverMediaId && coverId) existing.coverMediaId = coverId
          } else {
            acc.set(authorId, {
              videosCount: 1,
              totalViews: views,
              latestDuration: v.duration || '—',
              coverMediaId: coverId,
            })
          }
        }
      },
    )

    const userMap = await fetchUsersMapByIds(acc.keys())
    const mediaIds = new Set<number>()
    for (const [authorId, item] of acc.entries()) {
      if (item.coverMediaId) mediaIds.add(item.coverMediaId)
      const avatarId = extractRelationId(userMap.get(authorId)?.avatar)
      if (avatarId) mediaIds.add(avatarId)
    }
    const mediaMap = await fetchMediaMapByIds(mediaIds)

    const results: VideoModelStat[] = []
    for (const [authorId, item] of acc.entries()) {
      const user = userMap.get(authorId)
      if (!user) continue
      const cover = item.coverMediaId ? getMediaUrl(mediaMap.get(item.coverMediaId), 'card') || '' : ''
      const avatarId = extractRelationId(user.avatar)
      const avatar = (avatarId ? getMediaUrl(mediaMap.get(avatarId), 'thumbnail') : null) || cover
      results.push({
        id: user.id,
        name: getDisplayName(user),
        bio: user.bio || '动态影像出镜与视觉创作',
        avatarUrl: avatar || '',
        coverUrl: cover || avatar || '',
        videosCount: item.videosCount,
        totalViews: item.totalViews,
        latestDuration: item.latestDuration,
      })
    }

    return results
  })
}
