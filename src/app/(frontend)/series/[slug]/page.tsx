import { BookOpen, Film, Images, Layers } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'

import { Breadcrumb } from '@/components/Breadcrumb'
import { ArticleCard, GalleryCard, VideoCard } from '@/components/ContentCards'
import { EmptyState } from '@/components/EmptyState'
import { SeriesShareButton } from '@/components/SeriesShareButton'
import { preloadChannelFirstLcp, preloadPublicImage } from '@/lib/lcpPreload'
import { getMediaUrl, getServerUrl, getSiteSettings, safeDecodeSlug } from '@/lib/payload'
import { fetchSeriesBySlug } from '@/lib/series'
import { buildCollectionPageJsonLd, buildPageMetadata, isProtectedMediaDoc, isProtectedMediaUrl } from '@/lib/seo'

export const dynamic = 'force-dynamic'

const getCachedSeriesDetail = cache(async (rawSlug: string) => {
  const decoded = safeDecodeSlug(rawSlug)
  if (!decoded) return null
  return fetchSeriesBySlug(decoded)
})

type SeriesDetailProps = {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: SeriesDetailProps): Promise<Metadata> {
  const { slug } = await params
  const [data, settings] = await Promise.all([getCachedSeriesDetail(slug), getSiteSettings()])
  if (!data) notFound()
  return buildPageMetadata({
    title: data.series.seoTitle?.trim() || `${data.series.title} · 专题合集`,
    description:
      data.series.seoDescription?.trim() ||
      data.series.description?.trim() ||
      settings.seoDefaultDescription?.trim() ||
      `浏览专题合集「${data.series.title}」收录的全部精选视频、图集与精选文章。`,
    path: `/series/${encodeURIComponent(data.series.slug)}`,
    image: data.series.coverImage,
    noindex: data.series.noIndex === true,
    follow: true,
    settings,
  })
}

export default async function SeriesDetailPage({ params }: SeriesDetailProps) {
  const { slug } = await params
  const [data, settings] = await Promise.all([getCachedSeriesDetail(slug), getSiteSettings()])
  if (!data) notFound()

  const { series, videos, galleries, articles } = data
  const totalCount = videos.length + galleries.length + articles.length
  const coverLargeUrl = getMediaUrl(series.coverImage, 'large')
  const coverCardUrl = getMediaUrl(series.coverImage, 'card')
  const coverUrl = coverLargeUrl || coverCardUrl
  const coverMediaObj =
    typeof series.coverImage === 'object' && series.coverImage !== null ? series.coverImage : null
  const isProtectedCover = isProtectedMediaUrl(coverUrl) || isProtectedMediaDoc(coverMediaObj)
  const publicCoverUrl = isProtectedCover ? null : coverUrl
  const coverSrcSet =
    coverCardUrl && coverLargeUrl && coverCardUrl !== coverLargeUrl
      ? `${coverCardUrl} 720w, ${coverLargeUrl} 1440w`
      : undefined
  if (publicCoverUrl) {
    preloadPublicImage(publicCoverUrl, {
      imageSrcSet: coverSrcSet,
      imageSizes: coverSrcSet ? '(max-width: 1024px) 100vw, 42vw' : undefined,
    })
  } else {
    preloadChannelFirstLcp({
      video: videos[0],
      gallery: videos.length === 0 ? galleries[0] : undefined,
      article: videos.length === 0 && galleries.length === 0 ? articles[0] : undefined,
    })
  }

  const serverUrl = getServerUrl()
  const seriesPath = `/series/${encodeURIComponent(series.slug)}`
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: series.title,
    description: series.description || `浏览专题合集「${series.title}」收录的全部精选内容`,
    path: seriesPath,
    image: publicCoverUrl,
    items: [
      ...videos.map((v) => ({ name: v.title, path: `/videos/${encodeURIComponent(v.slug)}` })),
      ...galleries.map((g) => ({ name: g.title, path: `/photos/${encodeURIComponent(g.slug)}` })),
      ...articles.map((a) => ({ name: a.title, path: `/articles/${encodeURIComponent(a.slug)}` })),
    ],
    baseUrl: serverUrl,
  })

  return (
    <div className="space-y-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(collectionJsonLd).replace(/</g, '\\u003c'),
        }}
      />
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          { label: '专题合集', href: '/series' },
          { label: series.title },
        ]}
        mobileItems={[
          { label: '首页', href: '/' },
          { label: '专题合集', href: '/series' },
        ]}
        currentPath={seriesPath}
        className="-mb-6"
      />

      {/* 专题头图与简介 */}
      <section
        className="grid grid-cols-1 gap-6 border-b pb-8 lg:grid-cols-12 lg:items-center"
        style={{ borderColor: 'var(--border)' }}
      >
        {coverUrl && (
          <div
            className="overflow-hidden rounded-[8px] border lg:col-span-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-muted)' }}
          >
            <img
              src={coverUrl}
              srcSet={coverSrcSet}
              sizes={coverSrcSet ? '(max-width: 1024px) 100vw, 42vw' : undefined}
              alt={series.title}
              loading="eager"
              fetchPriority="high"
              decoding="async"
              className="aspect-[16/10] w-full object-cover"
            />
          </div>
        )}
        <div className={coverUrl ? 'space-y-3 lg:col-span-7' : 'space-y-3 lg:col-span-12'}>
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span
              className="inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }}
            >
              <Layers className="h-3 w-3" />
              专题合集
            </span>
            <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
              共收录 {totalCount} 篇内容
            </span>
          </div>
          <h1 className="page-title">{series.title}</h1>
          {series.description && (
            <p className="whitespace-pre-line text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {series.description}
            </p>
          )}
          <div className="pt-1">
            <SeriesShareButton
              seriesId={series.id}
              title={series.title}
              coverUrl={publicCoverUrl}
              siteName={settings.siteName}
              twitterHandle={settings.twitterHandle}
            />
          </div>
        </div>
      </section>

      {totalCount === 0 ? (
        <EmptyState
          title="该专题暂未收录已发布内容"
          description="内容正在整理发布中，敬请期待。"
          actionLabel="浏览其他专题"
          actionHref="/series"
        />
      ) : (
        <div className="space-y-12">
          {videos.length > 0 && (
            <section className="space-y-4">
              <h2 className="flex items-center gap-2 text-base font-semibold" style={{ color: 'var(--text)' }}>
                <Film className="h-4 w-4" />
                <span>专题视频 ({videos.length})</span>
              </h2>
              <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
                {videos.map((v, idx) => (
                  <VideoCard key={v.id} video={v} priority={!coverUrl && idx === 0} eager={idx < 4} />
                ))}
              </div>
            </section>
          )}

          {galleries.length > 0 && (
            <section className={`${videos.length > 0 ? 'cv-auto ' : ''}space-y-4`}>
              <h2 className="flex items-center gap-2 text-base font-semibold" style={{ color: 'var(--text)' }}>
                <Images className="h-4 w-4" />
                <span>专题图集 / 写真 ({galleries.length})</span>
              </h2>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {galleries.map((g, idx) => (
                  <GalleryCard key={g.id} gallery={g} priority={!coverUrl && videos.length === 0 && idx === 0} eager={idx < 4} />
                ))}
              </div>
            </section>
          )}

          {articles.length > 0 && (
            <section className={`${videos.length > 0 || galleries.length > 0 ? 'cv-auto ' : ''}space-y-4`}>
              <h2 className="flex items-center gap-2 text-base font-semibold" style={{ color: 'var(--text)' }}>
                <BookOpen className="h-4 w-4" />
                <span>专题专栏 ({articles.length})</span>
              </h2>
              <div className="max-w-4xl">
                {articles.map((a, idx) => (
                  <ArticleCard
                    key={a.id}
                    article={a}
                    layout="row"
                    priority={!coverUrl && videos.length === 0 && galleries.length === 0 && idx === 0}
                    eager={!coverUrl && videos.length === 0 && galleries.length === 0 && idx > 0 && idx < 3}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
