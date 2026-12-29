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
    items: sorted.map((m) => ({ name: m.name, path: `/r/${m.id}` })),
    baseUrl,
  })

  return (
    <div className="space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([breadcrumbJsonLd, collectionJsonLd]).replace(/</g, '\\u003c') }}
      />
      <PageHeader
        title="图片模特"
        description={`${models.length} 位平面模特 · ${totalSets} 套图集 · ${totalPhotos} 张写真`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link prefetch={false} href="/videos/models" className="btn-outline h-9 px-3.5 text-[13px]">
              切换视频模特
            </Link>
            <div className="flex items-center gap-1 rounded-[6px] border p-0.5 text-[12px]" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}>
              <Link
                prefetch={false}
                href="/galleries/models?sort=sets"
                className="inline-flex h-8 items-center rounded-[5px] px-2.5 transition-colors"
                style={
                  sortBy === 'sets'
                    ? { backgroundColor: 'var(--surface)', color: 'var(--text)', fontWeight: 600, boxShadow: 'var(--shadow-xs)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                按图集数
              </Link>
              <Link
                prefetch={false}
                href="/galleries/models?sort=photos"
                className="inline-flex h-8 items-center rounded-[5px] px-2.5 transition-colors"
                style={
                  sortBy === 'photos'
                    ? { backgroundColor: 'var(--surface)', color: 'var(--text)', fontWeight: 600, boxShadow: 'var(--shadow-xs)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                按总张数
              </Link>
            </div>
          </div>
        }
      />

      {sorted.length === 0 ? (
        <EmptyState title="暂无图片模特统计" description="发布写真图集后将自动汇总模特统计数据" />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6 lg:grid-cols-4">
          {sorted.map((m, idx) => (
            <Link prefetch={false} key={m.id} href={`/r/${m.id}?type=galleries`} className="group text-left">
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
