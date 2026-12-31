import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

import { getCategoryChannelStats, getTagChannelStats } from '@/lib/taxonomyStats'

export async function TaxonomyCountCell(props: DefaultServerCellComponentProps) {
  const { collectionConfig, rowData } = props
  const docId =
    rowData && typeof rowData === 'object' && 'id' in rowData
      ? Number((rowData as { id?: unknown }).id)
      : NaN

  if (!Number.isFinite(docId) || docId <= 0) {
    return <span className="dc-cell-muted">0</span>
  }

  const slug = collectionConfig?.slug
  try {
    if (slug === 'categories') {
      const stats = await getCategoryChannelStats()
      const hit = stats.find((item) => item.id === docId)
      if (!hit) return <span className="dc-cell-muted tabular-nums">0</span>
      const breakdown = `写真 ${hit.galleries} · 视频 ${hit.videos} · 文章 ${hit.articles}`
      return (
        <span className="tabular-nums whitespace-nowrap" title={breakdown}>
          {hit.total}
        </span>
      )
    }

    if (slug === 'tags') {
      const stats = await getTagChannelStats()
      const hit = stats.find((item) => item.id === docId)
      if (!hit) return <span className="dc-cell-muted tabular-nums">0</span>
      const breakdown = `写真 ${hit.galleries} · 视频 ${hit.videos} · 文章 ${hit.articles}`
      return (
        <span className="tabular-nums whitespace-nowrap" title={breakdown}>
          {hit.total}
        </span>
      )
    }
  } catch {
    return <span className="dc-cell-muted">—</span>
  }

  return <span className="dc-cell-muted">—</span>
}
