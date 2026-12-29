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
import { SiteShareButton } from '@/components/SeriesShareButton'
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
import { buildOrganizationJsonLd, buildPageMetadata, buildWebsiteJsonLd, collectSocialSameAs, resolveOgImage } from '@/lib/seo'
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
          limit: 12,
          pagination: false,
          includeAuthor: true,
        }),
        fetchGalleriesForList({
          where: baseWhere,
          sort: '-viewCount',
          limit: 6,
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

  // 1. 首屏精选内容区域：主推大画幅视频（无视频时自动升格主推写真）+ 右侧特写写真 + 编号编辑精选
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
        imageSizes: heroSrcSet ? '(max-width: 1024px) 100vw, 66vw' : undefined,
      })
    }
  } else if (fallbackLeadArticle?.coverImage) {
    preloadArticleCardLcp(fallbackLeadArticle.coverImage, 'lead')
  }

  // 2. 精选视频（横向大画幅流媒体精选）
  const featuredVideos = popularVideos
    .filter((v) => !leadVideo || v.id !== leadVideo.id)
    .slice(0, 3)

  // 3. 最新视频（高密度 4 列 16:9 网格）
  const latestVideoGrid = latestVideos
    .filter((v) => !leadVideo || v.id !== leadVideo.id)
    .slice(0, 8)

  // 4. 热门写真（精选 5 列横向画廊展示）
  const hotGalleries = popularGalleries
    .filter((g) => !spotlightGallery || g.id !== spotlightGallery.id)
    .slice(0, 5)

  // 5. 最新写真（自然比例多列瀑布流）
  const latestMasonryGalleries = latestGalleries
    .filter((g) => !spotlightGallery || g.id !== spotlightGallery.id)
    .slice(0, 10)

  // 6. 精选文章（45/55 杂志式图文布局）
  const leadArticle = articles[0] ?? null
  const sideArticles = articles.slice(1, 5)

  // 7. 右侧特写与编辑精选（兼容纯视频、纯图集或混合内容站点，确保首屏右侧始终饱满平衡）
  const sideSpotlightGallery = !fallbackLeadGallery
    ? spotlightGallery
    : (latestGalleries.find((g) => g.id !== fallbackLeadGallery.id) ??
      popularGalleries.find((g) => g.id !== fallbackLeadGallery.id) ??
      null)
  const sideSpotlightMedia = resolveGalleryLeadMedia(sideSpotlightGallery)

  const editorialPicks: { href: string; category: string; title: string; meta?: string }[] = [
    ...articles.slice(0, 2).map((a) => ({
      href: `/articles/${encodeURIComponent(a.slug)}`,
      category: extractCategories(a.categories)[0]?.name || '专栏文章',
      title: a.title,
    })),
    ...latestVideos.slice(1, 3).map((v) => ({
      href: `/videos/${encodeURIComponent(v.slug)}`,
      category: extractCategories(v.categories)[0]?.name || '精选影像',
      title: v.title,
    })),
    ...latestGalleries
      .filter((g) => g.id !== fallbackLeadGallery?.id && g.id !== sideSpotlightGallery?.id)
      .slice(0, 4)
      .map((g) => ({
        href: `/galleries/${encodeURIComponent(g.slug)}`,
        category: extractCategories(g.categories)[0]?.name || (g.galleryType === 'portrait' ? '高清写真' : '精选图集'),
        title: g.title,
        meta: `${g.imageCount ?? g.images?.length ?? 0}P`,
      })),
  ].slice(0, 4)

  // 8. 热门标签（真实聚合数据）
  const hotTags = tagStats.filter((t) => t.total > 0).slice(0, 16)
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

  return (
    <div className="space-y-10 sm:space-y-12 lg:space-y-14">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([websiteJsonLd, organizationJsonLd]).replace(/</g, '\\u003c') }}
      />

      {/* 极简分类下划线导航条与首页分享入口 */}
      {(() => {
        const catTotalMap = new Map(categoryStats.map((s) => [s.id, s.total]))
        const visibleCategories =
          categoryStats.length > 0
            ? categories.filter((c) => (catTotalMap.get(c.id) ?? 0) > 0 || c.slug === matchedCategory?.slug)
            : categories
        const shareBtn = (
          <SiteShareButton
            title={`${settings.siteName || 'DCLILI'} · ${settings.siteTagline || '视频、高清图集与深度文章综合内容平台'}`}
            coverUrl={resolveOgImage(settings.seoDefaultImage, settings.siteName || 'DCLILI', settings, serverUrl).url}
            siteName={settings.siteName || 'DCLILI'}
            twitterHandle={settings.twitterHandle}
          />
        )
        if (visibleCategories.length === 0) {
          return (
            <div className="-mb-6 flex items-center justify-end">
              {shareBtn}
            </div>
          )
        }
        return (
          <div className="-mb-4">
            <FilterBar
              basePath="/"
              categories={visibleCategories}
              activeCategory={matchedCategory?.slug}
              rightSlot={shareBtn}
            />
          </div>
        )
      })()}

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
          {/* 纯文章站点兜底语义化 H1，保证首页在任何内容形态下均有唯一 H1 */}
          {!leadVideo && !spotlightGallery && (
            <h1 className="sr-only">
              {settings.siteName || 'DCLILI'} · {settings.heroTitle || settings.siteTagline || '深度专栏文章'}
            </h1>
          )}

          {/* 模块 1：精选内容区域（65% / 35% 高级杂志首屏） */}
          {(leadVideo || spotlightGallery) && (
            <section
              aria-label="精选内容"
              className="grid grid-cols-1 gap-8 border-b pb-10 lg:grid-cols-12 lg:gap-10 lg:pb-12"
              style={{ borderColor: 'var(--border)' }}
            >
              {/* 左侧 8 列：大尺寸主推影像或封面图集 */}
              {leadVideo ? (
                <div className="lg:col-span-8">
                  <Link
      prefetch={false}
                    href={`/videos/${encodeURIComponent(leadVideo.slug)}`}
                    className="group block"
                  >
                    <div
                      className="relative aspect-[4/3] w-full overflow-hidden rounded-[8px] sm:aspect-video"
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
                            sizes={srcSet ? '(max-width: 1024px) 100vw, 66vw' : undefined}
                            alt={getMediaAlt(leadVideo.coverImage, leadVideo.title)}
                            loading="eager"
                            fetchPriority="high"
                            decoding="async"
                            className="media-zoom h-full w-full object-cover"
                          />
                        )
                      })()}

                      <div className="absolute left-3.5 top-3.5 flex items-center gap-2">
                        <span className="rounded-[4px] bg-white/92 px-2 py-0.5 text-[11px] font-semibold tracking-wider text-[#111111]">
                          编辑精选
                        </span>
                        <AccessBadge doc={leadVideo} />
                        {leadVideo.quality && (
                          <span className="rounded-[4px] bg-black/75 px-2 py-0.5 text-[11px] font-semibold text-white">
                            {leadVideo.quality}
                          </span>
                        )}
                      </div>

                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="glass-panel flex h-12 w-12 items-center justify-center rounded-full text-[var(--text)] transition-transform duration-200 group-hover:scale-105">
                          <Play className="ml-0.5 h-5 w-5 fill-current" />
                        </span>
                      </div>

                      {leadVideo.duration && (
                        <span className="tabular-nums absolute bottom-3 right-3 rounded-[4px] bg-black/80 px-2 py-0.5 text-[11px] font-medium text-white">
                          {leadVideo.duration}
                        </span>
                      )}
                    </div>

                    <div className="pt-4">
                      <div
                        className="flex flex-wrap items-center gap-2 text-[12px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <span className="font-semibold" style={{ color: 'var(--text)' }}>
                          {extractCategories(leadVideo.categories)[0]?.name || '封面影像'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {formatDate(leadVideo.publishedAt || leadVideo.createdAt)}
                        </span>
                      </div>
                      <h1
                        className="mt-1.5 text-[22px] font-semibold leading-[1.28] tracking-[-0.02em] transition-opacity group-hover:opacity-75 sm:text-[28px]"
                        style={{ color: 'var(--text)' }}
                      >
                        {leadVideo.title}
                      </h1>
                      {leadVideo.description && (
                        <p
                          className="mt-2 line-clamp-2 max-w-2xl text-[14px] leading-relaxed"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {leadVideo.description}
                        </p>
                      )}
                    </div>
                  </Link>
                </div>
              ) : fallbackLeadGallery ? (
                <div className="lg:col-span-8">
                  <Link
      prefetch={false}
                    href={`/galleries/${encodeURIComponent(fallbackLeadGallery.slug)}`}
                    className="group block"
                  >
                    <div
                      className="relative aspect-[16/10] w-full overflow-hidden rounded-[8px]"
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
                            sizes={srcSet ? '(max-width: 1024px) 100vw, 66vw' : undefined}
                            alt={getMediaAlt(spotlightGalleryMedia, fallbackLeadGallery.title)}
                            loading="eager"
                            fetchPriority="high"
                            decoding="async"
                            className="media-zoom h-full w-full object-cover"
                          />
                        )
                      })()}
                      <div className="absolute left-3.5 top-3.5 flex items-center gap-2">
                        <span className="rounded-[4px] bg-white/92 px-2 py-0.5 text-[11px] font-semibold tracking-wider text-[#111111]">
                          封面画廊
                        </span>
                        <AccessBadge doc={fallbackLeadGallery} />
                      </div>
                    </div>
                    <div className="pt-4">
                      <h1
                        className="text-[22px] font-semibold leading-[1.28] tracking-[-0.02em] transition-opacity group-hover:opacity-75 sm:text-[28px]"
                        style={{ color: 'var(--text)' }}
                      >
                        {fallbackLeadGallery.title}
                      </h1>
                      {fallbackLeadGallery.description && (
                        <p
                          className="mt-2 line-clamp-2 max-w-2xl text-[14px] leading-relaxed"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {fallbackLeadGallery.description}
                        </p>
                      )}
                    </div>
                  </Link>
                </div>
              ) : null}

              {/* 右侧 4 列：本周特写写真 + 编号编辑精选 */}
              <div
                className="flex flex-col justify-between gap-6 lg:col-span-4 lg:border-l lg:pl-8"
                style={{ borderColor: 'var(--border)' }}
              >
                {sideSpotlightGallery && (
                  <Link
                    prefetch={false}
                    href={`/galleries/${encodeURIComponent(sideSpotlightGallery.slug)}`}
                    className="group flex items-stretch gap-4 rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
                  >
                    <div
                      className="relative aspect-[3/4] w-24 shrink-0 overflow-hidden rounded-[6px] sm:w-28"
                      style={{ backgroundColor: 'var(--surface-muted)' }}
                    >
                      {(() => {
                        const src =
                          getMediaUrl(sideSpotlightMedia, 'card') ||
                          getMediaUrl(sideSpotlightMedia, 'thumbnail')
                        if (!src) return null
                        return (
                          <img
                            src={src}
                            alt={getMediaAlt(sideSpotlightMedia, sideSpotlightGallery.title)}
                            loading="eager"
                            decoding="async"
                            className="media-zoom h-full w-full object-cover"
                          />
                        )
                      })()}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                      <div>
                        <p className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>本周特写</p>
                        <h2
                          className="mt-1 line-clamp-2 text-[15px] font-semibold leading-snug"
                          style={{ color: 'var(--text)' }}
                        >
                          {sideSpotlightGallery.title}
                        </h2>
                      </div>
                      <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                        <span className="tabular-nums">{sideSpotlightGallery.imageCount ?? sideSpotlightGallery.images?.length ?? 0}P 高清写真</span>
                        <AccessBadge doc={sideSpotlightGallery} compact />
                      </div>
                    </div>
                  </Link>
                )}

                {editorialPicks.length > 0 && (
                  <div className="space-y-1">
                    <p className="mb-2 text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>编辑精选</p>
                    <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                      {editorialPicks.map((pick, idx) => (
                        <Link
                          prefetch={false}
                          key={`${pick.href}-${idx}`}
                          href={pick.href}
                          className="group flex items-start gap-3.5 py-3 first:pt-0 last:pb-0"
                        >
                          <span
                            className="tabular-nums mt-0.5 text-[12px] font-semibold"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                              <span>{pick.category}</span>
                              {pick.meta && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>{pick.meta}</span>
                                </>
                              )}
                            </div>
                            <h3
                              className="mt-0.5 line-clamp-2 text-[14px] font-medium leading-snug transition-opacity group-hover:opacity-70"
                              style={{ color: 'var(--text)' }}
                            >
                              {pick.title}
                            </h3>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 已登录用户的「继续浏览」快捷条置于首屏主推区之后，避免流式注入导致首屏 LCP 主图产生布局偏移 (CLS) */}
          {user && !matchedCategory && (
            <Suspense fallback={null}>
              <ContinueViewingStrip userId={user.id} />
            </Suspense>
          )}

          {/* 模块 2：精选视频（大画幅横向流媒体推荐） */}
          {featuredVideos.length > 0 && (
            <section className="space-y-6">
              <SectionHeader
                title="精选视频"
                subtitle="FEATURED VIDEOS"
                description="高播放量与编辑部推荐的高清流媒体影像"
                href={`/videos${categoryQuery ? `${categoryQuery}&sort=views` : '?sort=views'}`}
                actionLabel="全部热门视频"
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

          {/* 模块 3：最新视频（4 列高密度 16:9 网格） */}
          {latestVideoGrid.length > 0 && (
            <section className="cv-auto space-y-6 border-t pt-10 sm:pt-12" style={{ borderColor: 'var(--border)' }}>
              <SectionHeader
                title="最新视频"
                subtitle="LATEST VIDEOS"
                description="近期上线的高清影像与独家内容"
                href={`/videos${categoryQuery}`}
                actionLabel="查看全部视频"
              />
              <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
                {latestVideoGrid.map((video) => (
                  <VideoCard key={`lat-v-${video.id}`} video={video} />
                ))}
              </div>
            </section>
          )}

          {/* 模块 4：热门写真（5 列摄影画廊精选横向展示） */}
          {hotGalleries.length > 0 && (
            <section className="cv-auto space-y-6 border-t pt-10 sm:pt-12" style={{ borderColor: 'var(--border)' }}>
              <SectionHeader
                title="热门写真"
                subtitle="POPULAR PHOTOGRAPHY"
                description="备受欢迎的人像写真与高分辨率摄影套图"
                href={`/photosets${categoryQuery ? `${categoryQuery}&sort=views` : '?sort=views'}`}
                actionLabel="全部热门写真"
              />
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 lg:gap-5">
                {hotGalleries.map((gallery) => (
                  <GalleryCard key={`hot-g-${gallery.id}`} gallery={gallery} variant="portrait" />
                ))}
              </div>
            </section>
          )}

          {/* 模块 5：最新写真（自然比例 Masonry 瀑布流，PC 4~5 列 / 平板 3 列 / 手机 2 列） */}
          {latestMasonryGalleries.length > 0 && (
            <section className="cv-auto space-y-6 border-t pt-10 sm:pt-12" style={{ borderColor: 'var(--border)' }}>
              <SectionHeader
                title="最新写真"
                subtitle="LATEST GALLERIES"
                description="保留原始画幅比例的摄影画廊瀑布流"
                href={`/galleries${categoryQuery}`}
                actionLabel="浏览全部图集"
              />
              <MasonryGallery galleries={latestMasonryGalleries} keyPrefix="lat-g" />
            </section>
          )}

          {/* 模块 6：编辑精选专题（后台策展横幅或真实热门栏目专题） */}
          {(heroBanners.length > 0 || featuredCollections.length > 0) && (
            <section
              aria-label="编辑精选专题"
              className="cv-auto space-y-6 border-t pt-10 sm:pt-12"
              style={{ borderColor: 'var(--border)' }}
            >
              <SectionHeader
                title="编辑精选专题"
                subtitle="EDITORIAL COLLECTIONS"
                description="围绕视觉美学与主题策展的内容合集"
                href="/explore"
                actionLabel="探索发现广场"
              />

              {heroBanners.length > 0 ? (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {heroBanners.map((banner, idx) => {
                    const thumbUrl = getMediaUrl(banner.image, 'thumbnail')
                    const cardUrl = getMediaUrl(banner.image, 'card')
                    const bgUrl = cardUrl || thumbUrl
                    const bgSrcSet =
                      thumbUrl && cardUrl && thumbUrl !== cardUrl
                        ? `${thumbUrl} 480w, ${cardUrl} 720w`
                        : undefined
                    return (
                      <Link
                        prefetch={false}
                        key={banner.id || `${banner.title}-${idx}`}
                        href={sanitizeHref(banner.link, '/')}
                        className="group grid grid-cols-1 overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] transition-colors hover:border-[var(--border-strong)] sm:grid-cols-12"
                      >
                        {bgUrl && (
                          <div className="relative aspect-[16/10] overflow-hidden sm:col-span-5 sm:aspect-auto">
                            <img
                              src={bgUrl}
                              srcSet={bgSrcSet}
                              sizes={bgSrcSet ? '(max-width: 640px) 100vw, (max-width: 1024px) 42vw, 320px' : undefined}
                              alt={getMediaAlt(banner.image, banner.title)}
                              loading="lazy"
                              decoding="async"
                              className="media-zoom h-full w-full object-cover"
                            />
                          </div>
                        )}
                        <div className={`flex flex-col justify-between p-5 sm:p-6 ${bgUrl ? 'sm:col-span-7' : 'sm:col-span-12'}`}>
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                专题 {String(idx + 1).padStart(2, '0')}
                              </span>
                              {banner.badge && (
                                <span
                                  className="rounded-[4px] px-2 py-0.5 text-[11px] font-semibold tracking-wider"
                                  style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
                                >
                                  {banner.badge}
                                </span>
                              )}
                            </div>
                            <h3 className="mt-2.5 text-lg font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                              {banner.title}
                            </h3>
                            {banner.subtitle && (
                              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                                {banner.subtitle}
                              </p>
                            )}
                          </div>
                          <span
                            className="mt-5 inline-flex w-fit items-center gap-1 rounded-[6px] border px-3 py-1.5 text-xs font-medium transition-colors group-hover:bg-[var(--bg)]"
                            style={{ borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                          >
                            立即探索 <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      </Link>
                    )
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {featuredCollections.map((col, idx) => (
                    <Link
      prefetch={false}
                      key={col.id}
                      href={`/categories/${encodeURIComponent(col.slug)}`}
                      className="group flex flex-col overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] transition-colors hover:border-[var(--border-strong)]"
                    >
                      <div
                        className="relative aspect-[16/10] w-full overflow-hidden"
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
                        <span className="tabular-nums absolute left-2.5 top-2.5 rounded-[4px] bg-black/75 px-2 py-0.5 text-[11px] font-medium text-white">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                      </div>
                      <div className="flex flex-1 flex-col justify-between p-4">
                        <div>
                          <h3 className="text-[15px] font-semibold group-hover:underline" style={{ color: 'var(--text)' }}>
                            {col.name}
                          </h3>
                          {col.description && (
                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                              {col.description}
                            </p>
                          )}
                        </div>
                        <p className="tabular-nums mt-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {col.videos} 视频 · {col.galleries} 写真 · {col.articles} 文章
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 模块 7：最新文章（45% / 55% 数字杂志图文布局） */}
          <section className={`${fallbackLeadArticle ? '' : 'cv-auto '}space-y-6 border-t pt-10 sm:pt-12`} style={{ borderColor: 'var(--border)' }}>
            <SectionHeader
              title="最新文章"
              subtitle="EDITORIAL ARTICLES"
              description="深度专栏、视觉评论与创作者手记"
              href={`/articles${categoryQuery}`}
              actionLabel="阅读全部文章"
            />

            {leadArticle ? (
              sideArticles.length > 0 ? (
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
              )
            ) : (
              <EmptyState
                title="暂无已发布文章"
                description="前往管理后台的「文章管理」撰写富文本专栏文章并发布。"
              />
            )}
          </section>

          {/* 模块 8 & 9：热门标签 + 推荐创作者（底部探索双栏/分层节奏） */}
          {(hotTags.length > 0 || recommendedCreators.length > 0) && (
            <section
              className="cv-auto grid grid-cols-1 gap-10 border-t pt-10 sm:pt-12 lg:grid-cols-12"
              style={{ borderColor: 'var(--border)' }}
            >
              {/* 热门标签 */}
              {hotTags.length > 0 && (
                <div className={recommendedCreators.length > 0 ? 'space-y-5 lg:col-span-7' : 'space-y-5 lg:col-span-12'}>
                  <SectionHeader
                    title="热门标签"
                    subtitle="TRENDING TAGS"
                    href="/tags"
                    actionLabel="标签广场"
                  />
                  <div className="flex flex-wrap gap-2">
                    {hotTags.map((tag) => (
                      <Link
      prefetch={false}
                        key={tag.id}
                        href={`/tags/${encodeURIComponent(tag.slug)}`}
                        className="group inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[13px] text-[var(--text-body)] transition-colors hover:border-[var(--text)] hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]"
                      >
                        <Hash className="h-3.5 w-3.5 opacity-55" />
                        <span className="font-medium">{tag.name}</span>
                        <span
                          className="tabular-nums rounded-[4px] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] transition-colors group-hover:bg-[var(--accent-badge-hover)] group-hover:text-current"
                        >
                          {tag.total}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* 推荐创作者 */}
              {recommendedCreators.length > 0 && (
                <div
                  className={
                    hotTags.length > 0
                      ? 'space-y-5 lg:col-span-5 lg:border-l lg:pl-8'
                      : 'space-y-5 lg:col-span-12'
                  }
                  style={{ borderColor: 'var(--border)' }}
                >
                  <SectionHeader
                    title="推荐创作者"
                    subtitle="CREATORS"
                    href="/creators"
                    actionLabel="创作者广场"
                  />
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
    <section
      aria-label="继续浏览"
      className="rounded-[8px] border px-4 py-3.5 sm:px-5"
      style={{
        backgroundColor: 'var(--surface-subtle)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text)' }}>
          <History className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
          <span>继续浏览</span>
        </div>
        <Link
          prefetch={false}
          href="/account?tab=activity#history"
          className="text-xs transition-opacity hover:opacity-75"
          style={{ color: 'var(--text-muted)' }}
        >
          全部足迹 →
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {recentHistory.map((item) => (
          <Link
            prefetch={false}
            key={item.key}
            href={item.href}
            className="group flex items-center gap-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] p-2 transition-colors hover:border-[var(--border-strong)]"
          >
            <div
              className="h-11 w-16 shrink-0 overflow-hidden rounded-[4px]"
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
              <span
                className="inline-block text-[11px] font-medium"
                style={{ color: 'var(--text-muted)' }}
              >
                {item.badge}
              </span>
              <p
                className="truncate text-xs font-medium leading-snug group-hover:underline"
                style={{ color: 'var(--text)' }}
              >
                {item.title}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  )
}
