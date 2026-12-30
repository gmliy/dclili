import { Hash, Images, Sparkles, Users } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import type { Where } from 'payload'
import { Breadcrumb } from '@/components/Breadcrumb'
import { EmptyState } from '@/components/EmptyState'
import { FilterBar, resolveAccessFilter as resolveAccess, resolveSort } from '@/components/FilterBar'
import { MasonryGallery } from '@/components/MasonryGallery'
import { Pagination } from '@/components/Pagination'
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
import { buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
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
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: currentPage > 1 ? `写真频道 - 第 ${currentPage} 页` : '写真频道',
    description: '高清人像写真作品集与模特画册精选',
    path: currentPage > 1 ? `/photosets?page=${currentPage}` : '/photosets',
    items: galleries.map((g) => ({ name: g.title, path: `/galleries/${encodeURIComponent(g.slug)}` })),
    baseUrl,
  })
  const breadcrumbItems = [
    { label: '首页', href: '/' },
    { label: '写真', href: matchedCategory || matchedTag ? '/photosets' : undefined },
    ...(matchedCategory ? [{ label: matchedCategory.name }] : []),
    ...(!matchedCategory && matchedTag ? [{ label: `# ${matchedTag.name}` }] : []),
  ]

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionJsonLd).replace(/</g, '\\u003c') }}
      />
      <Breadcrumb items={breadcrumbItems} currentPath="/photosets" className="mb-3" />
      {/* 极简画廊频道头：清晰标题 + 数量徽章 + 轻盈频道切换胶囊 */}
      <header className="mb-5 flex flex-col justify-between gap-3.5 border-b pb-4 sm:flex-row sm:items-end" style={{ borderColor: 'var(--border)' }}>
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="page-title">高清写真</h1>
            <span
              className="tabular-nums inline-flex h-6 items-center rounded-full px-2.5 text-[11.5px] font-medium"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
            >
              {galleriesRes.totalDocs} 套
            </span>
          </div>
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            高画幅人像画廊，保留原始比例与沉浸灯箱阅览
          </p>
        </div>

        <nav className="scroll-hint-x flex items-center gap-1.5 overflow-x-auto" aria-label="图片频道切换">
          <Link
            prefetch={false}
            href="/photosets"
            aria-current="page"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--text)',
              color: 'var(--text)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>人像写真</span>
          </Link>
          <Link
            prefetch={false}
            href="/galleries"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <Images className="h-3.5 w-3.5" />
            <span>全部图集</span>
          </Link>
          <Link
            prefetch={false}
            href="/galleries/models"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <Users className="h-3.5 w-3.5" />
            <span>模特专栏</span>
          </Link>
          <Link
            prefetch={false}
            href="/tags?channel=galleries"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <Hash className="h-3.5 w-3.5" />
            <span>标签</span>
          </Link>
        </nav>
      </header>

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
