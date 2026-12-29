import { ArrowRight, Compass, Hash } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { ArticleCard, VideoCard } from '@/components/ContentCards'
import { CreatorCard } from '@/components/CreatorCard'
import { EmptyState } from '@/components/EmptyState'
import { MasonryGallery } from '@/components/MasonryGallery'
import { SectionHeader } from '@/components/SectionHeader'
import { PageHeader } from '@/components/ui/PageHeader'
import {
  fetchArticlesForList,
  fetchGalleriesForList,
  fetchVideosForList,
  getPublishedWhere,
  getServerUrl,
  getSiteSettings,
  hydrateCreatorAvatars,
} from '@/lib/payload'
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import { preloadChannelFirstLcp } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { getCategoryChannelStats, getTagChannelStats } from '@/lib/taxonomyStats'
import type { Article, Gallery, User, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'
  return buildPageMetadata({
    title: '探索发现',
    description: `在 ${siteName} 探索热门影像、精选摄影画廊、推荐创作者、专题栏目与热门标签。`,
    path: '/explore',
    settings,
  })
}

export default async function ExplorePage() {
  const {
    hotVideos,
    hotGalleries,
    latestArticles,
    hotTags,
    featuredTopics,
    creators,
  } = await getCachedOrCompute('content:explore', 45_000, async () => {
    const publishedWhere = getPublishedWhere()

    const [
      hotVideosRes,
      hotGalleriesRes,
      latestArticlesRes,
      tagStats,
      categoryStats,
    ] = await Promise.all([
      fetchVideosForList({
        where: publishedWhere,
        sort: '-viewCount',
        limit: 6,
        pagination: false,
        includeAuthor: true,
      }),
      fetchGalleriesForList({
        where: publishedWhere,
        sort: '-viewCount',
        limit: 12,
        pagination: false,
        includeAuthor: true,
      }),
      fetchArticlesForList({
        where: publishedWhere,
        sort: '-publishedAt',
        limit: 5,
        pagination: false,
      }),
      getTagChannelStats().catch(() => []),
      getCategoryChannelStats().catch(() => []),
    ])

    const hotVideosDocs = hotVideosRes.docs as Video[]
    const hotGalleriesDocs = hotGalleriesRes.docs as Gallery[]
    const latestArticlesDocs = latestArticlesRes.docs as Article[]
    const hotTagsList = tagStats.filter((t) => t.total > 0).slice(0, 24)
    const featuredTopicsList = categoryStats.filter((c) => c.total > 0).slice(0, 6)

    // 从已发布作品中聚合推荐创作者及作品数
    const creatorMap = new Map<number, { user: User; works: number }>()
    for (const doc of [...hotVideosDocs, ...hotGalleriesDocs, ...latestArticlesDocs]) {
      if (typeof doc.author === 'object' && doc.author && 'id' in doc.author) {
        const u = doc.author as User
        const existing = creatorMap.get(u.id)
        if (existing) {
          existing.works += 1
        } else {
          creatorMap.set(u.id, { user: u, works: 1 })
        }
      }
    }
    const rawCreators = Array.from(creatorMap.values())
      .sort((a, b) => (b.user.followersCount ?? 0) - (a.user.followersCount ?? 0) || b.works - a.works)
      .slice(0, 6)
    const hydratedCreatorUsers = await hydrateCreatorAvatars(rawCreators.map((c) => c.user))
    const creatorsList = rawCreators.map((c, idx) => ({
      ...c,
      user: hydratedCreatorUsers[idx] ?? c.user,
    }))

    return {
      hotVideos: hotVideosDocs,
      hotGalleries: hotGalleriesDocs,
      latestArticles: latestArticlesDocs,
      hotTags: hotTagsList,
      featuredTopics: featuredTopicsList,
      creators: creatorsList,
    }
  }, { staleWhileRevalidateMs: 120_000 })

  const heroVideo = hotVideos[0]
  preloadChannelFirstLcp({
    video: heroVideo,
    gallery: !heroVideo ? hotGalleries[0] : undefined,
    article: !heroVideo && !hotGalleries[0] ? latestArticles[0] : undefined,
    videoVariant: 'explore',
  })

  const hasAny =
    hotVideos.length > 0 ||
    hotGalleries.length > 0 ||
    latestArticles.length > 0 ||
    featuredTopics.length > 0

  const baseUrl = getServerUrl()
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '探索发现', path: '/explore' },
    ],
    baseUrl,
  )
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: '探索发现',
    description: '热门影像、精选摄影画廊、推荐创作者、专题栏目与热门标签',
    path: '/explore',
    items: [
      ...hotVideos.map((v) => ({ name: v.title, path: `/videos/${encodeURIComponent(v.slug)}` })),
      ...hotGalleries.map((g) => ({ name: g.title, path: `/galleries/${encodeURIComponent(g.slug)}` })),
      ...latestArticles.map((a) => ({ name: a.title, path: `/articles/${encodeURIComponent(a.slug)}` })),
    ],
    baseUrl,
  })

  return (
    <div className="space-y-12 sm:space-y-14 lg:space-y-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([breadcrumbJsonLd, collectionJsonLd]).replace(/</g, '\\u003c') }}
      />
      <PageHeader
        title="探索发现"
        description="汇聚全站热门流媒体影像、精选摄影画廊、深度专题栏目与活跃创作者"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link prefetch={false} href="/search" className="btn-primary h-9 px-3.5 text-[13px]">
              全站搜索
            </Link>
            <Link prefetch={false} href="/categories" className="btn-outline h-9 px-3.5 text-[13px]">
              全部栏目
            </Link>
            <Link prefetch={false} href="/tags" className="btn-outline h-9 px-3.5 text-[13px]">
              标签索引
            </Link>
          </div>
        }
      />

      {!hasAny ? (
        <EmptyState
          title="暂无可探索的公开内容"
          description="发布视频、高清写真或专栏文章后，系统将自动在此聚合热门内容与专题推荐。"
        />
      ) : (
        <>
          {/* 1. 热门影像 */}
          {hotVideos.length > 0 && (
            <section className="space-y-6">
              <SectionHeader
                title="热门视频"
                subtitle="TRENDING VIDEOS"
                description="近期最受欢迎的高清流媒体影像"
                href="/videos?sort=views"
                actionLabel="查看热门视频"
              />
              <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                {hotVideos.slice(0, 3).map((video, idx) => (
                  <VideoCard
                    key={`exp-feat-${video.id}`}
                    video={video}
                    variant="featured"
                    sizes="(max-width: 768px) 100vw, 33vw"
                    priority={idx === 0}
                    eager={idx === 1}
                  />
                ))}
              </div>
              {hotVideos.length > 3 && (
                <div className="grid grid-cols-1 gap-x-5 gap-y-7 pt-2 sm:grid-cols-2 lg:grid-cols-3">
                  {hotVideos.slice(3, 6).map((video) => (
                    <VideoCard key={`exp-grid-${video.id}`} video={video} />
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 2. 热门专题栏目 */}
          {featuredTopics.length > 0 && (
            <section
              className="cv-auto space-y-6 border-t pt-10 sm:pt-12"
              style={{ borderColor: 'var(--border)' }}
            >
              <SectionHeader
                title="热门专题"
                subtitle="CURATED TOPICS"
                description="按主题策展的跨频道内容集合"
                href="/categories"
                actionLabel="全部栏目"
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {featuredTopics.map((topic, idx) => (
                  <Link
      prefetch={false}
                    key={topic.id}
                    href={`/categories/${encodeURIComponent(topic.slug)}`}
                    className="group flex overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] transition-colors hover:border-[var(--border-strong)]"
                  >
                    <div
                      className="relative w-28 shrink-0 overflow-hidden sm:w-32"
                      style={{ backgroundColor: 'var(--surface-muted)' }}
                    >
                      {topic.coverUrl ? (
                        <img
                          src={topic.coverUrl}
                          alt={topic.name}
                          loading="lazy"
                          decoding="async"
                          className="media-zoom h-full w-full object-cover"
                        />
                      ) : (
                        <div
                          className="flex h-full min-h-24 w-full items-center justify-center text-xs"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {String(idx + 1).padStart(2, '0')}
                        </div>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col justify-between p-4">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3
                            className="truncate text-[15px] font-semibold group-hover:underline"
                            style={{ color: 'var(--text)' }}
                          >
                            {topic.name}
                          </h3>
                          <ArrowRight
                            className="h-3.5 w-3.5 shrink-0 opacity-45 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100"
                            style={{ color: 'var(--text)' }}
                          />
                        </div>
                        {topic.description && (
                          <p
                            className="mt-1 line-clamp-2 text-xs leading-relaxed"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {topic.description}
                          </p>
                        )}
                      </div>
                      <p
                        className="tabular-nums mt-3 text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {topic.videos} 视频 · {topic.galleries} 写真 · {topic.articles} 文章
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* 3. 热门写真发现（自然比例瀑布流） */}
          {hotGalleries.length > 0 && (
            <section
              className={`${hotVideos.length > 0 ? 'cv-auto ' : ''}space-y-6 border-t pt-10 sm:pt-12`}
              style={{ borderColor: 'var(--border)' }}
            >
              <SectionHeader
                title="视觉画廊精选"
                subtitle="VISUAL GALLERY"
                description="自然比例呈现的高清人像写真与摄影图集"
                href="/galleries?sort=views"
                actionLabel="探索全部画廊"
              />
              <MasonryGallery
                galleries={hotGalleries}
                keyPrefix="exp-g"
                priorityCount={hotVideos.length === 0 ? 4 : 0}
              />
            </section>
          )}

          {/* 4. 推荐创作者 */}
          {creators.length > 0 && (
            <section
              className="cv-auto space-y-6 border-t pt-10 sm:pt-12"
              style={{ borderColor: 'var(--border)' }}
            >
              <SectionHeader
                title="推荐创作者"
                subtitle="FEATURED CREATORS"
                description="持续输出原创视频、写真与专栏的活跃创作者"
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {creators.map(({ user, works }) => (
                  <CreatorCard key={user.id} creator={user} variant="card" worksCount={works} />
                ))}
              </div>
            </section>
          )}

          {/* 5. 热门标签 + 最新发布专栏 */}
          {(hotTags.length > 0 || latestArticles.length > 0) && (
            <section
              className={`${hotVideos.length > 0 || hotGalleries.length > 0 ? 'cv-auto ' : ''}grid grid-cols-1 gap-10 border-t pt-10 sm:pt-12 lg:grid-cols-12`}
              style={{ borderColor: 'var(--border)' }}
            >
              {latestArticles.length > 0 && (
                <div className={hotTags.length > 0 ? 'space-y-5 lg:col-span-7' : 'space-y-5 lg:col-span-12'}>
                  <SectionHeader
                    title="最新专栏文章"
                    subtitle="LATEST EDITORIAL"
                    href="/articles"
                    actionLabel="阅读全部"
                  />
                  <div>
                    {latestArticles.map((article, idx) => (
                      <ArticleCard
                        key={`exp-a-${article.id}`}
                        article={article}
                        layout="row"
                        priority={hotVideos.length === 0 && hotGalleries.length === 0 && idx === 0}
                        eager={hotVideos.length === 0 && hotGalleries.length === 0 && idx > 0 && idx < 3}
                      />
                    ))}
                  </div>
                </div>
              )}

              {hotTags.length > 0 && (
                <div
                  className={
                    latestArticles.length > 0
                      ? 'space-y-5 lg:col-span-5 lg:border-l lg:pl-8'
                      : 'space-y-5 lg:col-span-12'
                  }
                  style={{ borderColor: 'var(--border)' }}
                >
                  <SectionHeader
                    title="热门标签"
                    subtitle="TRENDING TAGS"
                    href="/tags"
                    actionLabel="全部标签"
                  />
                  <div className="flex flex-wrap gap-2">
                    {hotTags.map((tag) => (
                      <Link
      prefetch={false}
                        key={tag.id}
                        href={`/tags/${encodeURIComponent(tag.slug)}`}
                        className="group inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[13px] text-[var(--text-body)] transition-colors hover:border-[var(--text)] hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]"
                      >
                        <Hash className="h-3.5 w-3.5 opacity-55" />
                        <span className="font-medium">{tag.name}</span>
                        <span
                          className="tabular-nums rounded-[4px] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] transition-colors group-hover:bg-[var(--accent-badge-hover)] group-hover:text-current"
                        >
                          {tag.total}
                        </span>
                      </Link>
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
