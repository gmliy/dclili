import { Hash, Users } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import type { Where } from 'payload'
import { VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { FilterBar, resolveAccessFilter as resolveAccess, resolveSort } from '@/components/FilterBar'
import { Pagination } from '@/components/Pagination'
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

  preloadVideoCardLcp(videos[0]?.coverImage, 'grid')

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
    description: '视频频道',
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

      {/* 极简频道顶栏：标题 + 数量 + 轻导航，无多余描述文字 */}
      <header
        className="mb-4 flex items-center justify-between gap-3 border-b pb-3.5"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="flex items-baseline gap-2.5">
          <h1 className="page-title">视频</h1>
          <span
            className="tabular-nums text-[12.5px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            {videosRes.totalDocs}
          </span>
        </div>

        <nav className="flex items-center gap-1.5" aria-label="视频频道快捷入口">
          <Link
            prefetch={false}
            href="/videos/models"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <Users className="h-3.5 w-3.5" />
            <span>模特</span>
          </Link>
          <Link
            prefetch={false}
            href="/tags?channel=videos"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <Hash className="h-3.5 w-3.5" />
            <span>标签</span>
          </Link>
        </nav>
      </header>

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
        compact
      />

      {videos.length > 0 ? (
        <div>
          {/* 统一规整的响应式 16:9 视频网格：移动端双列高密度浏览，桌面端 4 列 */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-3 lg:grid-cols-4 sm:gap-x-5 sm:gap-y-7">
            {videos.map((video, idx) => (
              <VideoCard
                key={video.id}
                video={video}
                priority={idx === 0}
                eager={idx > 0 && idx < 4}
              />
            ))}
          </div>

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
          title="暂无视频"
          actionLabel={hasFilter ? '清除筛选' : '返回首页'}
          actionHref={hasFilter ? '/videos' : '/'}
        />
      )}
    </div>
  )
}
