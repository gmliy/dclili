import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'

import type { PrevNextResult } from '@/lib/prevNext'
import type { TargetCollection } from '@/payload-types'

const LABELS: Record<TargetCollection, { prev: string; next: string }> = {
  videos: { prev: '上一部视频', next: '下一部视频' },
  galleries: { prev: '上一套图集', next: '下一套图集' },
  articles: { prev: '上一篇文章', next: '下一篇文章' },
}

export function PrevNextNav({
  collection,
  data,
  galleryType,
  compact = false,
}: {
  collection: TargetCollection
  data: PrevNextResult
  galleryType?: 'photo' | 'portrait'
  compact?: boolean
}) {
  if (!data.prev && !data.next) return null
  const label =
    collection === 'galleries' && galleryType === 'portrait'
      ? { prev: '上一套写真', next: '下一套写真' }
      : LABELS[collection]

  const hasBoth = Boolean(data.prev && data.next)

  if (compact) {
    return (
      <nav
        aria-label="上下部切换"
        className={`grid grid-cols-1 divide-y border-y sm:divide-y-0 ${hasBoth ? 'sm:grid-cols-2 sm:divide-x' : ''}`}
        style={{ borderColor: 'var(--border)' }}
      >
        {data.prev && (
          <Link
            prefetch={false}
            href={data.prev.href}
            className="group flex min-w-0 items-center gap-2.5 py-3 pr-2 transition-opacity hover:opacity-75 sm:pr-4"
            style={{ borderColor: 'var(--border)' }}
          >
            <ChevronLeft
              className="h-4 w-4 shrink-0 transition-transform group-hover:-translate-x-0.5"
              style={{ color: 'var(--text-muted)' }}
            />
            <div className="min-w-0 flex-1">
              <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                上一部
              </span>
              <span className="mt-0.5 block truncate text-[13px] font-medium" style={{ color: 'var(--text)' }}>
                {data.prev.title}
              </span>
            </div>
          </Link>
        )}

        {data.next && (
          <Link
            prefetch={false}
            href={data.next.href}
            className={`group flex min-w-0 items-center justify-between gap-2.5 py-3 transition-opacity hover:opacity-75 ${
              hasBoth ? 'sm:pl-4 sm:text-right' : ''
            }`}
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="min-w-0 flex-1">
              <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                下一部
              </span>
              <span className="mt-0.5 block truncate text-[13px] font-medium" style={{ color: 'var(--text)' }}>
                {data.next.title}
              </span>
            </div>
            <ChevronRight
              className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              style={{ color: 'var(--text-muted)' }}
            />
          </Link>
        )}
      </nav>
    )
  }

  return (
    <nav
      aria-label="连续浏览导航"
      className="space-y-3 border-t pt-7"
      style={{ borderColor: 'var(--border)' }}
    >
      {data.scopeLabel && (
        <p className="text-[11px] font-medium tracking-[0.06em] uppercase" style={{ color: 'var(--text-muted)' }}>
          同分类连看 · {data.scopeLabel}
        </p>
      )}
      <div className={hasBoth ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3' : 'grid grid-cols-1'}>
        {data.prev && (
          <Link
            prefetch={false}
            href={data.prev.href}
            className="group flex items-center gap-3 rounded-[14px] border px-4 py-3.5 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-transform group-hover:-translate-x-0.5"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
            >
              <ChevronLeft className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <span className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                {label.prev}
              </span>
              <span
                className="mt-0.5 block truncate text-[14px] font-medium"
                style={{ color: 'var(--text)' }}
              >
                {data.prev.title}
              </span>
            </div>
          </Link>
        )}

        {data.next && (
          <Link
            prefetch={false}
            href={data.next.href}
            className={`group flex items-center justify-between gap-3 rounded-[14px] border px-4 py-3.5 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] ${
              hasBoth ? 'sm:text-right' : ''
            }`}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="min-w-0 flex-1">
              <span className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                {label.next}
              </span>
              <span
                className="mt-0.5 block truncate text-[14px] font-medium"
                style={{ color: 'var(--text)' }}
              >
                {data.next.title}
              </span>
            </div>
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-transform group-hover:translate-x-0.5"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
            >
              <ChevronRight className="h-4 w-4" />
            </span>
          </Link>
        )}
      </div>
    </nav>
  )
}
