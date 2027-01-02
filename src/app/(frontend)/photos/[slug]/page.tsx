import { Calendar, Crown, Download, Eye, Hash, Images } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache, Suspense } from 'react'
import { preload } from 'react-dom'

import { AuthorBar } from '@/components/AuthorBar'
import { Breadcrumb } from '@/components/Breadcrumb'
import nextDynamic from 'next/dynamic'

import { AccessBadge, formatCompactCount, GalleryCard } from '@/components/ContentCards'
import { EngagementBar } from '@/components/EngagementBar'
import type { LightboxImageItem } from '@/components/GalleryLightbox'
import { PrevNextNav } from '@/components/PrevNextNav'
import { ScrollToTopOnMount } from '@/components/ScrollToTopOnMount'
import { SeriesMembershipCard } from '@/components/SeriesMembershipCard'
import { fetchSeriesContainingItem } from '@/lib/series'
import { ViewTracker } from '@/components/ViewTracker'
import { fetchPrevNextItems } from '@/lib/prevNext'
import { VipGateCard } from '@/components/VipGateCard'
import { fetchApprovedCommentsPage } from '@/lib/comments'
import { buildDetailTags } from '@/lib/contentTags'
import {
  canAccessContent,
  extractCategories,
  extractTags,
  fetchGalleriesForList,
  formatDate,
  getCachedCategories,
  getCachedTags,
  getCurrentUser,
  getDisplayName,
  getMediaAlt,
  getMediaUrl,
  getPayloadClient,
  getPublishedWhere,
  getServerUrl,
  isDocScheduledForFuture,
  getSiteSettings,
  getUserEngagementState,
  hasVipAccess,
  hydrateCreatorAvatars,
  resolveAccessLevel,
  safeDecodeSlug,
} from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { buildPageMetadata, buildPublisherJsonLd, collectSocialSameAs, isProtectedMediaDoc, isProtectedMediaUrl, resolveOgImage } from '@/lib/seo'
import type { Gallery, Media, User } from '@/payload-types'

const CommentSection = nextDynamic(() =>
  import('@/components/CommentSection').then((m) => m.CommentSection),
)
const GalleryDownloadButton = nextDynamic(() =>
  import('@/components/GalleryDownloadButton').then((m) => m.GalleryDownloadButton),
)
const GalleryLightbox = nextDynamic(
  () => import('@/components/GalleryLightbox').then((m) => m.GalleryLightbox),
  {
    loading: () => (
      <div
        className="skeleton-block -mx-2.5 aspect-[4/3] w-[calc(100%+1.25rem)] sm:mx-0 sm:aspect-[16/10] sm:w-full sm:rounded-[14px]"
        aria-label="图集展台加载中"
      />
    ),
  },
)

export const dynamic = 'force-dynamic'

type GalleryDetailProps = {
  params: Promise<{ slug: string }>
}

const fetchGalleryBySlug = cache(async (rawSlug: string): Promise<Gallery | null> => {
  const slug = safeDecodeSlug(rawSlug)
  if (!slug) return null
  return getCachedOrCompute(
    `content:detail:galleries:${slug}`,
    180_000,
    async () => {
      const payload = await getPayloadClient()
      // 使用 depth: 0 避免 Payload 对 80~110 张关联 Media 执行超重嵌套 JOIN，改为单次窄字段批量补全
      const res = await payload.find({
        collection: 'galleries',
        where: {
          and: [{ slug: { equals: slug } }, { status: { equals: 'published' } }],
        },
        limit: 1,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      })
      const doc = (res.docs[0] as Gallery | undefined) ?? null
      if (!doc) return null

      const mediaIdSet = new Set<number>()
      if (typeof doc.coverImage === 'number' && doc.coverImage > 0) {
        mediaIdSet.add(doc.coverImage)
      }
      if (Array.isArray(doc.images)) {
        for (const entry of doc.images) {
          if (typeof entry?.image === 'number' && entry.image > 0) {
            mediaIdSet.add(entry.image)
          }
        }
      }
      const authorId = typeof doc.author === 'number' && doc.author > 0 ? doc.author : null
      const mediaIds = Array.from(mediaIdSet)

      const [mediaDocs, allCategories, allTags, rawAuthor] = await Promise.all([
        mediaIds.length > 0
          ? payload
              .find({
                collection: 'media',
                where: { id: { in: mediaIds } },
                limit: mediaIds.length,
                pagination: false,
                depth: 0,
                select: {
                  url: true,
                  filename: true,
                  alt: true,
                  width: true,
                  height: true,
                  accessLevel: true,
                  prefix: true,
                  sizes: true,
                } as never,
                overrideAccess: true,
              })
              .then((r) => r.docs as Media[])
          : Promise.resolve([] as Media[]),
        getCachedCategories().catch(() => []),
        getCachedTags().catch(() => []),
        authorId
          ? payload
              .findByID({
                collection: 'users',
                id: authorId,
                depth: 0,
                overrideAccess: true,
              })
              .then((u) => u as User)
              .catch(() => null)
          : Promise.resolve(null),
      ])

      const mediaMap = new Map<number, Media>()
      for (const m of mediaDocs) {
        mediaMap.set(m.id, m)
      }

      if (typeof doc.coverImage === 'number') {
        const hydratedCover = mediaMap.get(doc.coverImage)
        if (hydratedCover) doc.coverImage = hydratedCover
      }

      if (Array.isArray(doc.images)) {
        doc.images = doc.images.map((entry) => {
          if (typeof entry?.image === 'number') {
            const hydrated = mediaMap.get(entry.image)
            if (hydrated) return { ...entry, image: hydrated }
          }
          return entry
        })
      }

      if (Array.isArray(doc.categories) && allCategories.length > 0) {
        const catMap = new Map(allCategories.map((c) => [c.id, c]))
        doc.categories = doc.categories.map((c) =>
          typeof c === 'number' ? (catMap.get(c) ?? c) : c,
        )
      }

      if (Array.isArray(doc.tags) && allTags.length > 0) {
        const tagMap = new Map(allTags.map((t) => [t.id, t]))
        doc.tags = doc.tags.map((t) => (typeof t === 'number' ? (tagMap.get(t) ?? t) : t))
      }

      if (rawAuthor) {
        const [hydratedAuthor] = await hydrateCreatorAvatars([rawAuthor])
        doc.author = hydratedAuthor || rawAuthor
      }

      return doc
    },
    { staleWhileRevalidateMs: 600_000 },
  )
})

async function fetchRelatedGalleries(
  galleryId: number,
  galleryType: 'photo' | 'portrait',
  categoryIds: number[],
): Promise<Gallery[]> {
  const cacheKey = `content:related:galleries:${galleryId}:${galleryType}:${categoryIds.slice().sort((a, b) => a - b).join(',')}`
  return getCachedOrCompute(
    cacheKey,
    45_000,
    async () => {
  const baseConditions = [
    getPublishedWhere(),
    { id: { not_equals: galleryId } },
    galleryType === 'portrait'
      ? { galleryType: { equals: 'portrait' } }
      : { or: [{ galleryType: { equals: 'photo' } }, { galleryType: { exists: false } }] },
  ]

  if (categoryIds.length > 0) {
    const byCat = await fetchGalleriesForList({
      where: { and: [...baseConditions, { categories: { in: categoryIds } }] },
      sort: '-publishedAt',
      limit: 4,
      pagination: false,
    })
    if (byCat.docs.length >= 4) {
      return byCat.docs
    }
    const existingIds = new Set(byCat.docs.map((g) => g.id))
    const fallback = await fetchGalleriesForList({
      where: { and: baseConditions },
      sort: '-publishedAt',
      limit: 8,
      pagination: false,
    })
    const merged = [...byCat.docs]
    for (const doc of fallback.docs) {
      if (!existingIds.has(doc.id)) {
        merged.push(doc)
        if (merged.length >= 4) break
      }
    }
    return merged
  }

  const res = await fetchGalleriesForList({
    where: { and: baseConditions },
    sort: '-publishedAt',
    limit: 4,
    pagination: false,
  })
  return res.docs
    },
    { staleWhileRevalidateMs: 90_000 },
  )
}

export async function generateMetadata({ params }: GalleryDetailProps): Promise<Metadata> {
  const { slug } = await params
  const [gallery, settings] = await Promise.all([fetchGalleryBySlug(slug), getSiteSettings()])
  if (!gallery) notFound()
  if (isDocScheduledForFuture(gallery)) return { title: '图集未找到', robots: { index: false, follow: false } }
  const accessLevel = resolveAccessLevel(gallery)
  const allowFallbackPreview = accessLevel === 'public' || Number(gallery.freePreviewCount ?? 2) > 0
  const coverMedia =
    gallery.coverImage || (allowFallbackPreview ? gallery.images?.[0]?.image : null)
  const coverMediaObj = typeof coverMedia === 'object' && coverMedia ? (coverMedia as Media) : null
  const ogShareImage =
    coverMediaObj && !isProtectedMediaDoc(coverMediaObj)
      ? `${getServerUrl()}/og?type=galleries&id=${gallery.id}&v=2`
      : coverMedia
  const seoTitle = gallery.seoTitle?.trim() || gallery.title
  const seoDesc =
    gallery.seoDescription?.trim() ||
    gallery.description?.trim() ||
    settings.seoDefaultDescription?.trim() ||
    `浏览高清图集：${gallery.title}`
  const autoKeywords = [
    ...extractCategories(gallery.categories).map((c) => c.name),
    ...extractTags(gallery.tags).map((t) => t.name),
  ]
  return buildPageMetadata({
    title: seoTitle,
    description: seoDesc,
    path: `/photos/${encodeURIComponent(gallery.slug)}`,
    keywords: gallery.seoKeywords?.trim() ? gallery.seoKeywords : autoKeywords.length > 0 ? autoKeywords : undefined,
    image: ogShareImage,
    noindex: gallery.noIndex === true,
    follow: true,
    ogSection: gallery.galleryType === 'portrait' ? 'photosets' : 'galleries',
    settings,
  })
}

export default async function GalleryDetailPage({ params }: GalleryDetailProps) {
  const { slug } = await params
  const [gallery, user, settings] = await Promise.all([
    fetchGalleryBySlug(slug),
    getCurrentUser(),
    getSiteSettings(),
  ])

  if (!gallery || (isDocScheduledForFuture(gallery) && user?.role !== 'admin')) {
    notFound()
  }

  const access = canAccessContent(gallery, user)
  const isVipUser = user ? hasVipAccess(user) : false
  const categories = extractCategories(gallery.categories)
  const tags = extractTags(gallery.tags)
  const totalImages = gallery.images?.length ?? 0
  const author = typeof gallery.author === 'object' && gallery.author ? (gallery.author as User) : null
  const currentPath = `/photos/${encodeURIComponent(gallery.slug)}`
  const currentGalleryType: 'photo' | 'portrait' =
    gallery.galleryType === 'portrait' ? 'portrait' : 'photo'
  const backHref = '/photos'

  const categoryIds = categories.map((c) => c.id)
  const primaryCategory = categories[0] ? { id: categories[0].id, name: categories[0].name } : null
  const displayTags = buildDetailTags({
    categories,
    tags,
    seoKeywords: gallery.seoKeywords,
    title: gallery.title,
    channelLabel: currentGalleryType === 'portrait' ? '高清写真' : '精选图集',
    channelHref: backHref,
  })
  const engagement = await getUserEngagementState(user?.id, 'galleries', gallery.id, author?.id)

  const previewLimit = Math.max(0, Number(gallery.freePreviewCount ?? 2))
  const rawImages = gallery.images || []
  const visibleRawImages = access.allowed ? rawImages : rawImages.slice(0, previewLimit)
  const mediaUrlOpts = access.allowed ? { directPresign: true } : undefined

  const protectedItemIds = new Set<string>()
  const visibleItems: LightboxImageItem[] = visibleRawImages
    .map((entry, idx) => {
      const stripThumbUrl =
        getMediaUrl(entry.image, 'thumbnail', mediaUrlOpts) ||
        getMediaUrl(entry.image, 'card', mediaUrlOpts) ||
        undefined
      const thumbUrl =
        getMediaUrl(entry.image, 'card', mediaUrlOpts) ||
        getMediaUrl(entry.image, 'original', mediaUrlOpts)
      const largeUrl =
        getMediaUrl(entry.image, 'large', mediaUrlOpts) ||
        getMediaUrl(entry.image, 'original', mediaUrlOpts)
      const originalUrl = access.allowed
        ? getMediaUrl(entry.image, 'original', mediaUrlOpts)
        : null
      if (!thumbUrl || !largeUrl) return null
      const mediaObj = typeof entry.image === 'object' && entry.image ? (entry.image as Media) : null
      const itemId = entry.id || `img-${idx}`
      if (isProtectedMediaDoc(mediaObj)) {
        protectedItemIds.add(itemId)
      }
      const item: LightboxImageItem = {
        id: itemId,
        ...(stripThumbUrl ? { stripThumbUrl } : {}),
        thumbUrl,
        largeUrl,
        ...(originalUrl && originalUrl !== largeUrl ? { originalUrl } : {}),
        alt: getMediaAlt(entry.image, `${gallery.title} - 图 ${idx + 1}`),
        caption: entry.caption ?? null,
        width: mediaObj?.width ?? null,
        height: mediaObj?.height ?? null,
      }
      return item
    })
    .filter((item): item is LightboxImageItem => item !== null)

  if (
    visibleItems[0]?.largeUrl &&
    ((!isProtectedMediaUrl(visibleItems[0].largeUrl) && !protectedItemIds.has(visibleItems[0].id)) || access.allowed)
  ) {
    const firstItem = visibleItems[0]
    const firstSrcSet =
      firstItem.thumbUrl && firstItem.largeUrl && firstItem.thumbUrl !== firstItem.largeUrl
        ? `${firstItem.thumbUrl} 720w, ${firstItem.largeUrl} 1440w`
        : undefined
    preload(firstItem.largeUrl, {
      as: 'image',
      fetchPriority: 'high',
      ...(firstSrcSet
        ? { imageSrcSet: firstSrcSet, imageSizes: '(max-width: 1024px) 100vw, 900px' }
        : {}),
    })
  }

  const lockedCount = Math.max(0, rawImages.length - visibleRawImages.length)

  const serverUrl = getServerUrl()
  const canUseFirstImageAsCover =
    resolveAccessLevel(gallery) === 'public' || Number(gallery.freePreviewCount ?? 2) > 0
  const galleryCoverMedia =
    (typeof gallery.coverImage === 'object' && gallery.coverImage ? (gallery.coverImage as Media) : null) ||
    (canUseFirstImageAsCover && typeof rawImages[0]?.image === 'object' && rawImages[0]?.image
      ? (rawImages[0].image as Media)
      : null)
  const galleryCoverUrl =
    getMediaUrl(gallery.coverImage, 'large') ||
    (canUseFirstImageAsCover ? getMediaUrl(rawImages[0]?.image, 'large') : null)
  const isGalleryCoverProtected =
    isProtectedMediaUrl(galleryCoverUrl) || isProtectedMediaDoc(galleryCoverMedia)
  const keywordList = [
    ...(gallery.seoKeywords ? gallery.seoKeywords.split(/[,，、]+/).map((s) => s.trim()).filter(Boolean) : []),
    ...tags.map((t) => t.name),
  ]
  const resolvedOg = resolveOgImage(
    galleryCoverMedia ?? galleryCoverUrl,
    gallery.title,
    settings,
    serverUrl,
    gallery.galleryType === 'portrait' ? 'photosets' : 'galleries',
  )
  const publicImageObjects = visibleItems
    .filter(
      (item) =>
        !protectedItemIds.has(item.id) &&
        !isProtectedMediaUrl(item.largeUrl) &&
        !isProtectedMediaUrl(item.thumbUrl),
    )
    .slice(0, 12)
    .map((item, idx) => ({
      '@type': 'ImageObject',
      contentUrl: item.largeUrl.startsWith('http') ? item.largeUrl : `${serverUrl}${item.largeUrl}`,
      thumbnailUrl: item.thumbUrl.startsWith('http') ? item.thumbUrl : `${serverUrl}${item.thumbUrl}`,
      name: item.alt || `${gallery.title} - 图 ${idx + 1}`,
      ...(item.caption ? { caption: item.caption } : {}),
      ...(item.width ? { width: item.width } : {}),
      ...(item.height ? { height: item.height } : {}),
      representativeOfPage: idx === 0,
    }))
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ImageGallery',
    name: gallery.title,
    description: gallery.description || gallery.title,
    url: `${serverUrl}${currentPath}`,
    inLanguage: 'zh-CN',
    isAccessibleForFree: resolveAccessLevel(gallery) === 'public',
    datePublished: gallery.publishedAt || gallery.createdAt,
    dateModified: gallery.updatedAt,
    ...(totalImages > 0 ? { numberOfItems: totalImages } : {}),
    ...(() => {
      const stats: Array<{
        '@type': 'InteractionCounter'
        interactionType: { '@type': string }
        userInteractionCount: number
      }> = []
      if (typeof gallery.viewCount === 'number' && gallery.viewCount > 0) {
        stats.push({
          '@type': 'InteractionCounter',
          interactionType: { '@type': 'ViewAction' },
          userInteractionCount: gallery.viewCount,
        })
      }
      if (typeof gallery.likeCount === 'number' && gallery.likeCount > 0) {
        stats.push({
          '@type': 'InteractionCounter',
          interactionType: { '@type': 'LikeAction' },
          userInteractionCount: gallery.likeCount,
        })
      }
      return stats.length > 0 ? { interactionStatistic: stats } : {}
    })(),
    ...(keywordList.length > 0 ? { keywords: Array.from(new Set(keywordList)).join(', ') } : {}),
    ...(author ? { author: { '@type': 'Person', name: getDisplayName(author), url: `${serverUrl}/r/${author.id}` } } : {}),
    mainEntityOfPage: { '@type': 'WebPage', '@id': `${serverUrl}${currentPath}` },
    publisher: buildPublisherJsonLd(settings.siteName || 'DCLILI', serverUrl, null, collectSocialSameAs(settings)),
    image: {
      '@type': 'ImageObject',
      url: resolvedOg.url,
      ...(resolvedOg.width ? { width: resolvedOg.width } : {}),
      ...(resolvedOg.height ? { height: resolvedOg.height } : {}),
      caption: resolvedOg.alt || gallery.title,
    },
    ...(publicImageObjects.length > 0 ? { associatedMedia: publicImageObjects } : {}),
  }

  const breadcrumbItems = [
    { label: '首页', href: '/' },
    ...(categories[0]
      ? [{ label: categories[0].name, href: `/${encodeURIComponent(categories[0].slug)}` }]
      : []),
  ]

  return (
    <div className="space-y-6 sm:space-y-8">
      <ScrollToTopOnMount routeKey={gallery.slug} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      {access.allowed && (
        <ViewTracker
          targetType="galleries"
          targetId={gallery.id}
          title={gallery.title}
          href={currentPath}
          categoryName={categories[0]?.name}
          badge={categories[0]?.name || (gallery.galleryType === 'portrait' ? '写真' : '图集')}
          coverUrl={getMediaUrl(gallery.coverImage, 'thumbnail')}
          isLoggedIn={Boolean(user)}
        />
      )}

      {visibleItems.length === 0 && (
        <Breadcrumb
          items={breadcrumbItems}
          currentPath={currentPath}
          className="mb-0"
        />
      )}

      {/* 画廊主展台 + 精致策展信息栏（桌面 8/4 分栏，移动端上下自然衔接） */}
      <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-start lg:gap-10">
        <div className="space-y-5 lg:col-span-8">
          {visibleItems.length > 0 && (
            <GalleryLightbox
              key={gallery.id}
              items={visibleItems}
              galleryId={gallery.id}
              breadcrumbSlot={
                <Breadcrumb
                  items={breadcrumbItems}
                  currentPath={currentPath}
                  className="mb-0"
                />
              }
            />
          )}

          {!access.allowed && (
            <VipGateCard
              allowRegistration={settings.allowRegistration !== false}
              mode={access.reason === 'login_required' ? 'login_required' : 'vip_required'}
              title={
                access.reason === 'login_required'
                  ? `登录免费解锁剩余 ${lockedCount} 张高清大图`
                  : `VIP 专属写真（剩余 ${lockedCount} 张高清大图）`
              }
              description={
                access.reason === 'login_required'
                  ? '免费注册并登录账号，即可浏览本图集全部高清图片与全屏灯箱。'
                  : user
                    ? '当前账号暂未拥有有效 VIP 权限，前往会员中心开通或兑换卡密即可立即解锁全部图片。'
                    : '本图集为 VIP 专属内容，请登录 VIP 账号后解锁浏览全部高清大图。'
              }
              isLoggedIn={Boolean(user)}
              redirectPath={currentPath}
            />
          )}

          {access.allowed && visibleItems.length === 0 && (
            <p className="py-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              该图集暂未上传可显示的图片。
            </p>
          )}
        </div>

        {/* 右侧策展信息、标签、统一互动操作条与创作者（桌面端吸顶） */}
        <aside className="space-y-5 lg:sticky lg:top-20 lg:col-span-4 lg:border-l lg:pl-8" style={{ borderColor: 'var(--border)' }}>
          <header data-testid="gallery-detail-header" className="space-y-2.5">
            {/* ① 主标题置顶（PC 20px / 手机 17.5px） */}
            <h1
              className="text-[17.5px] font-semibold leading-[1.35] tracking-[-0.02em] lg:text-[20px]"
              style={{ color: 'var(--text)' }}
            >
              {gallery.title}
            </h1>

            {/* ② 标题下方紧凑元信息条（极细图标 + tabular-nums） */}
            <div
              data-testid="gallery-detail-meta"
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]"
              style={{ color: 'var(--text-muted)' }}
            >
              <AccessBadge doc={gallery} />
              <span className="inline-flex items-center gap-1 tabular-nums font-medium" style={{ color: 'var(--text-secondary)' }}>
                <Images className="h-3.5 w-3.5 opacity-70" strokeWidth={1.6} />
                <span>{totalImages}P 原图</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Calendar className="h-3.5 w-3.5 opacity-70" strokeWidth={1.6} />
                <span>{formatDate(gallery.publishedAt || gallery.createdAt)}</span>
              </span>
              {(gallery.viewCount ?? 0) > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Eye className="h-3.5 w-3.5 opacity-70" strokeWidth={1.6} />
                    <span>{formatCompactCount(gallery.viewCount ?? 0)} 浏览</span>
                  </span>
                </>
              )}
            </div>

            {/* ③ 柔和灰字简介（若与张数信息完全重复则收紧省略） */}
            {(() => {
              const rawDesc = gallery.description?.trim() || ''
              if (!rawDesc) return null
              const isRedundantCountOnly = /^(共\s*)?\d+\s*[pP张图幅套](\s*(高清)?(原图|写真|图片|大图))?[。！!]?$/.test(
                rawDesc,
              )
              if (isRedundantCountOnly) return null
              return (
                <p
                  className="whitespace-pre-line text-[13px] leading-[1.65]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {rawDesc}
                </p>
              )
            })()}

            {/* 柔和层级标签（取消粗重黑底胶囊，让视线聚焦在标题与唯一主按钮） */}
            {displayTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1" aria-label="内容标签">
                {displayTags.map((item) => (
                  <Link
                    prefetch={false}
                    key={item.key}
                    href={item.href}
                    className={`inline-flex h-7 items-center gap-1 rounded-full px-3 text-[12px] transition-colors ${
                      item.kind === 'category'
                        ? 'border border-[var(--border-strong)] bg-[var(--surface)] font-medium text-[var(--text)] hover:border-[var(--text)]'
                        : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                    }`}
                  >
                    {item.kind !== 'category' && <Hash className="h-3 w-3 opacity-55" />}
                    <span>{item.label}</span>
                  </Link>
                ))}
              </div>
            )}
          </header>

          {/* 精致模块化操作区：统一互动底座 + 独立创作者卡 + 唯一主转化卡片 */}
          <div className="space-y-3">
            <EngagementBar
              key={`galleries:${gallery.id}`}
              targetType="galleries"
              targetId={gallery.id}
              initialLiked={engagement.liked}
              initialBookmarked={engagement.bookmarked}
              initialLikeCount={gallery.likeCount ?? 0}
              initialBookmarkCount={gallery.bookmarkCount ?? 0}
              isLoggedIn={Boolean(user)}
              shareTitle={gallery.title}
              shareSubtitle={
                [primaryCategory?.name?.trim(), totalImages > 0 ? `共 ${totalImages} 张` : '']
                  .filter(Boolean)
                  .join(' · ') || null
              }
              shareCoverUrl={!isGalleryCoverProtected || access.allowed ? galleryCoverUrl : null}
              shareAuthorName={author ? getDisplayName(author) : null}
              shareSiteName={settings.siteName}
              shareTwitterHandle={settings.twitterHandle}
            />

            {author && (
              <AuthorBar
                key={`author-${author.id}`}
                authorId={author.id}
                authorName={getDisplayName(author)}
                authorBio={author.bio}
                avatarUrl={getMediaUrl(author.avatar, 'thumbnail')}
                initialFollowersCount={author.followersCount ?? 0}
                initialFollowing={engagement.following}
                isSelf={user?.id === author.id}
                isLoggedIn={Boolean(user)}
              />
            )}

            {isVipUser ? (
              gallery.allowDownload !== false && totalImages > 0 ? (
                <GalleryDownloadButton galleryId={gallery.id} totalImages={totalImages} />
              ) : null
            ) : (
              <div
                className="space-y-3 rounded-[14px] border p-3.5"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--border)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                      <Crown className="h-3.5 w-3.5 shrink-0" />
                      <span>VIP 原图与打包权益</span>
                    </p>
                    <p className="mt-0.5 text-[12px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      解锁全套 {totalImages}P 无损原图、极速 ZIP 打包与全站专属内容
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {gallery.allowDownload !== false && totalImages > 0 && (
                    <Link
                      prefetch={false}
                      href={user ? '/vip' : `/login?redirect=${encodeURIComponent(currentPath)}`}
                      className="btn-outline h-10 rounded-[10px] px-3 text-[12px] font-medium"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span className="tabular-nums">打包 {totalImages}P</span>
                    </Link>
                  )}
                  <Link
                    prefetch={false}
                    href="/vip"
                    className={`btn-primary h-10 rounded-[10px] px-3 text-[12px] font-medium ${
                      gallery.allowDownload !== false && totalImages > 0 ? '' : 'col-span-2'
                    }`}
                  >
                    <Crown className="h-3.5 w-3.5" />
                    <span>开通 VIP</span>
                  </Link>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* 全宽相关写真推荐 */}
      <Suspense
        fallback={
          <div className="space-y-4 border-t pt-8" style={{ borderColor: 'var(--border)' }}>
            <div className="h-5 w-24 skeleton-block rounded" />
            <div className="grid grid-cols-2 gap-x-2.5 gap-y-5 sm:grid-cols-4 sm:gap-x-4 sm:gap-y-6">
              <div className="aspect-[2/3] skeleton-block rounded-[10px]" />
              <div className="aspect-[2/3] skeleton-block rounded-[10px]" />
              <div className="aspect-[2/3] skeleton-block rounded-[10px]" />
              <div className="aspect-[2/3] skeleton-block rounded-[10px]" />
            </div>
          </div>
        }
      >
        <StreamedRelatedGalleries
          galleryId={gallery.id}
          currentGalleryType={currentGalleryType}
          categoryIds={categoryIds}
          backHref={backHref}
        />
      </Suspense>

      <Suspense fallback={null}>
        <StreamedGallerySeriesAndNav
          gallery={gallery}
          primaryCategory={primaryCategory}
          currentGalleryType={currentGalleryType}
        />
      </Suspense>

      <Suspense
        fallback={
          <div
            className="h-28 skeleton-block rounded-[14px]"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          />
        }
      >
        <StreamedGalleryComments
          galleryId={gallery.id}
          isLoggedIn={Boolean(user)}
          currentUserId={user?.id ?? null}
          isAdmin={user?.role === 'admin'}
          commentsEnabled={settings.allowComments !== false}
        />
      </Suspense>
    </div>
  )
}


async function StreamedRelatedGalleries({
  galleryId,
  currentGalleryType,
  categoryIds,
  backHref,
}: {
  galleryId: number
  currentGalleryType: 'photo' | 'portrait'
  categoryIds: number[]
  backHref: string
}) {
  const relatedGalleries = await fetchRelatedGalleries(galleryId, currentGalleryType, categoryIds)
  if (relatedGalleries.length === 0) return null
  return (
    <section className="space-y-4 border-t pt-8" style={{ borderColor: 'var(--border)' }}>
      <div className="flex items-baseline justify-between">
        <h2 className="section-title">
          {currentGalleryType === 'portrait' ? '相关写真' : '相关图集'}
        </h2>
        <Link prefetch={false} href={backHref} className="text-[13px] transition-colors hover:text-[var(--text)]" style={{ color: 'var(--text-secondary)' }}>
          查看全部 →
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-x-2.5 gap-y-5 sm:grid-cols-4 sm:gap-x-4 sm:gap-y-6">
        {relatedGalleries.map((item) => (
          <GalleryCard key={item.id} gallery={item} variant="portrait" />
        ))}
      </div>
    </section>
  )
}

async function StreamedGallerySeriesAndNav({
  gallery,
  primaryCategory,
  currentGalleryType,
}: {
  gallery: Gallery
  primaryCategory: { id: number; name: string } | null
  currentGalleryType: 'photo' | 'portrait'
}) {
  const [seriesList, prevNext] = await Promise.all([
    fetchSeriesContainingItem('galleries', gallery.id),
    fetchPrevNextItems('galleries', gallery, primaryCategory, { galleryType: currentGalleryType }),
  ])
  return (
    <>
      <SeriesMembershipCard seriesList={seriesList} currentType="galleries" currentId={gallery.id} />
      <PrevNextNav collection="galleries" data={prevNext} galleryType={currentGalleryType} />
    </>
  )
}

async function StreamedGalleryComments({
  galleryId,
  isLoggedIn,
  currentUserId,
  isAdmin,
  commentsEnabled,
}: {
  galleryId: number
  isLoggedIn: boolean
  currentUserId: number | null
  isAdmin: boolean
  commentsEnabled: boolean
}) {
  const commentPage = await fetchApprovedCommentsPage('galleries', galleryId, 1, 30)
  return (
    <CommentSection
      key={`galleries:${galleryId}`}
      targetType="galleries"
      targetId={galleryId}
      initialComments={commentPage.items}
      initialHasMore={commentPage.hasNextPage}
      initialTotalCount={commentPage.totalDocs}
      isLoggedIn={isLoggedIn}
      currentUserId={currentUserId}
      isAdmin={isAdmin}
      commentsEnabled={commentsEnabled}
    />
  )
}
