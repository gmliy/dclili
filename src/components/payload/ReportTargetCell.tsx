import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

import { parseContactMessageDetails } from '@/lib/reportLabels'
import { resolveReportSubmitter, resolveReportTarget } from '@/lib/reportSubmitter'

export async function ReportTargetCell(props: DefaultServerCellComponentProps) {
  const { cellData, payload, rowData } = props
  const rawType =
    rowData && typeof rowData === 'object' && 'targetType' in rowData
      ? String((rowData as { targetType?: unknown }).targetType ?? '')
      : ''

  const rawDetails =
    rowData && typeof rowData === 'object' && 'details' in rowData
      ? String((rowData as { details?: unknown }).details ?? '')
      : ''
  const rawReporter =
    rowData && typeof rowData === 'object' && 'reporter' in rowData
      ? (rowData as { reporter?: unknown }).reporter
      : null
  const reportId =
    rowData && typeof rowData === 'object' && 'id' in rowData
      ? Number((rowData as { id?: unknown }).id)
      : NaN

  const resolved = await resolveReportTarget(rawType, cellData, payload)

  if (resolved.kind === 'site') {
    const [{ isRegisteredUser, email }, parsed] = await Promise.all([
      resolveReportSubmitter(rawReporter, rawDetails, payload),
      Promise.resolve(parseContactMessageDetails(rawDetails)),
    ])
    const roleLabel = isRegisteredUser ? '用户' : '游客'
    const emailLabel = email || '未留邮箱'
    const compactBody = parsed.body.replace(/\s+/g, ' ').trim()
    const summary = compactBody.length > 24 ? `${compactBody.slice(0, 24)}…` : compactBody
    const fallbackTag = Number.isInteger(reportId) && reportId > 0 ? `留言 #${reportId}` : '在线留言'
    const tooltip = `[${roleLabel}] ${emailLabel}${compactBody ? ` · ${compactBody}` : ''}`
    const adminHref =
      Number.isInteger(reportId) && reportId > 0 ? `/admin/collections/reports/${reportId}` : null

    const inner = (
      <>
        <span
          className={`dc-report-role-badge ${
            isRegisteredUser ? 'dc-report-role-badge--user' : 'dc-report-role-badge--guest'
          }`}
        >
          {roleLabel}
        </span>
        <span
          className={`dc-target-cell__email ${!email ? 'dc-target-cell__email--empty' : ''}`}
        >
          {emailLabel}
        </span>
        <span className="dc-target-cell__sep" aria-hidden="true">
          ·
        </span>
        <span className="dc-target-cell__title">{summary || fallbackTag}</span>
      </>
    )

    return (
      <span
        className="dc-target-cell dc-target-cell--site"
        data-report-target-site="true"
        data-report-role={isRegisteredUser ? 'user' : 'guest'}
        data-report-email={email || ''}
      >
        {adminHref ? (
          <Link href={adminHref} prefetch={false} className="dc-target-cell__front" title={tooltip}>
            {inner}
          </Link>
        ) : (
          <span className="dc-target-cell__front" title={tooltip}>
            {inner}
          </span>
        )}
      </span>
    )
  }

  if (resolved.kind === 'empty') {
    return (
      <span className="dc-cell-muted" data-report-target-empty="true">
        —
      </span>
    )
  }

  if (resolved.kind === 'comment') {
    if (!resolved.exists) {
      return (
        <span className="dc-cell-muted" data-report-target-deleted="true">
          评论 #{resolved.id}（已删除）
        </span>
      )
    }

    const shortSnippet = resolved.snippet.slice(0, 24)
    return (
      <span className="dc-target-cell" data-report-target-content="true">
        <Link
          href={resolved.adminHref}
          prefetch={false}
          className="dc-target-cell__front"
          title={shortSnippet ? `评论 · ${shortSnippet} (#${resolved.id})` : `评论 #${resolved.id}`}
        >
          <span className="dc-target-cell__cat">评论</span>
          <span className="dc-target-cell__sep" aria-hidden="true">
            ·
          </span>
          <span className="dc-target-cell__title">{shortSnippet || `#${resolved.id}`}</span>
        </Link>
      </span>
    )
  }

  if (resolved.kind === 'unknown') {
    return <span className="dc-cell-tabular">#{resolved.id}</span>
  }

  if (!resolved.exists) {
    return (
      <span className="dc-cell-muted" data-report-target-deleted="true">
        {resolved.channelLabel} #{resolved.id}（内容已删除）
      </span>
    )
  }

  const prefix = resolved.categoryName || resolved.channelLabel
  const displayTitle = resolved.title || `#${resolved.id}`
  const tooltip = `${prefix} · ${displayTitle} (#${resolved.id})`

  return (
    <span className="dc-target-cell" data-report-target-content="true">
      {resolved.frontHref ? (
        <a
          href={resolved.frontHref}
          target="_blank"
          rel="noopener noreferrer"
          className="dc-target-cell__front"
          title={tooltip}
        >
          <span className="dc-target-cell__cat">{prefix}</span>
          <span className="dc-target-cell__sep" aria-hidden="true">
            ·
          </span>
          <span className="dc-target-cell__title">{displayTitle}</span>
        </a>
      ) : (
        <Link href={resolved.adminHref} prefetch={false} className="dc-target-cell__front" title={tooltip}>
          <span className="dc-target-cell__cat">{prefix}</span>
          <span className="dc-target-cell__sep" aria-hidden="true">
            ·
          </span>
          <span className="dc-target-cell__title">{displayTitle}</span>
        </Link>
      )}
      <Link
        href={resolved.adminHref}
        prefetch={false}
        className="dc-target-cell__edit"
        title="在后台编辑"
        aria-label={`在后台编辑 #${resolved.id}`}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 20h9" />
          <path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z" />
        </svg>
      </Link>
    </span>
  )
}
