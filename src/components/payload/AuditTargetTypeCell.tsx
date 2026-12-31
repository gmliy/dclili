'use client'

import React from 'react'

import { formatAuditTargetLabel } from '@/lib/auditLabels'

type AuditTargetTypeCellProps = {
  cellData?: unknown
}

export function AuditTargetTypeCell({ cellData }: AuditTargetTypeCellProps) {
  const raw = typeof cellData === 'string' ? cellData.trim() : ''
  const label = formatAuditTargetLabel(raw)

  if (!raw) {
    return <span className="dc-cell-muted">-</span>
  }

  return (
    <span className="dc-audit-target-badge" title={raw}>
      {label}
    </span>
  )
}
