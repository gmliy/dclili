import type { Metadata } from 'next'
import Link from 'next/link'
import { preloadPublicImage } from '@/lib/lcpPreload'
import { getServerUrl, getSiteSettings } from '@/lib/payload'
import { buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'

import { Breadcrumb } from '@/components/Breadcrumb'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { getCategoryChannelStats } from '@/lib/taxonomyStats'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return buildPageMetadata({
    title: '全部栏目分类',
    description: '按栏目分类探索全站视频、高清图集、写真套图与深度专栏文章。',
    path: '/categories',
    settings,
  })
}


export default async function CategoriesPage() {
  const categories = await getCategoryChannelStats()
  preloadPublicImage(categories[0]?.coverUrl)

  const baseUrl = getServerUrl()
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: '全部栏目分类',
    description: '按栏目分类浏览全站视频、图集、写真与专栏文章',
    path: '/categories',
    items: categories.map((c) => ({ name: c.name, path: `/categories/${encodeURIComponent(c.slug)}` })),
    baseUrl,
  })

  return (
    <div className="space-y-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionJsonLd).replace(/</g, '\\u003c') }}
      />
      <div className="space-y-3">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '栏目分类' },
          ]}
          currentPath="/categories"
          className="mb-0"
        />
        <PageHeader
          title="全站栏目"
          description="按主题栏目浏览写真图集、视频与深度专栏内容"
          actions={
            <Link
              prefetch={false}
              href="/tags"
              className="inline-flex min-h-9 items-center text-[13px] font-medium transition-colors hover:text-[var(--text)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              浏览标签统计 →
            </Link>
          }
        />
      </div>

      {categories.length === 0 ? (
        <EmptyState title="暂无栏目" description="管理员在后台创建栏目后将自动展示在此处" />
      ) : (
        <div
          data-testid="categories-grid"
          className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          {categories.map((c, idx) => (
            <Link
              prefetch={false}
              key={c.id}
              href={`/categories/${encodeURIComponent(c.slug)}`}
              data-testid="category-card"
              className="card-interactive group flex flex-col overflow-hidden rounded-[12px] text-left"
            >
              <div
                className="relative aspect-[16/10] w-full shrink-0 overflow-hidden"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                {c.coverUrl ? (
                  <img
                    src={c.coverUrl}
                    alt={c.name}
                    loading={idx < 4 ? 'eager' : 'lazy'}
                    fetchPriority={idx === 0 ? 'high' : undefined}
                    decoding="async"
                    className="media-zoom h-full w-full object-cover object-top"
                  />
                ) : (
                  <div
                    className="flex h-full w-full items-center justify-center text-xs"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {c.name}
                  </div>
                )}
                <span
                  data-testid="category-card-count"
                  className="tabular-nums absolute bottom-2 right-2 rounded-[6px] bg-black/65 px-2 py-0.5 text-[11px] font-medium leading-tight text-white backdrop-blur-xs"
                >
                  {c.total} 作品
                </span>
              </div>

              <div className="flex min-w-0 flex-1 flex-col justify-between p-4">
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <h2
                      className="min-w-0 truncate text-[15px] font-semibold tracking-[-0.01em] group-hover:underline"
                      style={{ color: 'var(--text)' }}
                    >
                      {c.name}
                    </h2>
                    {c.isFeatured && (
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        推荐
                      </span>
                    )}
                  </div>
                  {c.description ? (
                    <p
                      className="mt-1.5 truncate text-[12.5px] leading-relaxed"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {c.description}
                    </p>
                  ) : null}
                </div>

                <div
                  className="mt-3 flex flex-wrap items-center gap-2 border-t pt-2.5 text-[12px] tabular-nums"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                >
                  <span>写真 {c.galleries}</span>
                  <span aria-hidden="true">·</span>
                  <span>视频 {c.videos}</span>
                  <span aria-hidden="true">·</span>
                  <span>文章 {c.articles}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
