import type { Metadata } from 'next'
import Link from 'next/link'
import type { Where } from 'payload'
import { EmptyState } from '@/components/EmptyState'
import { FilterBar, resolveAccessFilter as resolveAccess, resolveSort } from '@/components/FilterBar'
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

export async function generateMetadata({ searchParams }: PhotosetsPageProps): Promise<Metadata> {
  const [{ category, tag, sort, access, page }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const currentPage = Math.max(1, Number.parseInt(page || '1', 10) || 1)
  const hasFilterParams = Boolean(category || tag || (sort && sort !== 'latest') || (access && access !== 'all'))
  return buildPageMetadata({
    title: currentPage > 1 ? `写真频道 - 第 ${currentPage} 页` : '写真频道',
    description: '精选高清人像写真与独家套图，保留原始比例瀑布流展示，支持无损灯箱浏览与 VIP 专享。',
    path: currentPage > 1 ? `/photosets?page=${currentPage}` : '/photosets',
    noindex: hasFilterParams,
    follow: true,
    settings,
  })
}

type PhotosetsPageProps = {
  searchParams: Promise<{
    category?: string
    tag?: string
    sort?: string
    access?: string
    page?: string
  }>
}

export default async function PhotosetsPage({ searchParams }: PhotosetsPageProps) {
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
  const fetchPhotosetsData = (catId?: number, tagId?: number) => {
    const loadPhotosets = async () => {
      const conditions: Where[] = [
        getPublishedWhere(),
        { galleryType: { equals: 'portrait' } },
      ]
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
          `content:photosets:p${currentPage}:${activeSort}:${catId ?? 'all'}:${tagId ?? 'all'}:${activeAccess}`,
          45_000,
          loadPhotosets,
          { staleWhileRevalidateMs: 90_000 },
        )
      : loadPhotosets()
  }

  let categories: Awaited<ReturnType<typeof getCachedCategories>>
  let tags: Awaited<ReturnType<typeof getCachedTags>>
  let categoryStats: Awaited<ReturnType<typeof getCategoryChannelStats>>
  let tagStats: Awaited<ReturnType<typeof getTagChannelStats>>
  let galleriesRes: Awaited<ReturnType<typeof fetchPhotosetsData>>
  if (!categorySlug && !tagSlug) {
    ;[categories, tags, categoryStats, tagStats, galleriesRes] = await Promise.all([
      getCachedCategories(),
      getCachedTags(),
      getCategoryChannelStats().catch(() => []),
      getTagChannelStats().catch(() => []),
      fetchPhotosetsData(),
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
    galleriesRes = await fetchPhotosetsData(catId, tagId)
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
  const hasFilter = Boolean(matchedCategory || matchedTag || activeAccess !== 'all')

  const baseUrl = getServerUrl()
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '写真频道', path: '/photosets' },
    ],
    baseUrl,
  )
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: currentPage > 1 ? `写真频道 - 第 ${currentPage} 页` : '写真频道',
    description: '高清人像写真作品集与模特画册精选',
    path: currentPage > 1 ? `/photosets?page=${currentPage}` : '/photosets',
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
        title="写真"
        description="保留原始画幅比例的高清人像写真画廊"
        border={false}
        className="mb-5"
        meta={
          <div className="flex flex-wrap items-center gap-3 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            <Link prefetch={false} href="/galleries" className="transition-colors hover:text-[var(--text)] hover:underline">
              全部图集
            </Link>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
            <Link prefetch={false} href="/galleries/models" className="transition-colors hover:text-[var(--text)] hover:underline">
              图片模特
            </Link>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
            <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
              共 {galleriesRes.totalDocs} 套
            </span>
          </div>
        }
      />

      <FilterBar
        basePath="/photosets"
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
          <MasonryGallery galleries={galleries} keyPrefix="ps" priorityCount={4} />
          <Pagination
            basePath="/photosets"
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
          title="暂无符合条件的写真"
          description={
            hasFilter
              ? '当前筛选条件下没有匹配内容，你可以清除筛选后重新浏览。'
              : '后台在「图集管理」中将类型设为「写真」并发布后，将自动展示在此频道。'
          }
          actionLabel={hasFilter ? '清除筛选条件' : '浏览全部图集'}
          actionHref={hasFilter ? '/photosets' : '/galleries'}
        />
      )}
    </div>
  )
}
