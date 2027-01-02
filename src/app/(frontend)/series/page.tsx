import { Layers, Star } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { preloadPublicImage } from '@/lib/lcpPreload'

import { Breadcrumb } from '@/components/Breadcrumb'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { fetchPublishedSeriesList } from '@/lib/series'
import { getServerUrl, getSiteSettings } from '@/lib/payload'
import { buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const title = settings.seoSeriesTitle?.trim() || '专题合集'
  const description =
    settings.seoSeriesDescription?.trim() ||
    '精选主题策划与独家系列合集，一站式连看同系列高清视频、写真套图与深度专栏。'
  return buildPageMetadata({
    title,
    description,
    path: '/series',
    settings,
  })
}

export default async function SeriesListPage() {
  const [seriesList, settings] = await Promise.all([fetchPublishedSeriesList(36), getSiteSettings()])
  preloadPublicImage(seriesList[0]?.coverUrl)

  const baseUrl = getServerUrl()
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: settings.seoSeriesTitle?.trim() || '专题合集',
    description:
      settings.seoSeriesDescription?.trim() ||
      '精心策划的主题合集，串联相关视频、图集与精选文章',
    path: '/series',
    items: seriesList.map((item) => ({ name: item.title, path: `/series/${encodeURIComponent(item.slug)}` })),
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
          { label: '专题合集' },
        ]}
        currentPath="/series"
        className="-mb-4"
      />
      <PageHeader
        title="专题合集"
        description="按主题精心策展的独家系列，支持跨视频、写真与专栏连贯浏览"
        meta={
          <span className="tabular-nums text-[13px]" style={{ color: 'var(--text-muted)' }}>
            共 {seriesList.length} 个专题
          </span>
        }
      />

      {seriesList.length === 0 ? (
        <EmptyState
          title="暂无已发布的专题合集"
          description="管理员可在后台「专题合集」中创建并关联视频、图集或文章，发布后将自动展示在此处。"
          actionLabel="去探索广场"
          actionHref="/explore"
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {seriesList.map((item, idx) => (
            <Link
              key={item.id}
              prefetch={false}
              href={`/series/${encodeURIComponent(item.slug)}`}
              className="card-interactive group flex flex-col overflow-hidden"
            >
              <div
                className="relative aspect-[16/10] w-full overflow-hidden"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                {item.coverUrl ? (
                  <img
                    src={item.coverUrl}
                    alt={item.title}
                    loading={idx < 3 ? 'eager' : 'lazy'}
                    fetchPriority={idx === 0 ? 'high' : undefined}
                    decoding="async"
                    className="media-zoom h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
                    <Layers className="h-9 w-9 opacity-30" />
                  </div>
                )}
                {item.featured && (
                  <span
                    className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
                  >
                    <Star className="h-3 w-3" />
                    精选专题
                  </span>
                )}
                <span className="tabular-nums absolute bottom-2.5 right-2.5 rounded-[4px] bg-black/75 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-[2px]">
                  共 {item.totalCount} 篇内容
                </span>
              </div>

              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <h2
                    className="line-clamp-1 text-base font-semibold tracking-tight transition-opacity group-hover:opacity-75"
                    style={{ color: 'var(--text)' }}
                  >
                    {item.title}
                  </h2>
                  {item.description && (
                    <p
                      className="mt-1.5 line-clamp-2 text-xs leading-relaxed"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {item.description}
                    </p>
                  )}
                </div>

                <div
                  className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3 text-[11px]"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                >
                  {item.videoCount > 0 && <span className="tabular-nums">{item.videoCount} 部视频</span>}
                  {item.galleryCount > 0 && <span className="tabular-nums">{item.galleryCount} 套图集</span>}
                  {item.articleCount > 0 && <span className="tabular-nums">{item.articleCount} 篇文章</span>}
                  {item.totalCount === 0 && <span>筹备更新中</span>}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
