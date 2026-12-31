'use client'

import React from 'react'

type RedeemDurationCellProps = {
  cellData?: unknown
}

export function RedeemDurationCell({ cellData }: RedeemDurationCellProps) {
  if (cellData === null || cellData === undefined || cellData === '') {
    return <span className="dc-cell-muted">-</span>
  }

  const days = Number(cellData)
  if (!Number.isFinite(days) || days < 0) {
    return <span className="dc-cell-muted">-</span>
  }

  if (days === 0) {
    return <span className="dc-duration-badge dc-duration-badge--forever">永久</span>
  }

  return <span className="dc-cell-tabular">{days} 天</span>
}
