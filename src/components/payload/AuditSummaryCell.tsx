'use client'

import Link from 'next/link'
import React from 'react'

type AuditSummaryCellProps = {
  cellData?: unknown
  link?: boolean
  rowData?: {
    id?: number | string
  }
}

export function AuditSummaryCell({ cellData, link, rowData }: AuditSummaryCellProps) {
  const text = typeof cellData === 'string' ? cellData.trim() : ''
  if (!text) {
    return <span className="dc-cell-muted">-</span>
  }

  const docId = rowData?.id
  if (link && docId !== undefined && docId !== null) {
    return (
      <Link
        href={`/admin/collections/admin-audit-logs/${docId}`}
        prefetch={false}
        className="dc-audit-summary-cell dc-cell-link"
        title={text}
      >
        {text}
      </Link>
    )
  }

  return (
    <span className="dc-audit-summary-cell" title={text}>
      {text}
    </span>
  )
}
