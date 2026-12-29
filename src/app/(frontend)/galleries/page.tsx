import type { Metadata } from 'next'
import Link from 'next/link'
import type { Where } from 'payload'
import { EmptyState } from '@/components/EmptyState'
import { FilterBar, resolveAccessFilter, resolveSort } from '@/components/FilterBar'
import { MasonryGallery } from '@/components/MasonryGallery'
import { Pagination } from '@/components/Pagination'
import { PageHeader } from '@/components/ui/PageHeader'
import {
  fetchGalleriesForList,
  getCachedCategories,
  getCachedTags,
  buildAccessFilterWhere,
  getPublishedWhere,
  getServerUrl, getSiteSettings,
} from '@/lib/payload'
import { preloadGalleryCardLcp } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { getCategoryChannelStats, getTagChannelStats } from '@/lib/taxonomyStats'
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import type { Gallery } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: GalleriesPageProps): Promise<Metadata> {
  const [{ category, tag, sort, access, page }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const currentPage = Math.max(1, Number.parseInt(page || '1', 10) || 1)
  const hasFilterParams = Boolean(category || tag || (sort && sort !== 'latest') || (access && access !== 'all'))
  return buildPageMetadata({
    title: currentPage > 1 ? `图集频道 - 第 ${currentPage} 页` : '图集频道',
    description: '浏览全部高清摄影图集与全屏灯箱作品，支持按栏目、标签与热度排序筛选。',
    path: currentPage > 1 ? `/galleries?page=${currentPage}` : '/galleries',
    noindex: hasFilterParams,
    follow: true,
    settings,
  })
}

type GalleriesPageProps = {
  searchParams: Promise<{
    category?: string
    tag?: string
    sort?: string
    access?: string
    page?: string
  }>
}

export default async function GalleriesPage({ searchParams }: GalleriesPageProps) {
  const {
    category: categorySlug,
    tag: tagSlug,
    sort: sortRaw,
    access: accessRaw,
    page: pageStr,
  } = await searchParams
  const currentPage = Math.max(1, Number.parseInt(pageStr || '1', 10) || 1)
  const { mode: activeSort, field: sortField } = resolveSort(sortRaw)
  const activeAccess = resolveAccessFilter(accessRaw)
  const isDefaultCacheable = currentPage <= 3
  const fetchGalleriesData = (catId?: number, tagId?: number) => {
    const loadGalleries = async () => {
      const conditions: Where[] = [getPublishedWhere()]
      if (catId) conditions.push({ categories: { in: [catId] } })
      if (tagId) conditions.push({ tags: { in: [tagId] } })
      const accessWhere = buildAccessFilterWhere(activeAccess)
      if (accessWhere) conditions.push(accessWhere)
      return fetchGalleriesForList({
        where: { and: conditions },
        sort: sortField,
        page: currentPage,
        limit: 20,
      })
    }
    return isDefaultCacheable
      ? getCachedOrCompute(
          `content:galleries:p${currentPage}:${activeSort}:${catId ?? 'all'}:${tagId ?? 'all'}:${activeAccess}`,
          45_000,
          loadGalleries,
          { staleWhileRevalidateMs: 90_000 },
        )
      : loadGalleries()
  }

  let categories: Awaited<ReturnType<typeof getCachedCategories>>
  let tags: Awaited<ReturnType<typeof getCachedTags>>
  let categoryStats: Awaited<ReturnType<typeof getCategoryChannelStats>>
  let tagStats: Awaited<ReturnType<typeof getTagChannelStats>>
  let galleriesRes: Awaited<ReturnType<typeof fetchGalleriesData>>
  if (!categorySlug && !tagSlug) {
    ;[categories, tags, categoryStats, tagStats, galleriesRes] = await Promise.all([
      getCachedCategories(),
      getCachedTags(),
      getCategoryChannelStats().catch(() => []),
      getTagChannelStats().catch(() => []),
      fetchGalleriesData(),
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
    galleriesRes = await fetchGalleriesData(catId, tagId)
  }

  const matchedCategory = categorySlug ? categories.find((c) => c.slug === categorySlug) : undefined
  const matchedTag = tagSlug ? tags.find((t) => t.slug === tagSlug) : undefined
  const catCountMap = new Map(categoryStats.map((s) => [s.id, s.galleries]))
  const tagCountMap = new Map(tagStats.map((s) => [s.id, s.galleries]))
  const visibleCategories =
    categoryStats.length > 0
      ? categories.filter((c) => (catCountMap.get(c.id) ?? 0) > 0 || c.slug === matchedCategory?.slug)
      : categories
  const visibleTags =
    tagStats.length > 0
      ? tags.filter((t) => (tagCountMap.get(t.id) ?? 0) > 0 || t.slug === matchedTag?.slug)
      : tags

  const galleries = galleriesRes.docs as Gallery[]
  preloadGalleryCardLcp(galleries[0])
  const hasFilters = Boolean(matchedCategory || matchedTag || activeAccess !== 'all')

  const baseUrl = getServerUrl()
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '图集频道', path: '/galleries' },
    ],
    baseUrl,
  )
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: currentPage > 1 ? `图集频道 - 第 ${currentPage} 页` : '图集频道',
    description: '高清视觉摄影图集与瀑布流画廊浏览',
    path: currentPage > 1 ? `/galleries?page=${currentPage}` : '/galleries',
    items: galleries.map((g) => ({ name: g.title, path: `/galleries/${encodeURIComponent(g.slug)}` })),
    baseUrl,
  })

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([breadcrumbJsonLd, collectionJsonLd]).replace(/</g, '\\u003c') }}
      />
      <PageHeader
        title="图集"
        description="专业摄影作品集与高分辨率图集画廊，支持全屏无损灯箱浏览"
        border={false}
        className="mb-5"
        meta={
          <div className="flex flex-wrap items-center gap-3 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            <Link prefetch={false} href="/photosets" className="transition-colors hover:text-[var(--text)] hover:underline">
              人像写真
            </Link>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
            <Link prefetch={false} href="/galleries/models" className="transition-colors hover:text-[var(--text)] hover:underline">
              图片模特
            </Link>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
            <Link prefetch={false} href="/tags?channel=galleries" className="transition-colors hover:text-[var(--text)] hover:underline">
              标签统计
            </Link>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
            <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
              共 {galleriesRes.totalDocs} 套
            </span>
          </div>
        }
      />

      <FilterBar
        basePath="/galleries"
        categories={visibleCategories}
        tags={visibleTags}
        activeCategory={matchedCategory?.slug}
        activeTag={matchedTag?.slug}
        showSort
        activeSort={activeSort}
        showAccessFilter
        activeAccess={activeAccess}
      />

      {galleries.length > 0 ? (
        <>
          <MasonryGallery galleries={galleries} keyPrefix="gal" priorityCount={4} />
          <Pagination
            basePath="/galleries"
            currentPage={galleriesRes.page ?? currentPage}
            totalPages={galleriesRes.totalPages}
            searchParams={{
              category: matchedCategory?.slug,
              tag: matchedTag?.slug,
              sort: activeSort !== 'latest' ? activeSort : undefined,
              access: activeAccess !== 'all' ? activeAccess : undefined,
            }}
          />
        </>
      ) : (
        <EmptyState
          title="暂无符合条件的图集"
          description={
            hasFilters
              ? '当前筛选条件下暂无内容，可清除筛选条件浏览全部精选图集。'
              : '图集频道内容正在更新中，敬请期待。'
          }
          actionLabel={hasFilters ? '清除筛选条件' : '返回首页'}
          actionHref={hasFilters ? '/galleries' : '/'}
        />
      )}
    </div>
  )
}
