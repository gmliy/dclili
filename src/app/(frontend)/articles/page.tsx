import type { Metadata } from 'next'
import Link from 'next/link'
import type { Where } from 'payload'
import { ArticleCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { FilterBar, resolveAccessFilter, resolveSort } from '@/components/FilterBar'
import { Pagination } from '@/components/Pagination'
import { PageHeader } from '@/components/ui/PageHeader'
import { buildAccessFilterWhere, fetchArticlesForList, getCachedCategories, getCachedTags, getPublishedWhere, getServerUrl, getSiteSettings } from '@/lib/payload'
import { preloadArticleCardLcp } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { getCategoryChannelStats, getTagChannelStats } from '@/lib/taxonomyStats'
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import type { Article } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: ArticlesPageProps): Promise<Metadata> {
  const [{ category, tag, sort, access, page }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const currentPage = Math.max(1, Number.parseInt(page || '1', 10) || 1)
  const hasFilterParams = Boolean(category || tag || (sort && sort !== 'latest') || (access && access !== 'all'))
  return buildPageMetadata({
    title: currentPage > 1 ? `专栏文章 - 第 ${currentPage} 页` : '专栏文章',
    description: '阅读深度图文专栏、摄影心得与独家内容解析，支持移动端舒适阅读体验。',
    path: currentPage > 1 ? `/articles?page=${currentPage}` : '/articles',
    noindex: hasFilterParams,
    follow: true,
    settings,
  })
}

type ArticlesPageProps = {
  searchParams: Promise<{
    category?: string
    tag?: string
    sort?: string
    access?: string
    page?: string
  }>
}

export default async function ArticlesPage({ searchParams }: ArticlesPageProps) {
  const {
    category: categorySlug,
    tag: tagSlug,
    sort: sortRaw,
    access: accessRaw,
    page: pageStr,
  } = await searchParams
  const currentPage = Math.max(1, Number.parseInt(pageStr || '1', 10) || 1)
  const { mode: activeSort, field: sortField } = resolveSort(sortRaw)
  const activeAccess = resolveAccessFilter(accessRaw)
  const isDefaultCacheable = currentPage <= 3
  const fetchArticlesData = (catId?: number, tagId?: number) => {
    const loadArticles = async () => {
      const conditions: Where[] = [getPublishedWhere()]
      if (catId) conditions.push({ categories: { in: [catId] } })
      if (tagId) conditions.push({ tags: { in: [tagId] } })
      const accessWhere = buildAccessFilterWhere(activeAccess)
      if (accessWhere) conditions.push(accessWhere)
      return fetchArticlesForList({
        where: { and: conditions },
        sort: sortField,
        page: currentPage,
        limit: 12,
      })
    }
    return isDefaultCacheable
      ? getCachedOrCompute(
          `content:articles:p${currentPage}:${activeSort}:${catId ?? 'all'}:${tagId ?? 'all'}:${activeAccess}`,
          45_000,
          loadArticles,
          { staleWhileRevalidateMs: 90_000 },
        )
      : loadArticles()
  }

  let categories: Awaited<ReturnType<typeof getCachedCategories>>
  let tags: Awaited<ReturnType<typeof getCachedTags>>
  let categoryStats: Awaited<ReturnType<typeof getCategoryChannelStats>>
  let tagStats: Awaited<ReturnType<typeof getTagChannelStats>>
  let articlesRes: Awaited<ReturnType<typeof fetchArticlesData>>
  if (!categorySlug && !tagSlug) {
    ;[categories, tags, categoryStats, tagStats, articlesRes] = await Promise.all([
      getCachedCategories(),
      getCachedTags(),
      getCategoryChannelStats().catch(() => []),
      getTagChannelStats().catch(() => []),
      fetchArticlesData(),
    ])
  } else {
    ;[categories, tags, categoryStats, tagStats] = await Promise.all([
      getCachedCategories(),
      getCachedTags(),
      getCategoryChannelStats().catch(() => []),
      getTagChannelStats().catch(() => []),
    ])
    const catId = categorySlug ? categories.find((c) => c.slug === categorySlug)?.id : undefined
    const tagId = tagSlug ? tags.find((t) => t.slug === tagSlug)?.id : undefined
    articlesRes = await fetchArticlesData(catId, tagId)
  }

  const matchedCategory = categorySlug ? categories.find((c) => c.slug === categorySlug) : undefined
  const matchedTag = tagSlug ? tags.find((t) => t.slug === tagSlug) : undefined
  const catCountMap = new Map(categoryStats.map((s) => [s.id, s.articles]))
  const tagCountMap = new Map(tagStats.map((s) => [s.id, s.articles]))
  const visibleCategories =
    categoryStats.length > 0
      ? categories.filter((c) => (catCountMap.get(c.id) ?? 0) > 0 || c.slug === matchedCategory?.slug)
      : categories
  const visibleTags =
    tagStats.length > 0
      ? tags.filter((t) => (tagCountMap.get(t.id) ?? 0) > 0 || t.slug === matchedTag?.slug)
      : tags

  const articles = articlesRes.docs as Article[]
  const hasFilters = Boolean(matchedCategory || matchedTag || activeAccess !== 'all')
  const showLead = !hasFilters && currentPage === 1 && articles.length >= 2
  const leadArticle = showLead ? articles[0] : null
  const listArticles = showLead ? articles.slice(1) : articles

  const lcpArticle = leadArticle ?? listArticles[0]
  preloadArticleCardLcp(lcpArticle?.coverImage, leadArticle ? 'lead' : 'list')

  const baseUrl = getServerUrl()
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '专栏文章', path: '/articles' },
    ],
    baseUrl,
  )
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: currentPage > 1 ? `专栏文章 - 第 ${currentPage} 页` : '专栏文章',
    description: '高级数字杂志风深度专栏、人物访谈与视觉文化观察',
    path: currentPage > 1 ? `/articles?page=${currentPage}` : '/articles',
    items: articles.map((a) => ({ name: a.title, path: `/articles/${encodeURIComponent(a.slug)}` })),
    baseUrl,
  })

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([breadcrumbJsonLd, collectionJsonLd]).replace(/</g, '\\u003c') }}
      />
      <PageHeader
        title="文章"
        description="深度专栏、人物访谈与视觉文化观察"
        border={false}
        className="mb-5"
        meta={
          <div className="flex flex-wrap items-center gap-3 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            <Link prefetch={false} href="/categories" className="transition-colors hover:text-[var(--text)] hover:underline">
              栏目列表
            </Link>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
            <Link prefetch={false} href="/tags?channel=articles" className="transition-colors hover:text-[var(--text)] hover:underline">
              标签统计
            </Link>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
            <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
              共 {articlesRes.totalDocs} 篇
            </span>
          </div>
        }
      />

      <FilterBar
        basePath="/articles"
        categories={visibleCategories}
        tags={visibleTags}
        activeCategory={matchedCategory?.slug}
        activeTag={matchedTag?.slug}
        showSort
        activeSort={activeSort}
        showAccessFilter
        activeAccess={activeAccess}
      />

      {articles.length > 0 ? (
        <div className="space-y-8">
          {showLead && leadArticle ? (
            <>
              <ArticleCard article={leadArticle} layout="banner" priority />
              {listArticles.length > 0 && (
                <div
                  data-testid="articles-grid"
                  className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                >
                  {listArticles.map((article, idx) => (
                    <ArticleCard key={article.id} article={article} layout="grid" eager={idx < 4} />
                  ))}
                </div>
              )}
            </>
          ) : (
            <div
              data-testid="articles-grid"
              className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            >
              {listArticles.map((article, idx) => (
                <ArticleCard
                  key={article.id}
                  article={article}
                  layout="grid"
                  priority={idx === 0}
                  eager={idx > 0 && idx < 4}
                />
              ))}
            </div>
          )}
          <Pagination
            basePath="/articles"
            currentPage={articlesRes.page ?? currentPage}
            totalPages={articlesRes.totalPages}
            searchParams={{
              category: matchedCategory?.slug,
              tag: matchedTag?.slug,
              sort: activeSort !== 'latest' ? activeSort : undefined,
              access: activeAccess !== 'all' ? activeAccess : undefined,
            }}
          />
        </div>
      ) : (
        <EmptyState
          title="暂无符合条件的文章"
          description={
            hasFilters
              ? '当前筛选条件下暂无内容，可清除筛选条件浏览全部专栏文章。'
              : '专栏文章正在更新中，敬请期待。'
          }
          actionLabel={hasFilters ? '清除筛选条件' : '返回首页'}
          actionHref={hasFilters ? '/articles' : '/'}
        />
      )}
    </div>
  )
}
