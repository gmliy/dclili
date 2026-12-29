import { preload } from 'react-dom'

import { getMediaUrl, resolveAccessLevel } from '@/lib/payload'
import { isProtectedMediaDoc, isProtectedMediaUrl } from '@/lib/seo'
import type { Article, Gallery, Media, Video } from '@/payload-types'

type MediaRef = Media | number | null | undefined

function isProtectedMediaRef(media: MediaRef): boolean {
  return Boolean(media && typeof media === 'object' && isProtectedMediaDoc(media))
}

export function preloadPublicImage(
  src: string | null | undefined,
  options?: {
    imageSrcSet?: string
    imageSizes?: string
  },
): void {
  if (!src || isProtectedMediaUrl(src)) return
  preload(src, {
    as: 'image',
    fetchPriority: 'high',
    ...(options?.imageSrcSet ? { imageSrcSet: options.imageSrcSet } : {}),
    ...(options?.imageSizes ? { imageSizes: options.imageSizes } : {}),
  })
}

export function preloadVideoCardLcp(
  coverImage: MediaRef,
  variant: 'grid' | 'spotlight' | 'explore' = 'grid',
): void {
  if (!coverImage || isProtectedMediaRef(coverImage)) return
  if (variant === 'grid') {
    const thumbUrl = getMediaUrl(coverImage, 'thumbnail')
    const cardUrl = getMediaUrl(coverImage, 'card')
    const src = cardUrl || thumbUrl
    if (!src || isProtectedMediaUrl(src)) return
    const srcSet =
      thumbUrl && cardUrl && thumbUrl !== cardUrl && !isProtectedMediaUrl(thumbUrl)
        ? `${thumbUrl} 480w, ${cardUrl} 720w`
        : undefined
    preloadPublicImage(src, {
      imageSrcSet: srcSet,
      imageSizes: srcSet ? '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw' : undefined,
    })
    return
  }

  const cardUrl = getMediaUrl(coverImage, 'card')
  const largeUrl = getMediaUrl(coverImage, 'large')
  const src = largeUrl || cardUrl
  if (!src || isProtectedMediaUrl(src)) return
  const srcSet =
    cardUrl && largeUrl && cardUrl !== largeUrl && !isProtectedMediaUrl(cardUrl)
      ? `${cardUrl} 720w, ${largeUrl} 1440w`
      : undefined
  const imageSizes = variant === 'explore' ? '(max-width: 768px) 100vw, 33vw' : '(max-width: 768px) 100vw, 50vw'
  preloadPublicImage(src, {
    imageSrcSet: srcSet,
    imageSizes: srcSet ? imageSizes : undefined,
  })
}

export function preloadGalleryCardLcp(gallery: Gallery | null | undefined): void {
  if (!gallery) return
  const firstAccess = resolveAccessLevel(gallery)
  const allowFallback = firstAccess === 'public' || Number(gallery.freePreviewCount ?? 2) > 0
  const safeCover = isProtectedMediaRef(gallery.coverImage) ? null : gallery.coverImage
  const rawFirstImg = allowFallback ? gallery.images?.[0]?.image : null
  const safeFirstImg = isProtectedMediaRef(rawFirstImg) ? null : rawFirstImg
  const src =
    getMediaUrl(safeCover, 'card') ||
    getMediaUrl(safeFirstImg, 'card') ||
    getMediaUrl(safeCover, 'thumbnail') ||
    getMediaUrl(safeFirstImg, 'thumbnail')
  preloadPublicImage(src)
}

export function preloadArticleCardLcp(
  coverImage: MediaRef,
  variant: 'list' | 'lead' = 'list',
): void {
  if (!coverImage || isProtectedMediaRef(coverImage)) return
  if (variant === 'lead') {
    const cardUrl = getMediaUrl(coverImage, 'card')
    const largeUrl = getMediaUrl(coverImage, 'large')
    const src = largeUrl || cardUrl
    if (!src || isProtectedMediaUrl(src)) return
    const srcSet =
      cardUrl && largeUrl && cardUrl !== largeUrl && !isProtectedMediaUrl(cardUrl)
        ? `${cardUrl} 720w, ${largeUrl} 1440w`
        : undefined
    preloadPublicImage(src, {
      imageSrcSet: srcSet,
      imageSizes: srcSet ? '(max-width: 768px) 100vw, 50vw' : undefined,
    })
    return
  }

  const thumbUrl = getMediaUrl(coverImage, 'thumbnail')
  const cardUrl = getMediaUrl(coverImage, 'card')
  const src = thumbUrl || cardUrl
  if (!src || isProtectedMediaUrl(src)) return
  const srcSet =
    thumbUrl && cardUrl && thumbUrl !== cardUrl && !isProtectedMediaUrl(cardUrl)
      ? `${thumbUrl} 480w, ${cardUrl} 720w`
      : undefined
  preloadPublicImage(src, {
    imageSrcSet: srcSet,
    imageSizes: srcSet ? '(max-width: 640px) 120px, 180px' : undefined,
  })
}

export function preloadChannelFirstLcp(options: {
  video?: Video | null
  gallery?: Gallery | null
  article?: Article | null
  videoVariant?: 'grid' | 'spotlight' | 'explore'
}): void {
  if (options.video?.coverImage) {
    preloadVideoCardLcp(options.video.coverImage, options.videoVariant ?? 'grid')
  } else if (options.gallery) {
    preloadGalleryCardLcp(options.gallery)
  } else if (options.article?.coverImage) {
    preloadArticleCardLcp(options.article.coverImage, 'list')
  }
}
