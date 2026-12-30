import { ArrowLeft } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'

import { ArticleCard, VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { type BasicSortMode, type ChannelTab, resolveBasicSort, resolveChannelTab } from '@/components/FilterBar'
import { MasonryGallery } from '@/components/MasonryGallery'
import {
  extractCategories,
  extractRelationId,
  fetchArticlesForList,
  fetchGalleriesForList,
  fetchVideosForList,
  getCachedCategories,
  getPayloadClient,
  getPublishedWhere,
  getServerUrl,
  getSiteSettings,
  safeDecodeSlug,
} from '@/lib/payload'
import { preloadChannelFirstLcp } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import { getCategoryChannelStats } from '@/lib/taxonomyStats'
import type { Article, Category, Gallery, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

type CategoryDetailPageProps = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ type?: string; sort?: string }>
}

const findCategoryBySlug = cache(async (slug: string): Promise<Category | null> => {
  const cached = await getCachedCategories().catch(() => [])
  const hit = cached.find((c) => c.slug === slug)
  if (hit) return hit
  const payload = await getPayloadClient()
  const res = await payload.find({
    collection: 'categories',
    where: { slug: { equals: slug } },
    limit: 1,
    pagination: false,
    depth: 0,
  })
  return (res.docs[0] as Category | undefined) ?? null
})

export async function generateMetadata({ params, searchParams }: CategoryDetailPageProps): Promise<Metadata> {
  const [{ slug: rawSlug }, { type, sort }] = await Promise.all([params, searchParams])
  const slug = safeDecodeSlug(rawSlug)
  if (!slug) notFound()
  try {
    const [cat, settings, catStats] = await Promise.all([
      findCategoryBySlug(slug),
      getSiteSettings(),
      getCategoryChannelStats().catch(() => null),
    ])
    if (!cat) notFound()
    const hasFilterParams = Boolean((type && type !== 'all') || (sort && sort !== 'latest'))
    const matchedStat = catStats?.find((c) => c.id === cat.id)
    const isEmptyCategory = catStats !== null ? (!matchedStat || matchedStat.total === 0) : false
    return buildPageMetadata({
      title: cat.name,
      description:
        cat.description?.trim() ||
        settings.seoDefaultDescription?.trim() ||
        `浏览「${cat.name}」栏目下的全部视频、写真图集与专栏文章`,
      path: `/categories/${encodeURIComponent(cat.slug)}`,
      noindex: hasFilterParams || isEmptyCategory,
      follow: true,
      settings,
    })
  } catch (err) {
    if (err && typeof err === 'object' && 'digest' in err) throw err
    return { title: '栏目未找到', robots: { index: false, follow: false } }
  }
}

export default async function CategoryDetailPage({ params, searchParams }: CategoryDetailPageProps) {
  const [{ slug: rawSlug }, { type, sort: sortRaw }] = await Promise.all([params, searchParams])
  const slug = safeDecodeSlug(rawSlug)
  if (!slug) notFound()

  const activeTab = resolveChannelTab(type)
  const { mode: activeSort, field: sortField } = resolveBasicSort(sortRaw)
  const category = await findCategoryBySlug(slug)
  if (!category) notFound()

  const manualVideoIds: number[] = []
  const manualGalleryIds: number[] = []
  const manualArticleIds: number[] = []
  if (Array.isArray(category.featuredContents)) {
    for (const entry of category.featuredContents) {
      if (!entry || typeof entry !== 'object') continue
      const id = extractRelationId(entry.value)
      if (!id) continue
      if (entry.relationTo === 'videos' && !manualVideoIds.includes(id)) {
        manualVideoIds.push(id)
      } else if (entry.relationTo === 'galleries' && !manualGalleryIds.includes(id)) {
        manualGalleryIds.push(id)
      } else if (entry.relationTo === 'articles' && !manualArticleIds.includes(id)) {
        manualArticleIds.push(id)
      }
    }
  }

  const mergeCuratedFirst = <T extends { id: number; categories?: (number | Category)[] | null }>(
    orderedIds: number[],
    manualDocs: T[],
    regularRes: { docs: T[]; totalDocs: number },
    limit: number,
  ) => {
    if (orderedIds.length === 0 || manualDocs.length === 0) return regularRes
    const byId = new Map(manualDocs.map((d) => [d.id, d]))
    const curated = orderedIds
      .map((id) => byId.get(id))
      .filter((d): d is T => Boolean(d))
    if (curated.length === 0) return regularRes
    const curatedIdSet = new Set(curated.map((d) => d.id))
    const extraCount = curated.filter(
      (d) => !extractCategories(d.categories).some((c) => c.id === category.id),
    ).length
    return {
      docs: [...curated, ...regularRes.docs.filter((d) => !curatedIdSet.has(d.id))].slice(0, limit),
      totalDocs: Math.max(regularRes.totalDocs + extraCount, Math.min(limit, curated.length)),
    }
  }

  const useCategoryCuration = activeSort === 'latest'

  const loadCategoryContent = async () => {
    const payload = await getPayloadClient()
    const publishedWhere = getPublishedWhere()
    const itemWhere = {
      and: [publishedWhere, { categories: { in: [category.id] } }],
    }
    const wantVideos = activeTab === 'all' || activeTab === 'videos'
    const wantGalleries = activeTab === 'all' || activeTab === 'galleries'
    const wantArticles = activeTab === 'all' || activeTab === 'articles'

    const [
      videosRes,
      galleriesRes,
      articlesRes,
      manualVideosRes,
      manualGalleriesRes,
      manualArticlesRes,
    ] = await Promise.all([
      wantVideos
        ? fetchVideosForList({
            where: itemWhere,
            sort: sortField,
            limit: 24,
          })
        : payload
            .count({ collection: 'videos', where: itemWhere })
            .then((c) => ({ docs: [] as Video[], totalDocs: c.totalDocs })),
      wantGalleries
        ? fetchGalleriesForList({
            where: itemWhere,
            sort: sortField,
            limit: 24,
          })
        : payload
            .count({ collection: 'galleries', where: itemWhere })
            .then((c) => ({ docs: [] as Gallery[], totalDocs: c.totalDocs })),
      wantArticles
        ? fetchArticlesForList({
            where: itemWhere,
            sort: sortField,
            limit: 24,
          })
        : payload
            .count({ collection: 'articles', where: itemWhere })
            .then((c) => ({ docs: [] as Article[], totalDocs: c.totalDocs })),
      useCategoryCuration && wantVideos && manualVideoIds.length > 0
        ? fetchVideosForList({
            where: { and: [publishedWhere, { id: { in: manualVideoIds } }] },
            limit: manualVideoIds.length,
            pagination: false,
          })
        : Promise.resolve({ docs: [] as Video[] }),
      useCategoryCuration && wantGalleries && manualGalleryIds.length > 0
        ? fetchGalleriesForList({
            where: { and: [publishedWhere, { id: { in: manualGalleryIds } }] },
            limit: manualGalleryIds.length,
            pagination: false,
          })
        : Promise.resolve({ docs: [] as Gallery[] }),
      useCategoryCuration && wantArticles && manualArticleIds.length > 0
        ? fetchArticlesForList({
            where: { and: [publishedWhere, { id: { in: manualArticleIds } }] },
            limit: manualArticleIds.length,
            pagination: false,
          })
        : Promise.resolve({ docs: [] as Article[] }),
    ])

    return {
      videosRes: useCategoryCuration
        ? mergeCuratedFirst(manualVideoIds, manualVideosRes.docs as Video[], videosRes, 24)
        : videosRes,
      galleriesRes: useCategoryCuration
        ? mergeCuratedFirst(manualGalleryIds, manualGalleriesRes.docs as Gallery[], galleriesRes, 24)
        : galleriesRes,
      articlesRes: useCategoryCuration
        ? mergeCuratedFirst(manualArticleIds, manualArticlesRes.docs as Article[], articlesRes, 24)
        : articlesRes,
    }
  }

  const { videosRes, galleriesRes, articlesRes } = await getCachedOrCompute(
    `content:cat:${category.id}:${activeTab}:${activeSort}`,
    45_000,
    loadCategoryContent,
    { staleWhileRevalidateMs: 90_000 },
  )

  const videos = videosRes.docs as Video[]
  const galleries = galleriesRes.docs as Gallery[]
  const articles = articlesRes.docs as Article[]
  const totalCount = videosRes.totalDocs + galleriesRes.totalDocs + articlesRes.totalDocs

  const buildHref = (nextType: ChannelTab, nextSort: BasicSortMode) => {
    const paramsObj = new URLSearchParams()
    if (nextType !== 'all') paramsObj.set('type', nextType)
    if (nextSort !== 'latest') paramsObj.set('sort', nextSort)
    const q = paramsObj.toString()
    const base = `/categories/${encodeURIComponent(category.slug)}`
    return q ? `${base}?${q}` : base
  }

  const tabs: Array<{ key: ChannelTab; label: string; count: number }> = [
    { key: 'all', label: '全部', count: totalCount },
    { key: 'videos', label: '视频', count: videosRes.totalDocs },
    { key: 'galleries', label: '写真', count: galleriesRes.totalDocs },
    { key: 'articles', label: '文章', count: articlesRes.totalDocs },
  ]

  const isEmpty =
    (activeTab === 'all' && videos.length === 0 && galleries.length === 0 && articles.length === 0) ||
    (activeTab === 'videos' && videos.length === 0) ||
    (activeTab === 'galleries' && galleries.length === 0) ||
    (activeTab === 'articles' && articles.length === 0)

  const serverUrl = getServerUrl()
  const catPath = `/categories/${encodeURIComponent(category.slug)}`
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: category.name,
    description: category.description || `浏览「${category.name}」栏目下的全部内容`,
    path: catPath,
    items: [
      ...videos.map((v) => ({ name: v.title, path: `/videos/${encodeURIComponent(v.slug)}` })),
      ...galleries.map((g) => ({ name: g.title, path: `/galleries/${encodeURIComponent(g.slug)}` })),
      ...articles.map((a) => ({ name: a.title, path: `/articles/${encodeURIComponent(a.slug)}` })),
    ],
    baseUrl: serverUrl,
  })
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '栏目分类', path: '/categories' },
      { name: category.name, path: catPath },
    ],
    serverUrl,
  )

  preloadChannelFirstLcp({
    video: activeTab === 'all' || activeTab === 'videos' ? videos[0] : undefined,
    gallery: activeTab === 'all' || activeTab === 'galleries' ? galleries[0] : undefined,
    article: activeTab === 'all' || activeTab === 'articles' ? articles[0] : undefined,
  })

  return (
    <div className="space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionJsonLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, '\\u003c') }}
      />

      <header className="space-y-4">
        <Link
          prefetch={false}
          href="/categories"
          className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回全部栏目</span>
        </Link>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="page-title">{category.name}</h1>
            <span
              className="shrink-0 tabular-nums rounded-[6px] px-2.5 py-1 text-xs font-medium"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
            >
              共 {totalCount} 条内容
            </span>
          </div>
          {category.description ? (
            <p className="max-w-2xl text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {category.description}
            </p>
          ) : null}
        </div>

        <div
          className="flex flex-col justify-between gap-3 border-b pb-1 sm:flex-row sm:items-center"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-6 overflow-x-auto scroll-hint-x">
            {tabs.map((tab) => {
              const active = activeTab === tab.key
              return (
                <Link
                  prefetch={false}
                  key={tab.key}
                  href={buildHref(tab.key, activeSort)}
                  className={`relative inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm transition-colors hover:text-[var(--text)] ${
                    active ? 'font-semibold text-[var(--text)]' : 'font-normal text-[var(--text-secondary)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="tabular-nums text-xs opacity-70">{tab.count}</span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[1.5px]"
                      style={{ backgroundColor: 'var(--text)' }}
                    />
                  )}
                </Link>
              )
            })}
          </div>

          <div className="flex shrink-0 items-center gap-1 pb-2 sm:pb-1">
            {(
              [
                ['latest', '最新'],
                ['views', '热门'],
              ] as const
            ).map(([key, label]) => {
              const active = activeSort === key
              return (
                <Link
                  prefetch={false}
                  key={key}
                  href={buildHref(activeTab, key)}
                  className="inline-flex min-h-8 items-center rounded-[6px] px-2.5 text-xs transition-colors"
                  style={
                    active
                      ? { backgroundColor: 'var(--surface-muted)', color: 'var(--text)', fontWeight: 600 }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {label}
                </Link>
              )
            })}
          </div>
        </div>
      </header>

      {isEmpty ? (
        <EmptyState title="该栏目下暂无内容" description="可以切换上方频道或返回全部栏目浏览其他内容" />
      ) : (
        <div className="space-y-12">
          {(activeTab === 'all' || activeTab === 'videos') && videos.length > 0 && (
            <section className="space-y-5">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                  视频作品{' '}
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({videosRes.totalDocs})
                  </span>
                </h2>
                {videosRes.totalDocs > videos.length && (
                  <Link
                    prefetch={false}
                    href={`/videos?category=${encodeURIComponent(category.slug)}${activeSort !== 'latest' ? `&sort=${activeSort}` : ''}`}
                    className="text-xs font-medium hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部视频 →
                  </Link>
                )}
              </div>
              <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
                {videos.map((v, idx) => (
                  <VideoCard key={v.id} video={v} priority={idx === 0} eager={idx > 0 && idx < 4} />
                ))}
              </div>
            </section>
          )}

          {(activeTab === 'all' || activeTab === 'galleries') && galleries.length > 0 && (
            <section
              className={`${activeTab === 'all' && videos.length > 0 ? 'cv-auto ' : ''}space-y-5 border-t pt-10 first:border-t-0 first:pt-0`}
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                  写真图集{' '}
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({galleriesRes.totalDocs})
                  </span>
                </h2>
                {galleriesRes.totalDocs > galleries.length && (
                  <Link
                    prefetch={false}
                    href={`/galleries?category=${encodeURIComponent(category.slug)}${activeSort !== 'latest' ? `&sort=${activeSort}` : ''}`}
                    className="text-xs font-medium hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部图集 →
                  </Link>
                )}
              </div>
              <MasonryGallery galleries={galleries} keyPrefix="cat-g" priorityCount={videos.length === 0 ? 4 : 0} />
            </section>
          )}

          {(activeTab === 'all' || activeTab === 'articles') && articles.length > 0 && (
            <section
              className={`${activeTab === 'all' && (videos.length > 0 || galleries.length > 0) ? 'cv-auto ' : ''}space-y-5 border-t pt-10 first:border-t-0 first:pt-0`}
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                  专栏文章{' '}
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({articlesRes.totalDocs})
                  </span>
                </h2>
                {articlesRes.totalDocs > articles.length && (
                  <Link
                    prefetch={false}
                    href={`/articles?category=${encodeURIComponent(category.slug)}${activeSort !== 'latest' ? `&sort=${activeSort}` : ''}`}
                    className="text-xs font-medium hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部文章 →
                  </Link>
                )}
              </div>
              <div className="max-w-4xl">
                {articles.map((a, idx) => (
                  <ArticleCard
                    key={a.id}
                    article={a}
                    layout="row"
                    priority={videos.length === 0 && galleries.length === 0 && idx === 0}
                    eager={videos.length === 0 && galleries.length === 0 && idx > 0 && idx < 3}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
