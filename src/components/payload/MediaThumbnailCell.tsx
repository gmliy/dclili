import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

import { getMediaUrl } from '@/lib/payload'
import type { Media } from '@/payload-types'

import { LazyAdminThumb } from './LazyAdminThumb'
import { MediaCellAction } from './MediaCellAction'

function resolveMediaThumbUrl(doc: Partial<Media> | null | undefined): string | null {
  if (!doc) return null
  const primary = getMediaUrl(doc as Media, 'thumbnail')
  if (primary) return primary
  const thumbUrl = doc.sizes?.thumbnail?.url
  if (typeof thumbUrl === 'string' && thumbUrl) return thumbUrl
  if (typeof doc.thumbnailURL === 'string' && doc.thumbnailURL) return doc.thumbnailURL
  const cardUrl = doc.sizes?.card?.url
  if (typeof cardUrl === 'string' && cardUrl) return cardUrl
  if (typeof doc.url === 'string' && doc.url) return doc.url
  const fname = doc.sizes?.thumbnail?.filename || doc.filename
  if (typeof fname === 'string' && fname) {
    return `/api/media/file/${encodeURIComponent(fname)}`
  }
  return null
}

export async function MediaThumbnailCell(props: DefaultServerCellComponentProps) {
  const { collectionSlug, rowData } = props
  const rowRecord = rowData && typeof rowData === 'object' ? (rowData as Record<string, unknown>) : null
  const doc = rowRecord as Partial<Media> | null
  const src = resolveMediaThumbUrl(doc)
  const alt =
    (typeof doc?.alt === 'string' && doc.alt.trim()) ||
    (typeof doc?.filename === 'string' && doc.filename) ||
    '媒体缩略图'
  const id = doc?.id

  const thumb = <LazyAdminThumb src={src} alt={alt} width={52} height={38} />

  return (
    <MediaCellAction
      ariaLabel={alt}
      className="dc-cell-thumb-link"
      collectionSlug={collectionSlug || 'media'}
      docId={id}
      rowData={rowRecord}
      title={alt}
    >
      {thumb}
    </MediaCellAction>
  )
}
