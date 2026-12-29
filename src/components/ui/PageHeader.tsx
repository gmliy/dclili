import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import React from 'react'

type PageHeaderProps = {
  title: string
  description?: string
  badge?: React.ReactNode
  backHref?: string
  backLabel?: string
  actions?: React.ReactNode
  meta?: React.ReactNode
  border?: boolean
  className?: string
}

export function PageHeader({
  title,
  description,
  badge,
  backHref,
  backLabel,
  actions,
  meta,
  border = true,
  className = '',
}: PageHeaderProps) {
  return (
    <header
      className={`${border ? 'border-b pb-5' : ''} space-y-2.5 ${className}`}
      style={border ? { borderColor: 'var(--border)' } : undefined}
    >
      {backHref && (
        <div>
          <Link
            prefetch={false}
            href={backHref}
            className="inline-flex h-7 items-center gap-1.5 text-[13px] transition-colors hover:text-[var(--text)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{backLabel || '返回'}</span>
          </Link>
        </div>
      )}

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="page-title">{title}</h1>
            {badge}
          </div>
          {description && (
            <p className="max-w-2xl text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {description}
            </p>
          )}
        </div>

        {(actions || meta) && (
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            {meta && (
              <div className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                {meta}
              </div>
            )}
            {actions}
          </div>
        )}
      </div>
    </header>
  )
}
