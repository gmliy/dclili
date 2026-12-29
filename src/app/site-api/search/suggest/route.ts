import { NextResponse } from 'next/server'

import { getCachedTags, getPayloadClient, getPublishedWhere } from '@/lib/payload'
import { checkRateLimit } from '@/lib/rateLimit'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import type { Article, Gallery, Tag, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

type SearchSuggestItem = {
  type: 'videos' | 'galleries' | 'articles'
  id: number
  title: string
  href: string
  badge: string
}

type SearchSuggestTag = {
  id: number
  name: string
  slug: string
}

export async function GET(request: Request) {
  const rate = checkRateLimit(request, 'search:suggest', {
    limit: 60,
    directLimit: 300,
    windowMs: 60 * 1000,
  })
  if (!rate.allowed) {
    return NextResponse.json(
      { tags: [], items: [] },
      {
        status: 429,
        headers: {
          'Retry-After': String(rate.retryAfterSeconds),
          'Cache-Control': 'no-store',
        },
      },
    )
  }

  const url = new URL(request.url)
  const keyword = (url.searchParams.get('q') || '').trim().slice(0, 50)
  if (!keyword) {
    return NextResponse.json(
      { tags: [], items: [] },
      { headers: { 'Cache-Control': 'public, max-age=300' } },
    )
  }

  try {
    const { tags, items } = await getCachedOrCompute(
      `content:suggest:${keyword.toLowerCase()}`,
      30_000,
      async () => {
    const [payload, cachedTags] = await Promise.all([getPayloadClient(), getCachedTags()])
    const publishedWhere = getPublishedWhere()
    const lowerKeyword = keyword.toLowerCase()
    const useCachedTags = cachedTags.length < 100

    const [tagsRes, videosRes, galleriesRes, articlesRes] = await Promise.all([
      useCachedTags
        ? Promise.resolve({
            docs: cachedTags
              .filter(
                (t) =>
                  t.name.toLowerCase().includes(lowerKeyword) ||
                  (t.slug && t.slug.toLowerCase().includes(lowerKeyword)),
              )
              .slice(0, 6),
          })
        : payload.find({
            collection: 'tags',
            where: { or: [{ name: { contains: keyword } }, { slug: { contains: keyword } }] },
            limit: 6,
            pagination: false,
            depth: 0,
            select: { name: true, slug: true } as never,
          }),
      payload.find({
        collection: 'videos',
        where: {
          and: [publishedWhere, { title: { contains: keyword } }],
        },
        sort: '-viewCount',
        limit: 4,
        pagination: false,
          depth: 0,
        select: { title: true, slug: true } as never,
      }),
      payload.find({
        collection: 'galleries',
        where: {
          and: [publishedWhere, { title: { contains: keyword } }],
        },
        sort: '-viewCount',
        limit: 4,
        pagination: false,
          depth: 0,
        select: { title: true, slug: true, galleryType: true } as never,
      }),
      payload.find({
        collection: 'articles',
        where: {
          and: [publishedWhere, { title: { contains: keyword } }],
        },
        sort: '-viewCount',
        limit: 3,
        pagination: false,
          depth: 0,
        select: { title: true, slug: true } as never,
      }),
    ])

    const tags: SearchSuggestTag[] = (tagsRes.docs as Tag[]).map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
    }))

    const items: SearchSuggestItem[] = [
      ...(videosRes.docs as Video[]).map((v) => ({
        type: 'videos' as const,
        id: v.id,
        title: v.title,
        href: `/videos/${encodeURIComponent(v.slug)}`,
        badge: '视频',
      })),
      ...(galleriesRes.docs as Gallery[]).map((g) => ({
        type: 'galleries' as const,
        id: g.id,
        title: g.title,
        href: `/galleries/${encodeURIComponent(g.slug)}`,
        badge: g.galleryType === 'portrait' ? '写真' : '图集',
      })),
      ...(articlesRes.docs as Article[]).map((a) => ({
        type: 'articles' as const,
        id: a.id,
        title: a.title,
        href: `/articles/${encodeURIComponent(a.slug)}`,
        badge: '文章',
      })),
    ]

      return { tags, items }
      },
      { staleWhileRevalidateMs: 60_000 },
    )

    return NextResponse.json(
      { tags, items },
      {
        headers: {
          'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
        },
      },
    )
  } catch (error) {
    console.error('[search/suggest] 联想查询失败:', error)
    return NextResponse.json(
      { tags: [], items: [] },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
