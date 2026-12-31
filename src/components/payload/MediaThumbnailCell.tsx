import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

import { getMediaUrl } from '@/lib/payload'
import type { Media } from '@/payload-types'

import { LazyAdminThumb } from './LazyAdminThumb'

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
  const { rowData } = props
  const doc = (rowData && typeof rowData === 'object' ? rowData : null) as Partial<Media> | null
  const src = resolveMediaThumbUrl(doc)
  const alt =
    (typeof doc?.alt === 'string' && doc.alt.trim()) ||
    (typeof doc?.filename === 'string' && doc.filename) ||
    '媒体缩略图'
  const id = doc?.id

  const thumb = <LazyAdminThumb src={src} alt={alt} width={52} height={38} />

  if (id !== undefined && id !== null) {
    return (
      <Link
        href={`/admin/collections/media/${id}`}
        prefetch={false}
        className="inline-flex items-center"
        aria-label={`编辑 ${alt}`}
      >
        {thumb}
      </Link>
    )
  }

  return thumb
}
