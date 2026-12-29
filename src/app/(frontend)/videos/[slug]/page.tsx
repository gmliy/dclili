import { ArrowLeft, Calendar, Clock, Crown, Lock, Tag as TagIcon } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache, Suspense } from 'react'
import { preload } from 'react-dom'

import { AuthorBar } from '@/components/AuthorBar'
import nextDynamic from 'next/dynamic'

import { AccessBadge, VideoCard } from '@/components/ContentCards'
import { EngagementBar } from '@/components/EngagementBar'
import { PrevNextNav } from '@/components/PrevNextNav'
import { SeriesMembershipCard } from '@/components/SeriesMembershipCard'
import { ViewTracker } from '@/components/ViewTracker'
import { fetchPrevNextItems } from '@/lib/prevNext'
import { fetchSeriesContainingItem } from '@/lib/series'
import { VipGateCard } from '@/components/VipGateCard'
import { fetchApprovedCommentsPage } from '@/lib/comments'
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
  hasVipAccess,
  hydrateCreatorAvatars,
  resolveAccessLevel,
  safeDecodeSlug,
} from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { buildBreadcrumbJsonLd, buildPageMetadata, buildPublisherJsonLd, collectSocialSameAs, formatIsoDuration, isProtectedMediaDoc, isProtectedMediaUrl, resolveOgImage } from '@/lib/seo'
import type { User, Video } from '@/payload-types'

const CommentSection = nextDynamic(() =>
  import('@/components/CommentSection').then((m) => m.CommentSection),
)
const VideoPlayer = nextDynamic(
  () => import('@/components/VideoPlayer').then((m) => m.VideoPlayer),
  {
    loading: () => (
      <div
        className="skeleton-block aspect-video w-full rounded-[8px]"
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
    30_000,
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
      })
      const doc = (res.docs[0] as Video | undefined) ?? null
      if (doc && typeof doc.author === 'object' && doc.author) {
        const [hydratedAuthor] = await hydrateCreatorAvatars([doc.author as User])
        if (hydratedAuthor) doc.author = hydratedAuthor
      }
      return doc
    },
    { staleWhileRevalidateMs: 60_000 },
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
      limit: 6,
      pagination: false,
    })
    const catDocs = byCat.docs as Video[]
    if (catDocs.length >= 6) return catDocs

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
        if (merged.length >= 6) break
      }
    }
    return merged
  }

  const res = await fetchVideosForList({
    where: { and: baseExclude },
    sort: '-publishedAt',
    limit: 6,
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
  const seoDesc = video.seoDescription?.trim() || video.description || `观看视频：${video.title}`
  const autoKeywords = [
    ...extractCategories(video.categories).map((c) => c.name),
    ...extractTags(video.tags).map((t) => t.name),
  ]
  return buildPageMetadata({
    title: seoTitle,
    description: seoDesc,
    path: `/videos/${encodeURIComponent(video.slug)}`,
    keywords: video.seoKeywords?.trim() ? video.seoKeywords : autoKeywords.length > 0 ? autoKeywords : undefined,
    image: video.coverImage,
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
  const isVipUser = user ? hasVipAccess(user) : false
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
  const [engagement, prevNext, seriesList, savedProgressRes] = await Promise.all([
    getUserEngagementState(user?.id, 'videos', video.id, author?.id),
    fetchPrevNextItems('videos', video, primaryCategory),
    fetchSeriesContainingItem('videos', video.id),
    user && access.allowed
      ? getPayloadClient().then((p) =>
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
      : Promise.resolve(null),
  ])
  const initialProgressSeconds =
    (savedProgressRes?.docs?.[0] as { progressSeconds?: number | null } | undefined)
      ?.progressSeconds ?? null

  let nextVideo: { title: string; href: string; sourceLabel: string } | null = null
  for (const series of seriesList) {
    const idx = series.items.findIndex((it) => it.type === 'videos' && it.id === video.id)
    if (idx >= 0) {
      const nextSeriesVideo = series.items.slice(idx + 1).find((it) => it.type === 'videos')
      if (nextSeriesVideo) {
        nextVideo = {
          title: nextSeriesVideo.title,
          href: nextSeriesVideo.href,
          sourceLabel: `专题「${series.title}」下一集`,
        }
        break
      }
    }
  }
  if (!nextVideo && prevNext.next) {
    nextVideo = {
      title: prevNext.next.title,
      href: prevNext.next.href,
      sourceLabel: primaryCategory ? `「${primaryCategory.name}」下一部` : '下一部推荐',
    }
  }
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

  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '视频频道', path: '/videos' },
      { name: video.title, path: currentPath },
    ],
    serverUrl,
  )

  return (
    <div className="space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, '\\u003c') }}
      />
      {access.allowed && <ViewTracker targetType="videos" targetId={video.id} />}

      <div>
        <Link
          prefetch={false}
          href="/videos"
          className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium transition-opacity hover:opacity-75"
          style={{ color: 'var(--text-muted)' }}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回视频频道</span>
        </Link>
      </div>

      {/* 剧场宽幅播放器主视觉 */}
      <section className="space-y-3">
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
            nextVideo={nextVideo}
          />
        ) : hasPreview && video.previewUrl ? (
          <div className="space-y-3">
            <VideoPlayer
              key={`preview-${video.id}`}
              src={video.previewUrl}
              poster={coverUrl}
              title={`${video.title}（试看）`}
              previewPrompt={{
                title:
                  access.reason === 'login_required'
                    ? '试看已结束，登录后免费观看完整版'
                    : 'VIP 试看已结束',
                description:
                  access.reason === 'login_required'
                    ? '免费注册或登录账号，即可立即解锁本视频完整高清内容。'
                    : user
                      ? '开通或兑换 VIP 会员，立即解锁本片 4K 完整版与全站独家影像。'
                      : '请登录 VIP 账号或开通会员，解锁本片完整高清播放。',
                ctaLabel:
                  access.reason === 'login_required'
                    ? '免费登录观看'
                    : user
                      ? '立即开通 VIP'
                      : '登录解锁 VIP',
                ctaHref: user ? '/vip' : `/login?redirect=${encodeURIComponent(currentPath)}`,
                isVipCta: access.reason !== 'login_required',
              }}
            />
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border px-4 py-3 text-sm"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
              }}
            >
              <div className="flex items-center gap-2 text-xs font-medium sm:text-sm" style={{ color: 'var(--text)' }}>
                {access.reason === 'login_required' ? (
                  <Lock className="h-4 w-4 shrink-0" />
                ) : (
                  <Crown className="h-4 w-4 shrink-0" style={{ color: 'var(--vip-text)' }} />
                )}
                <span>
                  {access.reason === 'login_required'
                    ? '当前为试看片段，免费登录后即可观看完整版视频。'
                    : '当前正在播放 VIP 试看片段，开通 VIP 即可解锁完整高清播放。'}
                </span>
              </div>
              <Link
                prefetch={false}
                href={user ? '/vip' : `/login?redirect=${encodeURIComponent(currentPath)}`}
                className="inline-flex min-h-9 items-center rounded-[6px] px-4 text-xs font-semibold transition-opacity hover:opacity-90"
                style={
                  access.reason === 'login_required'
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                    : { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                }
              >
                {user ? '立即开通 VIP' : '登录解锁'}
              </Link>
            </div>
          </div>
        ) : (
          <VipGateCard
            allowRegistration={settings.allowRegistration !== false}
            mode={access.reason === 'login_required' ? 'login_required' : 'vip_required'}
            title={access.reason === 'login_required' ? '登录后免费观看' : 'VIP 专属视频'}
            description={
              access.reason === 'login_required'
                ? '本视频对注册会员免费开放，登录或注册账号后即可立即播放。'
                : user
                  ? '当前账号暂未拥有有效 VIP 权限，前往会员中心开通或兑换卡密即可立即解锁。'
                  : '本视频仅限 VIP 会员观看，请登录 VIP 账号后解锁播放。'
            }
            isLoggedIn={Boolean(user)}
            redirectPath={currentPath}
          />
        )}
      </section>

      {/* 下方 68% / 32% 非对称信息与相关推荐分栏 */}
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* 左侧主信息、操作栏、VIP 权益条与评论（8列） */}
        <div className="space-y-7 lg:col-span-8">
          <header className="space-y-4 border-b pb-6" style={{ borderColor: 'var(--border)' }}>
            <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <AccessBadge doc={video} />
              {video.quality && (
                <span
                  className="rounded-[4px] px-2 py-0.5 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
                >
                  {video.quality}
                </span>
              )}
              {video.duration && (
                <span className="tabular-nums inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {video.duration}
                </span>
              )}
              <span className="tabular-nums inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {formatDate(video.publishedAt || video.createdAt)}
              </span>
              {(video.viewCount ?? 0) > 0 && (
                <span className="tabular-nums">{video.viewCount} 次播放</span>
              )}
            </div>

            <h1
              className="text-[22px] font-semibold leading-snug tracking-[-0.02em] sm:text-[26px]"
              style={{ color: 'var(--text)' }}
            >
              {video.title}
            </h1>

            <EngagementBar
              key={`videos:${video.id}`}
              targetType="videos"
              targetId={video.id}
              initialLiked={engagement.liked}
              initialBookmarked={engagement.bookmarked}
              initialLikeCount={video.likeCount ?? 0}
              initialBookmarkCount={video.bookmarkCount ?? 0}
              isLoggedIn={Boolean(user)}
              shareTitle={video.title}
              shareCoverUrl={!isCoverProtected || access.allowed ? coverUrl : null}
              shareAuthorName={author ? getDisplayName(author) : null}
              shareSiteName={settings.siteName}
              shareTwitterHandle={settings.twitterHandle}
            />

            {video.description && (
              <p
                className="whitespace-pre-line pt-1 text-sm leading-relaxed sm:text-[15px]"
                style={{ color: 'var(--text-secondary)' }}
              >
                {video.description}
              </p>
            )}

            {(categories.length > 0 || tags.length > 0) && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                {categories.map((cat) => (
                  <Link
                    prefetch={false}
                    key={cat.id}
                    href={`/videos?category=${encodeURIComponent(cat.slug)}`}
                    className="inline-flex min-h-8 items-center rounded-[4px] bg-[var(--surface-subtle)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    {cat.name}
                  </Link>
                ))}
                {tags.map((tag) => (
                  <Link
                    prefetch={false}
                    key={tag.id}
                    href={`/videos?tag=${encodeURIComponent(tag.slug)}`}
                    className="inline-flex min-h-8 items-center gap-1 rounded-[4px] border px-2.5 text-xs transition-colors hover:bg-[var(--surface-hover)]"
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
          </header>

          {/* 非 VIP 用户的克制权益横条 */}
          {!isVipUser && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] px-4 py-3.5"
              style={{ backgroundColor: 'var(--surface-subtle)' }}
            >
              <div className="flex items-center gap-2.5 text-xs sm:text-sm" style={{ color: 'var(--text)' }}>
                <span
                  className="inline-flex h-5 items-center rounded-[4px] px-2 text-[11px] font-semibold tracking-wider"
                  style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
                >
                  VIP
                </span>
                <span>尊享 4K 原画播放、全站独家特写与高清写真解锁</span>
              </div>
              <Link
                prefetch={false}
                href="/vip"
                className="inline-flex min-h-9 items-center rounded-[6px] px-4 text-xs font-medium transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                立即开通 VIP
              </Link>
            </div>
          )}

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

          <SeriesMembershipCard seriesList={seriesList} currentType="videos" currentId={video.id} />

          <PrevNextNav collection="videos" data={prevNext} />

          <Suspense
            fallback={
              <div
                className="h-32 skeleton-block rounded-[8px] border"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
              />
            }
          >
            <StreamedVideoComments
              videoId={video.id}
              isLoggedIn={Boolean(user)}
              currentUserId={user?.id ?? null}
              isAdmin={user?.role === 'admin'}
            />
          </Suspense>
        </div>

        {/* 右侧克制相关推荐（4列，流式加载不阻塞首屏播放） */}
        <Suspense
          fallback={
            <aside className="space-y-3 lg:col-span-4 lg:border-l lg:pl-8" style={{ borderColor: 'var(--border)' }}>
              <div className="h-5 w-32 skeleton-block rounded" style={{ backgroundColor: 'var(--surface-subtle)' }} />
              <div className="space-y-3">
                <div className="h-20 skeleton-block rounded-[6px]" style={{ backgroundColor: 'var(--surface-subtle)' }} />
                <div className="h-20 skeleton-block rounded-[6px]" style={{ backgroundColor: 'var(--surface-subtle)' }} />
                <div className="h-20 skeleton-block rounded-[6px]" style={{ backgroundColor: 'var(--surface-subtle)' }} />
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


async function StreamedVideoComments({
  videoId,
  isLoggedIn,
  currentUserId,
  isAdmin,
}: {
  videoId: number
  isLoggedIn: boolean
  currentUserId: number | null
  isAdmin: boolean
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
    <aside className="cv-auto space-y-4 lg:col-span-4 lg:border-l lg:pl-8" style={{ borderColor: 'var(--border)' }}>
      <div className="flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
          相关推荐
        </h2>
        <Link prefetch={false} href="/videos" className="inline-flex h-8 items-center px-1 text-[12px] hover:underline" style={{ color: 'var(--text-muted)' }}>
          查看全部
        </Link>
      </div>
      <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
        {relatedVideos.map((item) => (
          <VideoCard key={item.id} video={item} variant="compact" />
        ))}
      </div>
    </aside>
  )
}
