import { Crown, Lock } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache, Suspense } from 'react'
import { preload } from 'react-dom'

import { AuthorBar } from '@/components/AuthorBar'
import { Breadcrumb } from '@/components/Breadcrumb'
import nextDynamic from 'next/dynamic'

import { AccessBadge, formatCompactCount, VideoCard } from '@/components/ContentCards'
import { EngagementBar } from '@/components/EngagementBar'
import { PrevNextNav } from '@/components/PrevNextNav'
import { ScrollToTopOnMount } from '@/components/ScrollToTopOnMount'
import { SeriesMembershipCard } from '@/components/SeriesMembershipCard'
import { VideoDescriptionBox } from '@/components/VideoDescriptionBox'
import { ViewTracker } from '@/components/ViewTracker'
import { fetchPrevNextItems } from '@/lib/prevNext'
import { fetchSeriesContainingItem } from '@/lib/series'
import { VipGateCard } from '@/components/VipGateCard'
import { fetchApprovedCommentsPage } from '@/lib/comments'
import { buildDetailTags } from '@/lib/contentTags'
import {
  canAccessContent,
  extractCategories,
  extractTags,
  fetchVideosForList,
  formatDate,
  getCurrentUser,
  getDisplayName,
  getMediaUrl,
  getPayloadClient,
  getPublishedWhere,
  getServerUrl,
  isDocScheduledForFuture,
  getSiteSettings,
  getUserEngagementState,
  hydrateCreatorAvatars,
  resolveAccessLevel,
  safeDecodeSlug,
} from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { buildPageMetadata, buildPublisherJsonLd, collectSocialSameAs, formatIsoDuration, isProtectedMediaDoc, isProtectedMediaUrl, resolveOgImage } from '@/lib/seo'
import type { User, Video } from '@/payload-types'

const CommentSection = nextDynamic(() =>
  import('@/components/CommentSection').then((m) => m.CommentSection),
)
const VideoPlayer = nextDynamic(
  () => import('@/components/VideoPlayer').then((m) => m.VideoPlayer),
  {
    loading: () => (
      <div
        className="skeleton-block -mx-2.5 aspect-video w-[calc(100%+1.25rem)] sm:mx-0 sm:w-full sm:rounded-[12px]"
        aria-label="播放器加载中"
      />
    ),
  },
)

export const dynamic = 'force-dynamic'

type VideoDetailProps = {
  params: Promise<{ slug: string }>
}

const fetchVideoBySlug = cache(async (rawSlug: string): Promise<Video | null> => {
  const slug = safeDecodeSlug(rawSlug)
  if (!slug) return null
  return getCachedOrCompute(
    `content:detail:videos:${slug}`,
    180_000,
    async () => {
      const payload = await getPayloadClient()
      const res = await payload.find({
        collection: 'videos',
        where: {
          and: [{ slug: { equals: slug } }, { status: { equals: 'published' } }],
        },
        limit: 1,
        pagination: false,
        depth: 1,
        overrideAccess: true,
      })
      const doc = (res.docs[0] as Video | undefined) ?? null
      if (doc && typeof doc.author === 'object' && doc.author) {
        const [hydratedAuthor] = await hydrateCreatorAvatars([doc.author as User])
        if (hydratedAuthor) doc.author = hydratedAuthor
      }
      return doc
    },
    { staleWhileRevalidateMs: 600_000 },
  )
})

async function fetchRelatedVideos(videoId: number, categoryIds: number[]): Promise<Video[]> {
  const cacheKey = `content:related:videos:${videoId}:${categoryIds.slice().sort((a, b) => a - b).join(',')}`
  return getCachedOrCompute(
    cacheKey,
    45_000,
    async () => {
      const baseExclude = [getPublishedWhere(), { id: { not_equals: videoId } }]

      if (categoryIds.length > 0) {
        const byCat = await fetchVideosForList({
          where: { and: [...baseExclude, { categories: { in: categoryIds } }] },
          sort: '-publishedAt',
          limit: 8,
          pagination: false,
        })
        const catDocs = byCat.docs as Video[]
        if (catDocs.length >= 8) return catDocs

        const existingIds = new Set(catDocs.map((v) => v.id))
        const fallback = await fetchVideosForList({
          where: { and: baseExclude },
          sort: '-publishedAt',
          limit: 12,
          pagination: false,
        })
        const merged = [...catDocs]
        for (const doc of fallback.docs as Video[]) {
          if (!existingIds.has(doc.id)) {
            merged.push(doc)
            if (merged.length >= 8) break
          }
        }
        return merged
      }

      const res = await fetchVideosForList({
        where: { and: baseExclude },
        sort: '-publishedAt',
        limit: 8,
        pagination: false,
      })
      return res.docs as Video[]
    },
    { staleWhileRevalidateMs: 90_000 },
  )
}

export async function generateMetadata({ params }: VideoDetailProps): Promise<Metadata> {
  const { slug } = await params
  const [video, settings] = await Promise.all([fetchVideoBySlug(slug), getSiteSettings()])
  if (!video) notFound()
  if (isDocScheduledForFuture(video)) return { title: '视频未找到', robots: { index: false, follow: false } }
  const seoTitle = video.seoTitle?.trim() || video.title
  const seoDesc =
    video.seoDescription?.trim() ||
    video.description?.trim() ||
    settings.seoDefaultDescription?.trim() ||
    `观看视频：${video.title}`
  const autoKeywords = [
    ...extractCategories(video.categories).map((c) => c.name),
    ...extractTags(video.tags).map((t) => t.name),
  ]
  const coverMediaObj =
    typeof video.coverImage === 'object' && video.coverImage ? video.coverImage : null
  const ogShareImage =
    coverMediaObj && !isProtectedMediaDoc(coverMediaObj)
      ? `${getServerUrl()}/og?type=videos&id=${video.id}&v=2`
      : video.coverImage
  return buildPageMetadata({
    title: seoTitle,
    description: seoDesc,
    path: `/videos/${encodeURIComponent(video.slug)}`,
    keywords: video.seoKeywords?.trim() ? video.seoKeywords : autoKeywords.length > 0 ? autoKeywords : undefined,
    image: ogShareImage,
    noindex: video.noIndex === true,
    follow: true,
    type: 'video.other',
    settings,
  })
}

export default async function VideoDetailPage({ params }: VideoDetailProps) {
  const { slug } = await params
  const [video, user, settings] = await Promise.all([fetchVideoBySlug(slug), getCurrentUser(), getSiteSettings()])

  if (!video || (isDocScheduledForFuture(video) && user?.role !== 'admin')) {
    notFound()
  }

  const access = canAccessContent(video, user)
  const coverUrl = getMediaUrl(video.coverImage, 'large')
  const isCoverProtected =
    isProtectedMediaUrl(coverUrl) ||
    isProtectedMediaDoc(typeof video.coverImage === 'object' ? video.coverImage : null)
  const categories = extractCategories(video.categories)
  const tags = extractTags(video.tags)
  const hasPreview = Boolean(video.previewUrl && video.previewUrl.trim().length > 0)
  if (coverUrl && (!isCoverProtected || access.allowed) && (access.allowed || (hasPreview && video.previewUrl))) {
    preload(coverUrl, { as: 'image', fetchPriority: 'high' })
  }
  const author = typeof video.author === 'object' && video.author ? (video.author as User) : null
  const currentPath = `/videos/${encodeURIComponent(video.slug)}`
  const extraSources = (video.sources || [])
    .filter((s) => s?.label && s?.url)
    .map((s) => ({ label: s.label, url: s.url }))

  const categoryIds = categories.map((c) => c.id)
  const primaryCategory = categories[0] ? { id: categories[0].id, name: categories[0].name } : null
  const savedProgressRes =
    user && access.allowed
      ? await getPayloadClient().then((p) =>
          p
            .find({
              collection: 'view-history',
              where: { uniqueKey: { equals: `${user.id}:videos:${video.id}` } },
              limit: 1,
              pagination: false,
              depth: 0,
              select: { progressSeconds: true } as never,
              overrideAccess: true,
            })
            .catch(() => null),
        )
      : null
  const initialProgressSeconds =
    (savedProgressRes?.docs?.[0] as { progressSeconds?: number | null } | undefined)
      ?.progressSeconds ?? null

  const videoTags = buildDetailTags({
    categories,
    tags,
    seoKeywords: video.seoKeywords,
    title: video.title,
    channelLabel: '精选视频',
    channelHref: '/videos',
  })

  const serverUrl = getServerUrl()
  const isoDuration = formatIsoDuration(video.duration)
  const keywordList = [
    ...(video.seoKeywords ? video.seoKeywords.split(/[,，、]+/).map((s) => s.trim()).filter(Boolean) : []),
    ...tags.map((t) => t.name),
  ]
  const isPublicVideo = resolveAccessLevel(video) === 'public'
  const publicContentUrl =
    isPublicVideo && video.videoUrl?.trim() && !isProtectedMediaUrl(video.videoUrl)
      ? video.videoUrl.startsWith('http')
        ? video.videoUrl
        : `${serverUrl}${video.videoUrl.startsWith('/') ? '' : '/'}${video.videoUrl}`
      : null
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: video.title,
    description: video.description || video.title,
    url: `${serverUrl}${currentPath}`,
    inLanguage: 'zh-CN',
    isAccessibleForFree: isPublicVideo,
    ...(publicContentUrl ? { contentUrl: publicContentUrl } : {}),
    uploadDate: video.publishedAt || video.createdAt,
    ...(video.updatedAt ? { dateModified: video.updatedAt } : {}),
    ...(isoDuration ? { duration: isoDuration } : {}),
    ...(() => {
      const stats: Array<{
        '@type': 'InteractionCounter'
        interactionType: { '@type': string }
        userInteractionCount: number
      }> = []
      if (typeof video.viewCount === 'number' && video.viewCount > 0) {
        stats.push({
          '@type': 'InteractionCounter',
          interactionType: { '@type': 'WatchAction' },
          userInteractionCount: video.viewCount,
        })
      }
      if (typeof video.likeCount === 'number' && video.likeCount > 0) {
        stats.push({
          '@type': 'InteractionCounter',
          interactionType: { '@type': 'LikeAction' },
          userInteractionCount: video.likeCount,
        })
      }
      return stats.length > 0 ? { interactionStatistic: stats } : {}
    })(),
    ...(keywordList.length > 0 ? { keywords: Array.from(new Set(keywordList)).join(', ') } : {}),
    ...(author ? { author: { '@type': 'Person', name: getDisplayName(author), url: `${serverUrl}/r/${author.id}` } } : {}),
    mainEntityOfPage: { '@type': 'WebPage', '@id': `${serverUrl}${currentPath}` },
    publisher: buildPublisherJsonLd(settings.siteName || 'DCLILI', serverUrl, null, collectSocialSameAs(settings)),
    thumbnailUrl: resolveOgImage(video.coverImage, video.title, settings, serverUrl, 'videos').url,
  }

  const breadcrumbItems = [
    { label: '首页', href: '/' },
    ...(categories[0]
      ? [{ label: categories[0].name, href: `/${encodeURIComponent(categories[0].slug)}` }]
      : []),
  ]

  const metaItems = [
    primaryCategory ? (
      <Link
        key="cat"
        prefetch={false}
        href={`/videos?category=${encodeURIComponent(categories[0].slug)}`}
        className="transition-colors hover:text-[var(--text)]"
      >
        {primaryCategory.name}
      </Link>
    ) : null,
    (video.viewCount ?? 0) > 0 ? (
      <span key="views" className="tabular-nums">
        {formatCompactCount(video.viewCount ?? 0)} 次播放
      </span>
    ) : null,
    <span key="date" className="tabular-nums">
      {formatDate(video.publishedAt || video.createdAt)}
    </span>,
  ].filter(Boolean)

  return (
    <div>
      <ScrollToTopOnMount routeKey={video.slug} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      {access.allowed && (
        <ViewTracker
          targetType="videos"
          targetId={video.id}
          title={video.title}
          href={currentPath}
          categoryName={categories[0]?.name}
          badge={categories[0]?.name || '视频'}
          coverUrl={getMediaUrl(video.coverImage, 'thumbnail')}
          isLoggedIn={Boolean(user)}
        />
      )}

      <Breadcrumb
        items={breadcrumbItems}
        currentPath={currentPath}
        className="mb-3 sm:mb-4"
      />

      <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-start lg:gap-9">
        <div className="space-y-5 lg:col-span-8">
          {/* 沉浸宽幅播放器（零多余外部倍速/连播控制栏） */}
          <section>
            {access.allowed ? (
              <VideoPlayer
                key={`video-${video.id}`}
                videoId={video.id}
                src={video.videoUrl}
                sources={extraSources}
                poster={coverUrl}
                title={video.title}
                initialProgressSeconds={initialProgressSeconds}
                isLoggedIn={Boolean(user)}
              />
            ) : hasPreview && video.previewUrl ? (
              <div className="space-y-2.5">
                <VideoPlayer
                  key={`preview-${video.id}`}
                  src={video.previewUrl}
                  poster={coverUrl}
                  title={`${video.title}（试看）`}
                  previewPrompt={{
                    title: access.reason === 'login_required' ? '登录后观看完整版' : 'VIP 试看结束',
                    description:
                      access.reason === 'login_required'
                        ? '登录账号即可免费观看完整视频'
                        : '开通 VIP 解锁完整版高清播放',
                    ctaLabel:
                      access.reason === 'login_required'
                        ? '登录观看'
                        : user
                          ? '开通 VIP'
                          : '登录解锁',
                    ctaHref: user ? '/vip' : `/login?redirect=${encodeURIComponent(currentPath)}`,
                    isVipCta: access.reason !== 'login_required',
                  }}
                />
                <div
                  className="flex items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                >
                  <div className="flex items-center gap-2 text-[12.5px] font-medium" style={{ color: 'var(--text)' }}>
                    {access.reason === 'login_required' ? (
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Crown className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {access.reason === 'login_required' ? '试看中 · 登录后观看完整版' : 'VIP 试看中'}
                    </span>
                  </div>
                  <Link
                    prefetch={false}
                    href={user ? '/vip' : `/login?redirect=${encodeURIComponent(currentPath)}`}
                    className="btn-primary h-8 rounded-full px-3.5 text-[12px] font-medium"
                  >
                    {user ? '开通 VIP' : '登录解锁'}
                  </Link>
                </div>
              </div>
            ) : (
              <VipGateCard
                allowRegistration={settings.allowRegistration !== false}
                mode={access.reason === 'login_required' ? 'login_required' : 'vip_required'}
                title={access.reason === 'login_required' ? '登录后观看' : 'VIP 专属视频'}
                description={
                  access.reason === 'login_required'
                    ? '登录账号即可免费播放本视频'
                    : user
                      ? '开通或兑换 VIP 解锁完整播放'
                      : '登录 VIP 账号解锁完整播放'
                }
                isLoggedIn={Boolean(user)}
                redirectPath={currentPath}
              />
            )}
          </section>

          {/* 极简纯净信息主区：白底发丝线层次，拒绝灰块叠罗汉 */}
          <header className="space-y-4">
            <div className="space-y-1.5">
              <h1
                className="text-[19px] font-semibold leading-[1.35] tracking-[-0.02em] sm:text-[23px]"
                style={{ color: 'var(--text)' }}
              >
                {video.title}
              </h1>

              <div
                className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <AccessBadge doc={video} compact />
                {metaItems.map((node, idx) => (
                  <span key={idx} className="inline-flex items-center gap-2">
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    {node}
                  </span>
                ))}
              </div>
            </div>

            <Suspense
              fallback={
                <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="h-9 w-40 skeleton-block rounded-full" style={{ backgroundColor: 'var(--surface-subtle)' }} />
                  <div className="h-9 w-56 skeleton-block rounded-full" style={{ backgroundColor: 'var(--surface-subtle)' }} />
                </div>
              }
            >
              <StreamedVideoEngagement
                userId={user?.id}
                videoId={video.id}
                videoTitle={video.title}
                shareSubtitle={
                  video.duration?.trim()
                    ? [`时长 ${video.duration.trim()}`, video.quality?.trim()].filter(Boolean).join(' · ')
                    : primaryCategory?.name?.trim() || null
                }
                likeCount={video.likeCount ?? 0}
                bookmarkCount={video.bookmarkCount ?? 0}
                author={author}
                shareCoverUrl={!isCoverProtected || access.allowed ? coverUrl : null}
                shareSiteName={settings.siteName}
                shareTwitterHandle={settings.twitterHandle}
              />
            </Suspense>

            <VideoDescriptionBox description={video.description} tags={videoTags} />
          </header>

          <Suspense fallback={null}>
            <StreamedVideoSeriesAndPrevNext
              video={video}
              primaryCategory={primaryCategory}
            />
          </Suspense>

          <Suspense
            fallback={
              <div
                className="h-16 skeleton-block rounded-[10px]"
                style={{ backgroundColor: 'var(--surface-subtle)' }}
              />
            }
          >
            <StreamedVideoComments
              videoId={video.id}
              isLoggedIn={Boolean(user)}
              currentUserId={user?.id ?? null}
              isAdmin={user?.role === 'admin'}
              commentsEnabled={settings.allowComments !== false}
            />
          </Suspense>
        </div>

        {/* 右侧相关推荐（桌面端首屏对齐，移动端流畅衔接） */}
        <Suspense
          fallback={
            <aside className="space-y-3 lg:col-span-4">
              <div className="h-5 w-24 skeleton-block rounded" style={{ backgroundColor: 'var(--surface-subtle)' }} />
              <div className="space-y-3">
                <div className="h-20 skeleton-block rounded-[8px]" style={{ backgroundColor: 'var(--surface-subtle)' }} />
                <div className="h-20 skeleton-block rounded-[8px]" style={{ backgroundColor: 'var(--surface-subtle)' }} />
                <div className="h-20 skeleton-block rounded-[8px]" style={{ backgroundColor: 'var(--surface-subtle)' }} />
              </div>
            </aside>
          }
        >
          <StreamedRelatedVideos videoId={video.id} categoryIds={categoryIds} />
        </Suspense>
      </div>
    </div>
  )
}

async function StreamedVideoEngagement({
  userId,
  videoId,
  videoTitle,
  shareSubtitle,
  likeCount,
  bookmarkCount,
  author,
  shareCoverUrl,
  shareSiteName,
  shareTwitterHandle,
}: {
  userId?: number
  videoId: number
  videoTitle: string
  shareSubtitle?: string | null
  likeCount: number
  bookmarkCount: number
  author: User | null
  shareCoverUrl: string | null
  shareSiteName?: string | null
  shareTwitterHandle?: string | null
}) {
  const engagement = await getUserEngagementState(userId, 'videos', videoId, author?.id)
  return (
    <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
      {author && (
        <div className="min-w-0 sm:flex-1">
          <AuthorBar
            key={`author-${author.id}`}
            authorId={author.id}
            authorName={getDisplayName(author)}
            authorBio={author.bio}
            avatarUrl={getMediaUrl(author.avatar, 'thumbnail')}
            initialFollowersCount={author.followersCount ?? 0}
            initialFollowing={engagement.following}
            isSelf={userId === author.id}
            isLoggedIn={Boolean(userId)}
            variant="minimal"
          />
        </div>
      )}

      <EngagementBar
        key={`videos:${videoId}`}
        targetType="videos"
        targetId={videoId}
        initialLiked={engagement.liked}
        initialBookmarked={engagement.bookmarked}
        initialLikeCount={likeCount}
        initialBookmarkCount={bookmarkCount}
        isLoggedIn={Boolean(userId)}
        shareTitle={videoTitle}
        shareSubtitle={shareSubtitle}
        shareCoverUrl={shareCoverUrl}
        shareAuthorName={author ? getDisplayName(author) : null}
        shareSiteName={shareSiteName}
        shareTwitterHandle={shareTwitterHandle}
        variant="minimal"
      />
    </div>
  )
}

async function StreamedVideoSeriesAndPrevNext({
  video,
  primaryCategory,
}: {
  video: Video
  primaryCategory: { id: number; name: string } | null
}) {
  const [seriesList, prevNext] = await Promise.all([
    fetchSeriesContainingItem('videos', video.id),
    fetchPrevNextItems('videos', video, primaryCategory),
  ])
  return (
    <>
      <SeriesMembershipCard seriesList={seriesList} currentType="videos" currentId={video.id} />
      <PrevNextNav collection="videos" data={prevNext} compact />
    </>
  )
}

async function StreamedVideoComments({
  videoId,
  isLoggedIn,
  currentUserId,
  isAdmin,
  commentsEnabled,
}: {
  videoId: number
  isLoggedIn: boolean
  currentUserId: number | null
  isAdmin: boolean
  commentsEnabled: boolean
}) {
  const commentPage = await fetchApprovedCommentsPage('videos', videoId, 1, 30)
  return (
    <CommentSection
      key={`videos:${videoId}`}
      targetType="videos"
      targetId={videoId}
      initialComments={commentPage.items}
      initialHasMore={commentPage.hasNextPage}
      initialTotalCount={commentPage.totalDocs}
      isLoggedIn={isLoggedIn}
      currentUserId={currentUserId}
      isAdmin={isAdmin}
      commentsEnabled={commentsEnabled}
      compact
    />
  )
}

async function StreamedRelatedVideos({
  videoId,
  categoryIds,
}: {
  videoId: number
  categoryIds: number[]
}) {
  const relatedVideos = await fetchRelatedVideos(videoId, categoryIds)
  if (relatedVideos.length === 0) return null
  return (
    <aside className="cv-auto space-y-3 lg:col-span-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]" style={{ color: 'var(--text)' }}>
          相关推荐
        </h2>
        <Link prefetch={false} href="/videos" className="text-[12px] transition-colors hover:text-[var(--text)]" style={{ color: 'var(--text-muted)' }}>
          全部
        </Link>
      </div>
      <div className="space-y-2">
        {relatedVideos.map((item) => (
          <VideoCard key={item.id} video={item} variant="compact" />
        ))}
      </div>
    </aside>
  )
}
