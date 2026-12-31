import type { AdminViewServerProps } from 'payload'
import React from 'react'

import { AdminCustomViewShell } from './AdminCustomViewShell'
import { AnalyticsViewClient } from './AnalyticsViewClient'

export function AnalyticsView(props: AdminViewServerProps) {
  return (
    <AdminCustomViewShell
      viewProps={props}
      title="运营数据"
      description="站点营收转化、热门搜索词统计与定时内容发布排期"
    >
      <AnalyticsViewClient />
    </AdminCustomViewShell>
  )
}
