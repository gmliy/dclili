'use client'

import Link from 'next/link'
import React from 'react'

export function RedeemListDescription() {
  return (
    <p className="dc-collection-desc">
      底层兑换码数据表。日常批量制卡、导出 CSV/TXT、按批次作废与核销统计，推荐优先在{' '}
      <Link href="/admin-tools?tab=vip" prefetch={false} className="dc-inline-link">
        运营工具箱 → 卡密与 VIP (/admin-tools?tab=vip) ↗
      </Link>{' '}
      操作。
    </p>
  )
}
