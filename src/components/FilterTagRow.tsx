'use client'

import { ChevronDown, ChevronUp, Hash } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'

export type FilterTagItem = {
  id: number
  slug: string
  name: string
  href: string
  active: boolean
}

type FilterTagRowProps = {
  tags: FilterTagItem[]
  allTagsHref: string
  hasActiveTag: boolean
  compact?: boolean
  maxCollapsed?: number
}

export function FilterTagRow({
  tags,
  allTagsHref,
  hasActiveTag,
  compact = false,
  maxCollapsed = 10,
}: FilterTagRowProps) {
  const [expanded, setExpanded] = useState(false)

  if (tags.length === 0) return null

  const hasOverflow = tags.length > maxCollapsed
  const visibleTags = (() => {
    if (expanded || !hasOverflow) return tags
    const head = tags.slice(0, maxCollapsed)
    const activeItem = tags.find((t) => t.active)
    if (activeItem && !head.some((t) => t.id === activeItem.id)) {
      return [...head.slice(0, maxCollapsed - 1), activeItem]
    }
    return head
  })()

  const hiddenCount = Math.max(0, tags.length - visibleTags.length)

  return (
    <div
      className={
        expanded
          ? 'flex flex-wrap items-center gap-1.5 pb-0.5'
          : 'scroll-hint-x flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5'
      }
      aria-label="标签筛选"
    >
      {!compact && (
        <Link
          prefetch={false}
          href={allTagsHref}
          aria-current={!hasActiveTag ? 'true' : undefined}
          className={`inline-flex h-7 shrink-0 items-center rounded-full border px-3 text-[12px] transition-colors ${
            !hasActiveTag
              ? 'border-[var(--text)] bg-[var(--surface)] font-medium text-[var(--text)]'
              : 'border-[var(--border)] bg-transparent text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
          }`}
        >
          全部标签
        </Link>
      )}

      {visibleTags.map((tag) => (
        <Link
          prefetch={false}
          key={tag.id}
          href={tag.href}
          aria-current={tag.active ? 'true' : undefined}
          className={
            compact
              ? `inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-[12px] transition-colors ${
                  tag.active
                    ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                }`
              : `inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-3 text-[12px] transition-colors ${
                  tag.active
                    ? 'border-[var(--text)] bg-[var(--surface)] font-medium text-[var(--text)]'
                    : 'border-transparent bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                }`
          }
        >
          {!compact && <Hash className="h-3 w-3 opacity-55" />}
          <span>{tag.name}</span>
        </Link>
      ))}

      {hasOverflow && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-3 text-[12px] font-medium transition-colors hover:border-[var(--text)] hover:text-[var(--text)]"
          style={{
            borderColor: 'var(--border)',
            backgroundColor: 'var(--surface)',
            color: 'var(--text-secondary)',
          }}
        >
          {expanded ? (
            <>
              <span>收起标签</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              <span>展开更多标签 (+{hiddenCount})</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      )}
    </div>
  )
}
