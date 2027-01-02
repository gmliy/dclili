import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import type { Where } from 'payload'

import { ArticleCard } from '@/components/ContentCards'
import { ContinueViewingStripClient } from '@/components/ContinueViewingStripClient'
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
import { getTagChannelStats } from '@/lib/taxonomyStats'
import type { Article, Gallery, User, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: HomePageProps): Promise<Metadata> {
  const [{ category }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const siteName = settings.siteName || 'DCLILI'
  const tagline = settings.siteTagline || '视频、高清图集与深度文章综合内容平台'
  const homeTitle = settings.seoHomeTitle?.trim() || `${siteName} · ${tagline}`
  return buildPageMetadata({
    title: homeTitle,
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
  const photosCustom = settings.photosLabel?.trim() || ''
  const videosCustom = settings.videosLabel?.trim() || ''
  const articlesCustom = settings.articlesLabel?.trim() || ''
  const photosLabel = photosCustom || '写真'
  const videosLabel = videosCustom || '视频'
  const articlesLabel = articlesCustom || '文章'

  const heroBanners = (settings.heroBanners || []).filter(
    (b) => b?.enabled !== false && Boolean(b?.title?.trim()),
  )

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
    const homeCacheKey = `content:home:v9:${matchedCatId ?? 'all'}:${curationSig}`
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
          sort: ['-viewCount', '-publishedAt'],
          limit: 10,
          pagination: false,
          includeAuthor: true,
        }),
        fetchGalleriesForList({
          where: baseWhere,
          sort: pinnedLatestSort,
          limit: 28,
          pagination: false,
          includeAuthor: true,
        }),
        fetchGalleriesForList({
          where: baseWhere,
          sort: ['-viewCount', '-publishedAt'],
          limit: 14,
          pagination: false,
        }),
        fetchArticlesForList({
          where: baseWhere,
          sort: ['-viewCount', '-publishedAt'],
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

  // 2. 首屏主推（人工指定主推视频优先 -> 浏览量降序/发布时间降序热门视频；无视频时回退写真/文章）
  const manualHeroVideo = manualHeroVideoId ? (manualVideoById.get(manualHeroVideoId) ?? null) : null
  const manualHeroGalleryList = manualHeroGalleryIds
    .map((id) => manualGalleryById.get(id))
    .filter((g): g is Gallery => Boolean(g))

  const leadVideo = manualHeroVideo ?? popularVideos[0] ?? latestVideos[0] ?? null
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
    const cardUrl = getMediaUrl(media, 'card')
    const largeUrl = getMediaUrl(media, 'large')
    usedGalleryIds.add(g.id)
    heroCompanions.push({
      key: `hc-g-${g.id}`,
      kind: 'gallery',
      href: `/photos/${encodeURIComponent(g.slug)}`,
      title: g.title,
      categoryName: extractCategories(g.categories)[0]?.name || photosLabel,
      imageUrl: cardUrl || largeUrl,
      imageLargeUrl: largeUrl,
      imageAlt: getMediaAlt(media, g.title),
      badge: `${g.imageCount ?? g.images?.length ?? 0}P`,
    })
  }
  if (heroCompanions.length < 2) {
    for (const v of [...popularVideos, ...latestVideos]) {
      if (heroCompanions.length >= 2) break
      if (usedVideoIds.has(v.id)) continue
      const cardUrl = getMediaUrl(v.coverImage, 'card')
      const largeUrl = getMediaUrl(v.coverImage, 'large')
      usedVideoIds.add(v.id)
      heroCompanions.push({
        key: `hc-v-${v.id}`,
        kind: 'video',
        href: `/videos/${encodeURIComponent(v.slug)}`,
        title: v.title,
        categoryName: extractCategories(v.categories)[0]?.name || videosLabel,
        imageUrl: cardUrl || largeUrl,
        imageLargeUrl: largeUrl,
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

  // 6. 热门写真（人工指定优先 -> 按浏览量/发布时间补齐，4 套竖版人像榜单卡片，手机 2×2 / 平板桌面 4 列满行）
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
  const hotGalleries = trimToEvenRow(hotGalleryCandidates, 4)
  for (const g of hotGalleries) {
    usedGalleryIds.add(g.id)
  }

  // 7. 最新写真（严格 12 套：手机 2 列 6 行、平板 3 列 4 行、桌面 4 列 3 行，全视口满行零孤卡）
  const latestGalleryCandidates = latestGalleries.filter((g) => !usedGalleryIds.has(g.id))
  const latestGalleryGrid =
    latestGalleryCandidates.length >= 12
      ? latestGalleryCandidates.slice(0, 12)
      : trimToEvenRow(latestGalleryCandidates, 12)

  const leadArticle = curatedArticles[0] ?? null
  const sideArticles = curatedArticles.slice(1, 5)
  const hotTags = tagStats.filter((t) => t.total > 0).slice(0, 18)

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
              {settings.heroTitle || settings.siteTagline || '精选文章'}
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

          {/* 编辑精选专题：数据为 0 条时彻底不渲染 */}
          {heroBanners.length > 0 && (
            <section aria-label="编辑精选专题" className="space-y-4 sm:space-y-5">
              <HomeSectionHeader title="专题精选" href="/explore" actionLabel="探索广场" />
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
                {heroBanners.map((banner, idx) => {
                  const thumbUrl = getMediaUrl(banner.image, 'thumbnail')
                  const cardUrl = getMediaUrl(banner.image, 'card')
                  const bgUrl = cardUrl || thumbUrl
                  const href = sanitizeHref(banner.link, '/')
                  const openExternal = Boolean(banner.openInNewTab) || /^https?:\/\//i.test(href)
                  const inner = (
                    <>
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
                    </>
                  )
                  const cls = 'group grid grid-cols-1 items-center gap-3.5 sm:grid-cols-12 sm:gap-4'
                  if (openExternal) {
                    return (
                      <a
                        key={banner.id || `${banner.title}-${idx}`}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cls}
                      >
                        {inner}
                      </a>
                    )
                  }
                  return (
                    <Link
                      prefetch={false}
                      key={banner.id || `${banner.title}-${idx}`}
                      href={href}
                      className={cls}
                    >
                      {inner}
                    </Link>
                  )
                })}
              </div>
            </section>
          )}

          {/* 热门写真：4 套竖版人像榜单卡片，手机 2×2 / 平板桌面 4 列一排 */}
          {hotGalleries.length > 0 && (
            <section data-testid="home-hot-photos" className="space-y-4 sm:space-y-5">
              <HomeSectionHeader
                title={`热门${photosLabel}`}
                href={`/photos${categoryQuery ? `${categoryQuery}&sort=views` : '?sort=views'}`}
                actionLabel={`全部${photosLabel}`}
              />
              <HomePhotoFeature galleries={hotGalleries} />
            </section>
          )}

          {/* 最新写真：严格 12 套，手机 2 列 / 平板 3 列 / 桌面 4 列，全视口满行零孤卡 */}
          {latestGalleryGrid.length > 0 && (
            <section data-testid="home-latest-photos" className="space-y-4 sm:space-y-5">
              <HomeSectionHeader
                title={`最新${photosLabel}`}
                href={`/photos${categoryQuery}`}
                actionLabel={photosCustom ? `全部${photosCustom}` : '全部图集'}
              />
              <div
                data-testid="home-latest-photos-grid"
                className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-4"
              >
                {latestGalleryGrid.map((gallery) => (
                  <HomePortraitTile key={`lat-g-${gallery.id}`} gallery={gallery} />
                ))}
              </div>
            </section>
          )}

          {/* 热门视频：3 条高热视频（平板首条通栏+下双列，桌面 3 列） */}
          {featuredVideos.length > 0 && (
            <section data-testid="home-hot-videos" className="space-y-4 sm:space-y-5">
              <HomeSectionHeader
                title={`热门${videosLabel}`}
                href={`/videos${categoryQuery ? `${categoryQuery}&sort=views` : '?sort=views'}`}
                actionLabel={`全部${videosLabel}`}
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
            <section data-testid="home-latest-videos" className="space-y-4 sm:space-y-5">
              <HomeSectionHeader
                title={`最新${videosLabel}`}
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

          {/* 精选文章：左主推 + 右细线列表 */}
          {leadArticle && (
            <section className="space-y-4 sm:space-y-5">
              <HomeSectionHeader
                title={`精选${articlesLabel}`}
                href={`/articles${categoryQuery}`}
                actionLabel={`全部${articlesLabel}`}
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
  return <ContinueViewingStripClient initialItems={recentHistory} />
}
