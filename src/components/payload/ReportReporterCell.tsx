import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

import { resolveReportSubmitter } from '@/lib/reportSubmitter'

export async function ReportReporterCell(props: DefaultServerCellComponentProps) {
  const { cellData, link, payload, rowData } = props

  const rawDetails =
    rowData && typeof rowData === 'object' && 'details' in rowData
      ? String((rowData as { details?: unknown }).details ?? '')
      : ''
  const reportId =
    rowData && typeof rowData === 'object' && 'id' in rowData
      ? Number((rowData as { id?: unknown }).id)
      : NaN

  const { isRegisteredUser, email } = await resolveReportSubmitter(cellData, rawDetails, payload)
  const roleLabel = isRegisteredUser ? '用户' : '游客'
  const emailLabel = email || '未留邮箱'

  const content = (
    <span
      className="dc-report-submitter"
      data-report-submitter-cell="true"
      data-report-role={isRegisteredUser ? 'user' : 'guest'}
      data-report-email={email || ''}
      title={`${roleLabel} · ${emailLabel}`}
    >
      <span
        className={`dc-report-role-badge ${
          isRegisteredUser ? 'dc-report-role-badge--user' : 'dc-report-role-badge--guest'
        }`}
      >
        {roleLabel}
      </span>
      <span
        className={`dc-report-submitter__email ${!email ? 'dc-report-submitter__email--empty' : ''}`}
      >
        {emailLabel}
      </span>
    </span>
  )

  if (link && Number.isInteger(reportId) && reportId > 0) {
    return (
      <Link href={`/admin/collections/reports/${reportId}`} prefetch={false} className="dc-cell-link">
        {content}
      </Link>
    )
  }

  return content
}
