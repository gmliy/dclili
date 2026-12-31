import type { AdminViewServerProps } from 'payload'
import React from 'react'

import { AdminToolsClient } from '@/components/AdminToolsClient'

import { AdminCustomViewShell } from './AdminCustomViewShell'

export function ModerationView(props: AdminViewServerProps) {
  const adminEmail =
    typeof props.initPageResult?.req?.user?.email === 'string'
      ? props.initPageResult.req.user.email
      : ''

  return (
    <AdminCustomViewShell
      viewProps={props}
      title="审核中心"
      description="集中处理投稿草稿、待审评论与用户举报反馈"
      hideHeader
    >
      <AdminToolsClient adminEmail={adminEmail} embeddedView="moderation" />
    </AdminCustomViewShell>
  )
}
