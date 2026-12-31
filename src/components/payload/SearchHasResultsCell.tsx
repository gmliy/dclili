'use client'

import React from 'react'

type SearchHasResultsCellProps = {
  cellData?: unknown
}

export function SearchHasResultsCell({ cellData }: SearchHasResultsCellProps) {
  const hasResults = Boolean(cellData)

  return (
    <span className={`dc-search-result-badge ${hasResults ? 'is-hit' : 'is-miss'}`}>
      {hasResults ? '有结果' : '无结果'}
    </span>
  )
}
