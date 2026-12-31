'use client'

import { History } from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'

import { readLocalHistory } from '@/lib/localHistory'
import type { RecentHistoryItem } from '@/lib/payload'

function mergeRecentHistory(
  serverItems: RecentHistoryItem[],
  localItems: RecentHistoryItem[],
  limit = 4,
): RecentHistoryItem[] {
  if (localItems.length === 0) return serverItems.slice(0, limit)
  const byKey = new Map<string, RecentHistoryItem>()
  for (const item of serverItems) {
    byKey.set(item.key, item)
  }
  for (const local of localItems) {
    const prev = byKey.get(local.key)
    if (!prev || Date.parse(local.lastViewedAt) >= Date.parse(prev.lastViewedAt)) {
      byKey.set(local.key, {
        ...prev,
        ...local,
        coverUrl: local.coverUrl || prev?.coverUrl || null,
        categoryName: local.categoryName || prev?.categoryName,
      })
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => Date.parse(b.lastViewedAt) - Date.parse(a.lastViewedAt))
    .slice(0, limit)
}

export function ContinueViewingStripClient({
  initialItems,
}: {
  initialItems: RecentHistoryItem[]
}) {
  const [items, setItems] = useState<RecentHistoryItem[]>(initialItems)

  const syncFromLocal = useCallback(() => {
    const localItems = readLocalHistory()
    setItems(mergeRecentHistory(initialItems, localItems, 4))
  }, [initialItems])

  useEffect(() => {
    syncFromLocal()
    const handleRefresh = () => syncFromLocal()
    window.addEventListener('pageshow', handleRefresh)
    window.addEventListener('focus', handleRefresh)
    window.addEventListener('storage', handleRefresh)
    return () => {
      window.removeEventListener('pageshow', handleRefresh)
      window.removeEventListener('focus', handleRefresh)
      window.removeEventListener('storage', handleRefresh)
    }
  }, [syncFromLocal])

  if (items.length === 0) return null

  // 仅 1–2 条时收敛为紧凑单行横条，避免 4 列网格右侧大面积留白
  if (items.length <= 2) {
    return (
      <section
        aria-label="继续浏览"
        data-testid="continue-viewing-strip"
        className="flex flex-col gap-2.5 rounded-[10px] border px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-start">
          <div
            className="flex items-center gap-1.5 text-[12.5px] font-medium"
            style={{ color: 'var(--text)' }}
          >
            <History className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
            <span>继续浏览</span>
          </div>
          <Link
            prefetch={false}
            href="/account?tab=history"
            className="inline-flex min-h-[32px] items-center text-[12px] transition-colors hover:text-[var(--text)] sm:hidden"
            style={{ color: 'var(--text-muted)' }}
          >
            全部足迹 →
          </Link>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          {items.map((item) => (
            <Link
              prefetch={false}
              key={item.key}
              href={item.href}
              data-testid="continue-viewing-card"
              className="group flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-[7px] border px-2 py-1.5 transition-colors hover:border-[var(--border-strong)] sm:max-w-[340px]"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
            >
              <div
                className="h-8 w-12 shrink-0 overflow-hidden rounded-[4px]"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                {item.coverUrl ? (
                  <img
                    src={item.coverUrl}
                    alt={item.title}
                    loading="lazy"
                    decoding="async"
                    className="media-zoom h-full w-full object-cover object-top"
                  />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <span
                  data-testid="continue-viewing-label"
                  className="block truncate text-[10.5px] leading-tight"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {item.categoryName || item.badge}
                </span>
                <p
                  className="truncate text-[12.5px] font-medium leading-snug group-hover:opacity-75"
                  style={{ color: 'var(--text)' }}
                >
                  {item.title}
                </p>
              </div>
            </Link>
          ))}
        </div>

        <Link
          prefetch={false}
          href="/account?tab=history"
          className="hidden min-h-[32px] shrink-0 items-center text-[12px] transition-colors hover:text-[var(--text)] sm:inline-flex"
          style={{ color: 'var(--text-muted)' }}
        >
          全部足迹 →
        </Link>
      </section>
    )
  }

  return (
    <section
      aria-label="继续浏览"
      data-testid="continue-viewing-strip"
      className="space-y-3 border-t pt-6"
      style={{ borderColor: 'var(--border)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div
          className="flex items-center gap-1.5 text-[13px] font-medium"
          style={{ color: 'var(--text)' }}
        >
          <History className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>继续浏览</span>
        </div>
        <Link
          prefetch={false}
          href="/account?tab=history"
          className="inline-flex min-h-[32px] items-center text-[12px] transition-colors hover:text-[var(--text)]"
          style={{ color: 'var(--text-muted)' }}
        >
          全部足迹 →
        </Link>
      </div>
      <div
        className={`grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 ${
          items.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
        }`}
      >
        {items.map((item) => (
          <Link
            prefetch={false}
            key={item.key}
            href={item.href}
            data-testid="continue-viewing-card"
            className="group flex min-h-[60px] min-w-0 items-center gap-3 rounded-[8px] border p-2 transition-colors hover:border-[var(--border-strong)]"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            <div
              className="h-11 w-16 shrink-0 overflow-hidden rounded-[6px]"
              style={{ backgroundColor: 'var(--surface-muted)' }}
            >
              {item.coverUrl ? (
                <img
                  src={item.coverUrl}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  className="media-zoom h-full w-full object-cover object-top"
                />
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <span
                data-testid="continue-viewing-label"
                className="block truncate text-[10.5px] leading-tight"
                style={{ color: 'var(--text-muted)' }}
              >
                {item.categoryName || item.badge}
              </span>
              <p
                className="truncate text-[12.5px] font-medium leading-snug group-hover:opacity-75"
                style={{ color: 'var(--text)' }}
              >
                {item.title}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  )
}
