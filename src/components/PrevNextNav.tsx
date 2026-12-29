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
}: {
  collection: TargetCollection
  data: PrevNextResult
  galleryType?: 'photo' | 'portrait'
}) {
  if (!data.prev && !data.next) return null
  const label =
    collection === 'galleries' && galleryType === 'portrait'
      ? { prev: '上一套写真', next: '下一套写真' }
      : LABELS[collection]

  return (
    <nav
      aria-label="连续浏览导航"
      className="space-y-2.5 border-t pt-6"
      style={{ borderColor: 'var(--border)' }}
    >
      {data.scopeLabel && (
        <p className="text-[11px] font-medium tracking-wider uppercase" style={{ color: 'var(--text-muted)' }}>
          同分类连看 · {data.scopeLabel}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {data.prev ? (
          <Link
            prefetch={false}
            href={data.prev.href}
            className="group flex min-h-16 items-center gap-3 rounded-[8px] border px-4 py-3 transition-colors hover:border-[var(--border-strong)]"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
            }}
          >
            <ChevronLeft
              className="h-4 w-4 shrink-0 transition-transform group-hover:-translate-x-0.5"
              style={{ color: 'var(--text-muted)' }}
            />
            <div className="min-w-0 flex-1">
              <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {label.prev}
              </span>
              <span
                className="mt-0.5 block truncate text-sm font-medium group-hover:underline"
                style={{ color: 'var(--text)' }}
              >
                {data.prev.title}
              </span>
            </div>
          </Link>
        ) : (
          <div className="hidden sm:block" aria-hidden="true" />
        )}

        {data.next ? (
          <Link
            prefetch={false}
            href={data.next.href}
            className="group flex min-h-16 items-center justify-end gap-3 rounded-[8px] border px-4 py-3 text-right transition-colors hover:border-[var(--border-strong)]"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="min-w-0 flex-1">
              <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {label.next}
              </span>
              <span
                className="mt-0.5 block truncate text-sm font-medium group-hover:underline"
                style={{ color: 'var(--text)' }}
              >
                {data.next.title}
              </span>
            </div>
            <ChevronRight
              className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              style={{ color: 'var(--text-muted)' }}
            />
          </Link>
        ) : (
          <div className="hidden sm:block" aria-hidden="true" />
        )}
      </div>
    </nav>
  )
}
