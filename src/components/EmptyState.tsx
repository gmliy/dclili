import { ArrowRight, Inbox } from 'lucide-react'
import Link from 'next/link'

type EmptyStateProps = {
  title: string
  description: string
  actionLabel?: string
  actionHref?: string
}

export function EmptyState({
  title,
  description,
  actionLabel = '返回首页',
  actionHref = '/',
}: EmptyStateProps) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-[10px] border px-6 py-14 text-center"
      style={{
        backgroundColor: 'var(--surface-subtle)',
        borderColor: 'var(--border)',
      }}
    >
      <div
        className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-[8px] border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
          color: 'var(--text-muted)',
        }}
      >
        <Inbox className="h-5 w-5" strokeWidth={1.6} />
      </div>
      <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
        {title}
      </h3>
      <p className="mt-1.5 max-w-md text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {description}
      </p>
      <Link
        prefetch={false}
        href={actionHref}
        className="btn-outline mt-5 h-9 px-4 text-[13px]"
      >
        <span>{actionLabel}</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  )
}
