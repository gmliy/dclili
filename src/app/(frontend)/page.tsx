import { ArrowRight, Hash, History, Play } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import type { Where } from 'payload'

import { AccessBadge, ArticleCard, GalleryCard, VideoCard } from '@/components/ContentCards'
import { CreatorCard } from '@/components/CreatorCard'
import { EmptyState } from '@/components/EmptyState'
import { FilterBar } from '@/components/FilterBar'
import { MasonryGallery } from '@/components/MasonryGallery'
import { SectionHeader } from '@/components/SectionHeader'
import {
  extractCategories,
  fetchArticlesForList,
  fetchGalleriesForList,
  fetchVideosForList,
  formatDate,
  getCachedCategories,
  getCurrentUser,
  getMediaAlt,
  getMediaUrl,
  getPublishedWhere,
  getRecentViewHistoryItems,
  getServerUrl,
  getSiteSettings,
  hydrateCreatorAvatars,
  resolveAccessLevel,
} from '@/lib/payload'
import { preloadArticleCardLcp, preloadPublicImage } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { buildOrganizationJsonLd, buildPageMetadata, buildWebsiteJsonLd, collectSocialSameAs } from '@/lib/seo'
import { sanitizeHref } from '@/lib/security'
import { getCategoryChannelStats, getTagChannelStats } from '@/lib/taxonomyStats'
import type { Article, Gallery, User, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: HomePageProps): Promise<Metadata> {
  const [{ category }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const siteName = settings.siteName || 'DCLILI'
  const tagline = settings.siteTagline || '视频、高清图集与深度文章综合内容平台'
  return buildPageMetadata({
    title: `${siteName} · ${tagline}`,
    absoluteTitle: true,
    description: settings.heroDescription || tagline,
    path: '/',
    keywords: settings.seoDefaultKeywords,
    image: settings.seoDefaultImage,
    noindex: Boolean(category?.trim()),
    follow: true,
    settings,
  })
}

type HomePageProps = {
  searchParams: Promise<{
    category?: string
  }>
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const userPromise = getCurrentUser()
  const categoriesPromise = getCachedCategories()
  const [{ category: activeCategorySlug }, settings] = await Promise.all([
    searchParams,
    getSiteSettings(),
  ])
  const heroBanners = settings.heroBanners || []
  const needsCategoryStats = heroBanners.length === 0

  const fetchHomeData = (matchedCatId: number | null) => {
    const homeCacheKey = `content:home:${matchedCatId ?? 'all'}:${needsCategoryStats ? 'cats' : 'banners'}`
    return getCachedOrCompute(homeCacheKey, 45_000, async () => {
      const matchedCategory = matchedCatId ? { id: matchedCatId } : undefined
      const baseWhere: Where = matchedCategory
        ? {
            and: [
              getPublishedWhere(),
              {
                categories: {
                  in: [matchedCategory.id],
                },
              },
            ],
          }
        : getPublishedWhere()

      const [
        latestVideosRes,
        popularVideosRes,
        latestGalleriesRes,
        popularGalleriesRes,
        articlesRes,
        tagStats,
        categoryStats,
      ] = await Promise.all([
        fetchVideosForList({
          where: baseWhere,
          sort: '-publishedAt',
          limit: 9,
          pagination: false,
          includeAuthor: true,
        }),
        fetchVideosForList({
          where: baseWhere,
          sort: '-viewCount',
          limit: 6,
          pagination: false,
          includeAuthor: true,
        }),
        fetchGalleriesForList({
          where: baseWhere,
          sort: '-publishedAt',
          limit: 16,
          pagination: false,
          includeAuthor: true,
        }),
        fetchGalleriesForList({
          where: baseWhere,
          sort: '-viewCount',
          limit: 8,
          pagination: false,
        }),
        fetchArticlesForList({
          where: baseWhere,
          sort: '-publishedAt',
          limit: 6,
          pagination: false,
        }),
        getTagChannelStats().catch(() => []),
        getCategoryChannelStats().catch(() => []),
      ])

      const lv = latestVideosRes.docs as Video[]
      const pv = popularVideosRes.docs as Video[]
      const lg = latestGalleriesRes.docs as Gallery[]
      const pg = popularGalleriesRes.docs as Gallery[]
      const ar = articlesRes.docs as Article[]

      const creatorMap = new Map<number, User>()
      for (const item of [...lv, ...pv, ...lg, ...ar]) {
        if (typeof item.author === 'object' && item.author && 'id' in item.author) {
          const u = item.author as User
          if (!creatorMap.has(u.id)) {
            creatorMap.set(u.id, u)
          }
        }
      }
      const hydratedCreators = await hydrateCreatorAvatars(
        Array.from(creatorMap.values())
          .sort((a, b) => (b.followersCount ?? 0) - (a.followersCount ?? 0))
          .slice(0, 6),
      )

      return {
        latestVideos: lv,
        popularVideos: pv,
        latestGalleries: lg,
        popularGalleries: pg,
        articles: ar,
        tagStats,
        categoryStats,
        recommendedCreators: hydratedCreators,
      }
    }, { staleWhileRevalidateMs: 120_000 })
  }

  let categories: Awaited<ReturnType<typeof getCachedCategories>>
  let homeData: Awaited<ReturnType<typeof fetchHomeData>>
  let user: Awaited<ReturnType<typeof getCurrentUser>>
  if (!activeCategorySlug) {
    ;[categories, homeData, user] = await Promise.all([
      categoriesPromise,
      fetchHomeData(null),
      userPromise,
    ])
  } else {
    categories = await categoriesPromise
    const matchedCat = categories.find((cat) => cat.slug === activeCategorySlug)
    ;[homeData, user] = await Promise.all([
      fetchHomeData(matchedCat?.id ?? null),
      userPromise,
    ])
  }
  const matchedCategory = activeCategorySlug
    ? categories.find((cat) => cat.slug === activeCategorySlug)
    : undefined

  const {
    latestVideos,
    popularVideos,
    latestGalleries,
    popularGalleries,
    articles,
    tagStats,
    categoryStats,
    recommendedCreators,
  } = homeData

  const hasAnyContent =
    latestVideos.length > 0 || latestGalleries.length > 0 || articles.length > 0

  const resolveGalleryLeadMedia = (gallery: Gallery | null | undefined) => {
    if (!gallery) return null
    if (gallery.coverImage) return gallery.coverImage
    const allowPreview = resolveAccessLevel(gallery) === 'public' || Number(gallery.freePreviewCount ?? 2) > 0
    return allowPreview ? (gallery.images?.[0]?.image ?? null) : null
  }
  const leadVideo = latestVideos[0] ?? popularVideos[0] ?? null
  const spotlightGallery = popularGalleries[0] ?? latestGalleries[0] ?? null
  const spotlightGalleryMedia = resolveGalleryLeadMedia(spotlightGallery)
  const fallbackLeadGallery = !leadVideo ? spotlightGallery : null
  const fallbackLeadArticle = !leadVideo && !fallbackLeadGallery ? (articles[0] ?? null) : null
  const heroMedia = leadVideo?.coverImage ?? (fallbackLeadGallery ? spotlightGalleryMedia : null)

  if (heroMedia) {
    const heroLargeUrl = getMediaUrl(heroMedia, 'large')
    const heroCardUrl = getMediaUrl(heroMedia, 'card')
    const heroSrc = heroLargeUrl || heroCardUrl
    if (heroSrc) {
      const heroSrcSet =
        heroCardUrl && heroLargeUrl && heroCardUrl !== heroLargeUrl
          ? `${heroCardUrl} 720w, ${heroLargeUrl} 1440w`
          : undefined
      preloadPublicImage(heroSrc, {
        imageSrcSet: heroSrcSet,
        imageSizes: heroSrcSet ? '(max-width: 1024px) 100vw, 58vw' : undefined,
      })
    }
  } else if (fallbackLeadArticle?.coverImage) {
    preloadArticleCardLcp(fallbackLeadArticle.coverImage, 'lead')
  }

  // 右栏极简精选索引（仅桌面端展示，3条纯排版链接，零冗余装饰盒）
  const heroPicks: { href: string; title: string; meta: string }[] = [
    ...articles.slice(0, 2).map((a) => ({
      href: `/articles/${encodeURIComponent(a.slug)}`,
      title: a.title,
      meta: extractCategories(a.categories)[0]?.name || '文章',
    })),
    ...latestVideos
      .filter((v) => !leadVideo || v.id !== leadVideo.id)
      .slice(0, 2)
      .map((v) => ({
        href: `/videos/${encodeURIComponent(v.slug)}`,
        title: v.title,
        meta: v.duration || '视频',
      })),
    ...popularGalleries
      .filter((g) => !fallbackLeadGallery || g.id !== fallbackLeadGallery.id)
      .slice(0, 3)
      .map((g) => ({
        href: `/galleries/${encodeURIComponent(g.slug)}`,
        title: g.title,
        meta: `${g.imageCount ?? g.images?.length ?? 0}P`,
      })),
  ].slice(0, 3)

  const featuredVideos = popularVideos
    .filter((v) => !leadVideo || v.id !== leadVideo.id)
    .slice(0, 3)

  const latestVideoGrid = latestVideos
    .filter((v) => !leadVideo || v.id !== leadVideo.id)
    .slice(0, 8)

  const hotGalleries = popularGalleries
    .filter((g) => !fallbackLeadGallery || g.id !== fallbackLeadGallery.id)
    .slice(0, 5)

  const hotGalleryIdSet = new Set(hotGalleries.map((g) => g.id))
  const latestMasonryGalleries = latestGalleries
    .filter((g) => !fallbackLeadGallery || g.id !== fallbackLeadGallery.id)
    .filter((g) => !hotGalleryIdSet.has(g.id) || latestGalleries.length <= 8)
    .slice(0, 15)

  const leadArticle = articles[0] ?? null
  const sideArticles = articles.slice(1, 5)

  const hotTags = tagStats.filter((t) => t.total > 0).slice(0, 18)
  const featuredCollections = categoryStats.filter((c) => c.total > 0).slice(0, 4)

  const serverUrl = getServerUrl()
  const sameAs = collectSocialSameAs(settings)
  const websiteJsonLd = buildWebsiteJsonLd(
    settings.siteName || 'DCLILI',
    settings.siteTagline || '视频、高清图集与深度文章综合内容平台',
    serverUrl,
    sameAs,
  )
  const organizationJsonLd = buildOrganizationJsonLd(
    settings.siteName || 'DCLILI',
    serverUrl,
    null,
    sameAs,
  )

  const categoryQuery = matchedCategory
    ? `?category=${encodeURIComponent(matchedCategory.slug)}`
    : ''

  const catTotalMap = new Map(categoryStats.map((s) => [s.id, s.total]))
  const visibleCategories =
    categoryStats.length > 0
      ? categories.filter((c) => (catTotalMap.get(c.id) ?? 0) > 0 || c.slug === matchedCategory?.slug)
      : categories

  return (
    <div className="space-y-10 sm:space-y-14">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([websiteJsonLd, organizationJsonLd]).replace(/</g, '\\u003c') }}
      />

      {/* 仅在站点存在有效分类时展示极简内联分类条，避免与导航栏重复 */}
      {visibleCategories.length > 0 && (
        <div className="-mb-4">
          <FilterBar
            basePath="/"
            categories={visibleCategories}
            activeCategory={matchedCategory?.slug}
          />
        </div>
      )}

      {!hasAnyContent ? (
        <>
          <h1 className="sr-only">
            {settings.siteName || 'DCLILI'} · {settings.heroTitle || settings.siteTagline || '视频、高清写真与深度文章综合数字媒体平台'}
          </h1>
          <EmptyState
            title={
              matchedCategory
                ? `「${matchedCategory.name}」分类下暂无已发布内容`
                : '站点内容等待首次发布'
            }
            description={
              matchedCategory
                ? '请切换其他分类查看，或前往管理后台在该分类下发布视频、写真或文章。'
                : '数据库已就绪。请访问 /admin 创建管理员账号，上传媒体并发布你的第一条视频、写真或文章。'
            }
          />
        </>
      ) : (
        <>
          {!leadVideo && !spotlightGallery && (
            <h1 className="sr-only">
              {settings.siteName || 'DCLILI'} · {settings.heroTitle || settings.siteTagline || '深度专栏文章'}
            </h1>
          )}

          {/* 首屏焦点：图文分离极简杂志布局（画面零遮挡，信息克制清晰） */}
          {(leadVideo || fallbackLeadGallery) && (
            <section
              aria-label="精选内容"
              className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-10"
            >
              {/* 左侧 7 列：完整无遮挡的高清主视觉 */}
              <div className="lg:col-span-7">
                {leadVideo ? (
                  <Link
                    prefetch={false}
                    href={`/videos/${encodeURIComponent(leadVideo.slug)}`}
                    className="group relative block aspect-[16/10] w-full overflow-hidden rounded-[12px] sm:aspect-video"
                    style={{ backgroundColor: 'var(--surface-muted)' }}
                  >
                    {(() => {
                      const largeUrl = getMediaUrl(leadVideo.coverImage, 'large')
                      const cardUrl = getMediaUrl(leadVideo.coverImage, 'card')
                      const src = largeUrl || cardUrl
                      if (!src) return null
                      const srcSet =
                        cardUrl && largeUrl && cardUrl !== largeUrl
                          ? `${cardUrl} 720w, ${largeUrl} 1440w`
                          : undefined
                      return (
                        <img
                          src={src}
                          srcSet={srcSet}
                          sizes={srcSet ? '(max-width: 1024px) 100vw, 58vw' : undefined}
                          alt={getMediaAlt(leadVideo.coverImage, leadVideo.title)}
                          loading="eager"
                          fetchPriority="high"
                          decoding="async"
                          className="media-zoom h-full w-full object-cover"
                        />
                      )
                    })()}
                    <div className="absolute left-3 top-3 flex items-center gap-1.5">
                      <AccessBadge doc={leadVideo} />
                      {leadVideo.quality && (
                        <span className="glass-floating-dark rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                          {leadVideo.quality}
                        </span>
                      )}
                    </div>
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <span className="glass-floating-dark flex h-12 w-12 items-center justify-center rounded-full transition-transform duration-200 group-hover:scale-105">
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
                      </span>
                    </div>
                    {leadVideo.duration && (
                      <span className="glass-floating-dark tabular-nums absolute bottom-3 right-3 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                        {leadVideo.duration}
                      </span>
                    )}
                  </Link>
                ) : fallbackLeadGallery ? (
                  <Link
                    prefetch={false}
                    href={`/galleries/${encodeURIComponent(fallbackLeadGallery.slug)}`}
                    className="group relative block aspect-[4/3] w-full overflow-hidden rounded-[12px] sm:aspect-[16/10]"
                    style={{ backgroundColor: 'var(--surface-muted)' }}
                  >
                    {(() => {
                      const largeUrl = getMediaUrl(spotlightGalleryMedia, 'large')
                      const cardUrl = getMediaUrl(spotlightGalleryMedia, 'card')
                      const src = largeUrl || cardUrl
                      if (!src) return null
                      const srcSet =
                        cardUrl && largeUrl && cardUrl !== largeUrl
                          ? `${cardUrl} 720w, ${largeUrl} 1440w`
                          : undefined
                      return (
                        <img
                          src={src}
                          srcSet={srcSet}
                          sizes={srcSet ? '(max-width: 1024px) 100vw, 58vw' : undefined}
                          alt={getMediaAlt(spotlightGalleryMedia, fallbackLeadGallery.title)}
                          loading="eager"
                          fetchPriority="high"
                          decoding="async"
                          className="media-zoom h-full w-full object-cover object-top"
                        />
                      )
                    })()}
                    <div className="absolute left-3 top-3">
                      <AccessBadge doc={fallbackLeadGallery} />
                    </div>
                    <span className="glass-floating-dark tabular-nums absolute bottom-3 right-3 rounded-full px-2.5 py-1 text-[11px] font-medium">
                      {fallbackLeadGallery.imageCount ?? fallbackLeadGallery.images?.length ?? 0}P
                    </span>
                  </Link>
                ) : null}
              </div>

              {/* 右侧 5 列：纯粹杂志排版信息 + 3 条极简精选链接 */}
              <div className="flex flex-col justify-center space-y-5 lg:col-span-5">
                {leadVideo ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      <span className="font-medium" style={{ color: 'var(--text)' }}>
                        {extractCategories(leadVideo.categories)[0]?.name || '精选视频'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatDate(leadVideo.publishedAt || leadVideo.createdAt)}</span>
                    </div>
                    <h1 className="text-[22px] font-semibold leading-[1.3] tracking-[-0.02em] sm:text-[26px]" style={{ color: 'var(--text)' }}>
                      <Link prefetch={false} href={`/videos/${encodeURIComponent(leadVideo.slug)}`} className="transition-opacity hover:opacity-75">
                        {leadVideo.title}
                      </Link>
                    </h1>
                    {leadVideo.description && (
                      <p className="line-clamp-2 text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {leadVideo.description}
                      </p>
                    )}
                    <div className="pt-1">
                      <Link
                        prefetch={false}
                        href={`/videos/${encodeURIComponent(leadVideo.slug)}`}
                        className="btn-primary h-9 rounded-full px-5 text-[13px]"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>立即播放</span>
                      </Link>
                    </div>
                  </div>
                ) : fallbackLeadGallery ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      <span className="font-medium" style={{ color: 'var(--text)' }}>
                        {extractCategories(fallbackLeadGallery.categories)[0]?.name ||
                          (fallbackLeadGallery.galleryType === 'portrait' ? '高清写真' : '精选图集')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {fallbackLeadGallery.imageCount ?? fallbackLeadGallery.images?.length ?? 0}P
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {formatDate(fallbackLeadGallery.publishedAt || fallbackLeadGallery.createdAt)}
                      </span>
                    </div>
                    <h1 className="text-[22px] font-semibold leading-[1.3] tracking-[-0.02em] sm:text-[26px]" style={{ color: 'var(--text)' }}>
                      <Link prefetch={false} href={`/galleries/${encodeURIComponent(fallbackLeadGallery.slug)}`} className="transition-opacity hover:opacity-75">
                        {fallbackLeadGallery.title}
                      </Link>
                    </h1>
                    {fallbackLeadGallery.description && (
                      <p className="line-clamp-2 text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {fallbackLeadGallery.description}
                      </p>
                    )}
                    <div className="pt-1">
                      <Link
                        prefetch={false}
                        href={`/galleries/${encodeURIComponent(fallbackLeadGallery.slug)}`}
                        className="btn-primary h-9 rounded-full px-5 text-[13px]"
                      >
                        <span>浏览图集</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                ) : null}

                {heroPicks.length > 0 && (
                  <div className="hidden space-y-1 border-t pt-5 lg:block" style={{ borderColor: 'var(--border)' }}>
                    {heroPicks.map((pick, idx) => (
                      <Link
                        key={`${pick.href}-${idx}`}
                        prefetch={false}
                        href={pick.href}
                        className="group flex items-baseline justify-between gap-4 py-2 transition-opacity hover:opacity-70"
                      >
                        <span className="flex min-w-0 items-baseline gap-3">
                          <span className="tabular-nums shrink-0 text-[12px]" style={{ color: 'var(--text-faint)' }}>
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="truncate text-[14px] font-medium" style={{ color: 'var(--text)' }}>
                            {pick.title}
                          </span>
                        </span>
                        <span className="tabular-nums shrink-0 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          {pick.meta}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 已登录用户的「继续浏览」快捷条 */}
          {user && !matchedCategory && (
            <Suspense fallback={null}>
              <ContinueViewingStrip userId={user.id} />
            </Suspense>
          )}

          {/* 精选视频 */}
          {featuredVideos.length > 0 && (
            <section className="space-y-5 border-t pt-10" style={{ borderColor: 'var(--border)' }}>
              <SectionHeader
                title="精选视频"
                href={`/videos${categoryQuery ? `${categoryQuery}&sort=views` : '?sort=views'}`}
                actionLabel="全部视频"
              />
              <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                {featuredVideos.map((video) => (
                  <VideoCard
                    key={`feat-v-${video.id}`}
                    video={video}
                    variant="featured"
                    sizes="(max-width: 768px) 100vw, 33vw"
                  />
                ))}
              </div>
            </section>
          )}

          {/* 最新视频 */}
          {latestVideoGrid.length > 0 && (
            <section className="cv-auto space-y-5 border-t pt-10" style={{ borderColor: 'var(--border)' }}>
              <SectionHeader
                title="最新视频"
                href={`/videos${categoryQuery}`}
                actionLabel="查看更多"
              />
              <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
                {latestVideoGrid.map((video) => (
                  <VideoCard key={`lat-v-${video.id}`} video={video} />
                ))}
              </div>
            </section>
          )}

          {/* 热门写真（极简无框 5 列画廊横展） */}
          {hotGalleries.length > 0 && (
            <section className="cv-auto space-y-5 border-t pt-10" style={{ borderColor: 'var(--border)' }}>
              <SectionHeader
                title="热门写真"
                href={`/photosets${categoryQuery ? `${categoryQuery}&sort=views` : '?sort=views'}`}
                actionLabel="全部写真"
              />
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 lg:gap-5">
                {hotGalleries.map((gallery) => (
                  <GalleryCard key={`hot-g-${gallery.id}`} gallery={gallery} variant="portrait" />
                ))}
              </div>
            </section>
          )}

          {/* 最新画廊（自然画幅无框瀑布流） */}
          {latestMasonryGalleries.length > 0 && (
            <section className="cv-auto space-y-5 border-t pt-10" style={{ borderColor: 'var(--border)' }}>
              <SectionHeader
                title="最新画廊"
                href={`/galleries${categoryQuery}`}
                actionLabel="浏览全部"
              />
              <MasonryGallery galleries={latestMasonryGalleries} keyPrefix="lat-g" />
            </section>
          )}

          {/* 专题合集 / 策展横幅 */}
          {(heroBanners.length > 0 || featuredCollections.length > 0) && (
            <section aria-label="编辑精选专题" className="cv-auto space-y-5 border-t pt-10" style={{ borderColor: 'var(--border)' }}>
              <SectionHeader
                title="专题精选"
                href="/explore"
                actionLabel="探索广场"
              />
              {heroBanners.length > 0 ? (
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  {heroBanners.map((banner, idx) => {
                    const thumbUrl = getMediaUrl(banner.image, 'thumbnail')
                    const cardUrl = getMediaUrl(banner.image, 'card')
                    const bgUrl = cardUrl || thumbUrl
                    return (
                      <Link
                        prefetch={false}
                        key={banner.id || `${banner.title}-${idx}`}
                        href={sanitizeHref(banner.link, '/')}
                        className="group grid grid-cols-1 items-center gap-4 sm:grid-cols-12"
                      >
                        {bgUrl && (
                          <div className="aspect-[16/10] overflow-hidden rounded-[10px] sm:col-span-5" style={{ backgroundColor: 'var(--surface-muted)' }}>
                            <img
                              src={bgUrl}
                              alt={getMediaAlt(banner.image, banner.title)}
                              loading="lazy"
                              decoding="async"
                              className="media-zoom h-full w-full object-cover"
                            />
                          </div>
                        )}
                        <div className={`space-y-1.5 ${bgUrl ? 'sm:col-span-7' : 'sm:col-span-12'}`}>
                          <h3 className="text-[16px] font-semibold group-hover:opacity-75" style={{ color: 'var(--text)' }}>
                            {banner.title}
                          </h3>
                          {banner.subtitle && (
                            <p className="line-clamp-2 text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                              {banner.subtitle}
                            </p>
                          )}
                        </div>
                      </Link>
                    )
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {featuredCollections.map((col) => (
                    <Link
                      prefetch={false}
                      key={col.id}
                      href={`/categories/${encodeURIComponent(col.slug)}`}
                      className="group block"
                    >
                      <div
                        className="aspect-[16/10] w-full overflow-hidden rounded-[10px]"
                        style={{ backgroundColor: 'var(--surface-muted)' }}
                      >
                        {col.coverUrl ? (
                          <img
                            src={col.coverUrl}
                            alt={col.name}
                            loading="lazy"
                            decoding="async"
                            className="media-zoom h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
                            {col.name}
                          </div>
                        )}
                      </div>
                      <h3 className="mt-2.5 text-[15px] font-medium group-hover:opacity-75" style={{ color: 'var(--text)' }}>
                        {col.name}
                      </h3>
                      <p className="tabular-nums mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        {col.videos} 视频 · {col.galleries} 写真 · {col.articles} 文章
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 最新文章 */}
          {leadArticle && (
            <section className={`${fallbackLeadArticle ? '' : 'cv-auto '}space-y-5 border-t pt-10`} style={{ borderColor: 'var(--border)' }}>
              <SectionHeader
                title="专栏文章"
                href={`/articles${categoryQuery}`}
                actionLabel="全部文章"
              />
              {sideArticles.length > 0 ? (
                <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10">
                  <div className="lg:col-span-5">
                    <ArticleCard
                      article={leadArticle}
                      layout="featured"
                      priority={Boolean(fallbackLeadArticle)}
                    />
                  </div>
                  <div className="lg:col-span-7">
                    {sideArticles.map((article) => (
                      <ArticleCard key={article.id} article={article} layout="row" />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="max-w-2xl">
                  <ArticleCard
                    article={leadArticle}
                    layout="featured"
                    priority={Boolean(fallbackLeadArticle)}
                  />
                </div>
              )}
            </section>
          )}

          {/* 热门标签与创作者 */}
          {(hotTags.length > 0 || recommendedCreators.length > 0) && (
            <section className="cv-auto grid grid-cols-1 gap-10 border-t pt-10 lg:grid-cols-12" style={{ borderColor: 'var(--border)' }}>
              {hotTags.length > 0 && (
                <div className={`space-y-4 ${recommendedCreators.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'}`}>
                  <SectionHeader title="热门标签" href="/tags" actionLabel="全部标签" />
                  <div className="flex flex-wrap gap-2">
                    {hotTags.map((tag) => (
                      <Link
                        prefetch={false}
                        key={tag.id}
                        href={`/tags/${encodeURIComponent(tag.slug)}`}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-3 text-[12px] text-[var(--text-body)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]"
                      >
                        <Hash className="h-3 w-3 opacity-50" />
                        <span>{tag.name}</span>
                        <span className="tabular-nums opacity-60">{tag.total}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {recommendedCreators.length > 0 && (
                <div className={`space-y-4 ${hotTags.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12'}`}>
                  <SectionHeader title="创作者" href="/creators" actionLabel="全部创作者" />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                    {recommendedCreators.map((creator) => (
                      <CreatorCard key={creator.id} creator={creator} variant="row" />
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}

async function ContinueViewingStrip({ userId }: { userId: number }) {
  const recentHistory = await getRecentViewHistoryItems(userId, 4)
  if (recentHistory.length === 0) return null

  return (
    <section aria-label="继续浏览" className="space-y-3 border-t pt-8" style={{ borderColor: 'var(--border)' }}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
          <History className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>继续浏览</span>
        </div>
        <Link
          prefetch={false}
          href="/account?tab=activity#history"
          className="text-[12px] transition-colors hover:text-[var(--text)]"
          style={{ color: 'var(--text-muted)' }}
        >
          全部足迹 →
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {recentHistory.map((item) => (
          <Link
            prefetch={false}
            key={item.key}
            href={item.href}
            className="group flex items-center gap-3 rounded-[8px] bg-[var(--surface-subtle)] p-2 transition-colors hover:bg-[var(--surface-hover)]"
          >
            <div
              className="h-11 w-16 shrink-0 overflow-hidden rounded-[6px]"
              style={{ backgroundColor: 'var(--surface-muted)' }}
            >
              {item.coverUrl ? (
                <img
                  src={item.coverUrl}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  className="media-zoom h-full w-full object-cover"
                />
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {item.badge}
              </span>
              <p className="truncate text-[13px] font-medium leading-snug group-hover:opacity-75" style={{ color: 'var(--text)' }}>
                {item.title}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  )
}
