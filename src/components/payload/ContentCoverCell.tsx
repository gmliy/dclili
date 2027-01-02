import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

import { getMediaUrl } from '@/lib/payload'
import type { Media } from '@/payload-types'

import { LazyAdminThumb } from './LazyAdminThumb'

type MediaRef = number | string | Partial<Media> | null | undefined

function resolveFallbackUrl(doc: Partial<Media> | null | undefined): string | null {
  if (!doc) return null
  const primary = getMediaUrl(doc as Media, 'thumbnail')
  if (primary) return primary
  const thumbUrl = doc.sizes?.thumbnail?.url
  if (typeof thumbUrl === 'string' && thumbUrl) return thumbUrl
  const cardUrl = doc.sizes?.card?.url
  if (typeof cardUrl === 'string' && cardUrl) return cardUrl
  if (typeof doc.thumbnailURL === 'string' && doc.thumbnailURL) return doc.thumbnailURL
  if (typeof doc.url === 'string' && doc.url) return doc.url
  const fname = doc.sizes?.thumbnail?.filename || doc.filename
  if (typeof fname === 'string' && fname) {
    return `/api/media/file/${encodeURIComponent(fname)}`
  }
  return null
}

export async function ContentCoverCell(props: DefaultServerCellComponentProps) {
  const { cellData, collectionSlug, linkURL, payload, rowData } = props
  const raw = cellData as MediaRef

  let mediaDoc: Partial<Media> | null = null
  if (raw && typeof raw === 'object') {
    mediaDoc = raw
  } else if ((typeof raw === 'number' || (typeof raw === 'string' && raw.trim())) && payload) {
    const idNum = Number(raw)
    if (Number.isFinite(idNum) && idNum > 0) {
      try {
        mediaDoc = (await payload.findByID({
          collection: 'media',
          id: idNum,
          depth: 0,
          overrideAccess: true,
        })) as Partial<Media> | null
      } catch {
        mediaDoc = null
      }
    }
  }

  const src = resolveFallbackUrl(mediaDoc)
  const alt =
    (typeof mediaDoc?.alt === 'string' && mediaDoc.alt.trim()) ||
    (typeof mediaDoc?.filename === 'string' && mediaDoc.filename) ||
    '封面缩略图'
  const rowTitle =
    rowData && typeof rowData === 'object' && typeof rowData.title === 'string' && rowData.title.trim()
      ? rowData.title.trim()
      : alt
  const docId =
    rowData && typeof rowData === 'object' && 'id' in rowData
      ? (rowData as { id?: number | string }).id
      : undefined
  const href =
    (typeof linkURL === 'string' && linkURL) ||
    (collectionSlug && docId !== undefined && docId !== null && String(docId).trim() !== ''
      ? `/admin/collections/${collectionSlug}/${docId}`
      : '')

  const thumb = <LazyAdminThumb src={src} alt={alt} width={48} height={36} />

  if (href) {
    return (
      <Link
        href={href}
        prefetch={false}
        className="dc-cell-thumb-link"
        aria-label={`编辑 ${rowTitle}`}
      >
        {thumb}
      </Link>
    )
  }

  return thumb
}
