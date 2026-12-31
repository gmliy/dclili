'use client'

import React from 'react'

type UserVipExpiresCellProps = {
  cellData?: unknown
  rowData?: {
    role?: string | null
  }
}

function formatVipDateTime(iso: string): string {
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return iso
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`
}

export function UserVipExpiresCell({ cellData, rowData }: UserVipExpiresCellProps) {
  const raw = typeof cellData === 'string' ? cellData.trim() : ''
  const role = typeof rowData?.role === 'string' ? rowData.role : ''

  if (raw) {
    return <span className="dc-cell-tabular">{formatVipDateTime(raw)}</span>
  }

  if (role === 'vip') {
    return <span className="dc-vip-forever-badge">永久 VIP</span>
  }

  return <span className="dc-cell-muted">-</span>
}
