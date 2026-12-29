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
        className={`inline-flex items-center gap-1 rounded-[5px] font-semibold tracking-wide shadow-xs ${
          compact ? 'h-5 px-1.5 text-[11px]' : 'h-[22px] px-2 text-[11px]'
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
      <span className="glass-floating-dark inline-flex h-5 items-center gap-1 rounded-[5px] px-1.5 text-[11px] font-medium">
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
        className="group flex items-start gap-3 rounded-[8px] p-2 transition-colors hover:bg-[var(--surface-subtle)]"
      >
        <div
          className="relative aspect-video w-36 shrink-0 overflow-hidden rounded-[6px] sm:w-40"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={thumbCardSrcSet}
              sizes={thumbCardSrcSet ? '(max-width: 640px) 160px, 200px' : undefined}
              alt={getMediaAlt(video.coverImage, video.title)}
              loading="lazy"
              decoding="async"
              className="media-zoom h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <Film className="h-5 w-5 opacity-40" />
            </div>
          )}
          <div className="absolute left-1.5 top-1.5">
            <AccessBadge doc={video} compact />
          </div>
          {video.duration && (
            <span className="glass-floating-dark tabular-nums absolute bottom-1.5 right-1.5 rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium">
              {video.duration}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 py-0.5">
          <h3
            className="line-clamp-2 text-[13px] font-medium leading-snug transition-opacity group-hover:opacity-75 sm:text-[14px]"
            style={{ color: 'var(--text)' }}
          >
            {video.title}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span>{categories[0]?.name || '视频'}</span>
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
        className="card-interactive group flex flex-col overflow-hidden"
      >
        <div
          className="relative aspect-video w-full overflow-hidden"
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
              className="media-zoom h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <Film className="h-9 w-9 opacity-35" />
            </div>
          )}

          <div className="absolute left-3 top-3 flex items-center gap-1.5">
            <AccessBadge doc={video} />
            {video.quality && (
              <span className="glass-floating-dark rounded-[5px] px-2 py-0.5 text-[11px] font-semibold tracking-wide">
                {video.quality}
              </span>
            )}
          </div>

          {video.duration && (
            <span className="glass-floating-dark tabular-nums absolute bottom-3 right-3 rounded-[5px] px-2 py-0.5 text-[11px] font-medium">
              {video.duration}
            </span>
          )}

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <span className="glass-panel flex h-12 w-12 items-center justify-center rounded-full text-[var(--text)]">
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </span>
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-between p-4">
          <div>
            <h3
              className="line-clamp-2 text-[15px] font-semibold leading-snug tracking-tight sm:text-[16px]"
              style={{ color: 'var(--text)' }}
            >
              {video.title}
            </h3>
            {video.description && (
              <p
                className="mt-1.5 line-clamp-1 text-[13px] leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {video.description}
              </p>
            )}
          </div>
          <div
            className="mt-3 flex items-center justify-between gap-2 border-t pt-2.5 text-[12px]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="truncate rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
              >
                {categories[0]?.name || '视频'}
              </span>
              {(video.viewCount ?? 0) > 0 && (
                <span className="tabular-nums shrink-0">{formatCompactCount(video.viewCount ?? 0)} 播放</span>
              )}
            </span>
            <span className="tabular-nums shrink-0">{formatDate(video.publishedAt || video.createdAt)}</span>
          </div>
        </div>
      </Link>
    )
  }

  return (
    <div className="card-interactive group relative flex flex-col overflow-hidden">
      <div className="absolute right-2 top-2 z-10 opacity-90 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
        <WatchLaterButton targetType="videos" targetId={video.id} />
      </div>

      <Link prefetch={false} href={`/videos/${encodeURIComponent(video.slug)}`} className="flex flex-1 flex-col">
        <div
          className="relative aspect-video w-full overflow-hidden"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={thumbCardSrcSet}
              sizes={thumbCardSrcSet ? '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw' : undefined}
              alt={getMediaAlt(video.coverImage, video.title)}
              loading={priority || eager ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : undefined}
              decoding="async"
              className="media-zoom h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <Film className="h-8 w-8 opacity-35" />
            </div>
          )}

          <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
            <AccessBadge doc={video} compact />
            {video.quality && (
              <span className="glass-floating-dark rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold tracking-wide">
                {video.quality}
              </span>
            )}
          </div>

          {video.duration && (
            <span className="glass-floating-dark tabular-nums absolute bottom-2 right-2 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium">
              {video.duration}
            </span>
          )}

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/14 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <span className="glass-panel flex h-10 w-10 items-center justify-center rounded-full text-[var(--text)]">
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            </span>
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-between p-3.5">
          <h3
            className="line-clamp-2 text-[14px] font-medium leading-snug sm:text-[15px]"
            style={{ color: 'var(--text)' }}
          >
            {video.title}
          </h3>
          <div
            className="mt-2.5 flex items-center justify-between gap-2 text-[12px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span className="truncate">
              {categories[0]?.name || '视频'}
              {(video.viewCount ?? 0) > 0 && ` · ${formatCompactCount(video.viewCount ?? 0)}播放`}
            </span>
            <span className="tabular-nums shrink-0">
              {formatDate(video.publishedAt || video.createdAt)}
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
  const categories = extractCategories(gallery.categories)
  const intrinsicWidth = coverMediaObj?.sizes?.card?.width || coverMediaObj?.width || undefined
  const intrinsicHeight = coverMediaObj?.sizes?.card?.height || coverMediaObj?.height || undefined
  const masonryAspectRatio =
    isMasonry && intrinsicWidth && intrinsicHeight && intrinsicWidth > 0 && intrinsicHeight > 0
      ? `${intrinsicWidth} / ${intrinsicHeight}`
      : undefined

  return (
    <div className="card-interactive group relative break-inside-avoid overflow-hidden">
      <div className="absolute right-2 top-2 z-10 opacity-90 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
        <WatchLaterButton targetType="galleries" targetId={gallery.id} />
      </div>

      <Link
        prefetch={false}
        href={`/galleries/${encodeURIComponent(gallery.slug)}`}
        className="block"
      >
        <div
          className={`relative w-full overflow-hidden ${
            isMasonry ? '' : isPortrait ? 'aspect-[3/4]' : 'aspect-[4/5]'
          }`}
          style={{
            backgroundColor: 'var(--surface-muted)',
            ...(masonryAspectRatio ? { aspectRatio: masonryAspectRatio } : {}),
          }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              alt={getMediaAlt(gallery.coverImage || firstImage, gallery.title)}
              width={intrinsicWidth}
              height={intrinsicHeight}
              loading={priority || eager ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : undefined}
              decoding="async"
              className={`media-zoom block w-full ${isMasonry ? 'h-auto object-cover' : 'h-full object-cover'}`}
            />
          ) : (
            <div
              className="flex aspect-[3/4] w-full items-center justify-center"
              style={{ color: 'var(--text-muted)' }}
            >
              <Images className="h-8 w-8 opacity-35" />
            </div>
          )}

          <div className="absolute left-2 top-2 flex items-center gap-1.5">
            <AccessBadge doc={gallery} compact />
          </div>

          {count > 0 && (
            <span className="glass-floating-dark tabular-nums absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium">
              <Images className="h-3 w-3 opacity-80" />
              {count}P
            </span>
          )}
        </div>

        <div className="space-y-1 px-3 py-2.5">
          <h3
            className="line-clamp-1 text-[13px] font-medium leading-snug"
            style={{ color: 'var(--text)' }}
          >
            {gallery.title}
          </h3>
          <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span className="truncate">{categories[0]?.name || (gallery.galleryType === 'portrait' ? '人像写真' : '精选图集')}</span>
            {(gallery.viewCount ?? 0) > 0 && (
              <span className="tabular-nums shrink-0">{formatCompactCount(gallery.viewCount ?? 0)} 浏览</span>
            )}
          </div>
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
  layout?: 'row' | 'featured' | 'grid'
  priority?: boolean
  eager?: boolean
}) {
  const thumbCoverUrl = getMediaUrl(article.coverImage, 'thumbnail')
  const cardCoverUrl = getMediaUrl(article.coverImage, 'card')
  const largeCoverUrl = getMediaUrl(article.coverImage, 'large')
  const coverUrl =
    layout === 'featured'
      ? largeCoverUrl || cardCoverUrl
      : layout === 'row'
        ? thumbCoverUrl || cardCoverUrl
        : cardCoverUrl || thumbCoverUrl
  const featuredSrcSet =
    layout === 'featured' && cardCoverUrl && largeCoverUrl && cardCoverUrl !== largeCoverUrl
      ? `${cardCoverUrl} 720w, ${largeCoverUrl} 1440w`
      : undefined
  const rowSrcSet =
    layout === 'row' && thumbCoverUrl && cardCoverUrl && thumbCoverUrl !== cardCoverUrl
      ? `${thumbCoverUrl} 480w, ${cardCoverUrl} 720w`
      : undefined
  const gridSrcSet =
    layout === 'grid' && thumbCoverUrl && cardCoverUrl && thumbCoverUrl !== cardCoverUrl
      ? `${thumbCoverUrl} 480w, ${cardCoverUrl} 720w`
      : undefined
  const categories = extractCategories(article.categories)
  const authorObj = typeof article.author === 'object' && article.author ? (article.author as User) : null
  const authorName = authorObj ? getDisplayName(authorObj) : null

  if (layout === 'featured') {
    return (
      <Link
        prefetch={false}
        href={`/articles/${encodeURIComponent(article.slug)}`}
        className="card-interactive group flex h-full flex-col overflow-hidden"
      >
        <div
          className="relative aspect-[16/10] w-full overflow-hidden"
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
              className="media-zoom h-full w-full object-cover"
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

        <div className="flex flex-1 flex-col justify-between p-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {categories[0] && (
                <span
                  className="rounded-[4px] px-2 py-0.5 text-[11px] font-medium"
                  style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  {categories[0].name}
                </span>
              )}
              {authorName && <span>{authorName}</span>}
              <span className="tabular-nums">{formatDate(article.publishedAt || article.createdAt)}</span>
            </div>
            <h3
              className="mt-2.5 line-clamp-2 text-[18px] font-semibold leading-snug tracking-tight sm:text-[20px]"
              style={{ color: 'var(--text)' }}
            >
              {article.title}
            </h3>
            {article.summary && (
              <p
                className="mt-2 line-clamp-3 text-[14px] leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {article.summary}
              </p>
            )}
          </div>
          {(article.viewCount ?? 0) > 0 && (
            <div className="mt-4 flex items-center gap-1.5 border-t pt-3 text-[12px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
              <Eye className="h-3.5 w-3.5" />
              <span className="tabular-nums">{formatCompactCount(article.viewCount ?? 0)} 次阅读</span>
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
        className="card-interactive group flex flex-col overflow-hidden"
      >
        <div
          className="relative aspect-[16/10] w-full overflow-hidden"
          style={{ backgroundColor: 'var(--surface-muted)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              srcSet={gridSrcSet}
              sizes={gridSrcSet ? '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw' : undefined}
              alt={getMediaAlt(article.coverImage, article.title)}
              loading={priority || eager ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : undefined}
              decoding="async"
              className="media-zoom h-full w-full object-cover"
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
        <div className="flex flex-1 flex-col justify-between p-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {categories[0] && (
                <span className="font-medium" style={{ color: 'var(--text)' }}>
                  {categories[0].name}
                </span>
              )}
              <span className="tabular-nums">{formatDate(article.publishedAt || article.createdAt)}</span>
            </div>
            <h3
              className="mt-1.5 line-clamp-2 text-[15px] font-semibold leading-snug sm:text-[16px]"
              style={{ color: 'var(--text)' }}
            >
              {article.title}
            </h3>
            {article.summary && (
              <p
                className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {article.summary}
              </p>
            )}
          </div>
        </div>
      </Link>
    )
  }

  /* 杂志风横向文章卡：左侧文字摘要 + 右侧精裁封面（与视频、图集卡片形成鲜明视觉差异） */
  return (
    <Link
      prefetch={false}
      href={`/articles/${encodeURIComponent(article.slug)}`}
      className="card-interactive group mb-3 flex items-center justify-between gap-4 p-3.5 last:mb-0 sm:gap-5 sm:p-4"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {categories[0] && (
            <span
              className="rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
            >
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
          className="mt-1.5 line-clamp-2 text-[15px] font-semibold leading-snug sm:text-[16px]"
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
            className="media-zoom h-full w-full object-cover"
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
