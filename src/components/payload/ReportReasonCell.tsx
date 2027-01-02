import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

import { getReportReasonLabel } from '@/lib/reportLabels'

export function ReportReasonCell(props: DefaultServerCellComponentProps) {
  const { cellData, rowData } = props
  const rawReason = typeof cellData === 'string' ? cellData : null
  const rawTargetType =
    rowData && typeof rowData === 'object' && 'targetType' in rowData
      ? String((rowData as { targetType?: unknown }).targetType ?? '')
      : null
  const rawTargetId =
    rowData && typeof rowData === 'object' && 'targetId' in rowData
      ? Number((rowData as { targetId?: unknown }).targetId)
      : null
  const reportId =
    rowData && typeof rowData === 'object' && 'id' in rowData
      ? Number((rowData as { id?: unknown }).id)
      : NaN

  const label = getReportReasonLabel(
    rawReason,
    rawTargetType,
    Number.isFinite(rawTargetId) ? rawTargetId : null,
  )

  if (Number.isInteger(reportId) && reportId > 0) {
    return (
      <Link
        href={`/admin/collections/reports/${reportId}`}
        prefetch={false}
        className="dc-cell-link dc-report-reason-link"
        data-report-reason-cell="true"
        title={label}
      >
        {label}
      </Link>
    )
  }

  return (
    <span className="dc-report-reason-link" data-report-reason-cell="true" title={label}>
      {label}
    </span>
  )
}
