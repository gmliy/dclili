import { Hash, Search } from 'lucide-react'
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
} from '@/lib/payload'
import { parseModelAliases } from '@/lib/modelNames'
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
    description: '搜索全站视频、高清写真与专栏文章',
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
  compact = false,
}: {
  keyword: string
  activeType: ChannelTab
  activeSort: BasicSortMode
  compact?: boolean
}) {
  return (
    <form action="/search" method="GET" className="w-full">
      {activeType !== 'all' && <input type="hidden" name="type" value={activeType} />}
      {activeSort !== 'latest' && <input type="hidden" name="sort" value={activeSort} />}
      <div
        className={`flex items-center gap-1.5 border transition-all focus-within:border-[var(--text)] focus-within:bg-[var(--surface)] ${
          compact ? 'rounded-[10px] p-1 pl-3.5' : 'rounded-full p-1.5 pl-4'
        }`}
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
          className="min-h-[40px] min-w-0 flex-1 border-0 bg-transparent text-[16px] outline-none focus:outline-none focus-visible:shadow-none lg:text-[14px]"
          style={{ color: 'var(--text)' }}
        />
        <button
          type="submit"
          className={`btn-primary min-h-[38px] shrink-0 px-4 text-[13px] font-medium ${
            compact ? 'rounded-[7px]' : 'rounded-full px-5'
          }`}
        >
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
      <div data-testid="search-page" className="mx-auto w-full max-w-[1440px]">
        <div className="mx-auto max-w-2xl space-y-7 py-10 sm:py-16">
          <div className="space-y-1.5 text-center">
            <h1 className="page-title">发现与搜索</h1>
            <p className="text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
              输入模特名、标题或主题标签，一键检索全站写真、视频与文章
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
      </div>
    )
  }

  const executeSearch = async () => {
    const [payload, cachedTags] = await Promise.all([
      getPayloadClient(),
      getCachedTags().catch(() => [] as Tag[]),
    ])
    const lowerKeyword = keyword.toLowerCase()
    let matchedTags: Tag[]
    if (cachedTags.length > 0 && cachedTags.length < 500) {
      matchedTags = cachedTags
        .filter((t) => {
          if ((t.name || '').toLowerCase().includes(lowerKeyword)) return true
          if ((t.slug || '').toLowerCase().includes(lowerKeyword)) return true
          return parseModelAliases(t.aliases).some((alias) => alias.toLowerCase().includes(lowerKeyword))
        })
        .slice(0, 20)
    } else {
      const matchedTagsRes = await payload.find({
        collection: 'tags',
        where: {
          or: [
            { name: { contains: keyword } },
            { slug: { contains: keyword } },
            { aliases: { contains: keyword } },
          ],
        },
        limit: 20,
        pagination: false,
        depth: 0,
        select: { id: true, name: true, isModel: true, aliases: true } as never,
      })
      matchedTags = matchedTagsRes.docs as Tag[]
    }
    const matchedTagIds = matchedTags.map((t) => t.id)
    const tagOrClauses: Where[] = matchedTagIds.length > 0 ? [{ tags: { in: matchedTagIds } }] : []

    // 搜主名或别名时，同时检索 modelName 命中关键词、对应主名及全部别名的作品
    const modelTermSet = new Set<string>([keyword.toLowerCase()])
    const modelSearchTerms: string[] = [keyword]
    for (const tag of matchedTags) {
      if (!tag.isModel) continue
      const candidates = [tag.name, ...parseModelAliases(tag.aliases)]
      for (const candidate of candidates) {
        const clean = (candidate || '').trim()
        if (!clean) continue
        const key = clean.toLowerCase()
        if (!modelTermSet.has(key)) {
          modelTermSet.add(key)
          modelSearchTerms.push(clean)
        }
      }
    }
    const modelNameOrClauses: Where[] = modelSearchTerms.map((term) => ({
      modelName: { contains: term },
    }))

    const videoWhere: Where = {
      and: [
        getPublishedWhere(),
        {
          or: [
            { title: { contains: keyword } },
            { description: { contains: keyword } },
            ...modelNameOrClauses,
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
            ...modelNameOrClauses,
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
            page: activeType === 'videos' ? currentPage : 1,
            limit: activeType === 'videos' ? 16 : 8,
          })
        : payload
            .count({ collection: 'videos', where: videoWhere })
            .then((c) => ({ docs: [] as Video[], totalDocs: c.totalDocs, totalPages: 1 })),
      activeType === 'all' || activeType === 'galleries'
        ? fetchGalleriesForList({
            where: galleryWhere,
            sort: sortField,
            page: activeType === 'galleries' ? currentPage : 1,
            limit: activeType === 'galleries' ? 20 : 10,
          })
        : payload
            .count({ collection: 'galleries', where: galleryWhere })
            .then((c) => ({ docs: [] as Gallery[], totalDocs: c.totalDocs, totalPages: 1 })),
      activeType === 'all' || activeType === 'articles'
        ? fetchArticlesForList({
            where: articleWhere,
            sort: sortField,
            page: activeType === 'articles' ? currentPage : 1,
            limit: activeType === 'articles' ? 12 : 6,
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
          : 1

  const tabs: { key: ChannelTab; label: string; count: number }[] = [
    { key: 'all', label: '综合', count: totalAll },
    { key: 'galleries', label: '写真', count: galleriesRes.totalDocs },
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
    <div data-testid="search-page" className="mx-auto w-full max-w-[1440px] space-y-6 pb-8">
      <header className="space-y-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1
            data-testid="search-result-heading"
            className="min-w-0 break-words text-[20px] font-semibold tracking-[-0.02em] sm:text-[24px]"
            style={{ color: 'var(--text)' }}
          >
            「{keyword}」的搜索结果
          </h1>
          <span
            data-testid="search-total-count"
            className="tabular-nums shrink-0 text-[13px]"
            style={{ color: 'var(--text-muted)' }}
          >
            共 {totalAll} 项
          </span>
        </div>

        {/* < 1024px 平板/手机保留轻量页内搜索条方便改词；PC >= 1024px 直接使用顶栏搜索框 */}
        <div data-testid="search-inline-form-mobile" className="lg:hidden">
          <InlineSearchForm keyword={keyword} activeType={activeType} activeSort={activeSort} compact />
        </div>

        {totalAll > 0 && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 border-b"
            style={{ borderColor: 'var(--border)' }}
          >
            {/* 全站统一极简无框下划线 Tab */}
            <div
              data-testid="search-tabs"
              role="tablist"
              aria-label="搜索结果频道筛选"
              className="scroll-hint-x flex items-center gap-6 overflow-x-auto sm:gap-8"
            >
              {tabs.map((tab) => {
                const active = activeType === tab.key
                return (
                  <Link
                    prefetch={false}
                    key={tab.key}
                    href={buildHref(tab.key)}
                    role="tab"
                    aria-selected={active}
                    data-tab-key={tab.key}
                    className="relative inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap border-0 bg-transparent text-[14px] transition-colors hover:text-[var(--text)]"
                    style={{
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <span>{tab.label}</span>
                    <span className="tabular-nums text-[12px] opacity-65">{tab.count}</span>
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

            {/* 右侧紧凑 最新 / 热门 切换 */}
            <div
              data-testid="search-sort-switcher"
              className="inline-flex shrink-0 items-center rounded-full border p-[2px] mb-1.5 sm:mb-0"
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
          {/* 写真区块：综合视图展示 10 条（xl:grid-cols-5 满 2 行不缺角），单频道走分页 */}
          {galleries.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h2 className="section-title">写真</h2>
                  <span className="tabular-nums text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                    {galleriesRes.totalDocs}
                  </span>
                </div>
                {activeType === 'all' && galleriesRes.totalDocs > galleries.length && (
                  <Link
                    prefetch={false}
                    href={buildHref('galleries')}
                    className="inline-flex min-h-[36px] items-center text-[13px] font-medium transition-colors hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 →
                  </Link>
                )}
              </div>
              <div data-testid="search-galleries-grid">
                <MasonryGallery galleries={galleries} keyPrefix="search-g" priorityCount={6} />
              </div>
            </section>
          )}

          {/* 视频区块：综合视图展示 4/8 条（lg:grid-cols-4 满行），移动端紧凑横向卡片 */}
          {videos.length > 0 && (
            <section
              className="space-y-4 border-t pt-8 first:border-t-0 first:pt-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h2 className="section-title">视频</h2>
                  <span className="tabular-nums text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                    {videosRes.totalDocs}
                  </span>
                </div>
                {activeType === 'all' && videosRes.totalDocs > videos.length && (
                  <Link
                    prefetch={false}
                    href={buildHref('videos')}
                    className="inline-flex min-h-[36px] items-center text-[13px] font-medium transition-colors hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 →
                  </Link>
                )}
              </div>

              {activeType === 'all' ? (
                <>
                  <div
                    className="divide-y rounded-[12px] border px-3.5 py-2 sm:hidden"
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

          {/* 文章区块：PC 满宽 3 列卡片网格 / 手机左文右图紧凑行 */}
          {articles.length > 0 && (
            <section
              className="space-y-4 border-t pt-8 first:border-t-0 first:pt-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h2 className="section-title">文章</h2>
                  <span className="tabular-nums text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                    {articlesRes.totalDocs}
                  </span>
                </div>
                {activeType === 'all' && articlesRes.totalDocs > articles.length && (
                  <Link
                    prefetch={false}
                    href={buildHref('articles')}
                    className="inline-flex min-h-[36px] items-center text-[13px] font-medium transition-colors hover:text-[var(--text)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    查看全部 →
                  </Link>
                )}
              </div>

              {/* 手机端（< 768px）：左文右图紧凑行 */}
              <div data-testid="search-articles-mobile-list" className="md:hidden">
                {articles.map((article, idx) => (
                  <ArticleCard
                    key={`m-${article.id}`}
                    article={article}
                    layout="mobile-row"
                    priority={videos.length === 0 && galleries.length === 0 && idx === 0}
                    eager={idx < 4}
                  />
                ))}
              </div>

              {/* PC / iPad（>= 768px）：满宽 2/3 列卡片网格 */}
              <div
                data-testid="search-articles-grid"
                className="hidden gap-6 md:grid md:grid-cols-2 lg:grid-cols-3"
              >
                {articles.map((article, idx) => (
                  <ArticleCard
                    key={article.id}
                    article={article}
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
              basePath="/search"
              currentPage={currentPage}
              totalPages={totalPages}
              searchParams={{
                q: keyword,
                type: activeType,
                sort: activeSort !== 'latest' ? activeSort : undefined,
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}
