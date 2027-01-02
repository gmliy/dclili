import type { Metadata } from 'next'
import type { Where } from 'payload'
import { Breadcrumb } from '@/components/Breadcrumb'
import { ChannelFilterHeader } from '@/components/ChannelFilterHeader'
import { ArticleCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { resolveAccessFilter, resolveSort } from '@/components/FilterBar'
import { Pagination } from '@/components/Pagination'
import { buildAccessFilterWhere, fetchArticlesForList, getCachedCategories, getCachedTags, getPayloadClient, getPublishedWhere, getServerUrl, getSiteSettings } from '@/lib/payload'
import { preloadArticleCardLcp } from '@/lib/lcpPreload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { getCategoryChannelStats, getTagChannelStats } from '@/lib/taxonomyStats'
import { buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import type { Article } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: ArticlesPageProps): Promise<Metadata> {
  const [{ category, tag, sort, access, page }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const currentPage = Math.max(1, Number.parseInt(page || '1', 10) || 1)
  const hasFilterParams = Boolean(category || tag || (sort && sort !== 'latest') || (access && access !== 'all'))
  const baseTitle = settings.seoArticlesTitle?.trim() || settings.articlesLabel?.trim() || '精选文章'
  const description =
    settings.seoArticlesDescription?.trim() ||
    '阅读深度图文专栏、摄影心得与独家内容解析，支持移动端舒适阅读体验。'
  return buildPageMetadata({
    title: currentPage > 1 ? `${baseTitle} - 第 ${currentPage} 页` : baseTitle,
    description,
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
    let matchedTagDoc = tagSlug ? tags.find((t) => t.slug === tagSlug) : undefined
    if (tagSlug && !matchedTagDoc) {
      const payload = await getPayloadClient()
      const tagFallback = await payload
        .find({
          collection: 'tags',
          where: { slug: { equals: tagSlug } },
          limit: 1,
          pagination: false,
          depth: 0,
        })
        .catch(() => null)
      const doc = tagFallback?.docs?.[0]
      if (doc) {
        matchedTagDoc = doc
        tags = [...tags, doc]
      }
    }
    const tagId = matchedTagDoc?.id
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

  preloadArticleCardLcp(articles[0]?.coverImage, 'list')

  const settings = await getSiteSettings()
  const articlesLabel = settings.articlesLabel?.trim() || '文章'
  const baseTitle = settings.seoArticlesTitle?.trim() || settings.articlesLabel?.trim() || '精选文章'
  const baseUrl = getServerUrl()
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: currentPage > 1 ? `${baseTitle} - 第 ${currentPage} 页` : baseTitle,
    description: settings.seoArticlesDescription?.trim() || '高级数字杂志风深度专栏、人物访谈与视觉文化观察',
    path: currentPage > 1 ? `/articles?page=${currentPage}` : '/articles',
    items: articles.map((a) => ({ name: a.title, path: `/articles/${encodeURIComponent(a.slug)}` })),
    baseUrl,
  })
  const showBreadcrumb = Boolean(matchedCategory || matchedTag)
  const breadcrumbItems = showBreadcrumb
    ? [
        { label: '首页', href: '/' },
        { label: articlesLabel, href: '/articles' },
        ...(matchedCategory ? [{ label: matchedCategory.name }] : []),
        ...(!matchedCategory && matchedTag ? [{ label: `#${matchedTag.name}` }] : []),
      ]
    : []

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionJsonLd).replace(/</g, '\\u003c') }}
      />
      {showBreadcrumb && <Breadcrumb items={breadcrumbItems} currentPath="/articles" className="mb-3" />}
      <ChannelFilterHeader
        channelType="articles"
        title={articlesLabel}
        totalDocs={articlesRes.totalDocs}
        basePath="/articles"
        categories={visibleCategories}
        tags={visibleTags}
        activeCategory={matchedCategory?.slug}
        activeTag={matchedTag?.slug}
        activeSort={activeSort}
        activeAccess={activeAccess}
      />

      {articles.length > 0 ? (
        <div className="space-y-8">
          {/* 手机端（< 768px）：左文右图紧凑杂志列表行 */}
          <div data-testid="articles-mobile-list" className="md:hidden">
            {articles.map((article, idx) => (
              <ArticleCard
                key={`m-${article.id}`}
                article={article}
                layout="mobile-row"
                priority={idx === 0}
                eager={idx > 0 && idx < 4}
              />
            ))}
          </div>

          {/* PC 与平板端（>= 768px）：规整 2/3 列满行杂志卡片网格 */}
          <div
            data-testid="articles-grid"
            className="hidden gap-6 md:grid md:grid-cols-2 lg:grid-cols-3"
          >
            {articles.map((article, idx) => (
              <ArticleCard
                key={article.id}
                article={article}
                layout="grid"
                priority={idx === 0}
                eager={idx > 0 && idx < 6}
              />
            ))}
          </div>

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
          title={`暂无符合条件的${articlesLabel}`}
          description={
            hasFilters
              ? `当前筛选条件下暂无内容，可清除筛选条件浏览全部${articlesLabel}。`
              : `${articlesLabel}正在更新中，敬请期待。`
          }
          actionLabel={hasFilters ? '清除筛选条件' : '返回首页'}
          actionHref={hasFilters ? '/articles' : '/'}
        />
      )}
    </div>
  )
}
