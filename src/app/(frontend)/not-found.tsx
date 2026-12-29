import { Home, Search } from 'lucide-react'
import Link from 'next/link'

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
      <p
        className="tabular-nums text-[56px] font-semibold leading-none tracking-tight sm:text-[64px]"
        style={{ color: 'var(--text)' }}
      >
        404
      </p>
      <h1 className="mt-4 text-[20px] font-semibold tracking-tight sm:text-[22px]" style={{ color: 'var(--text)' }}>
        页面未找到
      </h1>
      <p className="mt-2 text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        你访问的内容可能已被删除、设为草稿，或者链接地址有误。
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <Link prefetch={false} href="/" className="btn-primary h-10 px-5 text-[14px]">
          <Home className="h-4 w-4" />
          <span>返回首页</span>
        </Link>
        <Link prefetch={false} href="/search" className="btn-outline h-10 px-5 text-[14px]">
          <Search className="h-4 w-4" />
          <span>站内搜索</span>
        </Link>
      </div>
    </div>
  )
}
