import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

type TargetCollection = 'videos' | 'galleries' | 'articles'

const VALID_COLLECTIONS = new Set<TargetCollection>(['videos', 'galleries', 'articles'])

function getFrontHref(targetType: TargetCollection, slug?: string | null): string | null {
  const cleanSlug = typeof slug === 'string' ? slug.trim() : ''
  if (!cleanSlug) return null
  const prefix = targetType === 'galleries' ? 'photos' : targetType
  return `/${prefix}/${encodeURIComponent(cleanSlug)}`
}

export async function EngagementTargetCell(props: DefaultServerCellComponentProps) {
  const { cellData, payload, rowData } = props
  const idNum = Number(cellData)
  const rawType =
    rowData && typeof rowData === 'object' && 'targetType' in rowData
      ? String((rowData as { targetType?: unknown }).targetType ?? '')
      : ''

  if (!Number.isInteger(idNum) || idNum <= 0) {
    return <span className="dc-cell-muted">-</span>
  }

  const targetType = VALID_COLLECTIONS.has(rawType as TargetCollection)
    ? (rawType as TargetCollection)
    : null

  if (!targetType) {
    return <span className="dc-cell-tabular">#{idNum}</span>
  }

  let title = ''
  let slug = ''

  if (payload) {
    try {
      const doc = (await payload.findByID({
        collection: targetType,
        id: idNum,
        depth: 0,
        select: { title: true, slug: true } as never,
        overrideAccess: true,
      })) as { title?: string | null; slug?: string | null } | null
      if (doc) {
        title = typeof doc.title === 'string' ? doc.title.trim() : ''
        slug = typeof doc.slug === 'string' ? doc.slug.trim() : ''
      }
    } catch {
      // 内容可能已删除，回退显示 #ID
    }
  }

  const frontHref = getFrontHref(targetType, slug)
  const adminHref = `/admin/collections/${targetType}/${idNum}`

  return (
    <span className="dc-target-cell">
      {frontHref ? (
        <a
          href={frontHref}
          target="_blank"
          rel="noopener noreferrer"
          className="dc-target-cell__front"
          title={title ? `${title} (#${idNum})` : `#${idNum}`}
        >
          {title ? <span className="dc-target-cell__title">{title}</span> : null}
          <span className="dc-target-cell__id">#{idNum} ↗</span>
        </a>
      ) : (
        <Link
          href={adminHref}
          prefetch={false}
          className="dc-target-cell__front"
          title={title ? `${title} (#${idNum})` : `#${idNum}`}
        >
          {title ? <span className="dc-target-cell__title">{title}</span> : null}
          <span className="dc-target-cell__id">#{idNum}</span>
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
