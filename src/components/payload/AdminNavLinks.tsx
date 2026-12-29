import Link from 'next/link'
import React from 'react'

export function AdminNavLinks() {
  return (
    <div className="dc-admin-nav-shortcuts" aria-label="快捷工作区">
      <div className="dc-admin-nav-brand">
        <span className="dc-admin-nav-brand__mark" aria-hidden="true">DC</span>
        <div className="dc-admin-nav-brand__copy">
          <strong>DCLILI 管理后台</strong>
          <span>内容与运营控制台</span>
        </div>
      </div>

      <div className="dc-admin-nav-shortcut-list">
        <Link href="/admin" prefetch={false} className="dc-admin-nav-shortcut">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect width="7" height="9" x="3" y="3" rx="1.5" />
            <rect width="7" height="5" x="14" y="3" rx="1.5" />
            <rect width="7" height="9" x="14" y="12" rx="1.5" />
            <rect width="7" height="5" x="3" y="16" rx="1.5" />
          </svg>
          <span>工作台总览</span>
        </Link>

        <Link href="/admin-tools" prefetch={false} className="dc-admin-nav-shortcut">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
          </svg>
          <span>站长运营工具箱</span>
        </Link>

        <Link href="/" prefetch={false} className="dc-admin-nav-shortcut">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M15 3h6v6" />
            <path d="M10 14 21 3" />
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          </svg>
          <span>访问站点前台</span>
        </Link>
      </div>
    </div>
  )
}
