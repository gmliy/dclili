'use client'

import React from 'react'

const CHANNEL_LABELS: Record<string, string> = {
  all: '全部',
  galleries: '写真',
  photos: '写真',
  videos: '视频',
  articles: '文章',
  tags: '标签',
}

type SearchChannelCellProps = {
  cellData?: unknown
}

export function SearchChannelCell({ cellData }: SearchChannelCellProps) {
  const raw = typeof cellData === 'string' ? cellData.trim().toLowerCase() : ''
  const label = raw ? CHANNEL_LABELS[raw] || String(cellData).trim() : '全部'

  return (
    <span className="dc-search-channel-badge" title={raw || 'all'}>
      {label}
    </span>
  )
}
