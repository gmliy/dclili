import { Crown, FileText, Film, Images } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'

import { AuthorBar } from '@/components/AuthorBar'
import { ArticleCard, VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { type ChannelTab, resolveChannelTab } from '@/components/FilterBar'
import { MasonryGallery } from '@/components/MasonryGallery'
import { Pagination } from '@/components/Pagination'
import { CreatorShareButton } from '@/components/SeriesShareButton'
import {
  fetchArticlesForList,
  fetchGalleriesForList,
  fetchVideosForList,
  getCurrentUser,
  getDisplayName,
  getMediaUrl,
  getPayloadClient,
  getPublishedWhere,
  getServerUrl,
  getSiteSettings,
  hasVipAccess,
} from '@/lib/payload'
import { preloadChannelFirstLcp } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { buildBreadcrumbJsonLd, buildPageMetadata, isProtectedMediaDoc, isProtectedMediaUrl, toAbsoluteUrl } from '@/lib/seo'
import type { Article, Gallery, User, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

type AuthorPageProps = {
  params: Promise<{ id: string }>
  searchParams: Promise<{ type?: string; page?: string }>
}

const fetchAuthorById = cache(async (authorId: number): Promise<User | null> => {
  return getCachedOrCompute(
    `creator:profile:${authorId}`,
    30_000,
    async () => {
      try {
        const payload = await getPayloadClient()
        return (await payload.findByID({
          collection: 'users',
          id: authorId,
          depth: 1,
          select: {
            nickname: true,
            email: true,
            role: true,
            vipExpiresAt: true,
            bio: true,
            followersCount: true,
            avatar: true,
          } as never,
          overrideAccess: true,
        })) as User | null
      } catch {
        return null
      }
    },
    { staleWhileRevalidateMs: 60_000 },
  )
})

const fetchAuthorWorkCounts = cache(async (authorId: number) => {
  return getCachedOrCompute(
    `content:creator:counts:${authorId}`,
    30_000,
    async () => {
      const payload = await getPayloadClient()
      const publishedWhere = getPublishedWhere()
      const [vCount, gCount, aCount] = await Promise.all([
        payload.count({
          collection: 'videos',
          where: { and: [publishedWhere, { author: { equals: authorId } }] },
          overrideAccess: true,
        }),
        payload.count({
          collection: 'galleries',
          where: { and: [publishedWhere, { author: { equals: authorId } }] },
          overrideAccess: true,
        }),
        payload.count({
          collection: 'articles',
          where: { and: [publishedWhere, { author: { equals: authorId } }] },
          overrideAccess: true,
        }),
      ])
      return {
        videos: vCount.totalDocs,
        galleries: gCount.totalDocs,
        articles: aCount.totalDocs,
        total: vCount.totalDocs + gCount.totalDocs + aCount.totalDocs,
      }
    },
    { staleWhileRevalidateMs: 60_000 },
  )
})

export async function generateMetadata({ params, searchParams }: AuthorPageProps): Promise<Metadata> {
  const [{ id }, { type, page }] = await Promise.all([params, searchParams])
  const authorId = Number(id)
  if (!Number.isInteger(authorId) || authorId <= 0) notFound()
  try {
    const [settings, author, counts] = await Promise.all([
      getSiteSettings(),
      fetchAuthorById(authorId),
      fetchAuthorWorkCounts(authorId),
    ])
    const siteName = settings.siteName || 'DCLILI'
    if (!author) notFound()
    if (author.role !== 'admin' && counts.total === 0) {
      return { title: '创作者未找到', robots: { index: false, follow: false } }
    }
    const currentPage = Math.max(1, Number.parseInt(page || '1', 10) || 1)
    const hasFilterOrPage = Boolean((type && type !== 'all') || currentPage > 1)
    return buildPageMetadata({
      title: `${getDisplayName(author)} 的创作者主页`,
      description:
        author.bio?.trim() ||
        settings.seoDefaultDescription?.trim() ||
        `浏览 ${getDisplayName(author)} 在 ${siteName} 发布的影像、写真与文章作品`,
      path: `/r/${author.id}`,
      image: author.avatar,
      noindex: hasFilterOrPage || counts.total === 0,
      follow: true,
      type: 'profile',
      settings,
    })
  } catch (err) {
    if (err && typeof err === 'object' && 'digest' in err) throw err
    return { title: '创作者未找到', robots: { index: false, follow: false } }
  }
}

export default async function CreatorProfilePage({ params, searchParams }: AuthorPageProps) {
  const [{ id }, { type: typeRaw, page: pageStr }] = await Promise.all([params, searchParams])
  const authorId = Number(id)
  if (!Number.isInteger(authorId) || authorId <= 0) {
    notFound()
  }

  const activeTab = resolveChannelTab(typeRaw)
  const currentPage = Math.max(1, Number.parseInt(pageStr || '1', 10) || 1)

  const authorPublishedWhere = {
    and: [getPublishedWhere(), { author: { equals: authorId } }],
  }

  const loadCreatorWorks = async () => {
    const countsPromise = activeTab === 'all' ? null : fetchAuthorWorkCounts(authorId)
    const [videosRes, galleriesRes, articlesRes] = await Promise.all([
      activeTab === 'all' || activeTab === 'videos'
        ? fetchVideosForList({
            where: authorPublishedWhere,
            sort: '-publishedAt',
            page: currentPage,
            limit: activeTab === 'videos' ? 12 : 6,
          })
        : countsPromise!.then((c) => ({ docs: [] as Video[], totalDocs: c.videos, totalPages: 1 })),
      activeTab === 'all' || activeTab === 'galleries'
        ? fetchGalleriesForList({
            where: authorPublishedWhere,
            sort: '-publishedAt',
            page: currentPage,
            limit: activeTab === 'galleries' ? 16 : 8,
          })
        : countsPromise!.then((c) => ({ docs: [] as Gallery[], totalDocs: c.galleries, totalPages: 1 })),
      activeTab === 'all' || activeTab === 'articles'
        ? fetchArticlesForList({
            where: authorPublishedWhere,
            sort: '-publishedAt',
            page: currentPage,
            limit: activeTab === 'articles' ? 12 : 6,
          })
        : countsPromise!.then((c) => ({ docs: [] as Article[], totalDocs: c.articles, totalPages: 1 })),
    ])
    return { videosRes, galleriesRes, articlesRes }
  }

  const worksDataPromise =
    currentPage === 1
      ? getCachedOrCompute(`content:creator:${activeTab}:${authorId}`, 30_000, loadCreatorWorks, {
          staleWhileRevalidateMs: 60_000,
        })
      : loadCreatorWorks()

  const [author, currentUser, settings] = await Promise.all([
    fetchAuthorById(authorId),
    getCurrentUser(),
    getSiteSettings(),
  ])

  if (!author) {
    void worksDataPromise.catch(() => {})
    notFound()
  }

  const [followCheck, worksData] = await Promise.all([
    currentUser && currentUser.id !== author.id
      ? getPayloadClient().then((payload) =>
          payload.find({
            collection: 'follows',
            where: { uniqueKey: { equals: `${currentUser.id}:${author.id}` } },
            limit: 1,
            pagination: false,
            depth: 0,
            select: {},
            overrideAccess: true,
          }),
        )
      : Promise.resolve({ docs: [] }),
    worksDataPromise,
  ])
  const { videosRes, galleriesRes, articlesRes } = worksData

  const videos = activeTab === 'all' || activeTab === 'videos' ? (videosRes.docs as Video[]) : []
  const galleries =
    activeTab === 'all' || activeTab === 'galleries' ? (galleriesRes.docs as Gallery[]) : []
  const articles =
    activeTab === 'all' || activeTab === 'articles' ? (articlesRes.docs as Article[]) : []

  const totalAll = videosRes.totalDocs + galleriesRes.totalDocs + articlesRes.totalDocs
  const canViewEmptyProfile =
    author.role === 'admin' || currentUser?.role === 'admin' || currentUser?.id === author.id
  if (totalAll === 0 && !canViewEmptyProfile) {
    notFound()
  }

  const totalPages =
    activeTab === 'videos'
      ? videosRes.totalPages
      : activeTab === 'galleries'
        ? galleriesRes.totalPages
        : activeTab === 'articles'
          ? articlesRes.totalPages
          : Math.max(videosRes.totalPages, galleriesRes.totalPages, articlesRes.totalPages)

  const basePath = `/r/${author.id}`
  const buildTabHref = (t: ChannelTab) => (t === 'all' ? basePath : `${basePath}?type=${t}`)
  const tabs: { key: ChannelTab; label: string; count: number }[] = [
    { key: 'all', label: '全部作品', count: totalAll },
    { key: 'videos', label: '视频', count: videosRes.totalDocs },
    { key: 'galleries', label: '高清写真', count: galleriesRes.totalDocs },
    { key: 'articles', label: '精选文章', count: articlesRes.totalDocs },
  ]

  preloadChannelFirstLcp({
    video: activeTab === 'all' || activeTab === 'videos' ? videos[0] : undefined,
    gallery: activeTab === 'all' || activeTab === 'galleries' ? galleries[0] : undefined,
    article: activeTab === 'all' || activeTab === 'articles' ? articles[0] : undefined,
  })

  const hasAny = videos.length > 0 || galleries.length > 0 || articles.length > 0
  const authorName = getDisplayName(author)
  const avatarUrl = getMediaUrl(author.avatar, 'thumbnail')
  const isVipCreator = hasVipAccess(author)
  const serverUrl = getServerUrl()
  const profileUrl = `${serverUrl}${basePath}`
  const rawProfileImage = getMediaUrl(author.avatar, 'card')
  const profileImage =
    rawProfileImage &&
    !isProtectedMediaUrl(rawProfileImage) &&
    !isProtectedMediaDoc(typeof author.avatar === 'object' ? author.avatar : null)
      ? toAbsoluteUrl(rawProfileImage, serverUrl)
      : undefined
  const profileJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    name: `${authorName} 的创作者主页`,
    url: profileUrl,
    inLanguage: 'zh-CN',
    mainEntity: {
      '@type': 'Person',
      name: authorName,
      url: profileUrl,
      ...(author.bio ? { description: author.bio } : {}),
      ...(profileImage ? { image: profileImage } : {}),
      ...(typeof author.followersCount === 'number' && author.followersCount > 0
        ? {
            interactionStatistic: {
              '@type': 'InteractionCounter',
              interactionType: { '@type': 'FollowAction' },
              userInteractionCount: author.followersCount,
            },
          }
        : {}),
    },
  }
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '创作者广场', path: '/creators' },
      { name: authorName, path: basePath },
    ],
    serverUrl,
  )

  return (
    <div className="space-y-8 pb-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(profileJsonLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, '\\u003c') }}
      />
      {/* 创作者档案头 */}
      <section className="border-b pb-7" style={{ borderColor: 'var(--border)' }}>
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4 sm:items-center sm:gap-5">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={authorName}
                width={80}
                height={80}
                loading="eager"
                decoding="async"
                className="h-16 w-16 shrink-0 rounded-full border object-cover sm:h-20 sm:w-20"
                style={{ borderColor: 'var(--border)' }}
              />
            ) : (
              <span
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-2xl font-semibold sm:h-20 sm:w-20"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {authorName.slice(0, 1).toUpperCase()}
              </span>
            )}

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1
                  className="truncate text-2xl font-semibold tracking-tight sm:text-[28px]"
                  style={{ color: 'var(--text)' }}
                >
                  {authorName}
                </h1>
                {isVipCreator && (
                  <span
                    className="inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
                  >
                    <Crown className="h-3 w-3" />
                    {author.role === 'admin' ? '官方编辑' : 'VIP 创作者'}
                  </span>
                )}
              </div>

              {author.bio && (
                <p className="max-w-2xl text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {author.bio}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                <span className="tabular-nums">
                  <strong className="font-semibold" style={{ color: 'var(--text)' }}>{totalAll}</strong> 作品
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  <strong className="font-semibold" style={{ color: 'var(--text)' }}>{author.followersCount ?? 0}</strong> 粉丝
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <AuthorBar
              key={`author-${author.id}`}
              authorId={author.id}
              authorName={authorName}
              authorBio={author.bio}
              avatarUrl={avatarUrl}
              initialFollowersCount={author.followersCount ?? 0}
              initialFollowing={followCheck.docs.length > 0}
              isSelf={currentUser?.id === author.id}
              isLoggedIn={Boolean(currentUser)}
              actionOnly
            />
            <CreatorShareButton
              creatorId={author.id}
              creatorName={authorName}
              avatarUrl={profileImage || null}
              siteName={settings.siteName}
              twitterHandle={settings.twitterHandle}
            />
          </div>
        </div>
      </section>

      {/* 下划线分类导航栏 */}
      {totalAll > 0 && (
        <div
          className="scroll-hint-x flex items-center gap-6 overflow-x-auto border-b"
          style={{ borderColor: 'var(--border)' }}
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.key
            return (
              <Link
                prefetch={false}
                key={tab.key}
                href={buildTabHref(tab.key)}
                className="relative inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 pb-3 text-sm transition-colors"
                style={{
                  borderColor: active ? 'var(--text)' : 'transparent',
                  color: active ? 'var(--text)' : 'var(--text-muted)',
                  fontWeight: active ? 600 : 400,
                }}
              >
                <span>{tab.label}</span>
                <span className="tabular-nums text-xs opacity-75">{tab.count}</span>
              </Link>
            )
          })}
        </div>
      )}

      {!hasAny ? (
        <EmptyState
          title="该创作者暂未发布公开作品"
          description="稍后再来看看，或者返回首页探索更多精彩内容。"
          actionLabel="返回首页"
          actionHref="/"
        />
      ) : (
        <div className="space-y-12">
          {videos.length > 0 && (
            <section className="space-y-5">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--text)' }}>
                  <Film className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                  <span>视频</span>
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({videosRes.totalDocs})
                  </span>
                </h2>
                {activeTab === 'all' && videosRes.totalDocs > videos.length && (
                  <Link
                    prefetch={false}
                    href={buildTabHref('videos')}
                    className="text-xs font-medium transition-opacity hover:opacity-70"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    查看全部视频 →
                  </Link>
                )}
              </div>
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {videos.map((video, idx) => (
                  <VideoCard key={video.id} video={video} priority={idx === 0} eager={idx > 0 && idx < 3} />
                ))}
              </div>
            </section>
          )}

          {galleries.length > 0 && (
            <section className={`${activeTab === 'all' && videos.length > 0 ? 'cv-auto ' : ''}space-y-5`}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--text)' }}>
                  <Images className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                  <span>高清写真</span>
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({galleriesRes.totalDocs})
                  </span>
                </h2>
                {activeTab === 'all' && galleriesRes.totalDocs > galleries.length && (
                  <Link
                    prefetch={false}
                    href={buildTabHref('galleries')}
                    className="text-xs font-medium transition-opacity hover:opacity-70"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    查看全部写真 →
                  </Link>
                )}
              </div>
              <MasonryGallery galleries={galleries} keyPrefix="creator-g" priorityCount={videos.length === 0 ? 4 : 0} />
            </section>
          )}

          {articles.length > 0 && (
            <section className={`${activeTab === 'all' && (videos.length > 0 || galleries.length > 0) ? 'cv-auto ' : ''}space-y-5`}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--text)' }}>
                  <FileText className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                  <span>精选文章</span>
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({articlesRes.totalDocs})
                  </span>
                </h2>
                {activeTab === 'all' && articlesRes.totalDocs > articles.length && (
                  <Link
                    prefetch={false}
                    href={buildTabHref('articles')}
                    className="text-xs font-medium transition-opacity hover:opacity-70"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    查看全部文章 →
                  </Link>
                )}
              </div>
              <div className="max-w-4xl">
                {articles.map((article, idx) => (
                  <ArticleCard
                    key={article.id}
                    article={article}
                    layout="row"
                    priority={videos.length === 0 && galleries.length === 0 && idx === 0}
                    eager={videos.length === 0 && galleries.length === 0 && idx > 0 && idx < 3}
                  />
                ))}
              </div>
            </section>
          )}

          <Pagination
            basePath={basePath}
            currentPage={currentPage}
            totalPages={totalPages}
            searchParams={{
              type: activeTab !== 'all' ? activeTab : undefined,
            }}
          />
        </div>
      )}
    </div>
  )
}
