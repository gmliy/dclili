'use client'

import React from 'react'

type IsModelBadgeCellProps = {
  cellData?: unknown
  rowData?: {
    isModel?: boolean | null
  }
}

export function IsModelBadgeCell({ cellData, rowData }: IsModelBadgeCellProps) {
  const isModel = typeof cellData === 'boolean' ? cellData : Boolean(rowData?.isModel)

  return isModel ? (
    <span className="dc-is-model-badge dc-is-model-badge--model" title="该标签为模特，会进入前台模特专栏聚合">
      模特
    </span>
  ) : (
    <span className="dc-is-model-badge" title="普通风格/属性标签，不进入模特专栏">
      普通标签
    </span>
  )
}