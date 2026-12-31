'use client'

import { ChevronDown, Download, Receipt, X } from 'lucide-react'
import dynamic from 'next/dynamic'
import React, { useCallback, useState } from 'react'

const AdminOrdersPanel = dynamic(
  () => import('@/components/AdminOrdersPanel').then((m) => m.AdminOrdersPanel),
  { ssr: false },
)

export function OrderListActions() {
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const showMsg = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text })
  }, [])

  return (
    <div className="dc-admin-embed dc-list-toolbar">
      <div className="dc-list-toolbar__row">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="dc-list-toolbar__btn dc-list-toolbar__btn--primary"
          aria-expanded={open}
        >
          <Receipt size={14} strokeWidth={1.8} />
          <span>订单对账与补单</span>
          <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        <a href="/site-api/admin/orders?format=csv" className="dc-list-toolbar__btn">
          <Download size={14} strokeWidth={1.8} />
          <span>导出订单 CSV</span>
        </a>
      </div>

      {notice ? (
        <div className={`dc-list-toolbar__notice ${notice.type === 'ok' ? 'is-ok' : 'is-err'}`}>
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="关闭提示"
            className="inline-flex h-6 w-6 items-center justify-center border-0 bg-transparent text-current"
          >
            <X size={13} />
          </button>
        </div>
      ) : null}

      {open ? (
        <div className="dc-list-toolbar__panel">
          <AdminOrdersPanel onMessage={showMsg} />
        </div>
      ) : null}
    </div>
  )
}
