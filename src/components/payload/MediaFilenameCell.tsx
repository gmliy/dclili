import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

import { MediaCellAction } from './MediaCellAction'

export function MediaFilenameCell(props: DefaultServerCellComponentProps) {
  const { cellData, collectionSlug, rowData } = props
  const rowRecord = rowData && typeof rowData === 'object' ? (rowData as Record<string, unknown>) : null
  const filename =
    typeof cellData === 'string' && cellData.trim()
      ? cellData.trim()
      : typeof rowRecord?.filename === 'string' && rowRecord.filename.trim()
        ? rowRecord.filename.trim()
        : '(未命名文件)'
  const id = rowRecord?.id as number | string | undefined

  return (
    <MediaCellAction
      ariaLabel={filename}
      className="dc-cell-title-link"
      collectionSlug={collectionSlug || 'media'}
      docId={id}
      rowData={rowRecord}
      title={filename}
    >
      <span className="dc-cell-title-link__text">{filename}</span>
    </MediaCellAction>
  )
}
