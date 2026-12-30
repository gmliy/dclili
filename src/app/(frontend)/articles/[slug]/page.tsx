import { ArrowLeft, Calendar, Clock, Crown, Eye, Hash, Lock } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache, Suspense } from 'react'
import { preload } from 'react-dom'

import nextDynamic from 'next/dynamic'

import { AuthorBar } from '@/components/AuthorBar'

import { ArticleCard, formatCompactCount } from '@/components/ContentCards'
import { EngagementBar } from '@/components/EngagementBar'
import { RichTextRenderer } from '@/components/RichTextRenderer'
import { PrevNextNav } from '@/components/PrevNextNav'
import { SeriesMembershipCard } from '@/components/SeriesMembershipCard'
import { ViewTracker } from '@/components/ViewTracker'
import { fetchPrevNextItems } from '@/lib/prevNext'
import { fetchSeriesContainingItem } from '@/lib/series'
import { VipGateCard } from '@/components/VipGateCard'
import { fetchApprovedCommentsPage } from '@/lib/comments'
import { buildDetailTags } from '@/lib/contentTags'
import {
  canAccessContent,
  extractCategories,
  extractTags,
  fetchArticlesForList,
  formatDate,
  getCurrentUser,
  getDisplayName,
  getMediaAlt,
  getMediaUrl,
  getPayloadClient,
  getPublishedWhere,
  getServerUrl,
  isDocScheduledForFuture,
  getSiteSettings,
  getUserEngagementState,
  hydrateCreatorAvatars,
  resolveAccessLevel,
  safeDecodeSlug,
} from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { buildBreadcrumbJsonLd, buildPageMetadata, buildPublisherJsonLd, collectSocialSameAs, isProtectedMediaDoc, isProtectedMediaUrl, resolveOgImage } from '@/lib/seo'
import type { Article, Media, User } from '@/payload-types'

const ArticleReadingEnhancer = nextDynamic(() =>
  import('@/components/ArticleReadingEnhancer').then((m) => m.ArticleReadingEnhancer),
)
const ArticleReadingProgressBar = nextDynamic(() =>
  import('@/components/ArticleReadingEnhancer').then((m) => m.ArticleReadingProgressBar),
)
const CommentSection = nextDynamic(() =>
  import('@/components/CommentSection').then((m) => m.CommentSection),
)

export const dynamic = 'force-dynamic'

type ArticleDetailProps = {
  params: Promise<{ slug: string }>
}

function estimateReadingMinutes(content: unknown, summary?: string | null): number {
  let chars = summary ? summary.length : 0

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    const record = node as Record<string, unknown>
    if (typeof record.text === 'string') {
      chars += record.text.trim().length
    }
    if (Array.isArray(record.children)) {
      record.children.forEach(walk)
    }
    if (record.root) {
      walk(record.root)
    }
  }

  walk(content)
  return Math.max(1, Math.round(chars / 400))
}

const fetchArticleBySlug = cache(async (rawSlug: string): Promise<Article | null> => {
  const slug = safeDecodeSlug(rawSlug)
  if (!slug) return null
  return getCachedOrCompute(
    `content:detail:articles:${slug}`,
    180_000,
    async () => {
      const payload = await getPayloadClient()
      const res = await payload.find({
        collection: 'articles',
        where: {
          and: [{ slug: { equals: slug } }, { status: { equals: 'published' } }],
        },
        limit: 1,
        pagination: false,
        depth: 1,
        overrideAccess: true,
      })
      const doc = (res.docs[0] as Article | undefined) ?? null
      if (doc && typeof doc.author === 'object' && doc.author) {
        const [hydratedAuthor] = await hydrateCreatorAvatars([doc.author as User])
        if (hydratedAuthor) doc.author = hydratedAuthor
      }
      return doc
    },
    { staleWhileRevalidateMs: 600_000 },
  )
})

async function fetchRelatedArticles(article: Article, categoryIds: number[]): Promise<Article[]> {
  const cacheKey = `content:related:articles:${article.id}:${categoryIds.slice().sort((a, b) => a - b).join(',')}`
  return getCachedOrCompute(
    cacheKey,
    45_000,
    async () => {
  const baseExclude = [getPublishedWhere(), { id: { not_equals: article.id } }]

  if (categoryIds.length > 0) {
    const byCat = await fetchArticlesForList({
      where: {
        and: [...baseExclude, { categories: { in: categoryIds } }],
      },
      sort: '-publishedAt',
      limit: 3,
      pagination: false,
    })
    const catDocs = byCat.docs as Article[]
    if (catDocs.length >= 3) {
      return catDocs
    }

    const existingIds = new Set(catDocs.map((a) => a.id))
    const fallback = await fetchArticlesForList({
      where: { and: baseExclude },
      sort: '-publishedAt',
      limit: 6,
      pagination: false,
    })
    const merged = [...catDocs]
    for (const doc of fallback.docs as Article[]) {
      if (!existingIds.has(doc.id)) {
        merged.push(doc)
        if (merged.length >= 3) break
      }
    }
    return merged
  }

  const fallback = await fetchArticlesForList({
    where: { and: baseExclude },
    sort: '-publishedAt',
    limit: 3,
    pagination: false,
  })
  return fallback.docs as Article[]
    },
    { staleWhileRevalidateMs: 90_000 },
  )
}

export async function generateMetadata({ params }: ArticleDetailProps): Promise<Metadata> {
  const { slug } = await params
  const [article, settings] = await Promise.all([fetchArticleBySlug(slug), getSiteSettings()])
  if (!article) notFound()
  if (isDocScheduledForFuture(article)) return { title: '文章未找到', robots: { index: false, follow: false } }
  const seoTitle = article.seoTitle?.trim() || article.title
  const seoDesc =
    article.seoDescription?.trim() ||
    article.summary?.trim() ||
    settings.seoDefaultDescription?.trim() ||
    `阅读文章：${article.title}`
  const articleAuthor =
    typeof article.author === 'object' && article.author ? getDisplayName(article.author as User) : null
  const metaCategories = extractCategories(article.categories)
  const metaTags = extractTags(article.tags)
  const autoKeywords = [
    ...metaCategories.map((c) => c.name),
    ...metaTags.map((t) => t.name),
  ]
  const coverMediaObj =
    typeof article.coverImage === 'object' && article.coverImage ? (article.coverImage as Media) : null
  const ogShareImage =
    coverMediaObj && !isProtectedMediaDoc(coverMediaObj)
      ? `${getServerUrl()}/og?type=articles&id=${article.id}`
      : article.coverImage
  return buildPageMetadata({
    title: seoTitle,
    description: seoDesc,
    path: `/articles/${encodeURIComponent(article.slug)}`,
    keywords: article.seoKeywords?.trim() ? article.seoKeywords : autoKeywords.length > 0 ? autoKeywords : undefined,
    image: ogShareImage,
    type: 'article',
    publishedTime: article.publishedAt || article.createdAt,
    modifiedTime: article.updatedAt,
    ...(articleAuthor ? { authors: [articleAuthor] } : {}),
    ...(metaCategories[0]?.name ? { section: metaCategories[0].name } : {}),
    ...(metaTags.length > 0 ? { tags: metaTags.map((t) => t.name) } : {}),
    settings,
  })
}

export default async function ArticleDetailPage({ params }: ArticleDetailProps) {
  const { slug } = await params
  const [article, user, settings] = await Promise.all([
    fetchArticleBySlug(slug),
    getCurrentUser(),
    getSiteSettings(),
  ])

  if (!article || (isDocScheduledForFuture(article) && user?.role !== 'admin')) {
    notFound()
  }

  const access = canAccessContent(article, user)
  const accessLevel = resolveAccessLevel(article)
  const coverUrl = getMediaUrl(article.coverImage, 'large')
  const isCoverProtected =
    isProtectedMediaUrl(coverUrl) ||
    isProtectedMediaDoc(typeof article.coverImage === 'object' ? article.coverImage : null)
  const coverCardUrl = getMediaUrl(article.coverImage, 'card')
  const coverSrcSet =
    coverUrl && coverCardUrl && coverCardUrl !== coverUrl
      ? `${coverCardUrl} 720w, ${coverUrl} 1440w`
      : undefined
  if (coverUrl && (!isCoverProtected || access.allowed)) {
    preload(coverUrl, {
      as: 'image',
      fetchPriority: 'high',
      ...(coverSrcSet ? { imageSrcSet: coverSrcSet, imageSizes: '(max-width: 760px) 100vw, 760px' } : {}),
    })
  }
  const categories = extractCategories(article.categories)
  const tags = extractTags(article.tags)
  const author = typeof article.author === 'object' && article.author ? (article.author as User) : null
  const currentPath = `/articles/${encodeURIComponent(article.slug)}`
  const readingMinutes = estimateReadingMinutes(article.content, article.summary)

  const primaryCategory = categories[0] ? { id: categories[0].id, name: categories[0].name } : null
  const categoryIds = categories.map((c) => c.id)
  const engagement = await getUserEngagementState(user?.id, 'articles', article.id, author?.id)

  const serverUrl = getServerUrl()
  const keywordList = [
    ...(article.seoKeywords ? article.seoKeywords.split(/[,，、]+/).map((s) => s.trim()).filter(Boolean) : []),
    ...tags.map((t) => t.name),
  ]
  const interactionStatistic: Array<{
    '@type': 'InteractionCounter'
    interactionType: { '@type': 'ViewAction' | 'LikeAction' }
    userInteractionCount: number
  }> = []
  if (Number(article.viewCount ?? 0) > 0) {
    interactionStatistic.push({
      '@type': 'InteractionCounter',
      interactionType: { '@type': 'ViewAction' },
      userInteractionCount: Number(article.viewCount),
    })
  }
  if (Number(article.likeCount ?? 0) > 0) {
    interactionStatistic.push({
      '@type': 'InteractionCounter',
      interactionType: { '@type': 'LikeAction' },
      userInteractionCount: Number(article.likeCount),
    })
  }
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.summary || article.title,
    url: `${serverUrl}${currentPath}`,
    inLanguage: 'zh-CN',
    timeRequired: `PT${readingMinutes}M`,
    ...(interactionStatistic.length > 0 ? { interactionStatistic } : {}),
    ...(primaryCategory?.name ? { articleSection: primaryCategory.name } : {}),
    isAccessibleForFree: resolveAccessLevel(article) === 'public',
    datePublished: article.publishedAt || article.createdAt,
    dateModified: article.updatedAt,
    ...(keywordList.length > 0 ? { keywords: Array.from(new Set(keywordList)).join(', ') } : {}),
    ...(author ? { author: { '@type': 'Person', name: getDisplayName(author), url: `${serverUrl}/r/${author.id}` } } : {}),
    mainEntityOfPage: { '@type': 'WebPage', '@id': `${serverUrl}${currentPath}` },
    publisher: buildPublisherJsonLd(settings.siteName || 'DCLILI', serverUrl, null, collectSocialSameAs(settings)),
    image: resolveOgImage(article.coverImage, article.title, settings, serverUrl, 'articles').url,
  }

  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '专栏文章', path: '/articles' },
      { name: article.title, path: currentPath },
    ],
    serverUrl,
  )

  return (
    <div className="pb-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, '\\u003c') }}
      />
      <ArticleReadingProgressBar />
      {access.allowed && <ViewTracker targetType="articles" targetId={article.id} />}

      {/* 三列对称居中网格：左 1fr 留白、中 760px 严格居中阅读列、右 1fr Sticky 目录 */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_760px_1fr] xl:gap-x-8">
        <div className="hidden xl:block" aria-hidden="true" />

        <div
          data-testid="article-main-col"
          className="mx-auto w-full min-w-0 max-w-[760px] xl:max-w-none"
        >
          <div className="mb-4">
            <Link
              prefetch={false}
              href="/articles"
              className="inline-flex min-h-[36px] items-center gap-1.5 text-[13px] font-medium transition-colors hover:text-[var(--text)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>专栏文章</span>
            </Link>
          </div>

          {/* 杂志风文头（与下方头图、正文、标签、作者卡、评论区严格共线 760px） */}
          <header data-testid="article-header" className="space-y-5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {accessLevel === 'vip' && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wider"
                  style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
                >
                  <Crown className="h-3 w-3" />
                  VIP 专属
                </span>
              )}
              {accessLevel === 'login' && (
                <span
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Lock className="h-3 w-3" />
                  登录免费阅读
                </span>
              )}
              {categories.map((cat) => (
                <Link
                  prefetch={false}
                  key={cat.id}
                  href={`/articles?category=${encodeURIComponent(cat.slug)}`}
                  className="rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors hover:border-[var(--text)]"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text)',
                  }}
                >
                  {cat.name}
                </Link>
              ))}
            </div>

            <h1
              className="text-[24px] font-semibold leading-[1.26] tracking-[-0.025em] sm:text-[32px]"
              style={{ color: 'var(--text)' }}
            >
              {article.title}
            </h1>

            <div
              className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-y py-3 text-xs"
              style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
            >
              {author && (
                <Link
                  prefetch={false}
                  href={`/r/${author.id}`}
                  className="font-semibold transition-opacity hover:opacity-75"
                  style={{ color: 'var(--text)' }}
                >
                  {getDisplayName(author)}
                </Link>
              )}
              <span className="tabular-nums inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {formatDate(article.publishedAt || article.createdAt)}
              </span>
              <span className="tabular-nums inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                约 {readingMinutes} 分钟阅读
              </span>
              {(article.viewCount ?? 0) > 0 && (
                <span className="tabular-nums inline-flex items-center gap-1">
                  <Eye className="h-3.5 w-3.5" />
                  {formatCompactCount(article.viewCount ?? 0)} 阅读
                </span>
              )}
            </div>

            {article.summary && (
              <p
                className="rounded-r-[10px] border-l-2 py-3 pl-4 pr-4 text-[14.5px] leading-relaxed sm:text-[15.5px]"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--text)',
                  color: 'var(--text-secondary)',
                }}
              >
                {article.summary}
              </p>
            )}
          </header>

          {/* 头图严格对齐 760px 边线，彻底消除外突 */}
          {coverUrl && (
            <figure data-testid="article-cover" className="my-7 w-full">
              <div
                className="overflow-hidden rounded-[10px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08]"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                {(() => {
                  const coverMedia =
                    typeof article.coverImage === 'object' && article.coverImage
                      ? (article.coverImage as Media)
                      : null
                  return (
                    <img
                      src={coverUrl}
                      srcSet={coverSrcSet}
                      sizes={coverSrcSet ? '(max-width: 760px) 100vw, 760px' : undefined}
                      width={coverMedia?.width ?? undefined}
                      height={coverMedia?.height ?? undefined}
                      alt={getMediaAlt(article.coverImage, article.title)}
                      loading="eager"
                      fetchPriority="high"
                      decoding="async"
                      className="h-auto max-h-[520px] w-full object-cover object-top"
                    />
                  )
                })()}
              </div>
              {getMediaAlt(article.coverImage, '') && (
                <figcaption
                  className="mt-2.5 text-center text-xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {getMediaAlt(article.coverImage, '')}
                </figcaption>
              )}
            </figure>
          )}

          <article className="mt-7 w-full space-y-8">
            {access.allowed ? (
              <div id="article-prose">
                <RichTextRenderer data={article.content} directPresign />
              </div>
            ) : (
              <VipGateCard
                allowRegistration={settings.allowRegistration !== false}
                mode={access.reason === 'login_required' ? 'login_required' : 'vip_required'}
                title={access.reason === 'login_required' ? '登录免费阅读全文' : 'VIP 专属深度文章'}
                description={
                  access.reason === 'login_required'
                    ? '本文对注册用户免费开放，登录或注册账号后即可立即阅读完整内容。'
                    : user
                      ? '当前账号暂未拥有有效 VIP 权限，前往 VIP 会员中心开通或兑换卡密即可立即解锁全文。'
                      : '本文为 VIP 专属内容，请登录 VIP 账号后解锁阅读全文。'
                }
                isLoggedIn={Boolean(user)}
                redirectPath={currentPath}
              />
            )}

            {/* 标签 */}
            {(() => {
              const articleTags = buildDetailTags({
                categories,
                tags,
                seoKeywords: article.seoKeywords,
                title: article.title,
                channelLabel: '专栏文章',
                channelHref: '/articles',
              })
              if (articleTags.length === 0) return null
              return (
                <div
                  className="flex flex-wrap items-center gap-1.5 border-t pt-5"
                  style={{ borderColor: 'var(--border)' }}
                  aria-label="文章标签"
                >
                  {articleTags.map((item) => (
                    <Link
                      prefetch={false}
                      key={item.key}
                      href={item.href}
                      className={`inline-flex h-7 items-center gap-1 rounded-full px-3 text-[12px] transition-colors ${
                        item.kind === 'category'
                          ? 'border border-[var(--border-strong)] bg-[var(--surface)] font-medium text-[var(--text)] hover:border-[var(--text)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                      }`}
                    >
                      {item.kind !== 'category' && <Hash className="h-3 w-3 opacity-55" />}
                      <span>{item.label}</span>
                    </Link>
                  ))}
                </div>
              )
            })()}

            {/* 点赞、收藏与分享 + 创作者 */}
            <div className="space-y-3 border-t pt-6" style={{ borderColor: 'var(--border)' }}>
              <EngagementBar
                key={`articles:${article.id}`}
                targetType="articles"
                targetId={article.id}
                initialLiked={engagement.liked}
                initialBookmarked={engagement.bookmarked}
                initialLikeCount={article.likeCount ?? 0}
                initialBookmarkCount={article.bookmarkCount ?? 0}
                isLoggedIn={Boolean(user)}
                shareTitle={article.title}
                shareCoverUrl={!isCoverProtected || access.allowed ? coverUrl : null}
                shareAuthorName={author ? getDisplayName(author) : null}
                shareSiteName={settings.siteName}
                shareTwitterHandle={settings.twitterHandle}
              />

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
            </div>

            <Suspense fallback={null}>
              <StreamedArticleSeriesAndNav article={article} primaryCategory={primaryCategory} />
            </Suspense>

            <Suspense
              fallback={
                <div
                  className="h-32 skeleton-block rounded-[14px] border"
                  style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                />
              }
            >
              <StreamedArticleComments
                articleId={article.id}
                isLoggedIn={Boolean(user)}
                currentUserId={user?.id ?? null}
                isAdmin={user?.role === 'admin'}
                commentsEnabled={settings.allowComments !== false}
              />
            </Suspense>
          </article>
        </div>

        {/* 右侧 1fr 列：Sticky 自动目录（目录项 < 2 时隐藏） & 移动端底部抽屉 */}
        <div className="min-w-0">
          <ArticleReadingEnhancer key={`toc-${article.id}`} containerId="article-prose" showToc={access.allowed} />
        </div>
      </div>

      {/* 文末 3 列相关文章（流式加载，不阻塞正文首屏） */}
      <Suspense fallback={null}>
        <StreamedRelatedArticles article={article} categoryIds={categoryIds} />
      </Suspense>
    </div>
  )
}


async function StreamedArticleSeriesAndNav({
  article,
  primaryCategory,
}: {
  article: Article
  primaryCategory: { id: number; name: string } | null
}) {
  const [seriesList, prevNext] = await Promise.all([
    fetchSeriesContainingItem('articles', article.id),
    fetchPrevNextItems('articles', article, primaryCategory),
  ])
  return (
    <>
      <SeriesMembershipCard seriesList={seriesList} currentType="articles" currentId={article.id} />
      <PrevNextNav collection="articles" data={prevNext} />
    </>
  )
}

async function StreamedArticleComments({
  articleId,
  isLoggedIn,
  currentUserId,
  isAdmin,
  commentsEnabled,
}: {
  articleId: number
  isLoggedIn: boolean
  currentUserId: number | null
  isAdmin: boolean
  commentsEnabled: boolean
}) {
  const commentPage = await fetchApprovedCommentsPage('articles', articleId, 1, 30)
  return (
    <CommentSection
      key={`articles:${articleId}`}
      targetType="articles"
      targetId={articleId}
      initialComments={commentPage.items}
      initialHasMore={commentPage.hasNextPage}
      initialTotalCount={commentPage.totalDocs}
      isLoggedIn={isLoggedIn}
      currentUserId={currentUserId}
      isAdmin={isAdmin}
      commentsEnabled={commentsEnabled}
    />
  )
}

async function StreamedRelatedArticles({
  article,
  categoryIds,
}: {
  article: Article
  categoryIds: number[]
}) {
  const relatedArticles = await fetchRelatedArticles(article, categoryIds)
  if (relatedArticles.length === 0) return null
  return (
    <section
      className="cv-auto mt-10 w-full border-t pt-7"
      style={{ borderColor: 'var(--border)' }}
    >
      <div className="mb-5 flex items-baseline justify-between gap-3">
        <h2 className="section-title">相关文章</h2>
        <Link
          prefetch={false}
          href="/articles"
          className="text-[13px] font-medium transition-colors hover:text-[var(--text)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          浏览全部文章 →
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {relatedArticles.map((item) => (
          <ArticleCard key={item.id} article={item} layout="grid" />
        ))}
      </div>
    </section>
  )
}
