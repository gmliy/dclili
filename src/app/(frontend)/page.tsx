import { ArrowRight, Compass, Film, Hash, History, Image as ImageIcon, Layers, Play, Sparkles, Users, BookOpen } from 'lucide-react'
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

const CHANNEL_QUICK_LINKS = [
  { href: '/explore', label: '探索广场', icon: Compass },
  { href: '/videos', label: '视频频道', icon: Film },
  { href: '/photosets', label: '高清写真', icon: Sparkles },
  { href: '/galleries', label: '精选图集', icon: ImageIcon },
  { href: '/articles', label: '专栏文章', icon: BookOpen },
  { href: '/series', label: '专题合集', icon: Layers },
  { href: '/creators', label: '创作者', icon: Users },
]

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

  // 1. 首屏 Bento 精选区：左 7 列主推视觉画幅 + 右 5 列双视觉卡片 & 缩略图编号编辑精选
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

  // 右侧 Bento 上层双视觉特写卡片（自动去重，兼容混合/纯图集/纯视频内容）
  type BentoVisualTile = {
    key: string
    href: string
    title: string
    imageUrl: string | null
    imageAlt: string
    badge: string
    category: string
  }

  const usedGalleryIds = new Set<number>()
  if (fallbackLeadGallery) usedGalleryIds.add(fallbackLeadGallery.id)
  const usedVideoIds = new Set<number>()
  if (leadVideo) usedVideoIds.add(leadVideo.id)

  const bentoVisualTiles: BentoVisualTile[] = []
  for (const g of [...popularGalleries, ...latestGalleries]) {
    if (bentoVisualTiles.length >= 2) break
    if (usedGalleryIds.has(g.id)) continue
    const media = resolveGalleryLeadMedia(g)
    const imgUrl = getMediaUrl(media, 'card') || getMediaUrl(media, 'thumbnail')
    usedGalleryIds.add(g.id)
    bentoVisualTiles.push({
      key: `bv-g-${g.id}`,
      href: `/galleries/${encodeURIComponent(g.slug)}`,
      title: g.title,
      imageUrl: imgUrl,
      imageAlt: getMediaAlt(media, g.title),
      badge: `${g.imageCount ?? g.images?.length ?? 0}P`,
      category: extractCategories(g.categories)[0]?.name || (g.galleryType === 'portrait' ? '高清写真' : '精选图集'),
    })
  }
  if (bentoVisualTiles.length < 2) {
    for (const v of [...popularVideos, ...latestVideos]) {
      if (bentoVisualTiles.length >= 2) break
      if (usedVideoIds.has(v.id)) continue
      const imgUrl = getMediaUrl(v.coverImage, 'card') || getMediaUrl(v.coverImage, 'thumbnail')
      usedVideoIds.add(v.id)
      bentoVisualTiles.push({
        key: `bv-v-${v.id}`,
        href: `/videos/${encodeURIComponent(v.slug)}`,
        title: v.title,
        imageUrl: imgUrl,
        imageAlt: getMediaAlt(v.coverImage, v.title),
        badge: v.duration || '视频',
        category: extractCategories(v.categories)[0]?.name || '精选影像',
      })
    }
  }

  // 右侧 Bento 下层带微缩略图的编号编辑精选
  type EditorialPick = {
    href: string
    category: string
    title: string
    meta?: string
    thumbUrl: string | null
  }

  const editorialPicks: EditorialPick[] = [
    ...articles.slice(0, 2).map((a) => ({
      href: `/articles/${encodeURIComponent(a.slug)}`,
      category: extractCategories(a.categories)[0]?.name || '专栏文章',
      title: a.title,
      meta: formatDate(a.publishedAt || a.createdAt),
      thumbUrl: getMediaUrl(a.coverImage, 'thumbnail') || getMediaUrl(a.coverImage, 'card'),
    })),
    ...latestVideos
      .filter((v) => !usedVideoIds.has(v.id))
      .slice(0, 2)
      .map((v) => ({
        href: `/videos/${encodeURIComponent(v.slug)}`,
        category: extractCategories(v.categories)[0]?.name || '精选影像',
        title: v.title,
        meta: v.duration || undefined,
        thumbUrl: getMediaUrl(v.coverImage, 'thumbnail') || getMediaUrl(v.coverImage, 'card'),
      })),
    ...latestGalleries
      .filter((g) => !usedGalleryIds.has(g.id))
      .slice(0, 4)
      .map((g) => {
        const media = resolveGalleryLeadMedia(g)
        return {
          href: `/galleries/${encodeURIComponent(g.slug)}`,
          category: extractCategories(g.categories)[0]?.name || (g.galleryType === 'portrait' ? '高清写真' : '精选图集'),
          title: g.title,
          meta: `${g.imageCount ?? g.images?.length ?? 0}P`,
          thumbUrl: getMediaUrl(media, 'thumbnail') || getMediaUrl(media, 'card'),
        }
      }),
  ].slice(0, 4)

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
    .filter((g) => !usedGalleryIds.has(g.id))
    .slice(0, 5)
  const hotGalleryFallback = hotGalleries.length > 0
    ? hotGalleries
    : popularGalleries.filter((g) => !fallbackLeadGallery || g.id !== fallbackLeadGallery.id).slice(0, 5)

  // 5. 最新写真（自然比例多列瀑布流）
  const hotGalleryIdSet = new Set(hotGalleryFallback.map((g) => g.id))
  const latestMasonryGalleries = latestGalleries
    .filter((g) => !fallbackLeadGallery || g.id !== fallbackLeadGallery.id)
    .filter((g) => !hotGalleryIdSet.has(g.id) || latestGalleries.length <= 8)
    .slice(0, 12)

  // 6. 精选文章（杂志式图文布局）
  const leadArticle = articles[0] ?? null
  const sideArticles = articles.slice(1, 5)

  // 7. 热门标签与精选栏目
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

  const shareBtn = (
    <SiteShareButton
      title={`${settings.siteName || 'DCLILI'} · ${settings.siteTagline || '视频、高清图集与深度文章综合内容平台'}`}
      coverUrl={resolveOgImage(settings.seoDefaultImage, settings.siteName || 'DCLILI', settings, serverUrl).url}
      siteName={settings.siteName || 'DCLILI'}
      twitterHandle={settings.twitterHandle}
    />
  )

  return (
    <div className="space-y-8 sm:space-y-10 lg:space-y-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([websiteJsonLd, organizationJsonLd]).replace(/</g, '\\u003c') }}
      />

      {/* 顶部频道快捷导航条 / 分类筛选卡片 */}
      {visibleCategories.length > 0 ? (
        <FilterBar
          basePath="/"
          categories={visibleCategories}
          activeCategory={matchedCategory?.slug}
          rightSlot={shareBtn}
        />
      ) : (
        <div className="card-surface flex items-center justify-between gap-3 px-3 py-2 sm:px-4">
          <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
            <Link
              prefetch={false}
              href="/"
              className="inline-flex h-8 shrink-0 items-center rounded-[7px] px-3 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-ink)',
              }}
            >
              精选推荐
            </Link>
            {CHANNEL_QUICK_LINKS.map((item) => {
              const Icon = item.icon
              return (
                <Link
                  key={item.href}
                  prefetch={false}
                  href={item.href}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                >
                  <Icon className="h-3.5 w-3.5 opacity-70" strokeWidth={1.8} />
                  <span>{item.label}</span>
                </Link>
              )
            })}
          </div>
          <div className="shrink-0">{shareBtn}</div>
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
          {/* 纯文章站点兜底语义化 H1 */}
          {!leadVideo && !spotlightGallery && (
            <h1 className="sr-only">
              {settings.siteName || 'DCLILI'} · {settings.heroTitle || settings.siteTagline || '深度专栏文章'}
            </h1>
          )}

          {/* 模块 1：现代杂志 Bento 首屏展示区（左 7 列全画幅主舞台 + 右 5 列视觉特写与编号索引） */}
          {(leadVideo || fallbackLeadGallery) && (
            <section
              aria-label="精选内容"
              className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-5"
            >
              {/* 左侧 7 列：全画幅沉浸式焦点舞台 */}
              {leadVideo ? (
                <div className="lg:col-span-7">
                  <Link
                    prefetch={false}
                    href={`/videos/${encodeURIComponent(leadVideo.slug)}`}
                    className="group relative flex min-h-[340px] w-full flex-col justify-between overflow-hidden rounded-[12px] border border-[var(--border)] bg-[#141416] shadow-[var(--shadow-sm)] transition-shadow duration-200 hover:shadow-[var(--shadow-md)] sm:min-h-[450px] lg:h-full lg:min-h-[500px]"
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
                          className="media-zoom absolute inset-0 h-full w-full object-cover"
                        />
                      )
                    })()}

                    {/* 柔和暗角渐变，保证上下文字与徽标极佳可读性 */}
                    <div
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(10,10,12,0.34) 0%, rgba(10,10,12,0.06) 38%, rgba(10,10,12,0.88) 100%)',
                      }}
                    />

                    {/* 顶部徽标栏 */}
                    <div className="relative z-10 flex items-center justify-between gap-2 p-4 sm:p-5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="glass-floating-dark inline-flex items-center rounded-[5px] px-2.5 py-1 text-[11px] font-semibold tracking-wide">
                          编辑精选
                        </span>
                        <AccessBadge doc={leadVideo} />
                        {leadVideo.quality && (
                          <span className="glass-floating-dark rounded-[5px] px-2 py-1 text-[11px] font-semibold">
                            {leadVideo.quality}
                          </span>
                        )}
                      </div>
                      {leadVideo.duration && (
                        <span className="glass-floating-dark tabular-nums rounded-[5px] px-2 py-1 text-[11px] font-medium">
                          {leadVideo.duration}
                        </span>
                      )}
                    </div>

                    {/* 中央轻盈毛玻璃播放按钮 */}
                    <div className="pointer-events-none relative z-10 flex items-center justify-center py-6">
                      <span className="glass-floating-dark flex h-13 w-13 items-center justify-center rounded-full shadow-lg transition-transform duration-200 group-hover:scale-105">
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
                      </span>
                    </div>

                    {/* 底部杂志排版标题与操作栏 */}
                    <div className="relative z-10 p-5 sm:p-6">
                      <div className="flex flex-wrap items-center gap-2 text-[12px] text-white/75">
                        <span className="font-medium text-white">
                          {extractCategories(leadVideo.categories)[0]?.name || '封面影像'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatDate(leadVideo.publishedAt || leadVideo.createdAt)}
                        </span>
                      </div>
                      <h1 className="mt-1.5 text-[22px] font-semibold leading-[1.26] tracking-[-0.02em] text-white sm:text-[26px]">
                        {leadVideo.title}
                      </h1>
                      {leadVideo.description && (
                        <p className="mt-2 line-clamp-2 max-w-xl text-[13px] leading-relaxed text-white/80 sm:text-[14px]">
                          {leadVideo.description}
                        </p>
                      )}
                      <div className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-[7px] bg-white px-4 text-[13px] font-medium text-[#141416] transition-transform duration-150 group-hover:translate-x-0.5">
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>立即播放</span>
                      </div>
                    </div>
                  </Link>
                </div>
              ) : fallbackLeadGallery ? (
                <div className="lg:col-span-7">
                  <Link
                    prefetch={false}
                    href={`/galleries/${encodeURIComponent(fallbackLeadGallery.slug)}`}
                    className="group relative flex min-h-[360px] w-full flex-col justify-between overflow-hidden rounded-[12px] border border-[var(--border)] bg-[#141416] shadow-[var(--shadow-sm)] transition-shadow duration-200 hover:shadow-[var(--shadow-md)] sm:min-h-[460px] lg:h-full lg:min-h-[510px]"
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
                          className="media-zoom absolute inset-0 h-full w-full object-cover object-top"
                        />
                      )
                    })()}

                    <div
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(10,10,12,0.32) 0%, rgba(10,10,12,0.04) 40%, rgba(10,10,12,0.88) 100%)',
                      }}
                    />

                    <div className="relative z-10 flex items-center justify-between gap-2 p-4 sm:p-5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="glass-floating-dark inline-flex items-center rounded-[5px] px-2.5 py-1 text-[11px] font-semibold tracking-wide">
                          封面画廊
                        </span>
                        <AccessBadge doc={fallbackLeadGallery} />
                      </div>
                      <span className="glass-floating-dark tabular-nums rounded-[5px] px-2.5 py-1 text-[11px] font-medium">
                        {fallbackLeadGallery.imageCount ?? fallbackLeadGallery.images?.length ?? 0}P 高清原图
                      </span>
                    </div>

                    <div className="relative z-10 p-5 sm:p-6">
                      <div className="flex flex-wrap items-center gap-2 text-[12px] text-white/75">
                        <span className="font-medium text-white">
                          {extractCategories(fallbackLeadGallery.categories)[0]?.name ||
                            (fallbackLeadGallery.galleryType === 'portrait' ? '高清写真' : '精选图集')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatDate(fallbackLeadGallery.publishedAt || fallbackLeadGallery.createdAt)}
                        </span>
                      </div>
                      <h1 className="mt-1.5 text-[22px] font-semibold leading-[1.26] tracking-[-0.02em] text-white sm:text-[26px]">
                        {fallbackLeadGallery.title}
                      </h1>
                      {fallbackLeadGallery.description && (
                        <p className="mt-2 line-clamp-2 max-w-xl text-[13px] leading-relaxed text-white/80 sm:text-[14px]">
                          {fallbackLeadGallery.description}
                        </p>
                      )}
                      <div className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-[7px] bg-white px-4 text-[13px] font-medium text-[#141416] transition-transform duration-150 group-hover:translate-x-0.5">
                        <span>浏览整套画廊</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </div>
                    </div>
                  </Link>
                </div>
              ) : null}

              {/* 右侧 5 列：双视觉特写卡片 + 编号编辑精选列表 */}
              <div className="flex flex-col gap-4 lg:col-span-5">
                {bentoVisualTiles.length > 0 && (
                  <div
                    className={`grid gap-3.5 ${
                      bentoVisualTiles.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {bentoVisualTiles.map((tile) => (
                      <Link
                        key={tile.key}
                        prefetch={false}
                        href={tile.href}
                        className="group relative flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-[10px] border border-[var(--border)] bg-[#141416] shadow-[var(--shadow-xs)] transition-shadow duration-200 hover:shadow-[var(--shadow-md)]"
                      >
                        {tile.imageUrl && (
                          <img
                            src={tile.imageUrl}
                            alt={tile.imageAlt}
                            loading="eager"
                            decoding="async"
                            className="media-zoom absolute inset-0 h-full w-full object-cover object-top"
                          />
                        )}
                        <div
                          className="pointer-events-none absolute inset-0"
                          style={{
                            background:
                              'linear-gradient(180deg, rgba(10,10,12,0.18) 0%, rgba(10,10,12,0.04) 45%, rgba(10,10,12,0.84) 100%)',
                          }}
                        />
                        <div className="relative z-10 flex items-center justify-end p-2.5">
                          <span className="glass-floating-dark tabular-nums rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium">
                            {tile.badge}
                          </span>
                        </div>
                        <div className="relative z-10 p-3">
                          <p className="text-[11px] font-medium text-white/75">{tile.category}</p>
                          <h2 className="mt-0.5 line-clamp-2 text-[13px] font-semibold leading-snug text-white">
                            {tile.title}
                          </h2>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}

                {editorialPicks.length > 0 && (
                  <div className="card-surface flex flex-1 flex-col justify-between p-4 sm:p-5">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                        编辑精选
                      </span>
                      <Link
                        prefetch={false}
                        href="/explore"
                        className="inline-flex items-center gap-1 text-[12px] font-medium transition-colors hover:text-[var(--text)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <span>更多推荐</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>

                    <div className="divide-y divide-[var(--border-subtle)]">
                      {editorialPicks.map((pick, idx) => (
                        <Link
                          prefetch={false}
                          key={`${pick.href}-${idx}`}
                          href={pick.href}
                          className="group flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
                        >
                          <span
                            className="tabular-nums w-5 shrink-0 text-[12px] font-semibold"
                            style={{ color: 'var(--text-faint)' }}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {pick.thumbUrl && (
                            <div
                              className="h-11 w-11 shrink-0 overflow-hidden rounded-[6px] border"
                              style={{
                                backgroundColor: 'var(--surface-muted)',
                                borderColor: 'var(--border)',
                              }}
                            >
                              <img
                                src={pick.thumbUrl}
                                alt={pick.title}
                                loading="lazy"
                                decoding="async"
                                className="media-zoom h-full w-full object-cover object-top"
                              />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <h3
                              className="line-clamp-1 text-[13px] font-medium leading-snug transition-opacity group-hover:opacity-75"
                              style={{ color: 'var(--text)' }}
                            >
                              {pick.title}
                            </h3>
                            <div
                              className="mt-0.5 flex items-center gap-1.5 text-[11px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <span>{pick.category}</span>
                              {pick.meta && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">{pick.meta}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>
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

          {/* 模块 2：精选视频（大画幅横向流媒体推荐） */}
          {featuredVideos.length > 0 && (
            <section className="space-y-5">
              <SectionHeader
                title="精选视频"
                description="高播放量与编辑部推荐的高清流媒体影像"
                href={`/videos${categoryQuery ? `${categoryQuery}&sort=views` : '?sort=views'}`}
                actionLabel="全部热门视频"
              />
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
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
            <section className="cv-auto space-y-5">
              <SectionHeader
                title="最新视频"
                description="近期上线的高清影像与独家内容"
                href={`/videos${categoryQuery}`}
                actionLabel="查看全部视频"
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {latestVideoGrid.map((video) => (
                  <VideoCard key={`lat-v-${video.id}`} video={video} />
                ))}
              </div>
            </section>
          )}

          {/* 模块 4：热门写真（独立浅浮白卡画廊展区，打破视觉单调） */}
          {hotGalleryFallback.length > 0 && (
            <section className="cv-auto card-surface space-y-5 p-5 sm:p-6">
              <SectionHeader
                title="热门写真"
                description="备受欢迎的人像写真与高分辨率摄影套图"
                href={`/photosets${categoryQuery ? `${categoryQuery}&sort=views` : '?sort=views'}`}
                actionLabel="全部热门写真"
              />
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5 lg:gap-4">
                {hotGalleryFallback.map((gallery) => (
                  <GalleryCard key={`hot-g-${gallery.id}`} gallery={gallery} variant="portrait" />
                ))}
              </div>
            </section>
          )}

          {/* 模块 5：最新写真（自然比例多列瀑布流画廊） */}
          {latestMasonryGalleries.length > 0 && (
            <section className="cv-auto space-y-5">
              <SectionHeader
                title="最新写真"
                description="保留原始画幅比例的摄影画廊瀑布流"
                href={`/galleries${categoryQuery}`}
                actionLabel="浏览全部图集"
              />
              <MasonryGallery galleries={latestMasonryGalleries} keyPrefix="lat-g" />
            </section>
          )}

          {/* 模块 6：编辑精选专题 */}
          {(heroBanners.length > 0 || featuredCollections.length > 0) && (
            <section aria-label="编辑精选专题" className="cv-auto space-y-5">
              <SectionHeader
                title="编辑精选专题"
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
                        className="card-interactive group grid grid-cols-1 overflow-hidden sm:grid-cols-12"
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
                            className="mt-5 inline-flex w-fit items-center gap-1 rounded-[6px] border px-3 py-1.5 text-xs font-medium transition-colors group-hover:bg-[var(--surface-subtle)]"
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
                      className="card-interactive group flex flex-col overflow-hidden"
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
                        <span className="glass-floating-dark tabular-nums absolute left-2.5 top-2.5 rounded-[5px] px-2 py-0.5 text-[11px] font-medium">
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

          {/* 模块 7：最新文章（独立杂志阅读卡布局，无文章时不堆积空状态占位框） */}
          {leadArticle && (
            <section className={`${fallbackLeadArticle ? '' : 'cv-auto '}space-y-5`}>
              <SectionHeader
                title="最新文章"
                description="深度专栏、视觉评论与创作者手记"
                href={`/articles${categoryQuery}`}
                actionLabel="阅读全部文章"
              />

              {sideArticles.length > 0 ? (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-5">
                    <ArticleCard
                      article={leadArticle}
                      layout="featured"
                      priority={Boolean(fallbackLeadArticle)}
                    />
                  </div>
                  <div className="card-surface px-5 py-2 sm:px-6 lg:col-span-7">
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

          {/* 模块 8 & 9：热门标签 + 推荐创作者（底部双栏 Bento 探索卡片） */}
          {(hotTags.length > 0 || recommendedCreators.length > 0) && (
            <section className="cv-auto grid grid-cols-1 gap-5 lg:grid-cols-12">
              {hotTags.length > 0 && (
                <div
                  className={`card-surface space-y-5 p-5 sm:p-6 ${
                    recommendedCreators.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'
                  }`}
                >
                  <SectionHeader
                    title="热门标签"
                    href="/tags"
                    actionLabel="标签广场"
                  />
                  <div className="flex flex-wrap gap-2">
                    {hotTags.map((tag) => (
                      <Link
                        prefetch={false}
                        key={tag.id}
                        href={`/tags/${encodeURIComponent(tag.slug)}`}
                        className="group inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-[12px] text-[var(--text-body)] transition-colors hover:border-[var(--text)] hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]"
                      >
                        <Hash className="h-3 w-3 opacity-55" />
                        <span className="font-medium">{tag.name}</span>
                        <span className="tabular-nums rounded-[4px] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] transition-colors group-hover:bg-[var(--accent-badge-hover)] group-hover:text-current">
                          {tag.total}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {recommendedCreators.length > 0 && (
                <div
                  className={`card-surface space-y-5 p-5 sm:p-6 ${
                    hotTags.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12'
                  }`}
                >
                  <SectionHeader
                    title="推荐创作者"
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
      className="card-surface px-4 py-4 sm:px-5"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
          <History className="h-4 w-4" style={{ color: 'var(--text-secondary)' }} />
          <span>继续浏览</span>
        </div>
        <Link
          prefetch={false}
          href="/account?tab=activity#history"
          className="text-[12px] font-medium transition-colors hover:text-[var(--text)]"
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
            className="group flex items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] p-2 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface)]"
          >
            <div
              className="h-11 w-16 shrink-0 overflow-hidden rounded-[5px]"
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
                className="truncate text-[13px] font-medium leading-snug group-hover:underline"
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
