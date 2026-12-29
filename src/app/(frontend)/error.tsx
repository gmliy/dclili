'use client'

import { AlertTriangle, Home, RotateCcw } from 'lucide-react'
import Link from 'next/link'
import { useEffect } from 'react'

export default function FrontendError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[frontend-error]', error)
  }, [error])

  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
      <div
        className="mb-4 flex h-12 w-12 items-center justify-center rounded-[10px] border"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--border)',
          color: 'var(--text-secondary)',
        }}
      >
        <AlertTriangle className="h-5 w-5" />
      </div>
      <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
        页面加载出现异常
      </h1>
      <p className="mt-2 text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        可能是网络波动或服务正在重启，请点击下方按钮重试。
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <button type="button" onClick={() => reset()} className="btn-primary h-10 px-5 text-[14px]">
          <RotateCcw className="h-4 w-4" />
          <span>重新加载</span>
        </button>
        <Link prefetch={false} href="/" className="btn-outline h-10 px-5 text-[14px]">
          <Home className="h-4 w-4" />
          <span>返回首页</span>
        </Link>
      </div>
    </div>
  )
}
