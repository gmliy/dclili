import { Folder } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'

import { Breadcrumb } from '@/components/Breadcrumb'
import { CategorySwitcher } from '@/components/CategorySwitcher'
import { ArticleCard, VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { type BasicSortMode, type ChannelTab, resolveBasicSort, resolveChannelTab } from '@/components/FilterBar'
import { MasonryGallery } from '@/components/MasonryGallery'
import { Pagination } from '@/components/Pagination'
import {
  extractCategories,
  extractRelationId,
  fetchArticlesForList,
  fetchGalleriesForList,
  fetchVideosForList,
  getCachedCategories,
  getMediaUrl,
  getPayloadClient,
  getPublishedWhere,
  getServerUrl,
  getSiteSettings,
  safeDecodeSlug,
} from '@/lib/payload'
import { preloadChannelFirstLcp } from '@/lib/lcpPreload'
import { isReservedCategorySlug } from '@/lib/reservedSlugs'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import { getCategoryChannelStats } from '@/lib/taxonomyStats'
import type { Article, Category, Gallery, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

const OVERVIEW_VIDEO_LIMIT = 8
const OVERVIEW_GALLERY_LIMIT = 10
const OVERVIEW_ARTICLE_LIMIT = 6

const CHANNEL_PAGE_LIMITS: Record<Exclude<ChannelTab, 'all'>, number> = {
  videos: 12,
  galleries: 20,
  articles: 12,
}

type CategoryDetailPageProps = {
  params: Promise<{ categorySlug: string }>
  searchParams: Promise<{ type?: string; sort?: string; page?: string }>
}

const findCategoryBySlug = cache(async (slug: string): Promise<Category | null> => {
  if (!slug || isReservedCategorySlug(slug)) return null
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
  const [{ categorySlug: rawSlug }, { type, sort, page }] = await Promise.all([params, searchParams])
  const slug = safeDecodeSlug(rawSlug)
  if (!slug || isReservedCategorySlug(slug)) notFound()
  try {
    const [cat, settings, catStats] = await Promise.all([
      findCategoryBySlug(slug),
      getSiteSettings(),
      getCategoryChannelStats().catch(() => null),
    ])
    if (!cat) notFound()
    const currentPage = Math.max(1, Number.parseInt(page || '1', 10) || 1)
    const hasFilterParams = Boolean((type && type !== 'all') || (sort && sort !== 'latest') || currentPage > 1)
    const matchedStat = catStats?.find((c) => c.id === cat.id)
    const isEmptyCategory = catStats !== null ? (!matchedStat || matchedStat.total === 0) : false
    return buildPageMetadata({
      title: cat.seoTitle?.trim() || cat.name,
      description:
        cat.seoDescription?.trim() ||
        cat.description?.trim() ||
        settings.seoDefaultDescription?.trim() ||
        `浏览「${cat.name}」栏目下的全部视频、写真图集与精选文章`,
      path: `/${encodeURIComponent(cat.slug)}`,
      ogSection: 'categories',
      noindex: cat.noIndex === true || hasFilterParams || isEmptyCategory,
      follow: true,
      settings,
    })
  } catch (err) {
    if (err && typeof err === 'object' && 'digest' in err) throw err
    return { title: '栏目未找到', robots: { index: false, follow: false } }
  }
}

export default async function CategoryDetailPage({ params, searchParams }: CategoryDetailPageProps) {
  const [{ categorySlug: rawSlug }, { type, sort: sortRaw, page: pageRaw }] = await Promise.all([params, searchParams])
  const slug = safeDecodeSlug(rawSlug)
  if (!slug || isReservedCategorySlug(slug)) notFound()

  const activeTab = resolveChannelTab(type)
  const { mode: activeSort, field: sortField } = resolveBasicSort(sortRaw)
  const currentPage = activeTab === 'all' ? 1 : Math.max(1, Number.parseInt(pageRaw || '1', 10) || 1)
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
    regularRes: { docs: T[]; totalDocs: number; totalPages: number; page?: number },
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
    const totalDocs = Math.max(regularRes.totalDocs + extraCount, Math.min(limit, curated.length))
    return {
      ...regularRes,
      docs: [...curated, ...regularRes.docs.filter((d) => !curatedIdSet.has(d.id))].slice(0, limit),
      totalDocs,
      totalPages: Math.max(regularRes.totalPages, Math.ceil(totalDocs / limit)),
    }
  }

  const useCategoryCuration = activeSort === 'latest' && currentPage === 1
  const videoLimit = activeTab === 'all' ? OVERVIEW_VIDEO_LIMIT : CHANNEL_PAGE_LIMITS.videos
  const galleryLimit = activeTab === 'all' ? OVERVIEW_GALLERY_LIMIT : CHANNEL_PAGE_LIMITS.galleries
  const articleLimit = activeTab === 'all' ? OVERVIEW_ARTICLE_LIMIT : CHANNEL_PAGE_LIMITS.articles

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
            page: activeTab === 'videos' ? currentPage : 1,
            limit: videoLimit,
          })
        : payload
            .count({ collection: 'videos', where: itemWhere })
            .then((c) => ({ docs: [] as Video[], totalDocs: c.totalDocs, totalPages: 1, page: 1 })),
      wantGalleries
        ? fetchGalleriesForList({
            where: itemWhere,
            sort: sortField,
            page: activeTab === 'galleries' ? currentPage : 1,
            limit: galleryLimit,
          })
        : payload
            .count({ collection: 'galleries', where: itemWhere })
            .then((c) => ({ docs: [] as Gallery[], totalDocs: c.totalDocs, totalPages: 1, page: 1 })),
      wantArticles
        ? fetchArticlesForList({
            where: itemWhere,
            sort: sortField,
            page: activeTab === 'articles' ? currentPage : 1,
            limit: articleLimit,
          })
        : payload
            .count({ collection: 'articles', where: itemWhere })
            .then((c) => ({ docs: [] as Article[], totalDocs: c.totalDocs, totalPages: 1, page: 1 })),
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
        ? mergeCuratedFirst(manualVideoIds, manualVideosRes.docs as Video[], videosRes, videoLimit)
        : videosRes,
      galleriesRes: useCategoryCuration
        ? mergeCuratedFirst(manualGalleryIds, manualGalleriesRes.docs as Gallery[], galleriesRes, galleryLimit)
        : galleriesRes,
      articlesRes: useCategoryCuration
        ? mergeCuratedFirst(manualArticleIds, manualArticlesRes.docs as Article[], articlesRes, articleLimit)
        : articlesRes,
    }
  }

  const shouldCache = currentPage <= 3
  const [{ videosRes, galleriesRes, articlesRes }, catStats, allCategories] = await Promise.all([
    shouldCache
      ? getCachedOrCompute(
          `content:cat:${category.id}:${activeTab}:${activeSort}:p${currentPage}`,
          45_000,
          loadCategoryContent,
          { staleWhileRevalidateMs: 90_000 },
        )
      : loadCategoryContent(),
    getCategoryChannelStats().catch(() => []),
    getCachedCategories().catch(() => []),
  ])

  const switcherCategories = (allCategories.length > 0 ? allCategories : [category]).map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
  }))

  const videos = videosRes.docs as Video[]
  const galleries = galleriesRes.docs as Gallery[]
  const articles = articlesRes.docs as Article[]
  const totalCount = videosRes.totalDocs + galleriesRes.totalDocs + articlesRes.totalDocs
  const matchedStat = catStats.find((c) => c.id === category.id)
  const categoryCoverUrl =
    matchedStat?.coverUrl ||
    getMediaUrl(galleries[0]?.coverImage, 'thumbnail') ||
    getMediaUrl(videos[0]?.coverImage, 'thumbnail') ||
    getMediaUrl(articles[0]?.coverImage, 'thumbnail') ||
    ''

  const catPath = `/${encodeURIComponent(category.slug)}`
  const buildHref = (nextType: ChannelTab, nextSort: BasicSortMode) => {
    const paramsObj = new URLSearchParams()
    if (nextType !== 'all') paramsObj.set('type', nextType)
    if (nextSort !== 'latest') paramsObj.set('sort', nextSort)
    const q = paramsObj.toString()
    return q ? `${catPath}?${q}` : catPath
  }

  const tabs: Array<{ key: ChannelTab; label: string; count: number }> = [
    { key: 'all', label: '全部', count: totalCount },
    { key: 'galleries', label: '写真', count: galleriesRes.totalDocs },
    { key: 'videos', label: '视频', count: videosRes.totalDocs },
    { key: 'articles', label: '文章', count: articlesRes.totalDocs },
  ]

  const isEmpty =
    (activeTab === 'all' && videos.length === 0 && galleries.length === 0 && articles.length === 0) ||
    (activeTab === 'videos' && videos.length === 0) ||
    (activeTab === 'galleries' && galleries.length === 0) ||
    (activeTab === 'articles' && articles.length === 0)

  const serverUrl = getServerUrl()
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: category.name,
    description: category.description || `浏览「${category.name}」栏目下的全部内容`,
    path: catPath,
    items: [
      ...galleries.map((g) => ({ name: g.title, path: `/photos/${encodeURIComponent(g.slug)}` })),
      ...videos.map((v) => ({ name: v.title, path: `/videos/${encodeURIComponent(v.slug)}` })),
      ...articles.map((a) => ({ name: a.title, path: `/articles/${encodeURIComponent(a.slug)}` })),
    ],
    baseUrl: serverUrl,
  })
  preloadChannelFirstLcp({
    gallery: activeTab === 'all' || activeTab === 'galleries' ? galleries[0] : undefined,
    video:
      activeTab === 'videos' || (activeTab === 'all' && galleries.length === 0)
        ? videos[0]
        : undefined,
    article:
      activeTab === 'articles' || (activeTab === 'all' && galleries.length === 0 && videos.length === 0)
        ? articles[0]
        : undefined,
  })

  const activeChannelTotalPages =
    activeTab === 'videos'
      ? videosRes.totalPages
      : activeTab === 'galleries'
        ? galleriesRes.totalPages
        : activeTab === 'articles'
          ? articlesRes.totalPages
          : 1
  const activeChannelCurrentPage =
    activeTab === 'videos'
      ? (videosRes.page ?? currentPage)
      : activeTab === 'galleries'
        ? (galleriesRes.page ?? currentPage)
        : activeTab === 'articles'
          ? (articlesRes.page ?? currentPage)
          : 1

  return (
    <div data-testid="category-detail-page" className="w-full space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionJsonLd).replace(/</g, '\\u003c') }}
      />

      <header className="w-full">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: category.name },
          ]}
          currentPath={catPath}
          className="mb-4"
        />

        {/* 纯白开放式页头：左侧 3:4 竖版海报小封面 + 标题与简介，右侧极简细线「切换栏目」入口 */}
        <div
          data-testid="category-hero-header"
          className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3.5 sm:gap-4">
            <div
              data-testid="category-hero-thumb"
              className="h-16 w-12 shrink-0 overflow-hidden rounded-lg ring-1 ring-black/5 dark:ring-white/10 sm:h-[84px] sm:w-16"
              style={{ backgroundColor: 'var(--surface-muted)' }}
            >
              {categoryCoverUrl ? (
                <img
                  src={categoryCoverUrl}
                  alt={category.name}
                  width={64}
                  height={84}
                  loading="eager"
                  decoding="async"
                  className="h-full w-full object-cover object-top"
                />
              ) : (
                <div
                  className="flex h-full w-full items-center justify-center"
                  style={{ color: 'var(--text-muted)' }}
                  aria-hidden="true"
                >
                  <Folder className="h-5 w-5 opacity-60 sm:h-6 sm:w-6" strokeWidth={1.5} />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2 sm:block">
                <h1
                  className="truncate text-xl font-semibold leading-[1.2] tracking-[-0.02em] sm:text-[28px]"
                  style={{ color: 'var(--text)' }}
                >
                  {category.name}
                </h1>
                {switcherCategories.length > 0 && (
                  <div className="shrink-0 sm:hidden">
                    <CategorySwitcher categories={switcherCategories} currentSlug={category.slug} />
                  </div>
                )}
              </div>
              {category.description ? (
                <p
                  className="line-clamp-2 max-w-xl text-sm leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {category.description}
                </p>
              ) : null}
            </div>
          </div>

          {switcherCategories.length > 0 && (
            <div className="hidden shrink-0 sm:block">
              <CategorySwitcher categories={switcherCategories} currentSlug={category.slug} />
            </div>
          )}
        </div>

        {/* 下方 mt-6 用通栏极细底线衔接 Tab 与排序栏 */}
        <div
          className="mt-6 flex items-center justify-between gap-3 border-b"
          style={{ borderColor: 'var(--border)' }}
        >
          <nav
            aria-label="栏目频道切换"
            data-testid="category-channel-tabs"
            className="scroll-hint-x flex min-w-0 flex-1 flex-nowrap items-center gap-5 overflow-x-auto sm:gap-7"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.key
              return (
                <Link
                  prefetch={false}
                  key={tab.key}
                  href={buildHref(tab.key, activeSort)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap text-sm transition-colors hover:text-[var(--text)] ${
                    active ? 'font-semibold text-[var(--text)]' : 'font-normal text-[var(--text-secondary)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="tabular-nums text-xs opacity-65">{tab.count}</span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] rounded-full"
                      style={{ backgroundColor: 'var(--text)' }}
                    />
                  )}
                </Link>
              )
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-1 py-1.5">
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
                  className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-[6px] px-2.5 text-xs transition-colors"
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
        <EmptyState
          title="该栏目下暂无内容"
          description="可以切换上方频道或返回全部栏目浏览其他内容"
          actionLabel={activeTab !== 'all' ? '查看栏目全部' : '浏览全部栏目'}
          actionHref={activeTab !== 'all' ? buildHref('all', activeSort) : '/categories'}
        />
      ) : (
        <div className="space-y-12">
          {/* 精选写真区：全部概览最多 10 条（5 列满 2 行），单频道每页 20 条 */}
          {(activeTab === 'all' || activeTab === 'galleries') && galleries.length > 0 && (
            <section data-testid="category-galleries-section" className="space-y-5">
              {activeTab === 'all' && (
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="section-title">
                    写真{' '}
                    <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                      {galleriesRes.totalDocs}
                    </span>
                  </h2>
                  <Link
                    prefetch={false}
                    href={buildHref('galleries', activeSort)}
                    className="text-[13px] font-medium transition-colors hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 →
                  </Link>
                </div>
              )}
              <MasonryGallery galleries={galleries} keyPrefix="cat-g" priorityCount={4} />
            </section>
          )}

          {/* 精选视频区：全部概览最多 8 条（4 列满 2 行），单频道每页 12 条 */}
          {(activeTab === 'all' || activeTab === 'videos') && videos.length > 0 && (
            <section
              data-testid="category-videos-section"
              className={`${activeTab === 'all' && galleries.length > 0 ? 'cv-auto border-t pt-10 ' : ''}space-y-5`}
              style={{ borderColor: 'var(--border)' }}
            >
              {activeTab === 'all' && (
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="section-title">
                    视频{' '}
                    <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                      {videosRes.totalDocs}
                    </span>
                  </h2>
                  <Link
                    prefetch={false}
                    href={buildHref('videos', activeSort)}
                    className="text-[13px] font-medium transition-colors hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 →
                  </Link>
                </div>
              )}
              <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
                {videos.map((v, idx) => (
                  <VideoCard
                    key={v.id}
                    video={v}
                    priority={galleries.length === 0 && idx === 0}
                    eager={galleries.length === 0 && idx > 0 && idx < 4}
                  />
                ))}
              </div>
            </section>
          )}

          {/* 精选文章区：PC 满宽 2/3 列卡片网格（彻底消除右侧纯白），手机复用左文右图紧凑杂志行；全部概览最多 6 条，单频道每页 12 条 */}
          {(activeTab === 'all' || activeTab === 'articles') && articles.length > 0 && (
            <section
              data-testid="category-articles-section"
              className={`${activeTab === 'all' && (videos.length > 0 || galleries.length > 0) ? 'cv-auto border-t pt-10 ' : ''}space-y-5`}
              style={{ borderColor: 'var(--border)' }}
            >
              {activeTab === 'all' && (
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="section-title">
                    文章{' '}
                    <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                      {articlesRes.totalDocs}
                    </span>
                  </h2>
                  <Link
                    prefetch={false}
                    href={buildHref('articles', activeSort)}
                    className="text-[13px] font-medium transition-colors hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 →
                  </Link>
                </div>
              )}

              {/* 手机端（< 768px）：左文右图紧凑杂志行 */}
              <div data-testid="category-articles-mobile-list" className="md:hidden">
                {articles.map((a, idx) => (
                  <ArticleCard
                    key={`m-${a.id}`}
                    article={a}
                    layout="mobile-row"
                    priority={videos.length === 0 && galleries.length === 0 && idx === 0}
                    eager={videos.length === 0 && galleries.length === 0 && idx > 0 && idx < 4}
                  />
                ))}
              </div>

              {/* PC 与平板端（>= 768px）：满宽 2/3 列标准卡片网格 */}
              <div
                data-testid="category-articles-grid"
                className="hidden w-full gap-6 md:grid md:grid-cols-2 lg:grid-cols-3"
              >
                {articles.map((a, idx) => (
                  <ArticleCard
                    key={a.id}
                    article={a}
                    layout="grid"
                    priority={videos.length === 0 && galleries.length === 0 && idx === 0}
                    eager={videos.length === 0 && galleries.length === 0 && idx > 0 && idx < 6}
                  />
                ))}
              </div>
            </section>
          )}

          {/* 单频道 Tab 完整满行分页 */}
          {activeTab !== 'all' && activeChannelTotalPages > 1 && (
            <Pagination
              basePath={catPath}
              currentPage={activeChannelCurrentPage}
              totalPages={activeChannelTotalPages}
              searchParams={{
                type: activeTab,
                sort: activeSort !== 'latest' ? activeSort : undefined,
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}
