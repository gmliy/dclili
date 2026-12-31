import type { Metadata } from 'next'
import Link from 'next/link'
import { preloadPublicImage } from '@/lib/lcpPreload'

import { getServerUrl, getSiteSettings } from '@/lib/payload'
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'

import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { getGalleryModelsStats } from '@/lib/taxonomyStats'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: GalleryModelsPageProps): Promise<Metadata> {
  const [{ sort }, settings] = await Promise.all([searchParams, getSiteSettings()])
  return buildPageMetadata({
    title: '图集模特与专题目录',
    description: '按模特与标签索引浏览全站高清图集与人像写真合集。',
    path: '/galleries/models',
    noindex: Boolean(sort && sort !== 'sets'),
    follow: true,
    settings,
  })
}


type GalleryModelsPageProps = {
  searchParams: Promise<{ sort?: string }>
}

export default async function GalleryModelsPage({ searchParams }: GalleryModelsPageProps) {
  const [{ sort }, models] = await Promise.all([searchParams, getGalleryModelsStats()])
  const sortBy = sort === 'photos' ? 'photos' : 'sets'

  const sorted = [...models].sort((a, b) =>
    sortBy === 'photos' ? b.photosCount - a.photosCount : b.setsCount - a.setsCount,
  )

  const totalSets = models.reduce((sum, m) => sum + m.setsCount, 0)
  const totalPhotos = models.reduce((sum, m) => sum + m.photosCount, 0)

  preloadPublicImage(sorted[0]?.coverUrl)

  const baseUrl = getServerUrl()
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '图集频道', path: '/galleries' },
      { name: '图片模特', path: '/galleries/models' },
    ],
    baseUrl,
  )
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: '图集模特与专题目录',
    description: '按模特与标签索引浏览全站高清图集与人像写真合集',
    path: '/galleries/models',
    items: sorted.map((m) => ({ name: m.name, path: m.href })),
    baseUrl,
  })

  return (
    <div className="space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([breadcrumbJsonLd, collectionJsonLd]).replace(/</g, '\\u003c') }}
      />
      <PageHeader
        title="模特专栏"
        description={`${models.length} 位出镜模特 · ${totalSets} 套写真 · ${totalPhotos} 张图片`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              data-testid="models-channel-switcher"
              className="inline-flex items-center rounded-full border p-[2px] text-[13px] sm:text-[12px]"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
              role="group"
              aria-label="模特频道切换"
            >
              <Link
                prefetch={false}
                href="/galleries/models"
                aria-current="page"
                className="inline-flex h-8 items-center whitespace-nowrap rounded-full px-3.5 font-medium transition-all shadow-xs sm:h-7 sm:px-3"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
              >
                写真
              </Link>
              <Link
                prefetch={false}
                href="/videos/models"
                className="inline-flex h-8 items-center whitespace-nowrap rounded-full px-3.5 font-medium transition-all hover:text-[var(--text)] sm:h-7 sm:px-3"
                style={{ color: 'var(--text-muted)' }}
              >
                视频
              </Link>
            </div>
            <div
              data-testid="models-sort-switcher"
              className="inline-flex items-center rounded-full border p-[2px] text-[13px] sm:text-[12px]"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
              role="group"
              aria-label="模特排序"
            >
              <Link
                prefetch={false}
                href="/galleries/models?sort=sets"
                aria-current={sortBy === 'sets' ? 'true' : undefined}
                className={`inline-flex h-8 items-center whitespace-nowrap rounded-full px-3.5 font-medium transition-all sm:h-7 sm:px-3 ${
                  sortBy === 'sets' ? 'shadow-xs' : 'hover:text-[var(--text)]'
                }`}
                style={
                  sortBy === 'sets'
                    ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                    : { color: 'var(--text-muted)' }
                }
              >
                作品最多
              </Link>
              <Link
                prefetch={false}
                href="/galleries/models?sort=photos"
                aria-current={sortBy === 'photos' ? 'true' : undefined}
                className={`inline-flex h-8 items-center whitespace-nowrap rounded-full px-3.5 font-medium transition-all sm:h-7 sm:px-3 ${
                  sortBy === 'photos' ? 'shadow-xs' : 'hover:text-[var(--text)]'
                }`}
                style={
                  sortBy === 'photos'
                    ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                    : { color: 'var(--text-muted)' }
                }
              >
                图片最多
              </Link>
            </div>
          </div>
        }
      />

      {sorted.length === 0 ? (
        <EmptyState title="暂无图片模特统计" description="发布写真图集后将自动汇总模特统计数据" />
      ) : (
        <div data-testid="models-grid" className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6 lg:grid-cols-4">
          {sorted.map((m, idx) => (
            <Link prefetch={false} key={m.key} href={m.href} data-testid="model-card" className="group text-left">
              <div
                className="relative aspect-[3/4] w-full overflow-hidden rounded-[8px]"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                {m.coverUrl ? (
                  <img
                    src={m.coverUrl}
                    alt={m.name}
                    loading={idx < 4 ? 'eager' : 'lazy'}
                    fetchPriority={idx === 0 ? 'high' : undefined}
                    decoding="async"
                    className="media-zoom h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-sm" style={{ color: 'var(--text-muted)' }}>
                    {m.name.slice(0, 1)}
                  </div>
                )}
                <span className="absolute bottom-2.5 right-2.5 rounded-[4px] bg-black/70 px-2 py-0.5 text-[11px] font-medium tabular-nums text-white backdrop-blur-sm">
                  {m.photosCount}P
                </span>
              </div>
              <div className="mt-3">
                <h2 className="truncate text-sm font-semibold tracking-tight group-hover:underline sm:text-base">
                  {m.name}
                </h2>
                <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                  {m.bio}
                </p>
                <p className="mt-1 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {m.setsCount} 套图集
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
