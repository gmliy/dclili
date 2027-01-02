import { buildModelAliasRegistry, normalizeModelName, resolveModelNames } from '@/lib/modelNames'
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

export type GalleryModelStat = {
  key: string
  name: string
  source: 'modelName' | 'tag'
  href: string
  bio: string
  avatarUrl: string
  coverUrl: string
  setsCount: number
  photosCount: number
}

export type VideoModelStat = {
  key: string
  name: string
  source: 'modelName' | 'tag'
  href: string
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
    sort?: string | string[]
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
      ...(options.sort
        ? { sort: Array.isArray(options.sort) ? [...options.sort] : options.sort }
        : {}),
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
  return withStatsCache('category-channel-stats-v2', async () => {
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
             ORDER BY r."categories_id", COALESCE(t."view_count", 0) DESC, COALESCE(t."published_at", t."created_at") DESC, t."id" DESC`,
          ),
          dbWithPool.pool.query(
            `SELECT DISTINCT ON (r."categories_id") r."categories_id" AS "cat_id", t."cover_image_id" AS "cover_id"
             FROM "galleries_rels" r INNER JOIN "galleries" t ON t."id" = r."parent_id"
             WHERE r."categories_id" IS NOT NULL AND t."cover_image_id" IS NOT NULL AND ${pubCond}
             ORDER BY r."categories_id", COALESCE(t."view_count", 0) DESC, COALESCE(t."published_at", t."created_at") DESC, t."id" DESC`,
          ),
          dbWithPool.pool.query(
            `SELECT DISTINCT ON (r."categories_id") r."categories_id" AS "cat_id", t."cover_image_id" AS "cover_id"
             FROM "articles_rels" r INNER JOIN "articles" t ON t."id" = r."parent_id"
             WHERE r."categories_id" IS NOT NULL AND t."cover_image_id" IS NOT NULL AND ${pubCond}
             ORDER BY r."categories_id", COALESCE(t."view_count", 0) DESC, COALESCE(t."published_at", t."created_at") DESC, t."id" DESC`,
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
        { sort: ['-viewCount', '-publishedAt'], select: { categories: true, coverImage: true } },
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
          sort: ['-viewCount', '-publishedAt'],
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
        { sort: ['-viewCount', '-publishedAt'], select: { categories: true, coverImage: true } },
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
      row.coverMediaId = row.galleryCoverId ?? row.videoCoverId ?? row.articleCoverId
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
  return withStatsCache('gallery-models-stats-v3', async () => {
    const byName = new Map<
      string,
      {
        name: string
        source: 'modelName' | 'tag'
        tagSlug: string
        bio: string
        setsCount: number
        photosCount: number
        coverMediaId: number | null
        coverLatestMs: number
      }
    >()

    const payload = await getPayloadClient()
    const modelTagsRes = await payload.find({
      collection: 'tags',
      where: { isModel: { equals: true } },
      limit: 500,
      pagination: false,
      depth: 0,
      select: { name: true, slug: true, description: true, isModel: true, aliases: true } as never,
    })
    const modelTags = modelTagsRes.docs as Tag[]
    const registry = buildModelAliasRegistry(modelTags)
    const tagMap = new Map<number, Tag>()
    for (const t of modelTags) {
      if (t.isModel) tagMap.set(t.id, t)
    }

    const upsertModel = (params: {
      rawName: string
      source: 'modelName' | 'tag'
      tagSlug?: string
      bio?: string
      setsCount: number
      photosCount: number
      coverMediaId: number | null
      latestMs: number
    }) => {
      const canonical = normalizeModelName(params.rawName, registry)
      if (!canonical) return
      const canonicalTag = registry.tagByCanonical.get(canonical)
      const resolvedBio =
        (typeof params.bio === 'string' && params.bio.trim()) ||
        (typeof canonicalTag?.description === 'string' && canonicalTag.description.trim()) ||
        (params.source === 'modelName' ? '出镜模特写真合集' : '专题人物与标签合集')

      const existing = byName.get(canonical)
      if (existing) {
        if (params.source === 'modelName') existing.source = 'modelName'
        if (!existing.tagSlug && params.tagSlug) existing.tagSlug = params.tagSlug
        existing.setsCount += params.setsCount
        existing.photosCount += params.photosCount
        if (params.coverMediaId && (!existing.coverMediaId || params.latestMs > existing.coverLatestMs)) {
          existing.coverMediaId = params.coverMediaId
          existing.coverLatestMs = params.latestMs
        }
      } else {
        byName.set(canonical, {
          name: canonical,
          source: params.source,
          tagSlug: params.tagSlug || (typeof canonicalTag?.slug === 'string' ? canonicalTag.slug : ''),
          bio: resolvedBio,
          setsCount: params.setsCount,
          photosCount: params.photosCount,
          coverMediaId: params.coverMediaId,
          coverLatestMs: params.coverMediaId ? params.latestMs : -1,
        })
      }
    }

    let sqlDone = false
    const dbWithPool = payload.db as PgPoolLike
    if (dbWithPool?.pool?.query) {
      try {
        const pubCond = `"status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW())`
        const gPubCond = `g."status" = 'published' AND (g."published_at" IS NULL OR g."published_at" <= NOW())`

        const [namedAggRes, namedCoversRes, tagAggRes, tagCoversRes] = await Promise.all([
          dbWithPool.pool.query(
            `SELECT BTRIM("model_name") AS "modelName",
                    COUNT(*)::bigint AS "setsCount",
                    COALESCE(SUM(CASE WHEN "image_count" > 0 THEN "image_count" ELSE 0 END), 0)::bigint AS "photosCount",
                    MAX(COALESCE("published_at", "created_at")) AS "latestAt"
             FROM "galleries"
             WHERE NULLIF(BTRIM("model_name"), '') IS NOT NULL AND ${pubCond}
             GROUP BY BTRIM("model_name")`,
          ),
          dbWithPool.pool.query(
            `SELECT DISTINCT ON (BTRIM("model_name"))
                    BTRIM("model_name") AS "modelName",
                    "cover_image_id",
                    COALESCE("published_at", "created_at") AS "latestAt"
             FROM "galleries"
             WHERE NULLIF(BTRIM("model_name"), '') IS NOT NULL AND "cover_image_id" IS NOT NULL AND ${pubCond}
             ORDER BY BTRIM("model_name"), COALESCE("published_at", "created_at") DESC, "id" DESC`,
          ),
          dbWithPool.pool.query(
            `SELECT t."name" AS "tagName",
                    t."slug" AS "tagSlug",
                    COALESCE(t."description", '') AS "tagDesc",
                    COUNT(DISTINCT g."id")::bigint AS "setsCount",
                    COALESCE(SUM(CASE WHEN g."image_count" > 0 THEN g."image_count" ELSE 0 END), 0)::bigint AS "photosCount",
                    MAX(COALESCE(g."published_at", g."created_at")) AS "latestAt"
             FROM "galleries_rels" r
             INNER JOIN "galleries" g ON g."id" = r."parent_id"
             INNER JOIN "tags" t ON t."id" = r."tags_id"
             WHERE r."tags_id" IS NOT NULL
               AND NULLIF(BTRIM(g."model_name"), '') IS NULL
               AND COALESCE(t."is_model", false)
               AND ${gPubCond}
             GROUP BY t."id", t."name", t."slug", t."description"`,
          ),
          dbWithPool.pool.query(
            `SELECT DISTINCT ON (t."name")
                    t."name" AS "tagName",
                    g."cover_image_id",
                    COALESCE(g."published_at", g."created_at") AS "latestAt"
             FROM "galleries_rels" r
             INNER JOIN "galleries" g ON g."id" = r."parent_id"
             INNER JOIN "tags" t ON t."id" = r."tags_id"
             WHERE r."tags_id" IS NOT NULL
               AND NULLIF(BTRIM(g."model_name"), '') IS NULL
               AND COALESCE(t."is_model", false)
               AND g."cover_image_id" IS NOT NULL
               AND ${gPubCond}
             ORDER BY t."name", COALESCE(g."published_at", g."created_at") DESC, g."id" DESC`,
          ),
        ])

        const namedCoverMap = new Map<string, { coverId: number; latestMs: number }>()
        for (const r of namedCoversRes.rows || []) {
          const raw = typeof r.modelName === 'string' ? r.modelName.trim() : ''
          const cid = Number(r.cover_image_id ?? 0)
          const latestMs = r.latestAt ? new Date(String(r.latestAt)).getTime() : 0
          if (raw && cid > 0) {
            namedCoverMap.set(raw, { coverId: cid, latestMs: Number.isFinite(latestMs) ? latestMs : 0 })
          }
        }

        for (const r of namedAggRes.rows || []) {
          const raw = typeof r.modelName === 'string' ? r.modelName.trim() : ''
          if (!raw) continue
          const setsCount = Number(r.setsCount ?? 0) || 0
          const photosCount = Number(r.photosCount ?? 0) || 0
          const coverInfo = namedCoverMap.get(raw)
          const rowLatestMs = r.latestAt ? new Date(String(r.latestAt)).getTime() : 0
          const latestMs = coverInfo?.latestMs ?? (Number.isFinite(rowLatestMs) ? rowLatestMs : 0)

          const names = resolveModelNames(raw, registry)
          for (const canonical of names) {
            upsertModel({
              rawName: canonical,
              source: 'modelName',
              setsCount,
              photosCount,
              coverMediaId: coverInfo?.coverId ?? null,
              latestMs,
            })
          }
        }

        const tagCoverMap = new Map<string, { coverId: number; latestMs: number }>()
        for (const r of tagCoversRes.rows || []) {
          const name = typeof r.tagName === 'string' ? r.tagName.trim() : ''
          const cid = Number(r.cover_image_id ?? 0)
          const latestMs = r.latestAt ? new Date(String(r.latestAt)).getTime() : 0
          if (name && cid > 0) {
            tagCoverMap.set(name, { coverId: cid, latestMs: Number.isFinite(latestMs) ? latestMs : 0 })
          }
        }

        for (const r of tagAggRes.rows || []) {
          const name = typeof r.tagName === 'string' ? r.tagName.trim() : ''
          const slug = typeof r.tagSlug === 'string' ? r.tagSlug.trim() : ''
          if (!name || !slug) continue
          const setsCount = Number(r.setsCount ?? 0) || 0
          const photosCount = Number(r.photosCount ?? 0) || 0
          const coverInfo = tagCoverMap.get(name)
          const rowLatestMs = r.latestAt ? new Date(String(r.latestAt)).getTime() : 0
          const latestMs = coverInfo?.latestMs ?? (Number.isFinite(rowLatestMs) ? rowLatestMs : 0)
          upsertModel({
            rawName: name,
            source: 'tag',
            tagSlug: slug,
            bio: typeof r.tagDesc === 'string' ? r.tagDesc : '',
            setsCount,
            photosCount,
            coverMediaId: coverInfo?.coverId ?? null,
            latestMs,
          })
        }
        sqlDone = true
      } catch {
        byName.clear()
      }
    }

    if (!sqlDone) {
      await forEachPublishedPage<Gallery>(
        'galleries',
        {
          sort: '-publishedAt',
          select: { modelName: true, tags: true, coverImage: true, imageCount: true, publishedAt: true, createdAt: true },
        },
        (docs) => {
          for (const g of docs) {
            const coverId = extractRelationId(g.coverImage)
            const photos = typeof g.imageCount === 'number' && g.imageCount > 0 ? g.imageCount : 0
            const rawTs = g.publishedAt || g.createdAt
            const latestMs = rawTs ? new Date(rawTs).getTime() : 0
            const resolvedNames = resolveModelNames(g.modelName, registry)
            if (resolvedNames.length > 0) {
              for (const canonical of resolvedNames) {
                upsertModel({
                  rawName: canonical,
                  source: 'modelName',
                  setsCount: 1,
                  photosCount: photos,
                  coverMediaId: coverId,
                  latestMs: Number.isFinite(latestMs) ? latestMs : 0,
                })
              }
              continue
            }

            for (const tagId of extractRelationIds(g.tags)) {
              const tag = tagMap.get(tagId)
              if (!tag?.name || !tag.slug) continue
              upsertModel({
                rawName: tag.name,
                source: 'tag',
                tagSlug: tag.slug,
                bio: tag.description?.trim() || '专题人物与标签合集',
                setsCount: 1,
                photosCount: photos,
                coverMediaId: coverId,
                latestMs: Number.isFinite(latestMs) ? latestMs : 0,
              })
            }
          }
        },
      )
    }

    const mediaIds = new Set<number>()
    for (const item of byName.values()) {
      if (item.coverMediaId) mediaIds.add(item.coverMediaId)
    }
    const mediaMap = await fetchMediaMapByIds(mediaIds)

    const results: GalleryModelStat[] = []
    for (const item of byName.values()) {
      const cover = item.coverMediaId ? getMediaUrl(mediaMap.get(item.coverMediaId), 'card') || '' : ''
      const avatar = item.coverMediaId ? getMediaUrl(mediaMap.get(item.coverMediaId), 'thumbnail') || cover : ''
      results.push({
        key: `${item.source}:${item.name}`,
        name: item.name,
        source: item.source,
        href:
          item.source === 'modelName'
            ? `/photos?model=${encodeURIComponent(item.name)}`
            : `/photos?tag=${encodeURIComponent(item.tagSlug)}`,
        bio: item.bio,
        avatarUrl: avatar,
        coverUrl: cover,
        setsCount: item.setsCount,
        photosCount: item.photosCount,
      })
    }

    return results
  })
}

export async function getVideoModelsStats(): Promise<VideoModelStat[]> {
  return withStatsCache('video-models-stats-v3', async () => {
    const byName = new Map<
      string,
      {
        name: string
        source: 'modelName' | 'tag'
        tagSlug: string
        bio: string
        videosCount: number
        totalViews: number
        latestDuration: string
        latestDurationMs: number
        coverMediaId: number | null
        coverLatestMs: number
      }
    >()

    const payload = await getPayloadClient()
    const modelTagsRes = await payload.find({
      collection: 'tags',
      where: { isModel: { equals: true } },
      limit: 500,
      pagination: false,
      depth: 0,
      select: { name: true, slug: true, description: true, isModel: true, aliases: true } as never,
    })
    const modelTags = modelTagsRes.docs as Tag[]
    const registry = buildModelAliasRegistry(modelTags)
    const tagMap = new Map<number, Tag>()
    for (const t of modelTags) {
      if (t.isModel) tagMap.set(t.id, t)
    }

    const upsertVideoModel = (params: {
      rawName: string
      source: 'modelName' | 'tag'
      tagSlug?: string
      bio?: string
      videosCount: number
      totalViews: number
      duration?: string
      durationMs: number
      coverMediaId: number | null
      coverMs: number
    }) => {
      const canonical = normalizeModelName(params.rawName, registry)
      if (!canonical) return
      const canonicalTag = registry.tagByCanonical.get(canonical)
      const resolvedBio =
        (typeof params.bio === 'string' && params.bio.trim()) ||
        (typeof canonicalTag?.description === 'string' && canonicalTag.description.trim()) ||
        (params.source === 'modelName' ? '出镜模特影像合集' : '专题人物与标签合集')
      const cleanDuration = typeof params.duration === 'string' && params.duration.trim() ? params.duration.trim() : ''

      const existing = byName.get(canonical)
      if (existing) {
        if (params.source === 'modelName') existing.source = 'modelName'
        if (!existing.tagSlug && params.tagSlug) existing.tagSlug = params.tagSlug
        existing.videosCount += params.videosCount
        existing.totalViews += params.totalViews
        if (cleanDuration && (existing.latestDuration === '—' || params.durationMs > existing.latestDurationMs)) {
          existing.latestDuration = cleanDuration
          existing.latestDurationMs = params.durationMs
        }
        if (params.coverMediaId && (!existing.coverMediaId || params.coverMs > existing.coverLatestMs)) {
          existing.coverMediaId = params.coverMediaId
          existing.coverLatestMs = params.coverMs
        }
      } else {
        byName.set(canonical, {
          name: canonical,
          source: params.source,
          tagSlug: params.tagSlug || (typeof canonicalTag?.slug === 'string' ? canonicalTag.slug : ''),
          bio: resolvedBio,
          videosCount: params.videosCount,
          totalViews: params.totalViews,
          latestDuration: cleanDuration || '—',
          latestDurationMs: cleanDuration ? params.durationMs : -1,
          coverMediaId: params.coverMediaId,
          coverLatestMs: params.coverMediaId ? params.coverMs : -1,
        })
      }
    }

    let sqlDone = false
    const dbWithPool = payload.db as PgPoolLike
    if (dbWithPool?.pool?.query) {
      try {
        const pubCond = `"status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW())`
        const vPubCond = `v."status" = 'published' AND (v."published_at" IS NULL OR v."published_at" <= NOW())`

        const [namedAggRes, namedLatestRes, namedCoversRes, tagAggRes, tagLatestRes, tagCoversRes] =
          await Promise.all([
            dbWithPool.pool.query(
              `SELECT BTRIM("model_name") AS "modelName",
                      COUNT(*)::bigint AS "videosCount",
                      COALESCE(SUM("view_count"), 0)::bigint AS "totalViews"
               FROM "videos"
               WHERE NULLIF(BTRIM("model_name"), '') IS NOT NULL AND ${pubCond}
               GROUP BY BTRIM("model_name")`,
            ),
            dbWithPool.pool.query(
              `SELECT DISTINCT ON (BTRIM("model_name"))
                      BTRIM("model_name") AS "modelName",
                      "duration",
                      COALESCE("published_at", "created_at") AS "latestAt"
               FROM "videos"
               WHERE NULLIF(BTRIM("model_name"), '') IS NOT NULL AND ${pubCond}
               ORDER BY BTRIM("model_name"), COALESCE("published_at", "created_at") DESC, "id" DESC`,
            ),
            dbWithPool.pool.query(
              `SELECT DISTINCT ON (BTRIM("model_name"))
                      BTRIM("model_name") AS "modelName",
                      "cover_image_id",
                      COALESCE("published_at", "created_at") AS "latestAt"
               FROM "videos"
               WHERE NULLIF(BTRIM("model_name"), '') IS NOT NULL AND "cover_image_id" IS NOT NULL AND ${pubCond}
               ORDER BY BTRIM("model_name"), COALESCE("published_at", "created_at") DESC, "id" DESC`,
            ),
            dbWithPool.pool.query(
              `SELECT t."name" AS "tagName",
                      t."slug" AS "tagSlug",
                      COALESCE(t."description", '') AS "tagDesc",
                      COUNT(DISTINCT v."id")::bigint AS "videosCount",
                      COALESCE(SUM(v."view_count"), 0)::bigint AS "totalViews"
               FROM "videos_rels" r
               INNER JOIN "videos" v ON v."id" = r."parent_id"
               INNER JOIN "tags" t ON t."id" = r."tags_id"
               WHERE r."tags_id" IS NOT NULL
                 AND NULLIF(BTRIM(v."model_name"), '') IS NULL
                 AND COALESCE(t."is_model", false)
                 AND ${vPubCond}
               GROUP BY t."id", t."name", t."slug", t."description"`,
            ),
            dbWithPool.pool.query(
              `SELECT DISTINCT ON (t."name")
                      t."name" AS "tagName",
                      v."duration",
                      COALESCE(v."published_at", v."created_at") AS "latestAt"
               FROM "videos_rels" r
               INNER JOIN "videos" v ON v."id" = r."parent_id"
               INNER JOIN "tags" t ON t."id" = r."tags_id"
               WHERE r."tags_id" IS NOT NULL
                 AND NULLIF(BTRIM(v."model_name"), '') IS NULL
                 AND COALESCE(t."is_model", false)
                 AND ${vPubCond}
               ORDER BY t."name", COALESCE(v."published_at", v."created_at") DESC, v."id" DESC`,
            ),
            dbWithPool.pool.query(
              `SELECT DISTINCT ON (t."name")
                      t."name" AS "tagName",
                      v."cover_image_id",
                      COALESCE(v."published_at", v."created_at") AS "latestAt"
               FROM "videos_rels" r
               INNER JOIN "videos" v ON v."id" = r."parent_id"
               INNER JOIN "tags" t ON t."id" = r."tags_id"
               WHERE r."tags_id" IS NOT NULL
                 AND NULLIF(BTRIM(v."model_name"), '') IS NULL
                 AND COALESCE(t."is_model", false)
                 AND v."cover_image_id" IS NOT NULL
                 AND ${vPubCond}
               ORDER BY t."name", COALESCE(v."published_at", v."created_at") DESC, v."id" DESC`,
            ),
          ])

        const namedLatestMap = new Map<string, { duration: string; latestMs: number }>()
        for (const r of namedLatestRes.rows || []) {
          const raw = typeof r.modelName === 'string' ? r.modelName.trim() : ''
          const duration = typeof r.duration === 'string' ? r.duration.trim() : ''
          const latestMs = r.latestAt ? new Date(String(r.latestAt)).getTime() : 0
          if (raw) {
            namedLatestMap.set(raw, { duration, latestMs: Number.isFinite(latestMs) ? latestMs : 0 })
          }
        }

        const namedCoverMap = new Map<string, { coverId: number; latestMs: number }>()
        for (const r of namedCoversRes.rows || []) {
          const raw = typeof r.modelName === 'string' ? r.modelName.trim() : ''
          const cid = Number(r.cover_image_id ?? 0)
          const latestMs = r.latestAt ? new Date(String(r.latestAt)).getTime() : 0
          if (raw && cid > 0) {
            namedCoverMap.set(raw, { coverId: cid, latestMs: Number.isFinite(latestMs) ? latestMs : 0 })
          }
        }

        for (const r of namedAggRes.rows || []) {
          const raw = typeof r.modelName === 'string' ? r.modelName.trim() : ''
          if (!raw) continue
          const videosCount = Number(r.videosCount ?? 0) || 0
          const totalViews = Number(r.totalViews ?? 0) || 0
          const latestInfo = namedLatestMap.get(raw)
          const coverInfo = namedCoverMap.get(raw)

          const names = resolveModelNames(raw, registry)
          for (const canonical of names) {
            upsertVideoModel({
              rawName: canonical,
              source: 'modelName',
              videosCount,
              totalViews,
              duration: latestInfo?.duration,
              durationMs: latestInfo?.latestMs ?? 0,
              coverMediaId: coverInfo?.coverId ?? null,
              coverMs: coverInfo?.latestMs ?? 0,
            })
          }
        }

        const tagDurationMap = new Map<string, { duration: string; latestMs: number }>()
        for (const r of tagLatestRes.rows || []) {
          const name = typeof r.tagName === 'string' ? r.tagName.trim() : ''
          const duration = typeof r.duration === 'string' ? r.duration.trim() : ''
          const latestMs = r.latestAt ? new Date(String(r.latestAt)).getTime() : 0
          if (name && duration) {
            tagDurationMap.set(name, { duration, latestMs: Number.isFinite(latestMs) ? latestMs : 0 })
          }
        }
        const tagCoverMap = new Map<string, { coverId: number; latestMs: number }>()
        for (const r of tagCoversRes.rows || []) {
          const name = typeof r.tagName === 'string' ? r.tagName.trim() : ''
          const cid = Number(r.cover_image_id ?? 0)
          const latestMs = r.latestAt ? new Date(String(r.latestAt)).getTime() : 0
          if (name && cid > 0) {
            tagCoverMap.set(name, { coverId: cid, latestMs: Number.isFinite(latestMs) ? latestMs : 0 })
          }
        }

        for (const r of tagAggRes.rows || []) {
          const name = typeof r.tagName === 'string' ? r.tagName.trim() : ''
          const slug = typeof r.tagSlug === 'string' ? r.tagSlug.trim() : ''
          if (!name || !slug) continue
          const videosCount = Number(r.videosCount ?? 0) || 0
          const totalViews = Number(r.totalViews ?? 0) || 0
          const coverInfo = tagCoverMap.get(name)
          const durInfo = tagDurationMap.get(name)
          upsertVideoModel({
            rawName: name,
            source: 'tag',
            tagSlug: slug,
            bio: typeof r.tagDesc === 'string' ? r.tagDesc : '',
            videosCount,
            totalViews,
            duration: durInfo?.duration,
            durationMs: durInfo?.latestMs ?? 0,
            coverMediaId: coverInfo?.coverId ?? null,
            coverMs: coverInfo?.latestMs ?? 0,
          })
        }
        sqlDone = true
      } catch {
        byName.clear()
      }
    }

    if (!sqlDone) {
      await forEachPublishedPage<Video>(
        'videos',
        {
          sort: '-publishedAt',
          select: { modelName: true, tags: true, coverImage: true, viewCount: true, duration: true, publishedAt: true, createdAt: true },
        },
        (docs) => {
          for (const v of docs) {
            const coverId = extractRelationId(v.coverImage)
            const views = Number(v.viewCount ?? 0)
            const rawTs = v.publishedAt || v.createdAt
            const latestMs = rawTs ? new Date(rawTs).getTime() : 0
            const resolvedNames = resolveModelNames(v.modelName, registry)
            if (resolvedNames.length > 0) {
              for (const canonical of resolvedNames) {
                upsertVideoModel({
                  rawName: canonical,
                  source: 'modelName',
                  videosCount: 1,
                  totalViews: views,
                  duration: v.duration || '',
                  durationMs: Number.isFinite(latestMs) ? latestMs : 0,
                  coverMediaId: coverId,
                  coverMs: Number.isFinite(latestMs) ? latestMs : 0,
                })
              }
              continue
            }

            for (const tagId of extractRelationIds(v.tags)) {
              const tag = tagMap.get(tagId)
              if (!tag?.name || !tag.slug) continue
              upsertVideoModel({
                rawName: tag.name,
                source: 'tag',
                tagSlug: tag.slug,
                bio: tag.description?.trim() || '专题人物与标签合集',
                videosCount: 1,
                totalViews: views,
                duration: v.duration || '',
                durationMs: Number.isFinite(latestMs) ? latestMs : 0,
                coverMediaId: coverId,
                coverMs: Number.isFinite(latestMs) ? latestMs : 0,
              })
            }
          }
        },
      )
    }

    const mediaIds = new Set<number>()
    for (const item of byName.values()) {
      if (item.coverMediaId) mediaIds.add(item.coverMediaId)
    }
    const mediaMap = await fetchMediaMapByIds(mediaIds)

    const results: VideoModelStat[] = []
    for (const item of byName.values()) {
      const cover = item.coverMediaId ? getMediaUrl(mediaMap.get(item.coverMediaId), 'card') || '' : ''
      const avatar = item.coverMediaId ? getMediaUrl(mediaMap.get(item.coverMediaId), 'thumbnail') || cover : ''
      results.push({
        key: `${item.source}:${item.name}`,
        name: item.name,
        source: item.source,
        href:
          item.source === 'modelName'
            ? `/videos?model=${encodeURIComponent(item.name)}`
            : `/videos?tag=${encodeURIComponent(item.tagSlug)}`,
        bio: item.bio,
        avatarUrl: avatar,
        coverUrl: cover,
        videosCount: item.videosCount,
        totalViews: item.totalViews,
        latestDuration: item.latestDuration,
      })
    }

    return results
  })
}
