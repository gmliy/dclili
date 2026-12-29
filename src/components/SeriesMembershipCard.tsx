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
    <section className="space-y-3 border-t pt-7" style={{ borderColor: 'var(--border)' }}>
      {seriesList.map((series) => (
        <div
          key={series.id}
          className="space-y-3.5 rounded-[14px] border p-4"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 shrink-0" style={{ color: 'var(--text)' }} />
              <span className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                专题合集 · {series.title}
              </span>
              <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {series.items.length} 篇
              </span>
            </div>
            <Link
              prefetch={false}
              href={`/series/${encodeURIComponent(series.slug)}`}
              className="inline-flex items-center gap-0.5 text-xs font-medium transition-colors hover:text-[var(--text)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>完整专题</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {(() => {
              const total = series.items.length
              const currentIdx = series.items.findIndex(
                (entry) => entry.type === currentType && entry.id === currentId,
              )
              const windowSize = 8
              const startIdx =
                total <= windowSize || currentIdx < 0
                  ? 0
                  : Math.max(0, Math.min(currentIdx - 3, total - windowSize))
              return series.items.slice(startIdx, startIdx + windowSize).map((entry, offset) => {
                const displayIndex = startIdx + offset + 1
                const isCurrent = entry.type === currentType && entry.id === currentId
                return (
                  <Link
                    key={`${entry.type}-${entry.id}`}
                    prefetch={false}
                    href={entry.href}
                    aria-current={isCurrent ? 'page' : undefined}
                    className="flex items-center gap-2 rounded-[10px] border px-3 py-2 text-xs transition-colors hover:border-[var(--border-strong)]"
                    style={{
                      backgroundColor: isCurrent ? 'var(--surface)' : 'transparent',
                      borderColor: isCurrent ? 'var(--border-strong)' : 'var(--border)',
                      color: isCurrent ? 'var(--text)' : 'var(--text-body)',
                      fontWeight: isCurrent ? 600 : 400,
                    }}
                  >
                    <span className="tabular-nums shrink-0 text-[11px] opacity-55">{displayIndex}.</span>
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[10px]"
                      style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
                    >
                      {TYPE_TAG[entry.type]}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                    {isCurrent && (
                      <span className="shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        当前
                      </span>
                    )}
                  </Link>
                )
              })
            })()}
          </div>
        </div>
      ))}
    </section>
  )
}
