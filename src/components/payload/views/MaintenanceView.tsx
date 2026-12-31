import type { AdminViewServerProps } from 'payload'
import React from 'react'

import { AdminToolsClient } from '@/components/AdminToolsClient'

import { AdminCustomViewShell } from './AdminCustomViewShell'

export function MaintenanceView(props: AdminViewServerProps) {
  const adminEmail =
    typeof props.initPageResult?.req?.user?.email === 'string'
      ? props.initPageResult.req.user.email
      : ''

  return (
    <AdminCustomViewShell
      viewProps={props}
      title="维护巡检"
      description="系统健康检查、图片压缩与孤儿媒体清理、资源死链巡检与例行维护"
    >
      <AdminToolsClient adminEmail={adminEmail} embeddedView="maintenance" />
    </AdminCustomViewShell>
  )
}
