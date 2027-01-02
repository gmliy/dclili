import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

import { resolveReportTarget } from '@/lib/reportSubmitter'

export async function CommentTargetCell(props: DefaultServerCellComponentProps) {
  const { cellData, payload, rowData } = props
  const rawType =
    rowData && typeof rowData === 'object' && 'targetType' in rowData
      ? String((rowData as { targetType?: unknown }).targetType ?? '')
      : ''

  const resolved = await resolveReportTarget(rawType, cellData, payload)

  if (resolved.kind === 'empty' || resolved.kind === 'site') {
    return (
      <span className="dc-cell-muted" data-comment-target-empty="true">
        —
      </span>
    )
  }

  if (resolved.kind === 'unknown') {
    return (
      <span className="dc-cell-tabular" data-comment-target-unknown="true">
        #{resolved.id}
      </span>
    )
  }

  if (resolved.kind === 'comment') {
    return (
      <Link
        href={resolved.adminHref}
        prefetch={false}
        className="dc-cell-link dc-cell-tabular"
        data-comment-target-cell="true"
        data-comment-target-id={String(resolved.id)}
      >
        评论 #{resolved.id}
      </Link>
    )
  }

  if (!resolved.exists) {
    return (
      <span
        className="dc-cell-muted"
        data-comment-target-deleted="true"
        data-comment-target-id={String(resolved.id)}
      >
        {resolved.channelLabel} #{resolved.id}（内容已删除）
      </span>
    )
  }

  const prefix =
    resolved.categoryName && resolved.categoryName !== resolved.channelLabel
      ? `${resolved.channelLabel}/${resolved.categoryName}`
      : resolved.channelLabel
  const displayTitle = resolved.title || `#${resolved.id}`
  const tooltip = `${prefix} · ${displayTitle} (#${resolved.id})`

  const inner = (
    <>
      <span className="dc-target-cell__cat">{prefix}</span>
      <span className="dc-target-cell__sep" aria-hidden="true">
        ·
      </span>
      <span className="dc-target-cell__title">{displayTitle}</span>
      <span className="dc-target-cell__id">#{resolved.id}</span>
    </>
  )

  return (
    <span
      className="dc-target-cell"
      data-comment-target-cell="true"
      data-comment-target-id={String(resolved.id)}
    >
      {resolved.frontHref ? (
        <a
          href={resolved.frontHref}
          target="_blank"
          rel="noopener noreferrer"
          className="dc-target-cell__front"
          title={tooltip}
        >
          {inner}
        </a>
      ) : (
        <Link href={resolved.adminHref} prefetch={false} className="dc-target-cell__front" title={tooltip}>
          {inner}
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
