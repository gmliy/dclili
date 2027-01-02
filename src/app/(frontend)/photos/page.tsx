import type { Metadata } from 'next'
import type { Where } from 'payload'
import { Breadcrumb } from '@/components/Breadcrumb'
import { ChannelFilterHeader } from '@/components/ChannelFilterHeader'
import { EmptyState } from '@/components/EmptyState'
import { resolveAccessFilter as resolveAccess, resolveSort } from '@/components/FilterBar'
import { MasonryGallery } from '@/components/MasonryGallery'
import { Pagination } from '@/components/Pagination'
import {
  buildAccessFilterWhere,
  fetchGalleriesForList,
  getCachedCategories,
  getCachedTags,
  getPayloadClient,
  getPublishedWhere,
  getServerUrl,
  getSiteSettings,
} from '@/lib/payload'
import { buildModelAliasRegistry, getModelMatchTerms } from '@/lib/modelNames'
import { preloadGalleryCardLcp } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { getCategoryChannelStats, getTagChannelStats } from '@/lib/taxonomyStats'
import { buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import type { Gallery } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: PhotosPageProps): Promise<Metadata> {
  const [{ category, tag, model, sort, access, page }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const currentPage = Math.max(1, Number.parseInt(page || '1', 10) || 1)
  const hasFilterParams = Boolean(category || tag || model || (sort && sort !== 'latest') || (access && access !== 'all'))
  const baseTitle = settings.seoPhotosTitle?.trim() || settings.photosLabel?.trim() || '写真'
  const description =
    settings.seoPhotosDescription?.trim() ||
    '浏览全站高清人像写真与摄影图集，保留原始比例瀑布流展示，支持无损灯箱浏览。'
  return buildPageMetadata({
    title: currentPage > 1 ? `${baseTitle} - 第 ${currentPage} 页` : baseTitle,
    description,
    path: currentPage > 1 ? `/photos?page=${currentPage}` : '/photos',
    ogSection: 'photosets',
    noindex: hasFilterParams,
    follow: true,
    settings,
  })
}

type PhotosPageProps = {
  searchParams: Promise<{
    category?: string
    tag?: string
    model?: string
    sort?: string
    access?: string
    page?: string
  }>
}

export default async function PhotosPage({ searchParams }: PhotosPageProps) {
  const {
    category: categorySlug,
    tag: tagSlug,
    model: modelRaw,
    sort: sortRaw,
    access: accessRaw,
    page: pageStr,
  } = await searchParams
  const activeModel = modelRaw?.trim().slice(0, 200) || undefined
  const currentPage = Math.max(1, Number.parseInt(pageStr || '1', 10) || 1)
  const { mode: activeSort, field: sortField } = resolveSort(sortRaw)
  const activeAccess = resolveAccess(accessRaw)
  const isDefaultCacheable = currentPage <= 3 && !activeModel
  const fetchPhotosData = (catId?: number, tagId?: number, modelTagId?: number, modelTerms?: string[]) => {
    const loadPhotos = async () => {
      const conditions: Where[] = [getPublishedWhere()]
      if (catId) conditions.push({ categories: { in: [catId] } })
      if (tagId) conditions.push({ tags: { in: [tagId] } })
      if (activeModel) {
        const terms = modelTerms && modelTerms.length > 0 ? modelTerms : [activeModel]
        const modelOr: Where[] = terms.map((term) => ({ modelName: { contains: term } }))
        if (modelTagId) {
          modelOr.push({ tags: { in: [modelTagId] } })
        }
        conditions.push(modelOr.length === 1 ? modelOr[0] : { or: modelOr })
      }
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
          `content:photosets-all:p${currentPage}:${activeSort}:${catId ?? 'all'}:${tagId ?? 'all'}:${activeAccess}`,
          45_000,
          loadPhotos,
          { staleWhileRevalidateMs: 90_000 },
        )
      : loadPhotos()
  }

  let categories: Awaited<ReturnType<typeof getCachedCategories>>
  let tags: Awaited<ReturnType<typeof getCachedTags>>
  let categoryStats: Awaited<ReturnType<typeof getCategoryChannelStats>>
  let tagStats: Awaited<ReturnType<typeof getTagChannelStats>>
  let galleriesRes: Awaited<ReturnType<typeof fetchPhotosData>>
  if (!categorySlug && !tagSlug && !activeModel) {
    ;[categories, tags, categoryStats, tagStats, galleriesRes] = await Promise.all([
      getCachedCategories(),
      getCachedTags(),
      getCategoryChannelStats().catch(() => []),
      getTagChannelStats().catch(() => []),
      fetchPhotosData(),
    ])
  } else {
    ;[categories, tags, categoryStats, tagStats] = await Promise.all([
      getCachedCategories(),
      getCachedTags(),
      getCategoryChannelStats().catch(() => []),
      getTagChannelStats().catch(() => []),
    ])
    const catId = categorySlug ? categories.find((c) => c.slug === categorySlug)?.id : undefined
    let matchedTagDoc = tagSlug ? tags.find((t) => t.slug === tagSlug) : undefined
    if (tagSlug && !matchedTagDoc) {
      const payload = await getPayloadClient()
      const tagFallback = await payload
        .find({
          collection: 'tags',
          where: { slug: { equals: tagSlug } },
          limit: 1,
          pagination: false,
          depth: 0,
        })
        .catch(() => null)
      const doc = tagFallback?.docs?.[0]
      if (doc) {
        matchedTagDoc = doc
        tags = [...tags, doc]
      }
    }
    const tagId = matchedTagDoc?.id
    const aliasRegistry = activeModel ? buildModelAliasRegistry(tags) : undefined
    const modelMatch = activeModel ? getModelMatchTerms(activeModel, aliasRegistry) : undefined
    const modelTagId = activeModel
      ? modelMatch?.matchedTag?.id ?? tags.find((t) => t.name === (modelMatch?.canonical || activeModel))?.id
      : undefined
    galleriesRes = await fetchPhotosData(catId, tagId, modelTagId, modelMatch?.terms)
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
  const hasFilter = Boolean(matchedCategory || matchedTag || activeModel || activeAccess !== 'all')

  const settings = await getSiteSettings()
  const photosLabel = settings.photosLabel?.trim() || '写真'
  const baseTitle = settings.seoPhotosTitle?.trim() || settings.photosLabel?.trim() || '写真'
  const baseUrl = getServerUrl()
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: currentPage > 1 ? `${baseTitle} - 第 ${currentPage} 页` : baseTitle,
    description: settings.seoPhotosDescription?.trim() || '高清人像写真作品集与摄影图集精选',
    path: currentPage > 1 ? `/photos?page=${currentPage}` : '/photos',
    items: galleries.map((g) => ({ name: g.title, path: `/photos/${encodeURIComponent(g.slug)}` })),
    baseUrl,
  })
  const showBreadcrumb = Boolean(matchedCategory || matchedTag)
  const breadcrumbItems = showBreadcrumb
    ? [
        { label: '首页', href: '/' },
        { label: photosLabel, href: '/photos' },
        ...(matchedCategory ? [{ label: matchedCategory.name }] : []),
        ...(!matchedCategory && matchedTag ? [{ label: `#${matchedTag.name}` }] : []),
      ]
    : []

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionJsonLd).replace(/</g, '\\u003c') }}
      />
      {showBreadcrumb && <Breadcrumb items={breadcrumbItems} currentPath="/photos" className="mb-3" />}

      <ChannelFilterHeader
        channelType="photosets"
        title={photosLabel}
        totalDocs={galleriesRes.totalDocs}
        basePath="/photos"
        categories={visibleCategories}
        tags={visibleTags}
        activeCategory={matchedCategory?.slug}
        activeTag={matchedTag?.slug}
        activeModel={activeModel}
        activeSort={activeSort}
        activeAccess={activeAccess}
        actionLink={{ href: '/photos/models', label: '出镜模特' }}
      />

      {galleries.length > 0 ? (
        <>
          <MasonryGallery galleries={galleries} keyPrefix="ps" priorityCount={4} />
          <Pagination
            basePath="/photos"
            currentPage={galleriesRes.page ?? currentPage}
            totalPages={galleriesRes.totalPages}
            searchParams={{
              category: matchedCategory?.slug,
              tag: matchedTag?.slug,
              model: activeModel,
              sort: activeSort !== 'latest' ? activeSort : undefined,
              access: activeAccess !== 'all' ? activeAccess : undefined,
            }}
          />
        </>
      ) : (
        <EmptyState
          title={`暂无符合条件的${photosLabel}`}
          description={
            hasFilter
              ? '当前筛选条件下没有匹配内容，你可以清除筛选后重新浏览。'
              : `${photosLabel}频道内容正在更新中，敬请期待。`
          }
          actionLabel={hasFilter ? '清除筛选条件' : '返回首页'}
          actionHref={hasFilter ? '/photos' : '/'}
        />
      )}
    </div>
  )
}
