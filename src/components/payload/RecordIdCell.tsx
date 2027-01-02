import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

export function RecordIdCell(props: DefaultServerCellComponentProps) {
  const { collectionSlug, rowData } = props
  const rawId =
    rowData && typeof rowData === 'object' && 'id' in rowData
      ? (rowData as { id?: number | string | null }).id
      : undefined

  if (rawId === undefined || rawId === null || rawId === '') {
    return (
      <span className="dc-id-cell" data-record-id-cell="true">
        —
      </span>
    )
  }

  const idStr = String(rawId)
  const href = collectionSlug
    ? `/admin/collections/${collectionSlug}/${encodeURIComponent(idStr)}`
    : ''

  if (href) {
    return (
      <Link
        href={href}
        prefetch={false}
        className="dc-id-cell dc-id-cell--link"
        data-record-id-cell="true"
        title={`查看 #${idStr}`}
      >
        <span className="dc-id-cell__hash" aria-hidden="true">
          #
        </span>
        <span className="dc-id-cell__num">{idStr}</span>
      </Link>
    )
  }

  return (
    <span className="dc-id-cell" data-record-id-cell="true">
      <span className="dc-id-cell__hash" aria-hidden="true">
        #
      </span>
      <span className="dc-id-cell__num">{idStr}</span>
    </span>
  )
}
