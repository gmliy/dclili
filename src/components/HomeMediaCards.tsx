import { ArrowRight, Crown, Film, Images, Play } from 'lucide-react'
import Link from 'next/link'

import { AccessBadge, formatCompactCount } from '@/components/ContentCards'
import { WatchLaterButton } from '@/components/WatchLaterButton'
import {
  extractCategories,
  formatDate,
  getDisplayName,
  getMediaAlt,
  getMediaUrl,
  hasVipAccess,
  resolveAccessLevel,
} from '@/lib/payload'
import type { Category, Gallery, User, Video } from '@/payload-types'

export type HeroCompanionItem = {
  key: string
  kind: 'gallery' | 'video'
  href: string
  title: string
  categoryName?: string
  imageUrl: string | null
  imageLargeUrl?: string | null
  imageAlt: string
  badge: string
}

export function HomeSectionHeader({
  title,
  meta,
  href,
  actionLabel = '查看全部',
  bordered = true,
}: {
  title: string
  meta?: string
  href?: string
  actionLabel?: string
  bordered?: boolean
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 ${
        bordered ? 'border-t pt-7 sm:pt-9' : ''
      }`}
      style={bordered ? { borderColor: 'var(--border)' } : undefined}
    >
      <div className="flex min-w-0 items-baseline gap-2.5">
        <h2 className="text-[18px] font-semibold tracking-[-0.02em] sm:text-[21px]" style={{ color: 'var(--text)' }}>
          {title}
        </h2>
        {meta ? (
          <span
            className="tabular-nums hidden text-[12px] sm:inline"
            style={{ color: 'var(--text-muted)' }}
          >
            {meta}
          </span>
        ) : null}
      </div>

      {href ? (
        <Link
          prefetch={false}
          href={href}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1 text-[13px] transition-colors hover:text-[var(--text)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>{actionLabel}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      ) : null}
    </div>
  )
}

export function HomeCategoryNav({
  categories,
  activeCategory,
  catCountMap,
}: {
  categories: Category[]
  activeCategory?: string
  catCountMap: Map<number, number>
}) {
  if (categories.length === 0) return null

  return (
    <nav
      aria-label="分类筛选"
      className="scroll-hint-x flex items-center gap-1 overflow-x-auto border-b"
      style={{ borderColor: 'var(--border)' }}
    >
      <Link
        prefetch={false}
        href="/"
        aria-current={!activeCategory ? 'true' : undefined}
        className={`relative inline-flex min-h-[42px] shrink-0 items-center px-3 text-[13.5px] transition-colors ${
          !activeCategory
            ? 'font-semibold text-[var(--text)]'
            : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
        }`}
      >
        <span>全部</span>
        {!activeCategory && (
          <span
            aria-hidden="true"
            className="absolute inset-x-2.5 bottom-0 h-[2px]"
            style={{ backgroundColor: 'var(--text)' }}
          />
        )}
      </Link>

      {categories.map((cat) => {
        const active = activeCategory === cat.slug
        const total = catCountMap.get(cat.id)
        return (
          <Link
            prefetch={false}
            key={cat.id}
            href={`/?category=${encodeURIComponent(cat.slug)}`}
            aria-current={active ? 'true' : undefined}
            className={`relative inline-flex min-h-[42px] shrink-0 items-center gap-1.5 px-3 text-[13.5px] transition-colors ${
              active
                ? 'font-semibold text-[var(--text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            <span>{cat.name}</span>
            {typeof total === 'number' && total > 0 && (
              <span
                className="tabular-nums text-[11px]"
                style={{ color: active ? 'var(--text-secondary)' : 'var(--text-muted)' }}
              >
                {total}
              </span>
            )}
            {active && (
              <span
                aria-hidden="true"
                className="absolute inset-x-2.5 bottom-0 h-[2px]"
                style={{ backgroundColor: 'var(--text)' }}
              />
            )}
          </Link>
        )
      })}
    </nav>
  )
}

export function HomeHeroSection({
  leadVideo,
  fallbackLeadGallery,
  spotlightGalleryMedia,
  companions,
}: {
  leadVideo: Video | null
  fallbackLeadGallery: Gallery | null
  spotlightGalleryMedia: Gallery['coverImage'] | null
  companions: HeroCompanionItem[]
}) {
  if (!leadVideo && !fallbackLeadGallery) return null

  const hasCompanions = companions.length > 0

  return (
    <section
      data-testid="home-hero"
      aria-label="精选内容"
      className="grid grid-cols-1 gap-2.5 sm:gap-3.5 lg:grid-cols-12 lg:gap-4"
    >
      {/* 主推视觉：桌面左 7 列与右侧共享固定高度；平板 768–1023px 全宽 16:9 展示，避免右侧双联竖卡被压窄 */}
      <div className={hasCompanions ? 'lg:col-span-7' : 'lg:col-span-12'}>
        {leadVideo ? (
          <Link
            prefetch={false}
            href={`/videos/${encodeURIComponent(leadVideo.slug)}`}
            data-testid="home-hero-lead"
            className="group relative block aspect-[16/10] w-full overflow-hidden rounded-[8px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08] md:aspect-[16/9] lg:aspect-auto lg:h-[480px] xl:h-[510px]"
            style={{ backgroundColor: 'var(--surface-muted)' }}
          >
            {(() => {
              const largeUrl = getMediaUrl(leadVideo.coverImage, 'large')
              const cardUrl = getMediaUrl(leadVideo.coverImage, 'card')
              const src = largeUrl || cardUrl
              if (!src) {
                return (
                  <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
                    <Film className="h-10 w-10 opacity-30" />
                  </div>
                )
              }
              const srcSet =
                cardUrl && largeUrl && cardUrl !== largeUrl
                  ? `${cardUrl} 720w, ${largeUrl} 1440w`
                  : undefined
              return (
                <img
                  src={src}
                  srcSet={srcSet}
                  sizes={srcSet ? '(max-width: 768px) 100vw, 58vw' : undefined}
                  alt={getMediaAlt(leadVideo.coverImage, leadVideo.title)}
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  className="media-zoom h-full w-full object-cover object-top"
                />
              )
            })()}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/70 via-black/25 to-transparent sm:h-28" />

            <div className="absolute left-3 top-3 flex items-center gap-1.5">
              <AccessBadge doc={leadVideo} />
              {leadVideo.quality && (
                <span className="rounded-[4px] bg-black/65 px-1.5 py-0.5 text-[10.5px] font-medium text-white">
                  {leadVideo.quality}
                </span>
              )}
            </div>

            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 px-3.5 py-3 sm:px-5 sm:py-4 lg:px-6 lg:py-5">
              <h1
                title={leadVideo.title}
                className="min-w-0 truncate tabular-nums text-[16px] font-semibold leading-snug tracking-[-0.015em] text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] sm:text-[20px] lg:text-[22px]"
              >
                {leadVideo.title}
              </h1>

              <span className="tabular-nums inline-flex shrink-0 items-center gap-1 rounded-[4px] bg-black/75 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-[2px]">
                <Play className="h-2.5 w-2.5 fill-current" />
                <span>{leadVideo.duration || '视频'}</span>
              </span>
            </div>
          </Link>
        ) : fallbackLeadGallery ? (
          <Link
            prefetch={false}
            href={`/photos/${encodeURIComponent(fallbackLeadGallery.slug)}`}
            data-testid="home-hero-lead"
            className="group relative block aspect-[4/5] w-full overflow-hidden rounded-[8px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08] md:aspect-[16/10] lg:aspect-auto lg:h-[480px] xl:h-[510px]"
            style={{ backgroundColor: 'var(--surface-muted)' }}
          >
            {(() => {
              const largeUrl = getMediaUrl(spotlightGalleryMedia, 'large')
              const cardUrl = getMediaUrl(spotlightGalleryMedia, 'card')
              const src = largeUrl || cardUrl
              if (!src) {
                return (
                  <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
                    <Images className="h-10 w-10 opacity-30" />
                  </div>
                )
              }
              const srcSet =
                cardUrl && largeUrl && cardUrl !== largeUrl
                  ? `${cardUrl} 720w, ${largeUrl} 1440w`
                  : undefined
              return (
                <img
                  src={src}
                  srcSet={srcSet}
                  sizes={srcSet ? '(max-width: 768px) 100vw, 58vw' : undefined}
                  alt={getMediaAlt(spotlightGalleryMedia, fallbackLeadGallery.title)}
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  className="media-zoom h-full w-full object-cover object-top"
                />
              )
            })()}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/70 via-black/25 to-transparent sm:h-28" />

            <div className="absolute left-3 top-3">
              <AccessBadge doc={fallbackLeadGallery} />
            </div>

            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 px-3.5 py-3 sm:px-5 sm:py-4 lg:px-6 lg:py-5">
              <h1
                title={fallbackLeadGallery.title}
                className="min-w-0 truncate tabular-nums text-[16px] font-semibold leading-snug tracking-[-0.015em] text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] sm:text-[20px] lg:text-[22px]"
              >
                {fallbackLeadGallery.title}
              </h1>
              <span className="tabular-nums inline-flex shrink-0 items-center gap-1 rounded-[4px] bg-black/75 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-[2px]">
                <Images className="h-2.5 w-2.5" />
                <span>{fallbackLeadGallery.imageCount ?? fallbackLeadGallery.images?.length ?? 0}P</span>
              </span>
            </div>
          </Link>
        ) : null}
      </div>

      {/* 右侧双联精选（方案 A 图文分离）：桌面右 5 列总高度与左侧主推齐平，图片仅保留右下角极简张数角标 */}
      {hasCompanions && (
        <div
          className={`grid gap-2.5 sm:gap-3.5 lg:col-span-5 lg:h-[480px] lg:gap-3 xl:h-[510px] ${
            companions.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {companions.map((item) => (
            <Link
              key={item.key}
              prefetch={false}
              href={item.href}
              data-testid="home-hero-companion"
              className="group flex min-h-0 min-w-0 flex-col cursor-pointer transition-opacity active:opacity-80"
            >
              <div
                data-testid="home-hero-companion-media"
                className="relative aspect-[3/4] w-full overflow-hidden rounded-[8px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08] md:aspect-[4/5] lg:aspect-auto lg:min-h-0 lg:flex-1"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    srcSet={
                      item.imageLargeUrl && item.imageLargeUrl !== item.imageUrl
                        ? `${item.imageUrl} 720w, ${item.imageLargeUrl} 1440w`
                        : undefined
                    }
                    sizes="(max-width: 1024px) 50vw, 280px"
                    alt={item.imageAlt}
                    loading="eager"
                    decoding="async"
                    className="media-zoom h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
                    {item.kind === 'video' ? (
                      <Film className="h-7 w-7 opacity-30" />
                    ) : (
                      <Images className="h-7 w-7 opacity-30" />
                    )}
                  </div>
                )}

                <span
                  data-testid="home-hero-companion-badge"
                  className="tabular-nums absolute bottom-2 right-2 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[10px] font-medium leading-none text-white"
                >
                  {item.badge}
                </span>
              </div>

              <div data-testid="home-hero-companion-body" className="min-w-0 shrink-0 space-y-0.5 pt-2">
                <h2
                  title={item.title}
                  data-testid="card-title"
                  className="truncate tabular-nums text-[13px] font-medium leading-[1.35] transition-opacity group-hover:opacity-75 sm:text-[13.5px]"
                  style={{ color: 'var(--text)' }}
                >
                  {item.title}
                </h2>
                <p className="truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  {item.categoryName || (item.kind === 'video' ? '视频' : '写真')}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

export function HomeVideoCard({
  video,
  variant = 'grid',
  sizes,
}: {
  video: Video
  variant?: 'featured' | 'grid'
  sizes?: string
}) {
  const thumbCoverUrl = getMediaUrl(video.coverImage, 'thumbnail')
  const cardCoverUrl = getMediaUrl(video.coverImage, 'card')
  const largeCoverUrl = getMediaUrl(video.coverImage, 'large')
  const coverUrl =
    variant === 'featured' ? largeCoverUrl || cardCoverUrl : cardCoverUrl || thumbCoverUrl
  const srcSet =
    variant === 'featured'
      ? cardCoverUrl && largeCoverUrl && cardCoverUrl !== largeCoverUrl
        ? `${cardCoverUrl} 720w, ${largeCoverUrl} 1440w`
        : undefined
      : thumbCoverUrl && cardCoverUrl && thumbCoverUrl !== cardCoverUrl
        ? `${thumbCoverUrl} 480w, ${cardCoverUrl} 720w`
        : undefined
  const categories = extractCategories(video.categories)
  const isFeatured = variant === 'featured'

  return (
    <div className="group relative min-w-0">
      <div className="absolute right-2 top-2 z-10 hidden transition-opacity md:block md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
        <WatchLaterButton targetType="videos" targetId={video.id} />
      </div>

      <Link
        prefetch={false}
        href={`/videos/${encodeURIComponent(video.slug)}`}
        className="block cursor-pointer transition-opacity active:opacity-80"
      >
        <div
          className="relative aspect-video w-full overflow-hidden rounded-[8px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08]"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={srcSet}
              sizes={
                srcSet
                  ? sizes ||
                    (isFeatured
                      ? '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw'
                      : '(max-width: 768px) 50vw, 25vw')
                  : undefined
              }
              alt={getMediaAlt(video.coverImage, video.title)}
              loading="lazy"
              decoding="async"
              className="media-zoom h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <Film className="h-8 w-8 opacity-35" />
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/60 via-black/15 to-transparent" />

          <div className="absolute left-2 top-2 flex items-center gap-1.5">
            <AccessBadge doc={video} compact={!isFeatured} />
          </div>

          {/* 去掉居中大圆播放浮层，在右下角保留清晰简洁的视频时长/标识 */}
          <span className="tabular-nums absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-[4px] bg-black/75 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-white">
            <Play className="h-2.5 w-2.5 fill-current" />
            <span>{video.duration || '视频'}</span>
          </span>
        </div>

        <div className={`min-w-0 ${isFeatured ? 'pt-2.5 space-y-1' : 'pt-2 space-y-1'}`}>
          <h3
            title={video.title}
            data-testid="card-title"
            className={`truncate tabular-nums font-medium tracking-[-0.01em] transition-opacity group-hover:opacity-75 ${
              isFeatured
                ? 'text-[14px] leading-[1.35] sm:text-[15px]'
                : 'text-[13px] leading-[1.35] sm:text-[13.5px]'
            }`}
            style={{ color: 'var(--text)' }}
          >
            {video.title}
          </h3>

          <div
            className="flex items-center gap-x-1.5 overflow-hidden whitespace-nowrap text-[11.5px] sm:text-[12px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span className="min-w-0 truncate">{categories[0]?.name || '视频'}</span>
            {(video.viewCount ?? 0) > 0 && (
              <>
                <span aria-hidden="true" className="shrink-0">·</span>
                <span className="tabular-nums shrink-0">{formatCompactCount(video.viewCount ?? 0)} 播放</span>
              </>
            )}
            {isFeatured && (
              <>
                <span aria-hidden="true" className="shrink-0">·</span>
                <span className="tabular-nums shrink-0">{formatDate(video.publishedAt || video.createdAt)}</span>
              </>
            )}
          </div>
        </div>
      </Link>
    </div>
  )
}

function resolveGalleryCover(gallery: Gallery) {
  const accessLevel = resolveAccessLevel(gallery)
  const allowFallbackPreview =
    accessLevel === 'public' || Number(gallery.freePreviewCount ?? 2) > 0
  const firstImage = allowFallbackPreview ? gallery.images?.[0]?.image : null
  const coverMedia = gallery.coverImage || firstImage
  const largeUrl = getMediaUrl(coverMedia, 'large')
  const cardUrl = getMediaUrl(coverMedia, 'card')
  const thumbUrl = getMediaUrl(coverMedia, 'thumbnail')
  const count =
    typeof gallery.imageCount === 'number' && gallery.imageCount > 0
      ? gallery.imageCount
      : gallery.images?.length ?? 0
  return { coverMedia, largeUrl, cardUrl, thumbUrl, count }
}

export function HomePhotoFeature({ galleries }: { galleries: Gallery[] }) {
  if (galleries.length === 0) return null

  const [lead, ...rest] = galleries
  const useSpreadLayout = galleries.length >= 5

  if (!useSpreadLayout) {
    return (
      <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:gap-x-4 lg:grid-cols-4">
        {galleries.map((gallery) => (
          <HomePortraitTile key={`hot-fb-${gallery.id}`} gallery={gallery} />
        ))}
      </div>
    )
  }

  const leadInfo = resolveGalleryCover(lead)
  const leadSrc = leadInfo.cardUrl || leadInfo.largeUrl || leadInfo.thumbUrl
  const leadSrcSet =
    leadInfo.cardUrl && leadInfo.largeUrl && leadInfo.cardUrl !== leadInfo.largeUrl
      ? `${leadInfo.cardUrl} 720w, ${leadInfo.largeUrl} 1440w`
      : undefined
  const leadCategories = extractCategories(lead.categories)

  return (
    <div
      data-testid="home-photo-feature"
      className="grid grid-cols-1 gap-3 md:grid-cols-12 md:gap-3.5"
    >
      {/* 左侧主推人像画报（严格压低至不超过首屏 Hero 高度，稳住首屏主视觉重心） */}
      <div className="md:col-span-5">
        <Link
          prefetch={false}
          href={`/photos/${encodeURIComponent(lead.slug)}`}
          className="group relative block aspect-[4/3] w-full overflow-hidden rounded-[8px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08] md:aspect-auto md:h-[456px] xl:h-[484px]"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {leadSrc ? (
            <img
              src={leadSrc}
              srcSet={leadSrcSet}
              sizes="(max-width: 768px) 100vw, 560px"
              alt={getMediaAlt(leadInfo.coverMedia, lead.title)}
              loading="lazy"
              decoding="async"
              className="media-zoom h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <Images className="h-9 w-9 opacity-30" />
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />

          <div className="absolute left-3 top-3">
            <AccessBadge doc={lead} />
          </div>

          <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 sm:p-5">
            <div className="min-w-0 space-y-1">
              <p className="text-[11.5px] text-white/80">
                {leadCategories[0]?.name || '热门写真'}
                {(lead.viewCount ?? 0) > 0 && ` · ${formatCompactCount(lead.viewCount ?? 0)} 浏览`}
              </p>
              <h3
                title={lead.title}
                data-testid="card-title"
                className="truncate tabular-nums text-[15px] font-semibold leading-[1.35] text-white sm:text-[17px]"
              >
                {lead.title}
              </h3>
            </div>
            {leadInfo.count > 0 && (
              <span className="tabular-nums inline-flex shrink-0 items-center gap-1 rounded-[4px] bg-black/75 px-2 py-0.5 text-[11px] font-medium text-white">
                <Images className="h-2.5 w-2.5" />
                <span>{leadInfo.count}P</span>
              </span>
            )}
          </div>
        </Link>
      </div>

      {/* 右侧 2×2 紧凑写真矩阵：总高度与左侧严格齐平且不超过首屏 Hero */}
      <div className="grid grid-cols-2 gap-3 md:col-span-7">
        {rest.slice(0, 4).map((gallery) => {
          const info = resolveGalleryCover(gallery)
          const coverUrl = info.cardUrl || info.thumbUrl
          const srcSet =
            info.thumbUrl && info.cardUrl && info.thumbUrl !== info.cardUrl
              ? `${info.thumbUrl} 480w, ${info.cardUrl} 720w`
              : undefined
          return (
            <div key={`hot-tile-${gallery.id}`} className="group relative">
              <div className="absolute right-2 top-2 z-10 hidden transition-opacity md:block md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
                <WatchLaterButton targetType="galleries" targetId={gallery.id} />
              </div>
              <Link
                prefetch={false}
                href={`/photos/${encodeURIComponent(gallery.slug)}`}
                className="relative block aspect-[4/3] w-full overflow-hidden rounded-[8px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08] md:aspect-auto md:h-[222px] xl:h-[236px]"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    srcSet={srcSet}
                    sizes={srcSet ? '(max-width: 768px) 50vw, 28vw' : undefined}
                    alt={getMediaAlt(info.coverMedia, gallery.title)}
                    loading="lazy"
                    decoding="async"
                    className="media-zoom h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
                    <Images className="h-7 w-7 opacity-30" />
                  </div>
                )}

                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />

                <div className="absolute left-2 top-2 flex items-center gap-1.5">
                  <AccessBadge doc={gallery} compact />
                </div>

                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 p-2.5 sm:p-3">
                  <h3
                    title={gallery.title}
                    data-testid="card-title"
                    className="min-w-0 flex-1 truncate tabular-nums text-[12.5px] font-medium leading-[1.35] text-white sm:text-[13px]"
                  >
                    {gallery.title}
                  </h3>
                  {info.count > 0 && (
                    <span className="tabular-nums shrink-0 rounded-[4px] bg-black/75 px-1.5 py-0.5 text-[10px] font-medium leading-none text-white">
                      {info.count}P
                    </span>
                  )}
                </div>
              </Link>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function HomePortraitTile({
  gallery,
  aspectClass = 'aspect-[2/3]',
}: {
  gallery: Gallery
  aspectClass?: string
}) {
  const { coverMedia, cardUrl, thumbUrl, count } = resolveGalleryCover(gallery)
  const coverUrl = cardUrl || thumbUrl
  const srcSet =
    thumbUrl && cardUrl && thumbUrl !== cardUrl ? `${thumbUrl} 480w, ${cardUrl} 720w` : undefined

  return (
    <div className="group relative min-w-0">
      <div className="absolute right-2 top-2 z-10 hidden transition-opacity md:block md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
        <WatchLaterButton targetType="galleries" targetId={gallery.id} />
      </div>

      <Link
        prefetch={false}
        href={`/photos/${encodeURIComponent(gallery.slug)}`}
        className="block cursor-pointer transition-opacity active:opacity-80"
      >
        <div
          className={`relative w-full overflow-hidden rounded-[8px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08] ${aspectClass}`}
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={srcSet}
              sizes={srcSet ? '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw' : undefined}
              alt={getMediaAlt(coverMedia, gallery.title)}
              loading="lazy"
              decoding="async"
              className="media-zoom h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <Images className="h-7 w-7 opacity-30" />
            </div>
          )}

          <div className="absolute left-2 top-2 flex items-center gap-1.5">
            <AccessBadge doc={gallery} compact />
          </div>

          {count > 0 && (
            <span className="tabular-nums absolute bottom-2 right-2 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[10px] font-medium leading-none text-white">
              {count}P
            </span>
          )}
        </div>

        <div className="min-w-0 pt-2">
          <h3
            title={gallery.title}
            data-testid="card-title"
            className="truncate tabular-nums text-[13px] font-medium leading-[1.35] transition-opacity group-hover:opacity-75 sm:text-[13.5px]"
            style={{ color: 'var(--text)' }}
          >
            {gallery.title}
          </h3>
        </div>
      </Link>
    </div>
  )
}

export function HomeCreatorRow({ creator }: { creator: User }) {
  const name = getDisplayName(creator)
  const avatarUrl = getMediaUrl(creator.avatar, 'thumbnail')
  const isVip = hasVipAccess(creator)

  return (
    <Link
      prefetch={false}
      href={`/r/${creator.id}`}
      className="group flex min-h-[56px] items-center justify-between gap-3 border-b py-3 transition-colors first:pt-0 last:border-b-0 last:pb-0 hover:opacity-80"
      style={{ borderColor: 'var(--border)' }}
    >
      <div className="flex min-w-0 items-center gap-3">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={name}
            width={38}
            height={38}
            loading="lazy"
            decoding="async"
            className="h-[38px] w-[38px] shrink-0 rounded-full border object-cover"
            style={{ borderColor: 'var(--border)' }}
          />
        ) : (
          <span
            className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full text-[13px] font-semibold"
            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }}
          >
            {name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[14px] font-medium" style={{ color: 'var(--text)' }}>
              {name}
            </span>
            {isVip && <Crown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--vip-text)' }} />}
          </div>
          <p className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
            {creator.bio || (creator.role === 'admin' ? '官方编辑' : '内容创作者')}
          </p>
        </div>
      </div>

      <span className="tabular-nums shrink-0 text-[12px]" style={{ color: 'var(--text-muted)' }}>
        {formatCompactCount(creator.followersCount ?? 0)} 粉丝
      </span>
    </Link>
  )
}
