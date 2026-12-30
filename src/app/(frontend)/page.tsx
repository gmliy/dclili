import { History } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import type { Where } from 'payload'

import { ArticleCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import {
  HomeCreatorRow,
  HomeHeroSection,
  HomePhotoFeature,
  HomePortraitTile,
  HomeSectionHeader,
  HomeVideoCard,
  type HeroCompanionItem,
} from '@/components/HomeMediaCards'
import {
  extractCategories,
  extractRelationId,
  extractRelationIds,
  fetchArticlesForList,
  fetchGalleriesForList,
  fetchVideosForList,
  getCachedCategories,
  getCurrentUser,
  getDefaultPinnedLatestSort,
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
    description: settings.seoDefaultDescription?.trim() || settings.heroDescription || tagline,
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

/** 保持网格条目数为偶数，避免手机 2 列 / 桌面 4 列出现孤立缺口 */
function trimToEvenRow<T>(items: T[], maxCount: number): T[] {
  const sliced = items.slice(0, maxCount)
  if (sliced.length <= 2) return sliced
  return sliced.slice(0, Math.floor(sliced.length / 2) * 2)
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const userPromise = getCurrentUser()
  const [{ category: activeCategorySlug }, settings] = await Promise.all([
    searchParams,
    getSiteSettings(),
  ])
  const heroBanners = (settings.heroBanners || []).filter((b) => Boolean(b?.title?.trim()))
  const needsCategoryStats = heroBanners.length === 0

  const manualHeroVideoId = extractRelationId(settings.homeHeroVideo)
  const manualHeroGalleryIds = extractRelationIds(settings.homeHeroGalleries).slice(0, 2)
  const manualFeaturedVideoIds = extractRelationIds(settings.homeFeaturedVideos)
  const manualHotGalleryIds = extractRelationIds(settings.homeHotGalleries)
  const manualFeaturedArticleIds = extractRelationIds(settings.homeFeaturedArticles)

  const allManualVideoIds = Array.from(
    new Set([
      ...(manualHeroVideoId ? [manualHeroVideoId] : []),
      ...manualFeaturedVideoIds,
    ]),
  )
  const allManualGalleryIds = Array.from(
    new Set([...manualHeroGalleryIds, ...manualHotGalleryIds]),
  )
  const allManualArticleIds = Array.from(new Set(manualFeaturedArticleIds))
  const curationSig = [
    manualHeroVideoId ?? '',
    manualHeroGalleryIds.join(','),
    manualFeaturedVideoIds.join(','),
    manualHotGalleryIds.join(','),
    manualFeaturedArticleIds.join(','),
  ].join('|')

  const fetchHomeData = (matchedCatId: number | null) => {
    const homeCacheKey = `content:home:v6:${matchedCatId ?? 'all'}:${needsCategoryStats ? 'cats' : 'banners'}:${curationSig}`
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

      const pinnedLatestSort = getDefaultPinnedLatestSort()

      const [
        latestVideosRes,
        popularVideosRes,
        latestGalleriesRes,
        popularGalleriesRes,
        articlesRes,
        manualVideosRes,
        manualGalleriesRes,
        manualArticlesRes,
        tagStats,
        categoryStats,
      ] = await Promise.all([
        fetchVideosForList({
          where: baseWhere,
          sort: pinnedLatestSort,
          limit: 16,
          pagination: false,
          includeAuthor: true,
        }),
        fetchVideosForList({
          where: baseWhere,
          sort: '-viewCount',
          limit: 10,
          pagination: false,
          includeAuthor: true,
        }),
        fetchGalleriesForList({
          where: baseWhere,
          sort: pinnedLatestSort,
          limit: 24,
          pagination: false,
          includeAuthor: true,
        }),
        fetchGalleriesForList({
          where: baseWhere,
          sort: '-viewCount',
          limit: 14,
          pagination: false,
        }),
        fetchArticlesForList({
          where: baseWhere,
          sort: pinnedLatestSort,
          limit: 6,
          pagination: false,
        }),
        allManualVideoIds.length > 0
          ? fetchVideosForList({
              where: { and: [baseWhere, { id: { in: allManualVideoIds } }] },
              limit: allManualVideoIds.length,
              pagination: false,
              includeAuthor: true,
            })
          : Promise.resolve({ docs: [] as Video[] }),
        allManualGalleryIds.length > 0
          ? fetchGalleriesForList({
              where: { and: [baseWhere, { id: { in: allManualGalleryIds } }] },
              limit: allManualGalleryIds.length,
              pagination: false,
              includeAuthor: true,
            })
          : Promise.resolve({ docs: [] as Gallery[] }),
        allManualArticleIds.length > 0
          ? fetchArticlesForList({
              where: { and: [baseWhere, { id: { in: allManualArticleIds } }] },
              limit: allManualArticleIds.length,
              pagination: false,
            })
          : Promise.resolve({ docs: [] as Article[] }),
        getTagChannelStats().catch(() => []),
        getCategoryChannelStats().catch(() => []),
      ])

      const lv = latestVideosRes.docs as Video[]
      const pv = popularVideosRes.docs as Video[]
      const lg = latestGalleriesRes.docs as Gallery[]
      const pg = popularGalleriesRes.docs as Gallery[]
      const ar = articlesRes.docs as Article[]
      const mv = manualVideosRes.docs as Video[]
      const mg = manualGalleriesRes.docs as Gallery[]
      const ma = manualArticlesRes.docs as Article[]

      const creatorMap = new Map<number, User>()
      for (const item of [...mv, ...mg, ...ma, ...lv, ...pv, ...lg, ...ar]) {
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
          .slice(0, 5),
      )

      return {
        latestVideos: lv,
        popularVideos: pv,
        latestGalleries: lg,
        popularGalleries: pg,
        articles: ar,
        manualVideos: mv,
        manualGalleries: mg,
        manualArticles: ma,
        tagStats,
        categoryStats,
        recommendedCreators: hydratedCreators,
      }
    }, { staleWhileRevalidateMs: 120_000 })
  }

  let matchedCategory: Awaited<ReturnType<typeof getCachedCategories>>[number] | undefined
  let homeData: Awaited<ReturnType<typeof fetchHomeData>>
  let user: Awaited<ReturnType<typeof getCurrentUser>>
  if (!activeCategorySlug) {
    ;[homeData, user] = await Promise.all([fetchHomeData(null), userPromise])
  } else {
    const categories = await getCachedCategories()
    matchedCategory = categories.find((cat) => cat.slug === activeCategorySlug)
    ;[homeData, user] = await Promise.all([
      fetchHomeData(matchedCategory?.id ?? null),
      userPromise,
    ])
  }

  const {
    latestVideos,
    popularVideos,
    latestGalleries,
    popularGalleries,
    articles,
    manualVideos,
    manualGalleries,
    manualArticles,
    tagStats,
    categoryStats,
    recommendedCreators,
  } = homeData

  const manualVideoById = new Map<number, Video>(manualVideos.map((v) => [v.id, v]))
  const manualGalleryById = new Map<number, Gallery>(manualGalleries.map((g) => [g.id, g]))
  const manualArticleById = new Map<number, Article>(manualArticles.map((a) => [a.id, a]))

  const hasAnyContent =
    latestVideos.length > 0 ||
    latestGalleries.length > 0 ||
    articles.length > 0 ||
    manualVideos.length > 0 ||
    manualGalleries.length > 0 ||
    manualArticles.length > 0

  const resolveGalleryLeadMedia = (gallery: Gallery | null | undefined) => {
    if (!gallery) return null
    if (gallery.coverImage) return gallery.coverImage
    const allowPreview =
      resolveAccessLevel(gallery) === 'public' || Number(gallery.freePreviewCount ?? 2) > 0
    return allowPreview ? (gallery.images?.[0]?.image ?? null) : null
  }

  // 1. 首页精选文章队列（人工指定优先 -> 自动补齐，最多 5 篇，供回退与专栏区块共用）
  const usedArticleIds = new Set<number>()
  const curatedArticles: Article[] = []
  for (const id of manualFeaturedArticleIds) {
    if (curatedArticles.length >= 5) break
    const a = manualArticleById.get(id)
    if (!a || usedArticleIds.has(a.id)) continue
    usedArticleIds.add(a.id)
    curatedArticles.push(a)
  }
  for (const a of articles) {
    if (curatedArticles.length >= 5) break
    if (usedArticleIds.has(a.id)) continue
    usedArticleIds.add(a.id)
    curatedArticles.push(a)
  }

  // 2. 首屏主推（人工指定主推视频优先 -> 自动取置顶/最新/热门视频；无视频时回退写真/文章）
  const manualHeroVideo = manualHeroVideoId ? (manualVideoById.get(manualHeroVideoId) ?? null) : null
  const manualHeroGalleryList = manualHeroGalleryIds
    .map((id) => manualGalleryById.get(id))
    .filter((g): g is Gallery => Boolean(g))

  const leadVideo = manualHeroVideo ?? latestVideos[0] ?? popularVideos[0] ?? null
  const spotlightGallery =
    manualHeroGalleryList[0] ?? popularGalleries[0] ?? latestGalleries[0] ?? null
  const spotlightGalleryMedia = resolveGalleryLeadMedia(spotlightGallery)
  const fallbackLeadGallery = !leadVideo ? spotlightGallery : null
  const fallbackLeadArticle =
    !leadVideo && !fallbackLeadGallery ? (curatedArticles[0] ?? null) : null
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
        imageSizes: heroSrcSet ? '(max-width: 768px) 100vw, 58vw' : undefined,
      })
    }
  } else if (fallbackLeadArticle?.coverImage) {
    preloadArticleCardLcp(fallbackLeadArticle.coverImage, 'lead')
  }

  // 严格跨区块去重集合
  const usedGalleryIds = new Set<number>()
  if (fallbackLeadGallery) usedGalleryIds.add(fallbackLeadGallery.id)
  const usedVideoIds = new Set<number>()
  if (leadVideo) usedVideoIds.add(leadVideo.id)

  // 3. 首屏右侧 2 张副推写真（人工指定优先 -> 自动补位写真 -> 不足时补位视频）
  const heroCompanions: HeroCompanionItem[] = []
  for (const g of [...manualHeroGalleryList, ...popularGalleries, ...latestGalleries]) {
    if (heroCompanions.length >= 2) break
    if (usedGalleryIds.has(g.id)) continue
    const media = resolveGalleryLeadMedia(g)
    const imgUrl = getMediaUrl(media, 'large') || getMediaUrl(media, 'card')
    usedGalleryIds.add(g.id)
    heroCompanions.push({
      key: `hc-g-${g.id}`,
      kind: 'gallery',
      href: `/galleries/${encodeURIComponent(g.slug)}`,
      title: g.title,
      categoryName: extractCategories(g.categories)[0]?.name || '写真',
      imageUrl: imgUrl,
      imageAlt: getMediaAlt(media, g.title),
      badge: `${g.imageCount ?? g.images?.length ?? 0}P`,
    })
  }
  if (heroCompanions.length < 2) {
    for (const v of [...popularVideos, ...latestVideos]) {
      if (heroCompanions.length >= 2) break
      if (usedVideoIds.has(v.id)) continue
      const imgUrl = getMediaUrl(v.coverImage, 'large') || getMediaUrl(v.coverImage, 'card')
      usedVideoIds.add(v.id)
      heroCompanions.push({
        key: `hc-v-${v.id}`,
        kind: 'video',
        href: `/videos/${encodeURIComponent(v.slug)}`,
        title: v.title,
        categoryName: extractCategories(v.categories)[0]?.name || '视频',
        imageUrl: imgUrl,
        imageAlt: getMediaAlt(v.coverImage, v.title),
        badge: v.duration || '视频',
      })
    }
  }

  // 4. 精选视频（人工指定优先 -> 热门/最新视频补齐，最多 3 条，全部计入去重集合）
  const featuredVideos: Video[] = []
  for (const id of manualFeaturedVideoIds) {
    if (featuredVideos.length >= 3) break
    const v = manualVideoById.get(id)
    if (!v || usedVideoIds.has(v.id)) continue
    usedVideoIds.add(v.id)
    featuredVideos.push(v)
  }
  for (const v of [...popularVideos, ...latestVideos]) {
    if (featuredVideos.length >= 3) break
    if (usedVideoIds.has(v.id)) continue
    usedVideoIds.add(v.id)
    featuredVideos.push(v)
  }

  // 5. 最新视频（仅保留未出现过的视频，手机 2 列 / 桌面 4 列满行）
  const uniqueLatestVideos = latestVideos.filter((v) => !usedVideoIds.has(v.id))
  const latestVideoGrid = trimToEvenRow(uniqueLatestVideos, 8)

  // 6. 热门写真（人工指定优先 -> 热门/最新写真补齐，5 套构成 1 主推大图 + 4 张 2×2 画报节奏）
  const hotGalleryCandidates: Gallery[] = []
  const hotSeen = new Set<number>(usedGalleryIds)
  for (const id of manualHotGalleryIds) {
    const g = manualGalleryById.get(id)
    if (!g || hotSeen.has(g.id)) continue
    hotSeen.add(g.id)
    hotGalleryCandidates.push(g)
  }
  for (const g of [...popularGalleries, ...latestGalleries]) {
    if (hotSeen.has(g.id)) continue
    hotSeen.add(g.id)
    hotGalleryCandidates.push(g)
  }
  const hotGalleries =
    hotGalleryCandidates.length >= 5
      ? hotGalleryCandidates.slice(0, 5)
      : trimToEvenRow(hotGalleryCandidates, 4)
  for (const g of hotGalleries) {
    usedGalleryIds.add(g.id)
  }

  // 7. 最新画廊（12 套 = 2、3、4 的最小公倍数：手机 2×6、平板 3×4、PC 4×3 全部严格满行零缺口）
  const latestGalleryCandidates = latestGalleries.filter((g) => !usedGalleryIds.has(g.id))
  const latestGalleryGrid =
    latestGalleryCandidates.length >= 12
      ? latestGalleryCandidates.slice(0, 12)
      : trimToEvenRow(latestGalleryCandidates, 12)

  const leadArticle = curatedArticles[0] ?? null
  const sideArticles = curatedArticles.slice(1, 5)
  const hotTags = tagStats.filter((t) => t.total > 0).slice(0, 18)
  const featuredCollections = trimToEvenRow(
    categoryStats.filter((c) => c.total > 0),
    4,
  )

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
    <div data-testid="home-content" className="w-full space-y-10 sm:space-y-12 lg:space-y-14">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([websiteJsonLd, organizationJsonLd]).replace(/</g, '\\u003c'),
        }}
      />

      {!hasAnyContent ? (
        <>
          <h1 className="sr-only">
            {settings.siteName || 'DCLILI'} ·{' '}
            {settings.heroTitle || settings.siteTagline || '视频、高清写真与深度文章综合数字媒体平台'}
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
          {!leadVideo && !fallbackLeadGallery && (
            <h1 className="sr-only">
              {settings.siteName || 'DCLILI'} ·{' '}
              {settings.heroTitle || settings.siteTagline || '深度专栏文章'}
            </h1>
          )}

          {/* 首屏：左 7 列主视觉 + 右 5 列精编双联，全端对齐、克制角标 */}
          <HomeHeroSection
            leadVideo={leadVideo}
            fallbackLeadGallery={fallbackLeadGallery}
            spotlightGalleryMedia={spotlightGalleryMedia}
            companions={heroCompanions}
          />

          {/* 已登录用户的「继续浏览」快捷条 */}
          {user && !matchedCategory && (
            <Suspense fallback={null}>
              <ContinueViewingStrip userId={user.id} />
            </Suspense>
          )}

          {/* 精选视频：3 条高热视频（平板首条通栏+下双列，桌面 3 列） */}
          {featuredVideos.length > 0 && (
            <section className="space-y-4 sm:space-y-5">
              <HomeSectionHeader
                title="精选视频"
                href={`/videos${categoryQuery ? `${categoryQuery}&sort=views` : '?sort=views'}`}
                actionLabel="全部视频"
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
                {featuredVideos.map((video, idx) => (
                  <div
                    key={`feat-v-${video.id}`}
                    className={
                      featuredVideos.length === 3 && idx === 0
                        ? 'sm:col-span-2 lg:col-span-1'
                        : undefined
                    }
                  >
                    <HomeVideoCard
                      video={video}
                      variant="featured"
                      sizes={
                        featuredVideos.length === 3 && idx === 0
                          ? '(max-width: 1024px) 100vw, 33vw'
                          : '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw'
                      }
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 最新视频：与上方严格去重，手机/平板双列、桌面 4 列 */}
          {latestVideoGrid.length > 0 && (
            <section className="space-y-4 sm:space-y-5">
              <HomeSectionHeader
                title="最新视频"
                href={`/videos${categoryQuery}`}
                actionLabel="查看更多"
              />
              <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4">
                {latestVideoGrid.map((video) => (
                  <HomeVideoCard key={`lat-v-${video.id}`} video={video} variant="grid" />
                ))}
              </div>
            </section>
          )}

          {/* 热门写真：1 主推画报大图 + 4 张 2×2 矩阵，打破同质竖卡堆叠 */}
          {hotGalleries.length > 0 && (
            <section className="space-y-4 sm:space-y-5">
              <HomeSectionHeader
                title="热门写真"
                href={`/photosets${categoryQuery ? `${categoryQuery}&sort=views` : '?sort=views'}`}
                actionLabel="全部写真"
              />
              <HomePhotoFeature galleries={hotGalleries} />
            </section>
          )}

          {/* 最新画廊：12 套规整人像网格（手机 2×6 / 平板 3×4 / PC 4×3，全端满行零缺口） */}
          {latestGalleryGrid.length > 0 && (
            <section className="space-y-4 sm:space-y-5">
              <HomeSectionHeader
                title="最新画廊"
                href={`/galleries${categoryQuery}`}
                actionLabel="全部图集"
              />
              <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4">
                {latestGalleryGrid.map((gallery) => (
                  <HomePortraitTile key={`lat-g-${gallery.id}`} gallery={gallery} />
                ))}
              </div>
            </section>
          )}

          {/* 专题精选 */}
          {(heroBanners.length > 0 || featuredCollections.length > 0) && (
            <section aria-label="编辑精选专题" className="space-y-4 sm:space-y-5">
              <HomeSectionHeader title="专题精选" href="/explore" actionLabel="探索广场" />
              {heroBanners.length > 0 ? (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
                  {heroBanners.map((banner, idx) => {
                    const thumbUrl = getMediaUrl(banner.image, 'thumbnail')
                    const cardUrl = getMediaUrl(banner.image, 'card')
                    const bgUrl = cardUrl || thumbUrl
                    return (
                      <Link
                        prefetch={false}
                        key={banner.id || `${banner.title}-${idx}`}
                        href={sanitizeHref(banner.link, '/')}
                        className="group grid grid-cols-1 items-center gap-3.5 sm:grid-cols-12 sm:gap-4"
                      >
                        {bgUrl && (
                          <div
                            className="aspect-[16/10] overflow-hidden rounded-[8px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08] sm:col-span-5"
                            style={{ backgroundColor: 'var(--surface-muted)' }}
                          >
                            <img
                              src={bgUrl}
                              alt={getMediaAlt(banner.image, banner.title)}
                              loading="lazy"
                              decoding="async"
                              className="media-zoom h-full w-full object-cover object-top"
                            />
                          </div>
                        )}
                        <div className={`space-y-1.5 ${bgUrl ? 'sm:col-span-7' : 'sm:col-span-12'}`}>
                          <h3
                            className="text-[15.5px] font-semibold leading-snug transition-opacity group-hover:opacity-75"
                            style={{ color: 'var(--text)' }}
                          >
                            {banner.title}
                          </h3>
                          {banner.subtitle && (
                            <p
                              className="line-clamp-2 text-[13px] leading-relaxed"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {banner.subtitle}
                            </p>
                          )}
                        </div>
                      </Link>
                    )
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                  {featuredCollections.map((col) => (
                    <Link
                      prefetch={false}
                      key={col.id}
                      href={`/categories/${encodeURIComponent(col.slug)}`}
                      className="group block"
                    >
                      <div
                        className="aspect-[16/10] w-full overflow-hidden rounded-[8px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08]"
                        style={{ backgroundColor: 'var(--surface-muted)' }}
                      >
                        {col.coverUrl ? (
                          <img
                            src={col.coverUrl}
                            alt={col.name}
                            loading="lazy"
                            decoding="async"
                            className="media-zoom h-full w-full object-cover object-top"
                          />
                        ) : (
                          <div
                            className="flex h-full w-full items-center justify-center text-xs"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {col.name}
                          </div>
                        )}
                      </div>
                      <h3
                        className="mt-2.5 text-[14px] font-medium transition-opacity group-hover:opacity-75"
                        style={{ color: 'var(--text)' }}
                      >
                        {col.name}
                      </h3>
                      <p
                        className="tabular-nums mt-0.5 text-[12px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {col.videos} 视频 · {col.galleries} 写真 · {col.articles} 文章
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 专栏文章：左主推 + 右细线列表 */}
          {leadArticle && (
            <section className="space-y-4 sm:space-y-5">
              <HomeSectionHeader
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

          {/* 热门标签与创作者：发丝线克制索引区（创作者 <= 2 时收窄右栏，避免右侧大片空白） */}
          {(hotTags.length > 0 || recommendedCreators.length > 0) && (
            <section
              aria-label="标签与创作者"
              className={`grid grid-cols-1 gap-8 border-t pt-7 sm:pt-9 lg:gap-10 ${
                hotTags.length > 0 && recommendedCreators.length > 0
                  ? recommendedCreators.length <= 2
                    ? 'lg:grid-cols-[minmax(0,1fr)_320px]'
                    : 'lg:grid-cols-12'
                  : ''
              }`}
              style={{ borderColor: 'var(--border)' }}
            >
              {hotTags.length > 0 && (
                <div
                  className={`space-y-4 ${
                    recommendedCreators.length > 2 ? 'lg:col-span-7' : ''
                  }`}
                >
                  <HomeSectionHeader title="热门标签" href="/tags" actionLabel="全部标签" bordered={false} />
                  <div className="flex flex-wrap gap-2">
                    {hotTags.map((tag) => (
                      <Link
                        prefetch={false}
                        key={tag.id}
                        href={`/tags/${encodeURIComponent(tag.slug)}`}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[6px] border px-3 text-[12.5px] transition-colors hover:border-[var(--text)] hover:text-[var(--text)]"
                        style={{
                          borderColor: 'var(--border)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <span aria-hidden="true" className="opacity-45">
                          #
                        </span>
                        <span>{tag.name}</span>
                        <span className="tabular-nums text-[11px] opacity-55">{tag.total}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {recommendedCreators.length > 0 && (
                <div
                  className={`space-y-4 ${
                    hotTags.length > 0 && recommendedCreators.length > 2
                      ? 'lg:col-span-5'
                      : hotTags.length === 0 && recommendedCreators.length <= 2
                        ? 'max-w-lg'
                        : ''
                  }`}
                >
                  <HomeSectionHeader title="创作者" href="/creators" actionLabel="全部创作者" bordered={false} />
                  <div>
                    {recommendedCreators.map((creator) => (
                      <HomeCreatorRow key={creator.id} creator={creator} />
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

  // 仅 1–2 条时收敛为紧凑单行横条，避免 4 列网格右侧大面积留白
  if (recentHistory.length <= 2) {
    return (
      <section
        aria-label="继续浏览"
        className="flex flex-col gap-2.5 rounded-[10px] border px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-start">
          <div
            className="flex items-center gap-1.5 text-[12.5px] font-medium"
            style={{ color: 'var(--text)' }}
          >
            <History className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
            <span>继续浏览</span>
          </div>
          <Link
            prefetch={false}
            href="/account?tab=history"
            className="inline-flex min-h-[32px] items-center text-[12px] transition-colors hover:text-[var(--text)] sm:hidden"
            style={{ color: 'var(--text-muted)' }}
          >
            全部足迹 →
          </Link>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          {recentHistory.map((item) => (
            <Link
              prefetch={false}
              key={item.key}
              href={item.href}
              className="group flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-[7px] border px-2 py-1.5 transition-colors hover:border-[var(--border-strong)] sm:max-w-[340px]"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
            >
              <div
                className="h-8 w-12 shrink-0 overflow-hidden rounded-[4px]"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                {item.coverUrl ? (
                  <img
                    src={item.coverUrl}
                    alt={item.title}
                    loading="lazy"
                    decoding="async"
                    className="media-zoom h-full w-full object-cover object-top"
                  />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className="truncate text-[12.5px] font-medium leading-snug group-hover:opacity-75"
                  style={{ color: 'var(--text)' }}
                >
                  {item.title}
                </p>
                <span className="block truncate text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  {item.badge}
                </span>
              </div>
            </Link>
          ))}
        </div>

        <Link
          prefetch={false}
          href="/account?tab=history"
          className="hidden min-h-[32px] shrink-0 items-center text-[12px] transition-colors hover:text-[var(--text)] sm:inline-flex"
          style={{ color: 'var(--text-muted)' }}
        >
          全部足迹 →
        </Link>
      </section>
    )
  }

  return (
    <section
      aria-label="继续浏览"
      className="space-y-3 border-t pt-6"
      style={{ borderColor: 'var(--border)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div
          className="flex items-center gap-1.5 text-[13px] font-medium"
          style={{ color: 'var(--text)' }}
        >
          <History className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>继续浏览</span>
        </div>
        <Link
          prefetch={false}
          href="/account?tab=history"
          className="inline-flex min-h-[32px] items-center text-[12px] transition-colors hover:text-[var(--text)]"
          style={{ color: 'var(--text-muted)' }}
        >
          全部足迹 →
        </Link>
      </div>
      <div
        className={`grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 ${
          recentHistory.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
        }`}
      >
        {recentHistory.map((item) => (
          <Link
            prefetch={false}
            key={item.key}
            href={item.href}
            className="group flex min-h-[60px] items-center gap-3 rounded-[8px] border p-2 transition-colors hover:border-[var(--border-strong)]"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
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
                  className="media-zoom h-full w-full object-cover object-top"
                />
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-block text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                {item.badge}
              </span>
              <p
                className="truncate text-[12.5px] font-medium leading-snug group-hover:opacity-75"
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
