import { ArrowRight, Hash, Search } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import type { Where } from 'payload'
import { ArticleCard, VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { type BasicSortMode, type ChannelTab, resolveBasicSort, resolveChannelTab } from '@/components/FilterBar'
import { MasonryGallery } from '@/components/MasonryGallery'
import { Pagination } from '@/components/Pagination'
import { getResolvedHotKeywords } from '@/lib/hotKeywords'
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
}: {
  keyword: string
  activeType: ChannelTab
  activeSort: BasicSortMode
}) {
  return (
    <form action="/search" method="GET" className="w-full">
      {activeType !== 'all' && <input type="hidden" name="type" value={activeType} />}
      {activeSort !== 'latest' && <input type="hidden" name="sort" value={activeSort} />}
      <div
        className="flex items-center gap-1.5 rounded-full border p-1.5 pl-4 transition-all focus-within:border-[var(--text)] focus-within:bg-[var(--surface)]"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--border)',
        }}
      >
        <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
        <input
          key={keyword}
          type="search"
          name="q"
          defaultValue={keyword}
          placeholder="搜索模特、写真、视频、文章或标签..."
          aria-label="站内搜索关键词"
          className="h-9 min-w-0 flex-1 border-0 bg-transparent text-[14px] outline-none focus:outline-none focus-visible:shadow-none"
          style={{ color: 'var(--text)' }}
        />
        <button type="submit" className="btn-primary h-9 shrink-0 rounded-full px-5 text-[13px] font-medium">
          搜索
        </button>
      </div>
    </form>
  )
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const [{ q = '', type: typeRaw, sort: sortRaw, page: pageStr }, settings] = await Promise.all([
    searchParams,
    getSiteSettings(),
  ])
  const hotKeywords = await getResolvedHotKeywords(settings)
  const keyword = q.trim().slice(0, 100)
  const activeType = resolveChannelTab(typeRaw)
  const { mode: activeSort, field: sortField } = resolveBasicSort(sortRaw)
  const currentPage = Math.max(1, Number.parseInt(pageStr || '1', 10) || 1)

  if (!keyword) {
    return (
      <div className="mx-auto max-w-2xl space-y-7 py-10 sm:py-16">
        <div className="space-y-1.5 text-center">
          <h1 className="page-title">发现与搜索</h1>
          <p className="text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
            输入模特名、标题或主题标签，一键检索全站写真、视频与专栏
          </p>
        </div>

        <InlineSearchForm keyword="" activeType={activeType} activeSort={activeSort} />

        {hotKeywords.length > 0 && (
          <div className="space-y-2.5 pt-1 text-center">
            <p className="text-[11.5px] font-medium tracking-wider uppercase" style={{ color: 'var(--text-muted)' }}>
              热门探索
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {hotKeywords.map((term) => (
                <Link
                  prefetch={false}
                  key={term}
                  href={`/search?q=${encodeURIComponent(term)}`}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-[12.5px] font-medium text-[var(--text-body)] transition-colors hover:border-[var(--text)] hover:bg-[var(--surface-subtle)]"
                >
                  <Hash className="h-3 w-3 opacity-50" />
                  <span>{term}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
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
            limit: activeType === 'videos' ? 16 : 4,
          })
        : payload
            .count({ collection: 'videos', where: videoWhere })
            .then((c) => ({ docs: [] as Video[], totalDocs: c.totalDocs, totalPages: 1 })),
      activeType === 'all' || activeType === 'galleries'
        ? fetchGalleriesForList({
            where: galleryWhere,
            sort: sortField,
            page: currentPage,
            limit: activeType === 'galleries' ? 20 : 12,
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
    { key: 'galleries', label: '写真与图集', count: galleriesRes.totalDocs },
    { key: 'videos', label: '视频', count: videosRes.totalDocs },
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
    gallery: galleries[0],
    video: galleries.length === 0 ? videos[0] : undefined,
    article: galleries.length === 0 && videos.length === 0 ? articles[0] : undefined,
  })

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* 精致话题/搜索顶栏：一体化胶囊搜索 + 主题标签标题 + 统一筛选条 */}
      <header className="space-y-4">
        <div className="flex flex-col gap-3.5 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              <Hash className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-[20px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
                  {keyword}
                </h1>
                <span
                  className="tabular-nums inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium"
                  style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
                >
                  {totalAll} 项
                </span>
              </div>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                聚合与「{keyword}」相关的全部写真、视频与专栏内容
              </p>
            </div>
          </div>

          <div className="w-full md:max-w-[360px]">
            <InlineSearchForm keyword={keyword} activeType={activeType} activeSort={activeSort} />
          </div>
        </div>

        {totalAll > 0 && (
          <div
            className="flex flex-col justify-between gap-2.5 border-y py-3 sm:flex-row sm:items-center"
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="scroll-hint-x flex items-center gap-1.5 overflow-x-auto">
              {tabs.map((tab) => {
                const active = activeType === tab.key
                return (
                  <Link
                    prefetch={false}
                    key={tab.key}
                    href={buildHref(tab.key)}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] transition-colors ${
                      active
                        ? 'font-medium'
                        : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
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
              className="inline-flex w-fit shrink-0 items-center rounded-full border p-[2px]"
              style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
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
                    className={`inline-flex h-7 items-center rounded-full px-3 text-[12px] font-medium transition-all ${
                      active ? 'shadow-xs' : 'hover:text-[var(--text)]'
                    }`}
                    style={
                      active
                        ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                        : { color: 'var(--text-muted)' }
                    }
                  >
                    {label}
                  </Link>
                )
              })}
            </div>
          </div>
        )}
      </header>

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
                className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-medium text-[var(--text-body)] transition-colors hover:border-[var(--text)] hover:bg-[var(--surface-subtle)]"
              >
                <Hash className="h-3 w-3 opacity-50" />
                <span>{term}</span>
              </Link>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-10">
          {/* 写真与图集优先呈现（内容量最大、视觉冲击力最强） */}
          {galleries.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="section-title">写真与图集</h2>
                  <span
                    className="tabular-nums inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
                  >
                    {galleriesRes.totalDocs}
                  </span>
                </div>
                {activeType === 'all' && galleriesRes.totalDocs > galleries.length && (
                  <Link
                    prefetch={false}
                    href={buildHref('galleries')}
                    className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>全部 {galleriesRes.totalDocs} 套</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
              <MasonryGallery galleries={galleries} keyPrefix="search-g" priorityCount={6} />
            </section>
          )}

          {/* 视频区块：综合视图下移动端紧凑横向卡片避免刷屏，桌面端 4 列网格 */}
          {videos.length > 0 && (
            <section
              className="space-y-4 border-t pt-8 first:border-t-0 first:pt-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="section-title">视频</h2>
                  <span
                    className="tabular-nums inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
                  >
                    {videosRes.totalDocs}
                  </span>
                </div>
                {activeType === 'all' && videosRes.totalDocs > videos.length && (
                  <Link
                    prefetch={false}
                    href={buildHref('videos')}
                    className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>全部 {videosRes.totalDocs} 部</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>

              {activeType === 'all' ? (
                <>
                  <div
                    className="divide-y rounded-[14px] border px-3.5 py-2 sm:hidden"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
                  >
                    {videos.map((video) => (
                      <VideoCard key={video.id} video={video} variant="compact" />
                    ))}
                  </div>
                  <div className="hidden gap-x-5 gap-y-7 sm:grid sm:grid-cols-2 lg:grid-cols-4">
                    {videos.map((video, idx) => (
                      <VideoCard key={video.id} video={video} eager={idx < 4} />
                    ))}
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
                  {videos.map((video, idx) => (
                    <VideoCard key={video.id} video={video} priority={idx === 0} eager={idx > 0 && idx < 4} />
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 文章区块：纯净卡片容器发丝线列表 */}
          {articles.length > 0 && (
            <section
              className="space-y-4 border-t pt-8 first:border-t-0 first:pt-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="section-title">专栏文章</h2>
                  <span
                    className="tabular-nums inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
                  >
                    {articlesRes.totalDocs}
                  </span>
                </div>
                {activeType === 'all' && articlesRes.totalDocs > articles.length && (
                  <Link
                    prefetch={false}
                    href={buildHref('articles')}
                    className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>全部 {articlesRes.totalDocs} 篇</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
              <div
                className="max-w-4xl rounded-[14px] border px-4 py-3.5 sm:px-5"
                style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
              >
                {articles.map((article, idx) => (
                  <ArticleCard
                    key={article.id}
                    article={article}
                    layout="row"
                    priority={videos.length === 0 && galleries.length === 0 && idx === 0}
                    eager={idx < 4}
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
