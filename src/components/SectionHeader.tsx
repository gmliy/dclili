import { ArrowRight } from 'lucide-react'
import Link from 'next/link'

type SectionHeaderProps = {
  title: string
  subtitle?: string
  description?: string
  href?: string
  actionLabel?: string
}

export function SectionHeader({
  title,
  description,
  href,
  actionLabel = '查看全部',
}: SectionHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h2 className="section-title">{title}</h2>
        {description && (
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {description}
          </p>
        )}
      </div>

      {href && (
        <Link
          prefetch={false}
          href={href}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[7px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-medium text-[var(--text-secondary)] shadow-[var(--shadow-xs)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
        >
          <span>{actionLabel}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </div>
  )
}
