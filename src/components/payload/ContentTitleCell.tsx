import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

export function ContentTitleCell(props: DefaultServerCellComponentProps) {
  const { cellData, collectionSlug, linkURL, rowData } = props
  const title =
    typeof cellData === 'string' && cellData.trim()
      ? cellData.trim()
      : typeof rowData?.title === 'string' && rowData.title.trim()
        ? rowData.title.trim()
        : '(未命名)'

  const docId =
    rowData && typeof rowData === 'object' && 'id' in rowData
      ? (rowData as { id?: number | string }).id
      : undefined

  const href =
    (typeof linkURL === 'string' && linkURL) ||
    (collectionSlug && docId !== undefined && docId !== null && String(docId).trim() !== ''
      ? `/admin/collections/${collectionSlug}/${docId}`
      : '')

  if (href) {
    return (
      <Link href={href} prefetch={false} className="dc-cell-title-link" title={title}>
        <span className="dc-cell-title-link__text">{title}</span>
      </Link>
    )
  }

  return <span className="dc-cell-title-link__text">{title}</span>
}
