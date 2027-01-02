import type { AdminViewServerProps } from 'payload'
import React from 'react'

import { AdminCustomViewShell } from './AdminCustomViewShell'
import { SeoSettingsViewClient } from './SeoSettingsViewClient'

export function SeoSettingsView(props: AdminViewServerProps) {
  return (
    <AdminCustomViewShell
      viewProps={props}
      title="SEO 设置"
      description="集中管理全站默认社交分享图、搜索引擎站长验证、IndexNow 实时推送、官方社媒、第三方流量统计与自定义代码注入，保存后即时生效"
    >
      <SeoSettingsViewClient />
    </AdminCustomViewShell>
  )
}
