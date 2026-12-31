import type { Metadata } from 'next'
import Link from 'next/link'

import { ArticleCard, VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { FollowingFeedVisitedMarker } from '@/components/FollowingFeedVisitedMarker'
import { MasonryGallery } from '@/components/MasonryGallery'
import { Pagination } from '@/components/Pagination'
import { PageHeader } from '@/components/ui/PageHeader'
import {
  fetchArticlesForList,
  fetchGalleriesForList,
  fetchVideosForList,
  getCurrentUser,
  getPayloadClient,
  getPublishedWhere,
  getSiteSettings,
} from '@/lib/payload'
import { preloadChannelFirstLcp } from '@/lib/lcpPreload'
import { buildPageMetadata } from '@/lib/seo'
import type { Article, Follow, Gallery, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return buildPageMetadata({
    title: '关注动态',
    description: '实时聚合你关注的创作者最新发布的视频、高清写真与深度专栏。',
    path: '/following',
    noindex: true,
    settings,
  })
}

type FeedTypeFilter = 'all' | 'galleries' | 'videos' | 'articles'

export default async function FollowingPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; page?: string }>
}) {
  const [{ type: rawType, page: pageStr }, user, payload] = await Promise.all([
    searchParams,
    getCurrentUser(),
    getPayloadClient(),
  ])
  const activeType: FeedTypeFilter =
    rawType === 'videos' || rawType === 'galleries' || rawType === 'articles' ? rawType : 'all'
  const currentPage = Math.max(1, Number.parseInt(pageStr || '1', 10) || 1)

  if (!user) {
    return (
      <div data-testid="following-page" className="mx-auto w-full max-w-[1440px] space-y-6 pb-8">
        <PageHeader title="关注动态" />
        <div className="mx-auto max-w-2xl py-4">
          <EmptyState
            title="登录后查看关注动态"
            description="关注你喜爱的摄影师与创作者，这里将按时间线聚合他们最新发布的视频、写真与专栏。"
            actionLabel="立即登录"
            actionHref="/login?redirect=/following"
          />
        </div>
      </div>
    )
  }

  const followsRes = await payload.find({
    collection: 'follows',
    where: { follower: { equals: user.id } },
    limit: 100,
    pagination: false,
    depth: 0,
    select: { following: true } as never,
    overrideAccess: true,
  })
  const authorIds = (followsRes.docs as Follow[])
    .map((f) => (typeof f.following === 'object' && f.following ? f.following.id : Number(f.following)))
    .filter((id) => Number.isInteger(id) && id > 0)

  if (authorIds.length === 0) {
    return (
      <div data-testid="following-page" className="mx-auto w-full max-w-[1440px] space-y-6 pb-8">
        <PageHeader
          title="关注动态"
          description="已关注 0 位创作者"
          actions={
            <Link
              prefetch={false}
              href="/creators"
              className="inline-flex min-h-[44px] items-center gap-1 rounded-[8px] px-2.5 text-[13px] font-medium transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>创作者广场 →</span>
            </Link>
          }
        />
        <EmptyState
          title="你还没有关注任何创作者"
          description="前往创作者广场发现优质摄影师与作者，点击「关注」后他们的新作将第一时间出现在这里。"
          actionLabel="逛创作者广场"
          actionHref="/creators"
        />
      </div>
    )
  }

  const publishedWhere = getPublishedWhere()
  const authorCondition = { and: [publishedWhere, { author: { in: authorIds } }] }

  const [videosRes, galleriesRes, articlesRes] = await Promise.all([
    activeType === 'all' || activeType === 'videos'
      ? fetchVideosForList({
          where: authorCondition,
          sort: '-publishedAt',
          page: activeType === 'videos' ? currentPage : 1,
          limit: activeType === 'videos' ? 16 : 8,
          pagination: activeType === 'videos',
        })
      : Promise.resolve({ docs: [] as Video[], totalDocs: 0, totalPages: 1 }),
    activeType === 'all' || activeType === 'galleries'
      ? fetchGalleriesForList({
          where: authorCondition,
          sort: '-publishedAt',
          page: activeType === 'galleries' ? currentPage : 1,
          limit: activeType === 'galleries' ? 20 : 10,
          pagination: activeType === 'galleries',
        })
      : Promise.resolve({ docs: [] as Gallery[], totalDocs: 0, totalPages: 1 }),
    activeType === 'all' || activeType === 'articles'
      ? fetchArticlesForList({
          where: authorCondition,
          sort: '-publishedAt',
          page: activeType === 'articles' ? currentPage : 1,
          limit: activeType === 'articles' ? 12 : 6,
          pagination: activeType === 'articles',
        })
      : Promise.resolve({ docs: [] as Article[], totalDocs: 0, totalPages: 1 }),
  ])

  const videos = videosRes.docs as Video[]
  const galleries = galleriesRes.docs as Gallery[]
  const articles = articlesRes.docs as Article[]

  preloadChannelFirstLcp({
    video: videos[0],
    gallery: videos.length === 0 ? galleries[0] : undefined,
    article: videos.length === 0 && galleries.length === 0 ? articles[0] : undefined,
  })

  const allDates = [
    ...videos.map((v) => v.publishedAt || v.createdAt),
    ...galleries.map((g) => g.publishedAt || g.createdAt),
    ...articles.map((a) => a.publishedAt || a.createdAt),
  ]
    .filter(Boolean)
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())
  const latestIso = allDates[0] || null
  const totalShown = videos.length + galleries.length + articles.length

  const totalPages =
    activeType === 'videos'
      ? videosRes.totalPages
      : activeType === 'galleries'
        ? galleriesRes.totalPages
        : activeType === 'articles'
          ? articlesRes.totalPages
          : 1

  const tabs: Array<{ key: FeedTypeFilter; label: string; href: string }> = [
    { key: 'all', label: '全部', href: '/following' },
    { key: 'galleries', label: '写真', href: '/following?type=galleries' },
    { key: 'videos', label: '视频', href: '/following?type=videos' },
    { key: 'articles', label: '文章', href: '/following?type=articles' },
  ]

  return (
    <div data-testid="following-page" className="mx-auto w-full max-w-[1440px] space-y-6 pb-8">
      <FollowingFeedVisitedMarker latestIso={latestIso} />

      <PageHeader
        title="关注动态"
        description={`已关注 ${authorIds.length} 位创作者`}
        actions={
          <Link
            prefetch={false}
            href="/creators"
            className="inline-flex min-h-[44px] items-center gap-1 rounded-[8px] px-2.5 text-[13px] font-medium transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>创作者广场 →</span>
          </Link>
        }
      />

      {/* 全站统一极简无框下划线 Tab */}
      <div
        data-testid="following-tabs"
        role="tablist"
        aria-label="关注动态频道筛选"
        className="scroll-hint-x flex items-center gap-6 overflow-x-auto border-b sm:gap-8"
        style={{ borderColor: 'var(--border)' }}
      >
        {tabs.map((tab) => {
          const active = activeType === tab.key
          return (
            <Link
              key={tab.key}
              prefetch={false}
              href={tab.href}
              role="tab"
              aria-selected={active}
              data-tab-key={tab.key}
              className="relative inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap border-0 bg-transparent text-[14px] transition-colors hover:text-[var(--text)]"
              style={{
                color: active ? 'var(--text)' : 'var(--text-muted)',
                fontWeight: active ? 600 : 400,
              }}
            >
              <span>{tab.label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px]"
                  style={{ backgroundColor: 'var(--text)' }}
                />
              )}
            </Link>
          )
        })}
      </div>

      {totalShown === 0 ? (
        <EmptyState
          title="你关注的创作者暂无该类型更新"
          description="切换其他频道标签看看，或去探索广场发现更多精彩内容。"
          actionLabel="查看全部"
          actionHref="/following"
        />
      ) : (
        <div className="space-y-10">
          {/* 视频区块：全部视图展示 8 条（2 满行），单频道走分页 */}
          {videos.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="section-title">最新视频</h2>
                {activeType === 'all' && (
                  <Link
                    prefetch={false}
                    href="/following?type=videos"
                    className="inline-flex min-h-[36px] items-center text-[13px] font-medium transition-colors hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 →
                  </Link>
                )}
              </div>
              <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
                {videos.map((v, idx) => (
                  <VideoCard key={v.id} video={v} priority={idx === 0} eager={idx > 0 && idx < 4} />
                ))}
              </div>
            </section>
          )}

          {/* 写真区块：全部视图展示 10 条（xl:grid-cols-5 满 2 行），单频道走分页 */}
          {galleries.length > 0 && (
            <section
              className="space-y-4 border-t pt-8 first:border-t-0 first:pt-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="section-title">最新写真</h2>
                {activeType === 'all' && (
                  <Link
                    prefetch={false}
                    href="/following?type=galleries"
                    className="inline-flex min-h-[36px] items-center text-[13px] font-medium transition-colors hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 →
                  </Link>
                )}
              </div>
              <div data-testid="following-galleries-grid">
                <MasonryGallery
                  galleries={galleries}
                  keyPrefix="follow-g"
                  priorityCount={videos.length === 0 ? 4 : 0}
                />
              </div>
            </section>
          )}

          {/* 文章区块：全部视图展示 6 条（PC 满宽 3 列卡片网格 / 手机左文右图紧凑行） */}
          {articles.length > 0 && (
            <section
              className="space-y-4 border-t pt-8 first:border-t-0 first:pt-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="section-title">最新文章</h2>
                {activeType === 'all' && (
                  <Link
                    prefetch={false}
                    href="/following?type=articles"
                    className="inline-flex min-h-[36px] items-center text-[13px] font-medium transition-colors hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 →
                  </Link>
                )}
              </div>

              {/* 手机端（< 768px）：左文右图紧凑杂志行 */}
              <div data-testid="following-articles-mobile-list" className="md:hidden">
                {articles.map((a, idx) => (
                  <ArticleCard
                    key={`m-${a.id}`}
                    article={a}
                    layout="mobile-row"
                    priority={videos.length === 0 && galleries.length === 0 && idx === 0}
                    eager={idx < 4}
                  />
                ))}
              </div>

              {/* PC / iPad（>= 768px）：满宽 2/3 列卡片网格 */}
              <div
                data-testid="following-articles-grid"
                className="hidden gap-6 md:grid md:grid-cols-2 lg:grid-cols-3"
              >
                {articles.map((a, idx) => (
                  <ArticleCard
                    key={a.id}
                    article={a}
                    layout="grid"
                    priority={videos.length === 0 && galleries.length === 0 && idx === 0}
                    eager={idx < 6}
                  />
                ))}
              </div>
            </section>
          )}

          {activeType !== 'all' && (
            <Pagination
              basePath="/following"
              currentPage={currentPage}
              totalPages={totalPages}
              searchParams={{ type: activeType }}
            />
          )}
        </div>
      )}
    </div>
  )
}
