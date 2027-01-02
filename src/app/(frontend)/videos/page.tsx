import type { Metadata } from 'next'
import type { Where } from 'payload'
import { Breadcrumb } from '@/components/Breadcrumb'
import { VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { resolveAccessFilter as resolveAccess, resolveSort } from '@/components/FilterBar'
import { Pagination } from '@/components/Pagination'
import { ChannelFilterHeader } from '@/components/ChannelFilterHeader'
import { buildAccessFilterWhere, fetchVideosForList, getCachedCategories, getCachedTags, getPayloadClient, getPublishedWhere, getServerUrl, getSiteSettings } from '@/lib/payload'
import { buildModelAliasRegistry, getModelMatchTerms } from '@/lib/modelNames'
import { preloadVideoCardLcp } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { getCategoryChannelStats, getTagChannelStats } from '@/lib/taxonomyStats'
import { buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import type { Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: VideosPageProps): Promise<Metadata> {
  const [{ category, tag, model, sort, access, page }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const currentPage = Math.max(1, Number.parseInt(page || '1', 10) || 1)
  const hasFilterParams = Boolean(category || tag || model || (sort && sort !== 'latest') || (access && access !== 'all'))
  const baseTitle = settings.seoVideosTitle?.trim() || settings.videosLabel?.trim() || '视频频道'
  const description =
    settings.seoVideosDescription?.trim() ||
    '浏览最新高清视频与精选影像，支持按分类、标签、权限与热度筛选播放。'
  return buildPageMetadata({
    title: currentPage > 1 ? `${baseTitle} - 第 ${currentPage} 页` : baseTitle,
    description,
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
    model?: string
    sort?: string
    access?: string
    page?: string
  }>
}

export default async function VideosPage({ searchParams }: VideosPageProps) {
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
  const fetchVideosData = (catId?: number, tagId?: number, modelTagId?: number, modelTerms?: string[]) => {
    const loadVideos = async () => {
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
  if (!categorySlug && !tagSlug && !activeModel) {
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
    videosRes = await fetchVideosData(catId, tagId, modelTagId, modelMatch?.terms)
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
  const hasFilter = Boolean(matchedCategory || matchedTag || activeModel || activeAccess !== 'all')

  preloadVideoCardLcp(videos[0]?.coverImage, 'grid')

  const settings = await getSiteSettings()
  const videosLabel = settings.videosLabel?.trim() || '视频'
  const baseTitle = settings.seoVideosTitle?.trim() || settings.videosLabel?.trim() || '视频频道'
  const baseUrl = getServerUrl()
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: currentPage > 1 ? `${baseTitle} - 第 ${currentPage} 页` : baseTitle,
    description: settings.seoVideosDescription?.trim() || '视频频道',
    path: currentPage > 1 ? `/videos?page=${currentPage}` : '/videos',
    items: videos.map((v) => ({ name: v.title, path: `/videos/${encodeURIComponent(v.slug)}` })),
    baseUrl,
  })
  const showBreadcrumb = Boolean(matchedCategory || matchedTag)
  const breadcrumbItems = showBreadcrumb
    ? [
        { label: '首页', href: '/' },
        { label: videosLabel, href: '/videos' },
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
      {showBreadcrumb && <Breadcrumb items={breadcrumbItems} currentPath="/videos" className="mb-3" />}

      <ChannelFilterHeader
        channelType="videos"
        title={videosLabel}
        totalDocs={videosRes.totalDocs}
        basePath="/videos"
        categories={visibleCategories}
        tags={visibleTags}
        activeCategory={matchedCategory?.slug}
        activeTag={matchedTag?.slug}
        activeModel={activeModel}
        activeSort={activeSort}
        activeAccess={activeAccess}
        actionLink={{ href: '/videos/models', label: '出镜模特' }}
      />

      {videos.length > 0 ? (
        <div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-3 md:gap-x-4 md:gap-y-6 lg:grid-cols-4 lg:gap-x-5 lg:gap-y-7">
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
              model: activeModel,
              sort: activeSort !== 'latest' ? activeSort : undefined,
              access: activeAccess !== 'all' ? activeAccess : undefined,
            }}
          />
        </div>
      ) : (
        <EmptyState
          title={`暂无${videosLabel}`}
          actionLabel={hasFilter ? '清除筛选' : '返回首页'}
          actionHref={hasFilter ? '/videos' : '/'}
        />
      )}
    </div>
  )
}
