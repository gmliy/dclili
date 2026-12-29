import type { Metadata } from 'next'
import Link from 'next/link'
import { preloadPublicImage } from '@/lib/lcpPreload'

import { getServerUrl, getSiteSettings } from '@/lib/payload'
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'

import { formatCompactCount } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { getVideoModelsStats } from '@/lib/taxonomyStats'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: VideoModelsPageProps): Promise<Metadata> {
  const [{ sort }, settings] = await Promise.all([searchParams, getSiteSettings()])
  return buildPageMetadata({
    title: '视频模特与专题目录',
    description: '按模特与标签索引浏览全站高清视频与精选影像合集。',
    path: '/videos/models',
    noindex: Boolean(sort && sort !== 'videos'),
    follow: true,
    settings,
  })
}


type VideoModelsPageProps = {
  searchParams: Promise<{ sort?: string }>
}

export default async function VideoModelsPage({ searchParams }: VideoModelsPageProps) {
  const [{ sort }, models] = await Promise.all([searchParams, getVideoModelsStats()])
  const sortBy = sort === 'views' ? 'views' : 'videos'

  const sorted = [...models].sort((a, b) =>
    sortBy === 'views' ? b.totalViews - a.totalViews : b.videosCount - a.videosCount,
  )

  const totalVideos = models.reduce((sum, m) => sum + m.videosCount, 0)

  preloadPublicImage(sorted[0]?.coverUrl)

  const baseUrl = getServerUrl()
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '视频频道', path: '/videos' },
      { name: '视频模特', path: '/videos/models' },
    ],
    baseUrl,
  )
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: '视频模特与专题目录',
    description: '按模特与标签索引浏览全站高清视频与精选影像合集',
    path: '/videos/models',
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
        title="视频模特"
        description={`${models.length} 位影像模特 · ${totalVideos} 部视频作品`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link prefetch={false} href="/galleries/models" className="btn-outline h-9 px-3.5 text-[13px]">
              切换图片模特
            </Link>
            <div className="flex items-center gap-1 rounded-[6px] border p-0.5 text-[12px]" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}>
              <Link
                prefetch={false}
                href="/videos/models?sort=videos"
                className="inline-flex h-8 items-center rounded-[5px] px-2.5 transition-colors"
                style={
                  sortBy === 'videos'
                    ? { backgroundColor: 'var(--surface)', color: 'var(--text)', fontWeight: 600, boxShadow: 'var(--shadow-xs)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                按视频数
              </Link>
              <Link
                prefetch={false}
                href="/videos/models?sort=views"
                className="inline-flex h-8 items-center rounded-[5px] px-2.5 transition-colors"
                style={
                  sortBy === 'views'
                    ? { backgroundColor: 'var(--surface)', color: 'var(--text)', fontWeight: 600, boxShadow: 'var(--shadow-xs)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                按播放量
              </Link>
            </div>
          </div>
        }
      />

      {sorted.length === 0 ? (
        <EmptyState title="暂无视频模特统计" description="发布视频作品后将自动汇总模特统计数据" />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {sorted.map((m, idx) => (
            <Link
              prefetch={false}
              key={m.id}
              href={`/r/${m.id}?type=videos`}
              className="group overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-left transition-colors hover:border-[var(--border-strong)]"
            >
              <div
                className="relative aspect-video w-full overflow-hidden"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                {m.coverUrl ? (
                  <img
                    src={m.coverUrl}
                    alt={m.name}
                    loading={idx < 3 ? 'eager' : 'lazy'}
                    fetchPriority={idx === 0 ? 'high' : undefined}
                    decoding="async"
                    className="media-zoom h-full w-full object-cover"
                  />
                ) : null}
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between gap-2 text-white">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {m.avatarUrl ? (
                      <img
                        src={m.avatarUrl}
                        alt={m.name}
                        width={36}
                        height={36}
                        loading="lazy"
                        decoding="async"
                        className="h-9 w-9 shrink-0 rounded-full border border-white/40 object-cover"
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/40 bg-black/50 text-xs font-semibold">
                        {m.name.slice(0, 1)}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{m.name}</p>
                      <p className="truncate text-[11px] text-white/75">{m.bio}</p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-[4px] bg-white/15 px-2 py-0.5 text-[11px] tabular-nums backdrop-blur-sm">
                    {m.videosCount} 部
                  </span>
                </div>
              </div>
              <div
                className="flex items-center justify-between px-4 py-3 text-xs tabular-nums"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span>
                  累计播放 <strong style={{ color: 'var(--text)' }}>{formatCompactCount(m.totalViews)}</strong>
                </span>
                <span>代表片长 {m.latestDuration}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
