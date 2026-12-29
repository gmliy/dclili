import type { Metadata } from 'next'
import Link from 'next/link'
import type { Where } from 'payload'
import { VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { FilterBar, resolveAccessFilter as resolveAccess, resolveSort } from '@/components/FilterBar'
import { Pagination } from '@/components/Pagination'
import { PageHeader } from '@/components/ui/PageHeader'
import { buildAccessFilterWhere, fetchVideosForList, getCachedCategories, getCachedTags, getPublishedWhere, getServerUrl, getSiteSettings } from '@/lib/payload'
import { preloadVideoCardLcp } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { getCategoryChannelStats, getTagChannelStats } from '@/lib/taxonomyStats'
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import type { Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: VideosPageProps): Promise<Metadata> {
  const [{ category, tag, sort, access, page }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const currentPage = Math.max(1, Number.parseInt(page || '1', 10) || 1)
  const hasFilterParams = Boolean(category || tag || (sort && sort !== 'latest') || (access && access !== 'all'))
  return buildPageMetadata({
    title: currentPage > 1 ? `视频频道 - 第 ${currentPage} 页` : '视频频道',
    description: '浏览最新高清视频与精选影像，支持按分类、标签、权限与热度筛选播放。',
    path: currentPage > 1 ? `/videos?page=${currentPage}` : '/videos',
    noindex: hasFilterParams,
    follow: true,
    settings,
  })
}

type VideosPageProps = {
  searchParams: Promise<{
    category?: string
    tag?: string
    sort?: string
    access?: string
    page?: string
  }>
}

export default async function VideosPage({ searchParams }: VideosPageProps) {
  const {
    category: categorySlug,
    tag: tagSlug,
    sort: sortRaw,
    access: accessRaw,
    page: pageStr,
  } = await searchParams
  const currentPage = Math.max(1, Number.parseInt(pageStr || '1', 10) || 1)
  const { mode: activeSort, field: sortField } = resolveSort(sortRaw)
  const activeAccess = resolveAccess(accessRaw)
  const isDefaultCacheable = currentPage <= 3
  const fetchVideosData = (catId?: number, tagId?: number) => {
    const loadVideos = async () => {
      const conditions: Where[] = [getPublishedWhere()]
      if (catId) conditions.push({ categories: { in: [catId] } })
      if (tagId) conditions.push({ tags: { in: [tagId] } })
      const accessWhere = buildAccessFilterWhere(activeAccess)
      if (accessWhere) conditions.push(accessWhere)
      return fetchVideosForList({
        where: { and: conditions },
        sort: sortField,
        page: currentPage,
        limit: 16,
      })
    }
    return isDefaultCacheable
      ? getCachedOrCompute(
          `content:videos:p${currentPage}:${activeSort}:${catId ?? 'all'}:${tagId ?? 'all'}:${activeAccess}`,
          45_000,
          loadVideos,
          { staleWhileRevalidateMs: 90_000 },
        )
      : loadVideos()
  }

  let categories: Awaited<ReturnType<typeof getCachedCategories>>
  let tags: Awaited<ReturnType<typeof getCachedTags>>
  let categoryStats: Awaited<ReturnType<typeof getCategoryChannelStats>>
  let tagStats: Awaited<ReturnType<typeof getTagChannelStats>>
  let videosRes: Awaited<ReturnType<typeof fetchVideosData>>
  if (!categorySlug && !tagSlug) {
    ;[categories, tags, categoryStats, tagStats, videosRes] = await Promise.all([
      getCachedCategories(),
      getCachedTags(),
      getCategoryChannelStats().catch(() => []),
      getTagChannelStats().catch(() => []),
      fetchVideosData(),
    ])
  } else {
    ;[categories, tags, categoryStats, tagStats] = await Promise.all([
      getCachedCategories(),
      getCachedTags(),
      getCategoryChannelStats().catch(() => []),
      getTagChannelStats().catch(() => []),
    ])
    const catId = categorySlug ? categories.find((c) => c.slug === categorySlug)?.id : undefined
    const tagId = tagSlug ? tags.find((t) => t.slug === tagSlug)?.id : undefined
    videosRes = await fetchVideosData(catId, tagId)
  }

  const matchedCategory = categorySlug ? categories.find((c) => c.slug === categorySlug) : undefined
  const matchedTag = tagSlug ? tags.find((t) => t.slug === tagSlug) : undefined
  const catCountMap = new Map(categoryStats.map((s) => [s.id, s.videos]))
  const tagCountMap = new Map(tagStats.map((s) => [s.id, s.videos]))
  const visibleCategories =
    categoryStats.length > 0
      ? categories.filter((c) => (catCountMap.get(c.id) ?? 0) > 0 || c.slug === matchedCategory?.slug)
      : categories
  const visibleTags =
    tagStats.length > 0
      ? tags.filter((t) => (tagCountMap.get(t.id) ?? 0) > 0 || t.slug === matchedTag?.slug)
      : tags

  const videos = videosRes.docs as Video[]
  const hasFilter = Boolean(matchedCategory || matchedTag || activeAccess !== 'all')
  const showSpotlight = !hasFilter && currentPage === 1 && videos.length >= 6
  const spotlightVideos = showSpotlight ? videos.slice(0, 2) : []
  const gridVideos = showSpotlight ? videos.slice(2) : videos

  const lcpVideo = showSpotlight ? spotlightVideos[0] : gridVideos[0]
  preloadVideoCardLcp(lcpVideo?.coverImage, showSpotlight ? 'spotlight' : 'grid')

  const baseUrl = getServerUrl()
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '视频频道', path: '/videos' },
    ],
    baseUrl,
  )
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: currentPage > 1 ? `视频频道 - 第 ${currentPage} 页` : '视频频道',
    description: '高清 HLS 流媒体影像，支持多清晰度与画质切换',
    path: currentPage > 1 ? `/videos?page=${currentPage}` : '/videos',
    items: videos.map((v) => ({ name: v.title, path: `/videos/${encodeURIComponent(v.slug)}` })),
    baseUrl,
  })

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([breadcrumbJsonLd, collectionJsonLd]).replace(/</g, '\\u003c') }}
      />
      <PageHeader
        title="视频"
        description="高清 HLS 流媒体影像，支持多清晰度与画质切换"
        border={false}
        className="mb-5"
        meta={
          <div className="flex flex-wrap items-center gap-3 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            <Link prefetch={false} href="/videos/models" className="transition-colors hover:text-[var(--text)] hover:underline">
              视频模特
            </Link>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
            <Link prefetch={false} href="/tags?channel=videos" className="transition-colors hover:text-[var(--text)] hover:underline">
              标签统计
            </Link>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
            <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
              共 {videosRes.totalDocs} 部
            </span>
          </div>
        }
      />

      <FilterBar
        basePath="/videos"
        categories={visibleCategories}
        tags={visibleTags}
        activeCategory={matchedCategory?.slug}
        activeTag={matchedTag?.slug}
        showSort
        activeSort={activeSort}
        showAccessFilter
        activeAccess={activeAccess}
      />

      {videos.length > 0 ? (
        <div className="space-y-10">
          {/* 双列大画幅流媒体精选位（首页第一页无筛选时呈现） */}
          {spotlightVideos.length > 0 && (
            <section
              aria-label="精选视频"
              className="grid grid-cols-1 gap-6 border-b pb-10 md:grid-cols-2"
              style={{ borderColor: 'var(--border)' }}
            >
              {spotlightVideos.map((video, idx) => (
                <VideoCard key={video.id} video={video} variant="featured" priority={idx === 0} eager={idx === 1} />
              ))}
            </section>
          )}

          {/* 4列自适应 16:9 视频流 */}
          <section className={showSpotlight ? 'cv-auto space-y-5' : 'space-y-5'}>
            {showSpotlight && (
              <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                全部视频
              </h2>
            )}
            <div className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {gridVideos.map((video, idx) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  priority={!showSpotlight && idx === 0}
                  eager={!showSpotlight && idx > 0 && idx < 4}
                />
              ))}
            </div>
          </section>

          <Pagination
            basePath="/videos"
            currentPage={videosRes.page ?? currentPage}
            totalPages={videosRes.totalPages}
            searchParams={{
              category: matchedCategory?.slug,
              tag: matchedTag?.slug,
              sort: activeSort !== 'latest' ? activeSort : undefined,
              access: activeAccess !== 'all' ? activeAccess : undefined,
            }}
          />
        </div>
      ) : (
        <EmptyState
          title="暂无符合条件的视频"
          description={
            hasFilter
              ? '当前筛选条件下没有匹配视频，可以清除筛选查看全部内容。'
              : '暂未发布视频内容，请稍后再来查看。'
          }
          actionLabel={hasFilter ? '清除筛选条件' : '返回首页'}
          actionHref={hasFilter ? '/videos' : '/'}
        />
      )}
    </div>
  )
}
