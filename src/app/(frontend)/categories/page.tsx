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
    <div className="space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionJsonLd).replace(/</g, '\\u003c') }}
      />
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          { label: '栏目分类' },
        ]}
        currentPath="/categories"
        className="-mb-4"
      />
      <PageHeader
        title="全站栏目"
        description="按主题栏目浏览视频、写真图集与深度专栏内容"
        actions={
          <Link prefetch={false} href="/tags" className="btn-outline h-9 px-3.5 text-[13px]">
            前往标签统计
          </Link>
        }
      />

      {categories.length === 0 ? (
        <EmptyState title="暂无栏目" description="管理员在后台创建栏目后将自动展示在此处" />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {categories.map((c, idx) => (
            <Link
      prefetch={false}
              key={c.id}
              href={`/categories/${encodeURIComponent(c.slug)}`}
              className="card-interactive group flex flex-col overflow-hidden text-left sm:flex-row"
            >
              <div
                className="aspect-[16/10] w-full shrink-0 overflow-hidden sm:aspect-auto sm:w-48"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                {c.coverUrl ? (
                  <img
                    src={c.coverUrl}
                    alt={c.name}
                    loading={idx < 2 ? 'eager' : 'lazy'}
                    fetchPriority={idx === 0 ? 'high' : undefined}
                    decoding="async"
                    className="media-zoom h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full min-h-32 w-full items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    {c.name}
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col justify-between p-5">
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <h2 className="min-w-0 truncate text-base font-semibold group-hover:underline">{c.name}</h2>
                      {c.isFeatured && (
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          推荐
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 tabular-nums text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                      共 {c.total} 篇
                    </span>
                  </div>
                  {c.description ? (
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {c.description}
                    </p>
                  ) : null}
                </div>
                <div
                  className="mt-4 flex flex-wrap items-center gap-3 border-t pt-3 text-xs tabular-nums"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                >
                  <span>视频 {c.videos}</span>
                  <span>·</span>
                  <span>写真 {c.galleries}</span>
                  <span>·</span>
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
