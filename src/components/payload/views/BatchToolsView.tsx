import type { AdminViewServerProps } from 'payload'
import React from 'react'

import { AdminToolsClient } from '@/components/AdminToolsClient'

import { AdminCustomViewShell } from './AdminCustomViewShell'

export function BatchToolsView(props: AdminViewServerProps) {
  const adminEmail =
    typeof props.initPageResult?.req?.user?.email === 'string'
      ? props.initPageResult.req.user.email
      : ''

  return (
    <AdminCustomViewShell
      viewProps={props}
      title="批量工具"
      description="同页切换批量内容管理与批量发布（图集整包上传、服务器导入与视频批量导入）"
    >
      <AdminToolsClient adminEmail={adminEmail} embeddedView="batch" />
    </AdminCustomViewShell>
  )
}
