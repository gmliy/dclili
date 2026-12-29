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
    <div className="flex items-baseline justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        <h2 className="section-title">{title}</h2>
        {description && (
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            {description}
          </p>
        )}
      </div>

      {href && (
        <Link
          prefetch={false}
          href={href}
          className="inline-flex shrink-0 items-center gap-1 text-[13px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text)]"
        >
          <span>{actionLabel}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </div>
  )
}
