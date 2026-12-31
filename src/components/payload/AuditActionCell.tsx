'use client'

import Link from 'next/link'
import React from 'react'

import { formatAuditActionLabel } from '@/lib/auditLabels'

type AuditActionCellProps = {
  cellData?: unknown
  link?: boolean
  rowData?: {
    id?: number | string
    summary?: string | null
  }
}

export function AuditActionCell({ cellData, link, rowData }: AuditActionCellProps) {
  const label = formatAuditActionLabel(cellData, rowData?.summary)
  const raw = typeof cellData === 'string' ? cellData.trim() : ''
  const docId = rowData?.id

  const badge = (
    <span className="dc-audit-action-badge" title={raw || label}>
      {label}
    </span>
  )

  if (link && docId !== undefined && docId !== null) {
    return (
      <Link href={`/admin/collections/admin-audit-logs/${docId}`} prefetch={false} className="dc-cell-link">
        {badge}
      </Link>
    )
  }

  return badge
}
