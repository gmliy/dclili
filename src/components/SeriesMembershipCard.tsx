import { ArrowUpRight, Layers } from 'lucide-react'
import Link from 'next/link'

import type { RelatedSeriesBlock } from '@/lib/series'
import type { TargetCollection } from '@/payload-types'

const TYPE_TAG: Record<TargetCollection, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
}

export function SeriesMembershipCard({
  seriesList,
  currentType,
  currentId,
}: {
  seriesList: RelatedSeriesBlock[]
  currentType: TargetCollection
  currentId: number
}) {
  if (!seriesList || seriesList.length === 0) return null

  return (
    <section
      data-testid="series-membership-section"
      className="space-y-4 border-t pt-7"
      style={{ borderColor: 'var(--border)' }}
    >
      {seriesList.map((series) => {
        const distinctTypes = new Set(series.items.map((entry) => entry.type))
        const isMixedTypes = distinctTypes.size > 1
        const headingText = /专题|合集/.test(series.title)
          ? series.title
          : `专题合集 · ${series.title}`

        const total = series.items.length
        const currentIdx = series.items.findIndex(
          (entry) => entry.type === currentType && entry.id === currentId,
        )
        const windowSize = 8
        const startIdx =
          total <= windowSize || currentIdx < 0
            ? 0
            : Math.max(0, Math.min(currentIdx - 3, total - windowSize))
        const visibleItems = series.items.slice(startIdx, startIdx + windowSize)

        return (
          <div
            key={series.id}
            data-testid="series-membership-card"
            className="overflow-hidden rounded-[12px] border"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div
              className="flex items-center justify-between gap-3 border-b px-4 py-3"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <Layers className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                <h2
                  data-testid="series-membership-heading"
                  title={headingText}
                  className="truncate text-[13.5px] font-semibold tracking-[-0.01em]"
                  style={{ color: 'var(--text)' }}
                >
                  {headingText}
                </h2>
                <span
                  className="tabular-nums shrink-0 text-[11.5px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {series.items.length} 篇
                </span>
              </div>
              <Link
                prefetch={false}
                href={`/series/${encodeURIComponent(series.slug)}`}
                className="inline-flex shrink-0 items-center gap-0.5 text-[12px] font-medium transition-colors hover:text-[var(--text)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span>完整专题</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div data-testid="series-membership-list" className="divide-y divide-[var(--border)]">
              {visibleItems.map((entry, offset) => {
                const displayIndex = startIdx + offset + 1
                const isCurrent = entry.type === currentType && entry.id === currentId
                return (
                  <Link
                    key={`${entry.type}-${entry.id}`}
                    prefetch={false}
                    href={entry.href}
                    aria-current={isCurrent ? 'page' : undefined}
                    data-testid="series-membership-item"
                    data-current={isCurrent ? 'true' : undefined}
                    title={entry.title}
                    className={`flex min-w-0 items-center gap-2.5 px-4 py-2.5 text-[13px] transition-colors ${
                      isCurrent
                        ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--text)]'
                        : 'text-[var(--text-body)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span
                      className="tabular-nums w-6 shrink-0 text-right text-[11.5px] font-normal"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {displayIndex}.
                    </span>
                    {isMixedTypes && (
                      <span
                        data-testid="series-item-type-pill"
                        className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-normal"
                        style={{
                          backgroundColor: 'var(--surface-muted)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {TYPE_TAG[entry.type]}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate tabular-nums leading-[1.4]">
                      {entry.title}
                    </span>
                    {isCurrent && (
                      <span
                        className="shrink-0 text-[11px] font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        当前
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          </div>
        )
      })}
    </section>
  )
}
