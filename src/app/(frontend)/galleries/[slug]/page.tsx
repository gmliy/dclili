import { ArrowLeft, Calendar, Crown, Download, Images, Tag as TagIcon } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache, Suspense } from 'react'
import { preload } from 'react-dom'

import { AuthorBar } from '@/components/AuthorBar'
import nextDynamic from 'next/dynamic'

import { AccessBadge, GalleryCard } from '@/components/ContentCards'
import { EngagementBar } from '@/components/EngagementBar'
import type { LightboxImageItem } from '@/components/GalleryLightbox'
import { PrevNextNav } from '@/components/PrevNextNav'
import { SeriesMembershipCard } from '@/components/SeriesMembershipCard'
import { fetchSeriesContainingItem } from '@/lib/series'
import { ViewTracker } from '@/components/ViewTracker'
import { fetchPrevNextItems } from '@/lib/prevNext'
import { VipGateCard } from '@/components/VipGateCard'
import { fetchApprovedCommentsPage } from '@/lib/comments'
import {
  canAccessContent,
  extractCategories,
  extractTags,
  fetchGalleriesForList,
  formatDate,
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
import { buildBreadcrumbJsonLd, buildPageMetadata, buildPublisherJsonLd, collectSocialSameAs, isProtectedMediaDoc, isProtectedMediaUrl, resolveOgImage } from '@/lib/seo'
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
        className="skeleton-block aspect-[4/3] w-full rounded-[8px] sm:aspect-[16/10]"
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
    30_000,
    async () => {
      const payload = await getPayloadClient()
      const res = await payload.find({
        collection: 'galleries',
        where: {
          and: [{ slug: { equals: slug } }, { status: { equals: 'published' } }],
        },
        limit: 1,
        pagination: false,
        depth: 1,
      })
      const doc = (res.docs[0] as Gallery | undefined) ?? null
      if (doc && typeof doc.author === 'object' && doc.author) {
        const [hydratedAuthor] = await hydrateCreatorAvatars([doc.author as User])
        if (hydratedAuthor) doc.author = hydratedAuthor
      }
      return doc
    },
    { staleWhileRevalidateMs: 60_000 },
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
  const seoTitle = gallery.seoTitle?.trim() || gallery.title
  const seoDesc = gallery.seoDescription?.trim() || gallery.description || `浏览高清图集：${gallery.title}`
  const autoKeywords = [
    ...extractCategories(gallery.categories).map((c) => c.name),
    ...extractTags(gallery.tags).map((t) => t.name),
  ]
  return buildPageMetadata({
    title: seoTitle,
    description: seoDesc,
    path: `/galleries/${encodeURIComponent(gallery.slug)}`,
    keywords: gallery.seoKeywords?.trim() ? gallery.seoKeywords : autoKeywords.length > 0 ? autoKeywords : undefined,
    image: coverMedia,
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
  const currentPath = `/galleries/${encodeURIComponent(gallery.slug)}`
  const currentGalleryType: 'photo' | 'portrait' =
    gallery.galleryType === 'portrait' ? 'portrait' : 'photo'
  const backHref = currentGalleryType === 'portrait' ? '/photosets' : '/galleries'
  const backLabel = currentGalleryType === 'portrait' ? '返回写真频道' : '返回图集频道'

  const categoryIds = categories.map((c) => c.id)
  const primaryCategory = categories[0] ? { id: categories[0].id, name: categories[0].name } : null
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

  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: gallery.galleryType === 'portrait' ? '写真频道' : '图集频道', path: backHref },
      { name: gallery.title, path: currentPath },
    ],
    serverUrl,
  )

  return (
    <div className="space-y-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, '\\u003c') }}
      />
      {access.allowed && <ViewTracker targetType="galleries" targetId={gallery.id} />}

      <div>
        <Link
          prefetch={false}
          href={backHref}
          className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-medium shadow-[var(--shadow-xs)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{backLabel}</span>
        </Link>
      </div>

      {/* 70% / 30% 画廊展台与策展信息侧栏 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-7">
        {/* 左侧 8 列：纯白/炭灰画廊展台卡片 */}
        <div className="space-y-5 lg:col-span-8">
          {visibleItems.length > 0 && (
            <div className="card-surface p-3 sm:p-4">
              <GalleryLightbox key={gallery.id} items={visibleItems} galleryId={gallery.id} />
            </div>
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

        {/* 右侧 4 列：独立浮层信息卡片 + 相关写真卡片 */}
        <aside className="space-y-5 lg:col-span-4">
          <div className="card-surface space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <AccessBadge doc={gallery} />
              <span className="tabular-nums inline-flex items-center gap-1">
                <Images className="h-3.5 w-3.5" />
                {totalImages}P 高清原图
              </span>
              <span className="tabular-nums inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {formatDate(gallery.publishedAt || gallery.createdAt)}
              </span>
            </div>

            <h1
              className="text-xl font-semibold leading-snug tracking-tight sm:text-2xl"
              style={{ color: 'var(--text)' }}
            >
              {gallery.title}
            </h1>

            {gallery.description && (
              <p
                className="whitespace-pre-line text-sm leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {gallery.description}
              </p>
            )}

            {(categories.length > 0 || tags.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {categories.map((cat) => (
                  <Link
                    prefetch={false}
                    key={cat.id}
                    href={`${backHref}?category=${encodeURIComponent(cat.slug)}`}
                    className="inline-flex min-h-7 items-center rounded-[4px] bg-[var(--surface-subtle)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    {cat.name}
                  </Link>
                ))}
                {tags.map((tag) => (
                  <Link
                    prefetch={false}
                    key={tag.id}
                    href={`${backHref}?tag=${encodeURIComponent(tag.slug)}`}
                    className="inline-flex min-h-7 items-center gap-1 rounded-[4px] border px-2.5 text-xs transition-colors hover:bg-[var(--surface-hover)]"
                    style={{
                      borderColor: 'var(--border)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <TagIcon className="h-3 w-3" />
                    {tag.name}
                  </Link>
                ))}
              </div>
            )}

            <div className="pt-2">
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
                shareCoverUrl={!isGalleryCoverProtected || access.allowed ? galleryCoverUrl : null}
                shareAuthorName={author ? getDisplayName(author) : null}
                shareSiteName={settings.siteName}
                shareTwitterHandle={settings.twitterHandle}
              />
            </div>

            {gallery.allowDownload !== false && totalImages > 0 && (
              isVipUser ? (
                <GalleryDownloadButton galleryId={gallery.id} totalImages={totalImages} />
              ) : (
                <Link
                  prefetch={false}
                  href={user ? '/vip' : `/login?redirect=${encodeURIComponent(currentPath)}`}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] border border-[var(--vip-border)] bg-[var(--vip-soft)] px-4 text-xs font-semibold tracking-wide text-[var(--vip-text)] transition-colors hover:bg-[var(--surface-hover)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>VIP 一键打包下载全套（{totalImages}P · ZIP）</span>
                </Link>
              )
            )}

            {!isVipUser && (
              <Link
                prefetch={false}
                href="/vip"
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] px-4 text-xs font-semibold tracking-wide transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
              >
                <Crown className="h-3.5 w-3.5" />
                <span>开通 VIP 解锁全站高清写真</span>
              </Link>
            )}
          </div>

          <Suspense
            fallback={
              <div className="space-y-3 border-t pt-6" style={{ borderColor: 'var(--border)' }}>
                <div className="h-4 w-28 skeleton-block rounded" style={{ backgroundColor: 'var(--surface-subtle)' }} />
                <div className="grid grid-cols-2 gap-3">
                  <div className="aspect-[3/4] skeleton-block rounded-[6px]" style={{ backgroundColor: 'var(--surface-subtle)' }} />
                  <div className="aspect-[3/4] skeleton-block rounded-[6px]" style={{ backgroundColor: 'var(--surface-subtle)' }} />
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
        </aside>
      </div>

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
            className="h-32 skeleton-block rounded-[8px] border"
            style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
          />
        }
      >
        <StreamedGalleryComments
          galleryId={gallery.id}
          isLoggedIn={Boolean(user)}
          currentUserId={user?.id ?? null}
          isAdmin={user?.role === 'admin'}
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
    <div className="cv-auto card-surface space-y-4 p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
          {currentGalleryType === 'portrait' ? '相关写真' : '相关图集'}
        </h2>
        <Link prefetch={false} href={backHref} className="text-[12px] hover:underline" style={{ color: 'var(--text-muted)' }}>
          查看全部 →
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {relatedGalleries.map((item) => (
          <GalleryCard key={item.id} gallery={item} variant={currentGalleryType} />
        ))}
      </div>
    </div>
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
}: {
  galleryId: number
  isLoggedIn: boolean
  currentUserId: number | null
  isAdmin: boolean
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
    />
  )
}
