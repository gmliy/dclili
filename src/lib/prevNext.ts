import { getPayloadClient, getPublishedWhere } from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import type { TargetCollection } from '@/payload-types'

type AdjacentContentItem = {
  id: number
  title: string
  slug: string
  href: string
}

export type PrevNextResult = {
  scopeLabel: string | null
  prev: AdjacentContentItem | null
  next: AdjacentContentItem | null
}

/**
 * 查询同主分类（无分类时按全频道）下的上一篇/下一篇已发布内容。
 * 约定：prev = 发布时间更早的上一条（Older），next = 发布时间更新的下一条（Newer）。
 * 使用 content: 命名空间短时缓存，内容新增/编辑/删除时随 invalidateContentListCache 自动刷新。
 */
export async function fetchPrevNextItems(
  collection: TargetCollection,
  currentDoc: { id: number; publishedAt?: string | null; createdAt: string },
  primaryCategory?: { id: number; name: string } | null,
  options?: { galleryType?: 'photo' | 'portrait' },
): Promise<PrevNextResult> {
  const anchorTime = currentDoc.publishedAt || currentDoc.createdAt
  if (!anchorTime) {
    return { scopeLabel: null, prev: null, next: null }
  }

  const catKey = primaryCategory?.id ? String(primaryCategory.id) : 'all'
  const typeKey = collection === 'galleries' && options?.galleryType ? `:${options.galleryType}` : ''
  const cacheKey = `content:prevnext:${collection}${typeKey}:${currentDoc.id}:${catKey}`

  return getCachedOrCompute(
    cacheKey,
    45_000,
    async () => {
      const payload = await getPayloadClient()
      const publishedWhere = getPublishedWhere()
      const baseConditions: Record<string, unknown>[] = [
        publishedWhere,
        { id: { not_equals: currentDoc.id } },
      ]
      if (collection === 'galleries' && options?.galleryType) {
        if (options.galleryType === 'portrait') {
          baseConditions.push({ galleryType: { equals: 'portrait' } })
        } else {
          baseConditions.push({
            or: [{ galleryType: { equals: 'photo' } }, { galleryType: { exists: false } }],
          })
        }
      }
      if (primaryCategory?.id) {
        baseConditions.push({ categories: { in: [primaryCategory.id] } })
      }

      const [prevRes, nextRes] = await Promise.all([
        payload.find({
          collection,
          where: {
            and: [
              ...baseConditions,
              {
                or: [
                  { publishedAt: { less_than: anchorTime } },
                  {
                    and: [
                      { publishedAt: { equals: anchorTime } },
                      { id: { less_than: currentDoc.id } },
                    ],
                  },
                  {
                    and: [
                      { publishedAt: { exists: false } },
                      { createdAt: { less_than: anchorTime } },
                    ],
                  },
                ],
              },
            ],
          } as never,
          sort: ['-publishedAt', '-id'],
          limit: 1,
          pagination: false,
          depth: 0,
          select: { title: true, slug: true } as never,
        }),
        payload.find({
          collection,
          where: {
            and: [
              ...baseConditions,
              {
                or: [
                  { publishedAt: { greater_than: anchorTime } },
                  {
                    and: [
                      { publishedAt: { equals: anchorTime } },
                      { id: { greater_than: currentDoc.id } },
                    ],
                  },
                  {
                    and: [
                      { publishedAt: { exists: false } },
                      { createdAt: { greater_than: anchorTime } },
                    ],
                  },
                ],
              },
            ],
          } as never,
          sort: ['publishedAt', 'id'],
          limit: 1,
          pagination: false,
          depth: 0,
          select: { title: true, slug: true } as never,
        }),
      ])

      const toItem = (raw: unknown): AdjacentContentItem | null => {
        if (!raw || typeof raw !== 'object') return null
        const doc = raw as { id?: number; title?: string; slug?: string }
        if (!doc.id || !doc.slug || !doc.title) return null
        return {
          id: doc.id,
          title: doc.title,
          slug: doc.slug,
          href: `/${collection === 'galleries' ? 'photos' : collection}/${encodeURIComponent(doc.slug)}`,
        }
      }

      return {
        scopeLabel: primaryCategory?.name || null,
        prev: toItem(prevRes.docs[0]),
        next: toItem(nextRes.docs[0]),
      }
    },
    { staleWhileRevalidateMs: 90_000 },
  )
}
