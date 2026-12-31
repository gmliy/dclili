import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

function formatFilesize(raw: unknown): string {
  const bytes = Number(raw)
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes === 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export async function MediaFilesizeCell(props: DefaultServerCellComponentProps) {
  const { rowData } = props
  const filesize =
    rowData && typeof rowData === 'object' && 'filesize' in rowData
      ? (rowData as { filesize?: unknown }).filesize
      : null

  return (
    <span className="tabular-nums whitespace-nowrap" style={{ color: 'var(--dc-text-secondary)' }}>
      {formatFilesize(filesize)}
    </span>
  )
}
