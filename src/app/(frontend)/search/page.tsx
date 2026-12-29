import { ArrowRight, Search } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import type { Where } from 'payload'
import { ArticleCard, VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { type BasicSortMode, type ChannelTab, resolveBasicSort, resolveChannelTab } from '@/components/FilterBar'
import { MasonryGallery } from '@/components/MasonryGallery'
import { Pagination } from '@/components/Pagination'
import {
  fetchArticlesForList,
  fetchGalleriesForList,
  fetchVideosForList,
  getCachedTags,
  getPayloadClient,
  getPublishedWhere,
  getSiteSettings,
  parseHotSearchKeywords,
} from '@/lib/payload'
import { preloadChannelFirstLcp } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { buildPageMetadata } from '@/lib/seo'
import { recordSearchQuery } from '@/lib/searchLog'
import type { Article, Gallery, Tag, Video } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return buildPageMetadata({
    title: '站内搜索',
    description: '搜索全站视频、高清写真、图集与专栏文章',
    path: '/search',
    noindex: true,
    follow: false,
    settings,
  })
}

type SearchPageProps = {
  searchParams: Promise<{
    q?: string
    type?: string
    sort?: string
    page?: string
  }>
}

function InlineSearchForm({
  keyword,
  activeType,
  activeSort,
  totalAll,
}: {
  keyword: string
  activeType: ChannelTab
  activeSort: BasicSortMode
  totalAll?: number
}) {
  return (
    <form action="/search" method="GET" className="flex w-full items-center gap-2">
      {activeType !== 'all' && <input type="hidden" name="type" value={activeType} />}
      {activeSort !== 'latest' && <input type="hidden" name="sort" value={activeSort} />}
      <div className="relative min-w-0 flex-1">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
          style={{ color: 'var(--text-muted)' }}
        />
        <input
          key={keyword}
          type="search"
          name="q"
          defaultValue={keyword}
          placeholder="搜索视频、高清写真、图集、文章或标签..."
          aria-label="站内搜索关键词"
          className="ui-input ui-input-lg pl-10 pr-4 sm:pr-28"
        />
        {typeof totalAll === 'number' && keyword && (
          <span
            className="tabular-nums pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 text-[12px] sm:inline"
            style={{ color: 'var(--text-muted)' }}
          >
            共 {totalAll} 条结果
          </span>
        )}
      </div>
      <button type="submit" className="btn-primary h-11 shrink-0 px-5 text-[14px]">
        搜索
      </button>
    </form>
  )
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const [{ q = '', type: typeRaw, sort: sortRaw, page: pageStr }, settings] = await Promise.all([
    searchParams,
    getSiteSettings(),
  ])
  const hotKeywords = parseHotSearchKeywords(settings.hotSearchKeywords)
  const keyword = q.trim().slice(0, 100)
  const activeType = resolveChannelTab(typeRaw)
  const { mode: activeSort, field: sortField } = resolveBasicSort(sortRaw)
  const currentPage = Math.max(1, Number.parseInt(pageStr || '1', 10) || 1)

  if (!keyword) {
    return (
      <div className="mx-auto max-w-3xl py-6 sm:py-10">
        <div className="card-surface space-y-6 p-6 sm:p-8" style={{ boxShadow: 'var(--shadow-sm)' }}>
          <div className="space-y-1.5">
            <h1 className="page-title">全站搜索</h1>
            <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
              支持按标题、简介与标签检索视频、高清写真、图集与专栏文章。
            </p>
          </div>

          <InlineSearchForm keyword="" activeType={activeType} activeSort={activeSort} />

          <div className="space-y-3 border-t pt-5" style={{ borderColor: 'var(--border)' }}>
            <p className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>热门探索</p>
            <div className="flex flex-wrap gap-2">
              {hotKeywords.map((term) => (
                <Link
                  prefetch={false}
                  key={term}
                  href={`/search?q=${encodeURIComponent(term)}`}
                  className="inline-flex h-8 items-center rounded-[7px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-[12px] font-medium text-[var(--text-body)] transition-colors hover:border-[var(--text)] hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]"
                >
                  {term}
                </Link>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 border-t pt-5 sm:grid-cols-4" style={{ borderColor: 'var(--border)' }}>
            {[
              { href: '/videos', label: '视频频道' },
              { href: '/photosets', label: '高清写真' },
              { href: '/galleries', label: '精选图集' },
              { href: '/articles', label: '专栏文章' },
            ].map((ch) => (
              <Link
                key={ch.href}
                prefetch={false}
                href={ch.href}
                className="flex h-10 items-center justify-between rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-[13px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
              >
                <span>{ch.label}</span>
                <ArrowRight className="h-3.5 w-3.5 opacity-55" />
              </Link>
            ))}
          </div>
        </div>
      </div>
    )
  }

  const executeSearch = async () => {
    const [payload, cachedTags] = await Promise.all([
      getPayloadClient(),
      getCachedTags().catch(() => [] as Tag[]),
    ])
    const lowerKeyword = keyword.toLowerCase()
    let matchedTagIds: number[]
    if (cachedTags.length > 0 && cachedTags.length < 100) {
      matchedTagIds = cachedTags
        .filter((t) => (t.name || '').toLowerCase().includes(lowerKeyword))
        .slice(0, 20)
        .map((t) => t.id)
    } else {
      const matchedTagsRes = await payload.find({
        collection: 'tags',
        where: { name: { contains: keyword } },
        limit: 20,
        pagination: false,
        depth: 0,
        select: { id: true } as never,
      })
      matchedTagIds = (matchedTagsRes.docs as Tag[]).map((t) => t.id)
    }
  const tagOrClauses: Where[] = matchedTagIds.length > 0 ? [{ tags: { in: matchedTagIds } }] : []

  const videoWhere: Where = {
    and: [
      getPublishedWhere(),
      {
        or: [
          { title: { contains: keyword } },
          { description: { contains: keyword } },
          ...tagOrClauses,
        ],
      },
    ],
  }
  const galleryWhere: Where = {
    and: [
      getPublishedWhere(),
      {
        or: [
          { title: { contains: keyword } },
          { description: { contains: keyword } },
          ...tagOrClauses,
        ],
      },
    ],
  }
  const articleWhere: Where = {
    and: [
      getPublishedWhere(),
      {
        or: [
          { title: { contains: keyword } },
          { summary: { contains: keyword } },
          ...tagOrClauses,
        ],
      },
    ],
  }

  const [videosRes, galleriesRes, articlesRes] = await Promise.all([
    activeType === 'all' || activeType === 'videos'
      ? fetchVideosForList({
          where: videoWhere,
          sort: sortField,
          page: currentPage,
          limit: activeType === 'videos' ? 16 : 8,
        })
      : payload
          .count({ collection: 'videos', where: videoWhere })
          .then((c) => ({ docs: [] as Video[], totalDocs: c.totalDocs, totalPages: 1 })),
    activeType === 'all' || activeType === 'galleries'
      ? fetchGalleriesForList({
          where: galleryWhere,
          sort: sortField,
          page: currentPage,
          limit: activeType === 'galleries' ? 20 : 10,
        })
      : payload
          .count({ collection: 'galleries', where: galleryWhere })
          .then((c) => ({ docs: [] as Gallery[], totalDocs: c.totalDocs, totalPages: 1 })),
    activeType === 'all' || activeType === 'articles'
      ? fetchArticlesForList({
          where: articleWhere,
          sort: sortField,
          page: currentPage,
          limit: activeType === 'articles' ? 12 : 4,
        })
      : payload
          .count({ collection: 'articles', where: articleWhere })
          .then((c) => ({ docs: [] as Article[], totalDocs: c.totalDocs, totalPages: 1 })),
  ])

    return { videosRes, galleriesRes, articlesRes }
  }

  const { videosRes, galleriesRes, articlesRes } =
    currentPage === 1
      ? await getCachedOrCompute(
          `content:search:${keyword.toLowerCase()}:${activeType}:${activeSort}`,
          20_000,
          executeSearch,
          { staleWhileRevalidateMs: 40_000 },
        )
      : await executeSearch()

  const videos = activeType === 'all' || activeType === 'videos' ? (videosRes.docs as Video[]) : []
  const galleries =
    activeType === 'all' || activeType === 'galleries' ? (galleriesRes.docs as Gallery[]) : []
  const articles =
    activeType === 'all' || activeType === 'articles' ? (articlesRes.docs as Article[]) : []

  const totalAll = videosRes.totalDocs + galleriesRes.totalDocs + articlesRes.totalDocs

  if (currentPage === 1 && keyword) {
    void recordSearchQuery({ keyword, resultCount: totalAll, channel: activeType })
  }
  const totalPages =
    activeType === 'videos'
      ? videosRes.totalPages
      : activeType === 'galleries'
        ? galleriesRes.totalPages
        : activeType === 'articles'
          ? articlesRes.totalPages
          : Math.max(videosRes.totalPages, galleriesRes.totalPages, articlesRes.totalPages)

  const tabs: { key: ChannelTab; label: string; count: number }[] = [
    { key: 'all', label: '综合', count: totalAll },
    { key: 'videos', label: '视频', count: videosRes.totalDocs },
    { key: 'galleries', label: '写真与图集', count: galleriesRes.totalDocs },
    { key: 'articles', label: '文章', count: articlesRes.totalDocs },
  ]

  const buildHref = (t: ChannelTab, s: BasicSortMode = activeSort) => {
    const params = new URLSearchParams({ q: keyword })
    if (t !== 'all') params.set('type', t)
    if (s !== 'latest') params.set('sort', s)
    return `/search?${params.toString()}`
  }

  const hasVisibleResults = videos.length > 0 || galleries.length > 0 || articles.length > 0

  preloadChannelFirstLcp({
    video: videos[0],
    gallery: galleries[0],
    article: articles[0],
  })

  return (
    <div className="space-y-7">
      <h1 className="sr-only">
        搜索“{keyword}”（共 {totalAll} 条结果）
      </h1>
      <div className="card-surface space-y-4 p-4 sm:p-5">
        <InlineSearchForm
          keyword={keyword}
          activeType={activeType}
          activeSort={activeSort}
          totalAll={totalAll}
        />

        {totalAll > 0 && (
          <div
            className="flex flex-col justify-between gap-3 border-t pt-3.5 sm:flex-row sm:items-center"
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {tabs.map((tab) => {
                const active = activeType === tab.key
                return (
                  <Link
                    prefetch={false}
                    key={tab.key}
                    href={buildHref(tab.key)}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[7px] px-3 text-[13px] transition-all ${
                      active
                        ? 'font-medium shadow-[var(--shadow-xs)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                    }`}
                    style={
                      active
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                        : undefined
                    }
                  >
                    <span>{tab.label}</span>
                    <span className="tabular-nums text-[11px] opacity-75">{tab.count}</span>
                  </Link>
                )
              })}
            </div>

            <div
              className="inline-flex shrink-0 items-center gap-0.5 rounded-[8px] border p-0.5"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
              }}
            >
              {(
                [
                  ['latest', '最新'],
                  ['views', '热门'],
                ] as const
              ).map(([key, label]) => {
                const active = activeSort === key
                return (
                  <Link
                    prefetch={false}
                    key={key}
                    href={buildHref(activeType, key)}
                    className={`inline-flex h-7 items-center rounded-[6px] px-2.5 text-[12px] transition-all ${
                      active ? 'font-semibold shadow-[var(--shadow-xs)]' : 'font-normal hover:text-[var(--text)]'
                    }`}
                    style={
                      active
                        ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {label}
                  </Link>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {!hasVisibleResults ? (
        <div className="space-y-6">
          <EmptyState
            title={`未找到与「${keyword}」相关的内容`}
            description="建议精简关键词、检查拼写，或尝试下方热门探索词。"
            actionLabel="返回首页"
            actionHref="/"
          />
          <div className="flex flex-wrap items-center justify-center gap-2">
            {hotKeywords.map((term) => (
              <Link
      prefetch={false}
                key={term}
                href={`/search?q=${encodeURIComponent(term)}`}
                className="rounded-[6px] border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-body)] transition-colors hover:border-[var(--text)] hover:bg-[var(--surface-subtle)]"
              >
                {term}
              </Link>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-12">
          {/* 视频异构区块：4 列 16:9 网格 */}
          {videos.length > 0 && (
            <section className="space-y-5">
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                  视频{' '}
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({videosRes.totalDocs})
                  </span>
                </h2>
                {activeType === 'all' && videosRes.totalDocs > videos.length && (
                  <Link
      prefetch={false}
                    href={buildHref('videos')}
                    className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
              <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
                {videos.map((video, idx) => (
                  <VideoCard key={video.id} video={video} priority={idx === 0} eager={idx > 0 && idx < 4} />
                ))}
              </div>
            </section>
          )}

          {/* 写真与图集异构区块：PC 4~5 列自然比例瀑布流 */}
          {galleries.length > 0 && (
            <section
              className={`${activeType === 'all' && videos.length > 0 ? 'cv-auto ' : ''}space-y-5 border-t pt-10 first:border-t-0 first:pt-0`}
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                  写真与图集{' '}
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({galleriesRes.totalDocs})
                  </span>
                </h2>
                {activeType === 'all' && galleriesRes.totalDocs > galleries.length && (
                  <Link
      prefetch={false}
                    href={buildHref('galleries')}
                    className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
              <MasonryGallery galleries={galleries} keyPrefix="search-g" priorityCount={videos.length === 0 ? 4 : 0} />
            </section>
          )}

          {/* 文章异构区块：发丝线杂志列表 */}
          {articles.length > 0 && (
            <section
              className={`${activeType === 'all' && (videos.length > 0 || galleries.length > 0) ? 'cv-auto ' : ''}space-y-5 border-t pt-10 first:border-t-0 first:pt-0`}
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                  文章{' '}
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({articlesRes.totalDocs})
                  </span>
                </h2>
                {activeType === 'all' && articlesRes.totalDocs > articles.length && (
                  <Link
      prefetch={false}
                    href={buildHref('articles')}
                    className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 <ArrowRight className="h-3.5 w-3.5" />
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
            basePath="/search"
            currentPage={currentPage}
            totalPages={totalPages}
            searchParams={{
              q: keyword,
              type: activeType !== 'all' ? activeType : undefined,
              sort: activeSort !== 'latest' ? activeSort : undefined,
            }}
          />
        </div>
      )}
    </div>
  )
}
