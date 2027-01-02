import { Crown, Eye, FileText, Film, Images, Lock, Play } from 'lucide-react'
import Link from 'next/link'

import { WatchLaterButton } from '@/components/WatchLaterButton'

import {
  extractCategories,
  formatDate,
  getDisplayName,
  getMediaAlt,
  getMediaUrl,
  resolveAccessLevel,
} from '@/lib/payload'
import type { Article, Gallery, User, Video } from '@/payload-types'

export function formatCompactCount(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return String(n)
}

export function AccessBadge({
  doc,
  compact = false,
}: {
  doc: { accessLevel?: 'public' | 'login' | 'vip' | null; isVip?: boolean | null }
  compact?: boolean
}) {
  const level = resolveAccessLevel(doc)
  if (level === 'vip') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full font-semibold tracking-wide ${
          compact ? 'h-5 px-2 text-[10px]' : 'h-[22px] px-2.5 text-[11px]'
        }`}
        style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
      >
        {!compact && <Crown className="h-3 w-3" />}
        VIP
      </span>
    )
  }
  if (level === 'login') {
    return (
      <span className="glass-floating-dark inline-flex h-5 items-center gap-1 rounded-full px-2 text-[10px] font-medium">
        <Lock className="h-2.5 w-2.5" />
        登录可见
      </span>
    )
  }
  return null
}

export function VideoCard({
  video,
  variant = 'grid',
  priority = false,
  eager = false,
  sizes,
}: {
  video: Video
  variant?: 'grid' | 'compact' | 'featured'
  priority?: boolean
  eager?: boolean
  sizes?: string
}) {
  const thumbCoverUrl = getMediaUrl(video.coverImage, 'thumbnail')
  const cardCoverUrl = getMediaUrl(video.coverImage, 'card')
  const largeCoverUrl = getMediaUrl(video.coverImage, 'large')
  const coverUrl =
    variant === 'featured'
      ? largeCoverUrl || cardCoverUrl
      : variant === 'compact'
        ? thumbCoverUrl || cardCoverUrl
        : cardCoverUrl || thumbCoverUrl
  const featuredSrcSet =
    variant === 'featured' && cardCoverUrl && largeCoverUrl && cardCoverUrl !== largeCoverUrl
      ? `${cardCoverUrl} 720w, ${largeCoverUrl} 1440w`
      : undefined
  const thumbCardSrcSet =
    thumbCoverUrl && cardCoverUrl && thumbCoverUrl !== cardCoverUrl
      ? `${thumbCoverUrl} 480w, ${cardCoverUrl} 720w`
      : undefined
  const categories = extractCategories(video.categories)

  if (variant === 'compact') {
    return (
      <Link
        prefetch={false}
        href={`/videos/${encodeURIComponent(video.slug)}`}
        className="group -mx-1.5 flex cursor-pointer items-start gap-3 rounded-[10px] p-1.5 transition-colors hover:bg-[var(--surface-subtle)] active:opacity-75"
      >
        <div
          className="relative aspect-video w-[142px] shrink-0 overflow-hidden rounded-[8px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08] sm:w-[156px]"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={thumbCardSrcSet}
              sizes={thumbCardSrcSet ? '(max-width: 640px) 150px, 168px' : undefined}
              alt={getMediaAlt(video.coverImage, video.title)}
              loading="lazy"
              decoding="async"
              className="media-zoom h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <Film className="h-5 w-5 opacity-40" />
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />
          <div className="absolute left-1.5 top-1.5">
            <AccessBadge doc={video} compact />
          </div>
          {video.duration && (
            <span className="tabular-nums absolute bottom-1.5 right-1.5 text-[10.5px] font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]">
              {video.duration}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 py-0.5">
          <h3
            title={video.title}
            className="line-clamp-2 tabular-nums text-[13.5px] font-medium leading-[1.38] tracking-[-0.01em] transition-opacity group-hover:opacity-75"
            style={{ color: 'var(--text)' }}
          >
            {video.title}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            <span className="truncate">{categories[0]?.name || '视频'}</span>
            {(video.viewCount ?? 0) > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatCompactCount(video.viewCount ?? 0)} 播放</span>
              </>
            )}
          </div>
        </div>
      </Link>
    )
  }

  if (variant === 'featured') {
    return (
      <Link
        prefetch={false}
        href={`/videos/${encodeURIComponent(video.slug)}`}
        className="group block cursor-pointer transition-opacity active:opacity-75"
      >
        <div
          className="relative aspect-video w-full overflow-hidden rounded-[10px]"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={featuredSrcSet}
              sizes={featuredSrcSet ? (sizes || '(max-width: 768px) 100vw, 50vw') : undefined}
              alt={getMediaAlt(video.coverImage, video.title)}
              loading={priority || eager ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : undefined}
              decoding="async"
              className="media-zoom h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <Film className="h-9 w-9 opacity-35" />
            </div>
          )}

          <div className="absolute left-3 top-3 flex items-center gap-1.5">
            <AccessBadge doc={video} />
          </div>

          {video.duration && (
            <span className="tabular-nums absolute bottom-2.5 right-2.5 rounded-[5px] bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white">
              {video.duration}
            </span>
          )}

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <span className="glass-panel flex h-11 w-11 items-center justify-center rounded-full text-[var(--text)]">
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            </span>
          </div>
        </div>

        <div className="min-w-0 pt-2.5 pb-0.5 space-y-1">
          <h3
            title={video.title}
            data-testid="card-title"
            className="truncate tabular-nums text-[14px] font-medium leading-[1.35] tracking-tight transition-opacity group-hover:opacity-75 sm:text-[15px]"
            style={{ color: 'var(--text)' }}
          >
            {video.title}
          </h3>
          <div className="flex items-center gap-2 overflow-hidden whitespace-nowrap text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span className="min-w-0 truncate">{categories[0]?.name || '视频'}</span>
            {(video.viewCount ?? 0) > 0 && (
              <>
                <span aria-hidden="true" className="shrink-0">·</span>
                <span className="tabular-nums shrink-0">{formatCompactCount(video.viewCount ?? 0)} 播放</span>
              </>
            )}
            <span aria-hidden="true" className="shrink-0">·</span>
            <span className="tabular-nums shrink-0">{formatDate(video.publishedAt || video.createdAt)}</span>
          </div>
        </div>
      </Link>
    )
  }

  return (
    <div className="group relative min-w-0">
      <div className="absolute right-2 top-2 z-10 hidden transition-opacity md:block md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
        <WatchLaterButton targetType="videos" targetId={video.id} />
      </div>

      <Link
        prefetch={false}
        href={`/videos/${encodeURIComponent(video.slug)}`}
        className="block cursor-pointer transition-opacity active:opacity-75"
      >
        <div
          className="relative aspect-video w-full overflow-hidden rounded-[10px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08]"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={thumbCardSrcSet}
              sizes={thumbCardSrcSet ? '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw' : undefined}
              alt={getMediaAlt(video.coverImage, video.title)}
              loading={priority || eager ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : undefined}
              decoding="async"
              className="media-zoom h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <Film className="h-8 w-8 opacity-35" />
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-11 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />

          <div className="absolute left-2 top-2 flex items-center gap-1.5">
            <AccessBadge doc={video} compact />
          </div>

          {video.duration && (
            <span className="tabular-nums absolute bottom-1.5 right-2 text-[11px] font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]">
              {video.duration}
            </span>
          )}

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/12 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <span className="glass-panel flex h-10 w-10 items-center justify-center rounded-full text-[var(--text)]">
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            </span>
          </div>
        </div>

        <div className="min-w-0 pt-2.5 pb-0.5 space-y-1">
          <h3
            title={video.title}
            data-testid="card-title"
            className="truncate tabular-nums text-[13px] font-medium leading-[1.35] tracking-[-0.01em] transition-opacity group-hover:opacity-75 sm:text-[13.5px]"
            style={{ color: 'var(--text)' }}
          >
            {video.title}
          </h3>
          <div className="flex items-center justify-between gap-2 text-[11.5px] sm:text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span className="truncate tabular-nums">
              {categories[0]?.name || '视频'}
              {(video.viewCount ?? 0) > 0 && ` · ${formatCompactCount(video.viewCount ?? 0)} 播放`}
            </span>
          </div>
        </div>
      </Link>
    </div>
  )
}

export function GalleryCard({
  gallery,
  variant,
  priority = false,
  eager = false,
}: {
  gallery: Gallery
  variant?: 'photo' | 'portrait' | 'masonry'
  priority?: boolean
  eager?: boolean
}) {
  const isMasonry = variant === 'masonry'
  const isPortrait = (variant ?? gallery.galleryType) === 'portrait'
  const accessLevel = resolveAccessLevel(gallery)
  const allowFallbackPreview =
    accessLevel === 'public' || Number(gallery.freePreviewCount ?? 2) > 0
  const firstImage = allowFallbackPreview ? gallery.images?.[0]?.image : null
  const coverMediaObj =
    gallery.coverImage && typeof gallery.coverImage === 'object'
      ? gallery.coverImage
      : firstImage && typeof firstImage === 'object'
        ? firstImage
        : null
  const cardUrl = getMediaUrl(gallery.coverImage, 'card') || getMediaUrl(firstImage, 'card')
  const thumbUrl = getMediaUrl(gallery.coverImage, 'thumbnail') || getMediaUrl(firstImage, 'thumbnail')
  const coverUrl = cardUrl || thumbUrl
  const count =
    typeof gallery.imageCount === 'number' && gallery.imageCount > 0
      ? gallery.imageCount
      : gallery.images?.length ?? 0
  const intrinsicWidth = coverMediaObj?.sizes?.card?.width || coverMediaObj?.width || undefined
  const intrinsicHeight = coverMediaObj?.sizes?.card?.height || coverMediaObj?.height || undefined
  const masonryAspectRatio =
    isMasonry && intrinsicWidth && intrinsicHeight && intrinsicWidth > 0 && intrinsicHeight > 0
      ? `${intrinsicWidth} / ${intrinsicHeight}`
      : undefined

  /* 极简无框高画幅摄影卡片：2:3 经典人像比例，人物主体饱满，移动端无遮挡图标 */
  return (
    <div className="group relative min-w-0">
      <div className="absolute right-2 top-2 z-10 hidden transition-opacity md:block md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
        <WatchLaterButton targetType="galleries" targetId={gallery.id} />
      </div>

      <Link
        prefetch={false}
        href={`/photos/${encodeURIComponent(gallery.slug)}`}
        className="block cursor-pointer transition-opacity active:opacity-75"
      >
        <div
          className={`relative w-full overflow-hidden rounded-[10px] ${
            isMasonry ? '' : isPortrait ? 'aspect-[2/3]' : 'aspect-[3/4]'
          }`}
          style={{
            backgroundColor: 'var(--surface-muted)',
            ...(masonryAspectRatio ? { aspectRatio: masonryAspectRatio } : {}),
          }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={
                !isPortrait && !isMasonry && thumbUrl && cardUrl && thumbUrl !== cardUrl
                  ? `${thumbUrl} 480w, ${cardUrl} 720w`
                  : undefined
              }
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 260px"
              alt={getMediaAlt(gallery.coverImage || firstImage, gallery.title)}
              width={intrinsicWidth}
              height={intrinsicHeight}
              loading={priority || eager ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : undefined}
              decoding="async"
              className={`media-zoom block w-full ${isMasonry ? 'h-auto object-cover object-top' : 'h-full object-cover object-top'}`}
            />
          ) : (
            <div
              className="flex aspect-[2/3] w-full items-center justify-center"
              style={{ color: 'var(--text-muted)' }}
            >
              <Images className="h-8 w-8 opacity-35" />
            </div>
          )}

          <div className="absolute left-2 top-2 flex items-center gap-1.5">
            <AccessBadge doc={gallery} compact />
          </div>

          {count > 0 && (
            <span className="tabular-nums absolute bottom-2 right-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-[6px]">
              {count}P
            </span>
          )}
        </div>

        <div className="min-w-0 pt-2 pb-1">
          <h3
            title={gallery.title}
            data-testid="card-title"
            className="truncate tabular-nums text-[13px] font-medium leading-[1.35] transition-opacity group-hover:opacity-70 sm:text-[13.5px]"
            style={{ color: 'var(--text)' }}
          >
            {gallery.title}
          </h3>
        </div>
      </Link>
    </div>
  )
}

export function ArticleCard({
  article,
  layout = 'row',
  priority = false,
  eager = false,
}: {
  article: Article
  layout?: 'row' | 'mobile-row' | 'featured' | 'grid' | 'banner'
  priority?: boolean
  eager?: boolean
}) {
  const thumbCoverUrl = getMediaUrl(article.coverImage, 'thumbnail')
  const cardCoverUrl = getMediaUrl(article.coverImage, 'card')
  const largeCoverUrl = getMediaUrl(article.coverImage, 'large')
  const coverUrl =
    layout === 'featured' || layout === 'banner'
      ? largeCoverUrl || cardCoverUrl
      : layout === 'row' || layout === 'mobile-row'
        ? thumbCoverUrl || cardCoverUrl
        : cardCoverUrl || thumbCoverUrl
  const featuredSrcSet =
    (layout === 'featured' || layout === 'banner') && cardCoverUrl && largeCoverUrl && cardCoverUrl !== largeCoverUrl
      ? `${cardCoverUrl} 720w, ${largeCoverUrl} 1440w`
      : undefined
  const rowSrcSet =
    (layout === 'row' || layout === 'mobile-row') && thumbCoverUrl && cardCoverUrl && thumbCoverUrl !== cardCoverUrl
      ? `${thumbCoverUrl} 480w, ${cardCoverUrl} 720w`
      : undefined
  const gridSrcSet =
    layout === 'grid' && thumbCoverUrl && cardCoverUrl && thumbCoverUrl !== cardCoverUrl
      ? `${thumbCoverUrl} 480w, ${cardCoverUrl} 720w`
      : undefined
  const categories = extractCategories(article.categories)
  const authorObj = typeof article.author === 'object' && article.author ? (article.author as User) : null
  const authorName = authorObj ? getDisplayName(authorObj) : null

  if (layout === 'banner') {
    return (
      <Link
        prefetch={false}
        href={`/articles/${encodeURIComponent(article.slug)}`}
        data-testid="articles-lead-banner"
        className="group grid grid-cols-1 items-center gap-5 rounded-[12px] border p-4 transition-colors hover:border-[var(--border-strong)] sm:p-5 lg:grid-cols-12 lg:gap-7 lg:p-6"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div
          className="relative aspect-[16/10] w-full overflow-hidden rounded-[10px] lg:col-span-7"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={featuredSrcSet}
              sizes={featuredSrcSet ? '(max-width: 1024px) 100vw, 58vw' : undefined}
              alt={getMediaAlt(article.coverImage, article.title)}
              loading={priority || eager ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : undefined}
              decoding="async"
              className="media-zoom h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <FileText className="h-10 w-10 opacity-35" />
            </div>
          )}
          <div className="absolute left-3 top-3">
            <AccessBadge doc={article} compact />
          </div>
        </div>

        <div className="flex min-w-0 flex-col justify-center space-y-3 lg:col-span-5">
          <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            {categories[0] && (
              <span
                className="rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--text)',
                }}
              >
                {categories[0].name}
              </span>
            )}
            {authorName && <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>{authorName}</span>}
            <span className="tabular-nums">{formatDate(article.publishedAt || article.createdAt)}</span>
            {(article.viewCount ?? 0) > 0 && (
              <span className="tabular-nums inline-flex items-center gap-1">
                <Eye className="h-3 w-3" />
                {formatCompactCount(article.viewCount ?? 0)}
              </span>
            )}
          </div>

          <h2
            className="line-clamp-3 text-[20px] font-semibold leading-[1.32] tracking-[-0.02em] transition-opacity group-hover:opacity-75 sm:text-[24px] lg:text-[26px]"
            style={{ color: 'var(--text)' }}
          >
            {article.title}
          </h2>

          {article.summary && (
            <p
              className="line-clamp-3 text-[14px] leading-relaxed sm:text-[15px]"
              style={{ color: 'var(--text-secondary)' }}
            >
              {article.summary}
            </p>
          )}

          <div className="pt-1">
            <span
              className="inline-flex items-center gap-1 text-[13px] font-medium transition-opacity group-hover:opacity-75"
              style={{ color: 'var(--text)' }}
            >
              阅读全文 →
            </span>
          </div>
        </div>
      </Link>
    )
  }

  if (layout === 'featured') {
    return (
      <Link
        prefetch={false}
        href={`/articles/${encodeURIComponent(article.slug)}`}
        className="group block"
      >
        <div
          className="relative aspect-[16/10] w-full overflow-hidden rounded-[10px]"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={featuredSrcSet}
              sizes={featuredSrcSet ? '(max-width: 768px) 100vw, 50vw' : undefined}
              alt={getMediaAlt(article.coverImage, article.title)}
              loading={priority || eager ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : undefined}
              decoding="async"
              className="media-zoom h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <FileText className="h-10 w-10 opacity-35" />
            </div>
          )}
          <div className="absolute left-3 top-3">
            <AccessBadge doc={article} compact />
          </div>
        </div>

        <div className="mt-3.5 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            {categories[0] && (
              <span className="font-medium" style={{ color: 'var(--text)' }}>
                {categories[0].name}
              </span>
            )}
            {authorName && <span>{authorName}</span>}
            <span className="tabular-nums">{formatDate(article.publishedAt || article.createdAt)}</span>
          </div>
          <h3
            className="line-clamp-2 text-[19px] font-semibold leading-snug tracking-tight transition-opacity group-hover:opacity-75"
            style={{ color: 'var(--text)' }}
          >
            {article.title}
          </h3>
          {article.summary && (
            <p
              className="line-clamp-2 text-[14px] leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {article.summary}
            </p>
          )}
        </div>
      </Link>
    )
  }

  if (layout === 'mobile-row') {
    return (
      <Link
        prefetch={false}
        href={`/articles/${encodeURIComponent(article.slug)}`}
        data-testid="article-mobile-row"
        className="group flex items-start justify-between gap-3.5 border-b py-3.5 first:pt-1 last:border-b-0 last:pb-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            {categories[0] && (
              <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                {categories[0].name}
              </span>
            )}
            <AccessBadge doc={article} compact />
          </div>
          <h3
            className="line-clamp-2 text-[15px] font-semibold leading-[1.35] transition-opacity group-hover:opacity-75"
            style={{ color: 'var(--text)' }}
          >
            {article.title}
          </h3>
          <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span className="shrink-0 tabular-nums">{formatDate(article.publishedAt || article.createdAt)}</span>
            {article.summary && (
              <>
                <span aria-hidden="true" className="shrink-0">·</span>
                <span className="min-w-0 truncate" style={{ color: 'var(--text-secondary)' }}>
                  {article.summary}
                </span>
              </>
            )}
          </div>
        </div>

        <div
          className="relative h-[78px] w-[108px] shrink-0 overflow-hidden rounded-[8px]"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={rowSrcSet}
              sizes={rowSrcSet ? '108px' : undefined}
              alt={getMediaAlt(article.coverImage, article.title)}
              loading={priority || eager ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : undefined}
              decoding="async"
              className="media-zoom h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <FileText className="h-5 w-5 opacity-35" />
            </div>
          )}
        </div>
      </Link>
    )
  }

  if (layout === 'grid') {
    return (
      <Link
        prefetch={false}
        href={`/articles/${encodeURIComponent(article.slug)}`}
        className="group flex flex-col"
      >
        <div
          className="relative aspect-[16/10] w-full overflow-hidden rounded-[10px]"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={gridSrcSet}
              sizes={gridSrcSet ? '(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw' : undefined}
              alt={getMediaAlt(article.coverImage, article.title)}
              loading={priority || eager ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : undefined}
              decoding="async"
              className="media-zoom h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <FileText className="h-8 w-8 opacity-35" />
            </div>
          )}
          <div className="absolute left-2.5 top-2.5">
            <AccessBadge doc={article} compact />
          </div>
        </div>
        <div className="mt-3 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            {categories[0] && (
              <span className="font-medium" style={{ color: 'var(--text)' }}>
                {categories[0].name}
              </span>
            )}
            <span className="tabular-nums">{formatDate(article.publishedAt || article.createdAt)}</span>
            {(article.viewCount ?? 0) > 0 && (
              <span className="tabular-nums inline-flex items-center gap-1">
                <Eye className="h-3 w-3" />
                {formatCompactCount(article.viewCount ?? 0)}
              </span>
            )}
          </div>
          <h3
            className="line-clamp-2 text-[16px] font-semibold leading-snug tracking-[-0.01em] transition-opacity group-hover:opacity-75"
            style={{ color: 'var(--text)' }}
          >
            {article.title}
          </h3>
          {article.summary && (
            <p
              className="line-clamp-2 text-[13.5px] leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {article.summary}
            </p>
          )}
        </div>
      </Link>
    )
  }

  /* 极简发丝线杂志横向文章行：左文右图，零多余边框盒子 */
  return (
    <Link
      prefetch={false}
      href={`/articles/${encodeURIComponent(article.slug)}`}
      className="group flex items-center justify-between gap-5 border-b py-5 first:pt-0 last:border-b-0 last:pb-0"
      style={{ borderColor: 'var(--border)' }}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {categories[0] && (
            <span className="font-medium" style={{ color: 'var(--text)' }}>
              {categories[0].name}
            </span>
          )}
          <AccessBadge doc={article} compact />
          {authorName && <span className="hidden sm:inline">{authorName}</span>}
          <span className="tabular-nums">{formatDate(article.publishedAt || article.createdAt)}</span>
          {(article.viewCount ?? 0) > 0 && (
            <span className="tabular-nums inline-flex items-center gap-1">
              <Eye className="h-3 w-3" />
              {formatCompactCount(article.viewCount ?? 0)}
            </span>
          )}
        </div>
        <h3
          className="mt-1.5 line-clamp-2 text-[15px] font-semibold leading-snug transition-opacity group-hover:opacity-75 sm:text-[16px]"
          style={{ color: 'var(--text)' }}
        >
          {article.title}
        </h3>
        {article.summary && (
          <p
            className="mt-1.5 hidden line-clamp-2 text-[13px] leading-relaxed sm:block"
            style={{ color: 'var(--text-secondary)' }}
          >
            {article.summary}
          </p>
        )}
      </div>

      <div
        className="relative aspect-[4/3] w-24 shrink-0 overflow-hidden rounded-[8px] sm:w-36"
        style={{ backgroundColor: 'var(--surface-muted)' }}
      >
        {coverUrl ? (
          <img
            src={coverUrl}
            srcSet={rowSrcSet}
            sizes={rowSrcSet ? '(max-width: 640px) 100px, 160px' : undefined}
            alt={getMediaAlt(article.coverImage, article.title)}
            loading={priority || eager ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : undefined}
            decoding="async"
            className="media-zoom h-full w-full object-cover object-top"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
            <FileText className="h-6 w-6 opacity-35" />
          </div>
        )}
      </div>
    </Link>
  )
}
