import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

import { parseContactMessageDetails } from '@/lib/reportLabels'

type ContentCollection = 'videos' | 'galleries' | 'articles'

const CONTENT_COLLECTIONS = new Set<ContentCollection>(['videos', 'galleries', 'articles'])

const CHANNEL_LABELS: Record<ContentCollection, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
}

function getFrontHref(targetType: ContentCollection, slug?: string | null): string | null {
  const cleanSlug = typeof slug === 'string' ? slug.trim() : ''
  if (!cleanSlug) return null
  const prefix = targetType === 'galleries' ? 'photos' : targetType
  return `/${prefix}/${encodeURIComponent(cleanSlug)}`
}

function extractFirstCategoryName(categories: unknown): string {
  if (!Array.isArray(categories)) return ''
  for (const item of categories) {
    if (item && typeof item === 'object' && 'name' in item) {
      const name = (item as { name?: unknown }).name
      if (typeof name === 'string' && name.trim()) {
        return name.trim()
      }
    }
  }
  return ''
}

export async function ReportTargetCell(props: DefaultServerCellComponentProps) {
  const { cellData, payload, rowData } = props
  const idNum = Number(cellData)
  const rawType =
    rowData && typeof rowData === 'object' && 'targetType' in rowData
      ? String((rowData as { targetType?: unknown }).targetType ?? '')
      : ''

  const rawDetails =
    rowData && typeof rowData === 'object' && 'details' in rowData
      ? String((rowData as { details?: unknown }).details ?? '')
      : ''
  const reportId =
    rowData && typeof rowData === 'object' && 'id' in rowData
      ? Number((rowData as { id?: unknown }).id)
      : NaN

  if (rawType === 'site' || idNum === 0) {
    const parsed = parseContactMessageDetails(rawDetails)
    const compactBody = parsed.body.replace(/\s+/g, ' ').trim()
    const summary = compactBody.length > 20 ? `${compactBody.slice(0, 20)}…` : compactBody
    const reportTag = Number.isInteger(reportId) && reportId > 0 ? `全站留言 #${reportId}` : '全站留言'
    const prefix = parsed.name || reportTag
    const suffix = summary || (parsed.name ? reportTag : '')
    const tooltip = [parsed.name, compactBody].filter(Boolean).join(' · ') || reportTag
    const adminHref =
      Number.isInteger(reportId) && reportId > 0 ? `/admin/collections/reports/${reportId}` : null

    const inner = suffix ? (
      <>
        <span className="dc-target-cell__cat">{prefix}</span>
        <span className="dc-target-cell__sep" aria-hidden="true">
          ·
        </span>
        <span className="dc-target-cell__title">{suffix}</span>
      </>
    ) : (
      <span className="dc-target-cell__title">{prefix}</span>
    )

    return (
      <span className="dc-target-cell" data-report-target-site="true">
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

  if (!Number.isInteger(idNum) || idNum <= 0) {
    return (
      <span className="dc-cell-muted" data-report-target-empty="true">
        —
      </span>
    )
  }

  if (rawType === 'comments') {
    let exists = false
    let snippet = ''
    if (payload) {
      try {
        const commentDoc = (await payload.findByID({
          collection: 'comments',
          id: idNum,
          depth: 0,
          select: { content: true } as never,
          overrideAccess: true,
        })) as { content?: string | null } | null
        if (commentDoc) {
          exists = true
          snippet = typeof commentDoc.content === 'string' ? commentDoc.content.trim().slice(0, 24) : ''
        }
      } catch {
        exists = false
      }
    }

    if (!exists) {
      return (
        <span className="dc-cell-muted" data-report-target-deleted="true">
          评论 #{idNum}（已删除）
        </span>
      )
    }

    const adminHref = `/admin/collections/comments/${idNum}`
    return (
      <span className="dc-target-cell" data-report-target-content="true">
        <Link
          href={adminHref}
          prefetch={false}
          className="dc-target-cell__front"
          title={snippet ? `评论 · ${snippet} (#${idNum})` : `评论 #${idNum}`}
        >
          <span className="dc-target-cell__cat">评论</span>
          <span className="dc-target-cell__sep" aria-hidden="true">
            ·
          </span>
          <span className="dc-target-cell__title">{snippet || `#${idNum}`}</span>
        </Link>
      </span>
    )
  }

  const targetType = CONTENT_COLLECTIONS.has(rawType as ContentCollection)
    ? (rawType as ContentCollection)
    : null

  if (!targetType) {
    return <span className="dc-cell-tabular">#{idNum}</span>
  }

  const channelLabel = CHANNEL_LABELS[targetType]
  let found = false
  let title = ''
  let slug = ''
  let categoryName = ''

  if (payload) {
    try {
      const doc = (await payload.findByID({
        collection: targetType,
        id: idNum,
        depth: 1,
        select: { title: true, slug: true, categories: true } as never,
        overrideAccess: true,
      })) as { title?: string | null; slug?: string | null; categories?: unknown } | null
      if (doc) {
        found = true
        title = typeof doc.title === 'string' ? doc.title.trim() : ''
        slug = typeof doc.slug === 'string' ? doc.slug.trim() : ''
        categoryName = extractFirstCategoryName(doc.categories)
      }
    } catch {
      found = false
    }
  }

  if (!found) {
    return (
      <span className="dc-cell-muted" data-report-target-deleted="true">
        {channelLabel} #{idNum}（内容已删除）
      </span>
    )
  }

  const prefix = categoryName || channelLabel
  const displayTitle = title || `#${idNum}`
  const frontHref = getFrontHref(targetType, slug)
  const adminHref = `/admin/collections/${targetType}/${idNum}`
  const tooltip = `${prefix} · ${displayTitle} (#${idNum})`

  return (
    <span className="dc-target-cell" data-report-target-content="true">
      {frontHref ? (
        <a
          href={frontHref}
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
        <Link href={adminHref} prefetch={false} className="dc-target-cell__front" title={tooltip}>
          <span className="dc-target-cell__cat">{prefix}</span>
          <span className="dc-target-cell__sep" aria-hidden="true">
            ·
          </span>
          <span className="dc-target-cell__title">{displayTitle}</span>
        </Link>
      )}
      <Link
        href={adminHref}
        prefetch={false}
        className="dc-target-cell__edit"
        title="在后台编辑"
        aria-label={`在后台编辑 #${idNum}`}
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
