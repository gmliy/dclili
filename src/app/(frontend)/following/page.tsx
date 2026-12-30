import { Rss, Users } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { ArticleCard, GalleryCard, VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { FollowingFeedVisitedMarker } from '@/components/FollowingFeedVisitedMarker'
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
    description: '实时聚合你关注的创作者最新发布的视频、高清写真图集与深度专栏。',
    path: '/following',
    noindex: true,
    settings,
  })
}

type FeedTypeFilter = 'all' | 'videos' | 'galleries' | 'articles'

export default async function FollowingPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>
}) {
  const [{ type: rawType }, user, payload] = await Promise.all([
    searchParams,
    getCurrentUser(),
    getPayloadClient(),
  ])
  const activeType: FeedTypeFilter =
    rawType === 'videos' || rawType === 'galleries' || rawType === 'articles' ? rawType : 'all'
  if (!user) {
    return (
      <div className="space-y-6">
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
      <div className="space-y-6">
        <PageHeader title="关注动态" />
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
      ? fetchVideosForList({ where: authorCondition, sort: '-publishedAt', limit: 16, pagination: false })
      : Promise.resolve({ docs: [] as Video[] }),
    activeType === 'all' || activeType === 'galleries'
      ? fetchGalleriesForList({ where: authorCondition, sort: '-publishedAt', limit: 16, pagination: false })
      : Promise.resolve({ docs: [] as Gallery[] }),
    activeType === 'all' || activeType === 'articles'
      ? fetchArticlesForList({ where: authorCondition, sort: '-publishedAt', limit: 12, pagination: false })
      : Promise.resolve({ docs: [] as Article[] }),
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

  const tabs: Array<{ key: FeedTypeFilter; label: string; href: string }> = [
    { key: 'all', label: '全部更新', href: '/following' },
    { key: 'videos', label: '视频', href: '/following?type=videos' },
    { key: 'galleries', label: '图集 / 写真', href: '/following?type=galleries' },
    { key: 'articles', label: '文章', href: '/following?type=articles' },
  ]

  return (
    <div className="space-y-8">
      <FollowingFeedVisitedMarker latestIso={latestIso} />

      <PageHeader
        title="关注动态"
        description={`已关注 ${authorIds.length} 位创作者 · 聚合最新发布的视频、写真与深度文章`}
        actions={
          <Link prefetch={false} href="/creators" className="btn-outline h-9 px-3.5 text-[13px]">
            <Users className="h-4 w-4" />
            <span>创作者广场</span>
          </Link>
        }
      />

      <div className="flex items-center gap-2 overflow-x-auto pb-1 scroll-hint-x">
        {tabs.map((tab) => {
          const active = activeType === tab.key
          return (
            <Link
              key={tab.key}
              prefetch={false}
              href={tab.href}
              className="inline-flex min-h-9 shrink-0 items-center rounded-[6px] border px-3.5 text-xs font-medium transition-colors"
              style={
                active
                  ? {
                      backgroundColor: 'var(--accent)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent-ink)',
                    }
                  : {
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-secondary)',
                    }
              }
            >
              {tab.label}
            </Link>
          )
        })}
      </div>

      {totalShown === 0 ? (
        <EmptyState
          title="你关注的创作者暂无该类型更新"
          description="切换其他频道标签看看，或去探索广场发现更多精彩内容。"
          actionLabel="查看全部更新"
          actionHref="/following"
        />
      ) : (
        <div className="space-y-12">
          {videos.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                最新视频 ({videos.length})
              </h2>
              <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
                {videos.map((v, idx) => (
                  <VideoCard key={v.id} video={v} priority={idx === 0} eager={idx > 0 && idx < 4} />
                ))}
              </div>
            </section>
          )}

          {galleries.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                最新图集与写真 ({galleries.length})
              </h2>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {galleries.map((g, idx) => (
                  <GalleryCard key={g.id} gallery={g} priority={videos.length === 0 && idx === 0} eager={idx < 4} />
                ))}
              </div>
            </section>
          )}

          {articles.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                最新专栏文章 ({articles.length})
              </h2>
              <div className="max-w-4xl">
                {articles.map((a, idx) => (
                  <ArticleCard
                    key={a.id}
                    article={a}
                    layout="row"
                    priority={videos.length === 0 && galleries.length === 0 && idx === 0}
                    eager={videos.length === 0 && galleries.length === 0 && idx > 0 && idx < 3}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
