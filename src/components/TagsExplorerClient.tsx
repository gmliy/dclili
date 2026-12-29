'use client'

import { Hash, Search } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'

import { Input, Select } from '@/components/ui/FormControls'
import { PageHeader } from '@/components/ui/PageHeader'
import type { TagChannelStat } from '@/lib/taxonomyStats'

type ChannelKey = 'all' | 'videos' | 'galleries' | 'articles'
type SortKey = 'total' | 'videos' | 'galleries' | 'articles'

export function TagsExplorerClient({
  tags,
  initialChannel = 'all',
}: {
  tags: TagChannelStat[]
  initialChannel?: ChannelKey
}) {
  const [channel, setChannel] = useState<ChannelKey>(initialChannel)
  const [sortBy, setSortBy] = useState<SortKey>('total')

  useEffect(() => {
    setChannel(initialChannel)
  }, [initialChannel])
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return tags
      .filter((t) => {
        if (channel === 'videos' && t.videos === 0) return false
        if (channel === 'galleries' && t.galleries === 0) return false
        if (channel === 'articles' && t.articles === 0) return false
        if (q && !t.name.toLowerCase().includes(q) && !t.slug.toLowerCase().includes(q)) return false
        return true
      })
      .sort((a, b) => {
        if (sortBy === 'videos') return b.videos - a.videos
        if (sortBy === 'galleries') return b.galleries - a.galleries
        if (sortBy === 'articles') return b.articles - a.articles
        return b.total - a.total
      })
  }, [channel, query, sortBy, tags])

  const activeNum = (t: TagChannelStat) => {
    if (channel === 'videos') return t.videos
    if (channel === 'galleries') return t.galleries
    if (channel === 'articles') return t.articles
    return t.total
  }

  const channelCols: Array<{
    key: 'videos' | 'galleries' | 'articles'
    title: string
    unit: string
    total: number
  }> = [
    {
      key: 'videos',
      title: '视频频道',
      unit: '部',
      total: tags.reduce((sum, t) => sum + t.videos, 0),
    },
    {
      key: 'galleries',
      title: '写真频道',
      unit: '套',
      total: tags.reduce((sum, t) => sum + t.galleries, 0),
    },
    {
      key: 'articles',
      title: '文章频道',
      unit: '篇',
      total: tags.reduce((sum, t) => sum + t.articles, 0),
    },
  ]

  return (
    <div className="space-y-8">
      <PageHeader
        title="全部标签"
        description="按主题标签探索全站高清视频、人像写真与深度专栏内容"
        actions={
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="min-w-0 flex-1 sm:w-56 sm:flex-initial">
              <Input
                type="search"
                controlSize="md"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索标签名称..."
                aria-label="搜索标签名称"
                leftIcon={<Search className="h-4 w-4" />}
              />
            </div>
            <div className="w-[116px] shrink-0">
              <Select
                controlSize="md"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="标签排序"
              >
                <option value="total">综合热度</option>
                <option value="videos">按视频数</option>
                <option value="galleries">按写真数</option>
                <option value="articles">按文章数</option>
              </Select>
            </div>
          </div>
        }
      />

      {/* 频道切换 + 建筑感标签索引 */}
      <section className="card-surface space-y-5 p-5 sm:p-6">
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-[9px] border p-1"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border)',
          }}
        >
          {(
            [
              ['all', '全部'],
              ['videos', '视频'],
              ['galleries', '写真'],
              ['articles', '文章'],
            ] as const
          ).map(([k, l]) => {
            const active = channel === k
            return (
              <button
                key={k}
                type="button"
                onClick={() => setChannel(k)}
                className={`h-8 rounded-[7px] px-3 text-[13px] transition-all ${
                  active ? 'font-semibold shadow-[var(--shadow-xs)]' : 'font-normal hover:text-[var(--text)]'
                }`}
                style={
                  active
                    ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                {l}
              </button>
            )
          })}
        </div>

        {filtered.length === 0 ? (
          <div className="py-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            未找到匹配的标签
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {filtered.map((t) => (
              <Link
                key={t.id}
                prefetch={false}
                href={`/tags/${encodeURIComponent(t.slug)}`}
                className="group inline-flex h-9 items-center gap-1.5 rounded-[7px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-[13px] text-[var(--text-body)] transition-colors hover:border-[var(--text)] hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]"
              >
                <Hash className="h-3.5 w-3.5 opacity-55" />
                <span className="font-medium">{t.name}</span>
                <span
                  className="rounded-[4px] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-muted)] transition-colors group-hover:bg-[var(--accent-badge-hover)] group-hover:text-current"
                >
                  {activeNum(t)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* 三频道分榜统计 */}
      <section className="space-y-5 border-t pt-10" style={{ borderColor: 'var(--border)' }}>
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            各频道标签排行统计
          </h2>
          <Link prefetch={false} href="/categories" className="text-xs font-medium hover:underline" style={{ color: 'var(--text-secondary)' }}>
            浏览栏目列表 →
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {channelCols.map((col) => {
            const ranked = [...tags].sort((a, b) => b[col.key] - a[col.key]).slice(0, 5)
            const maxVal = Math.max(1, ranked[0]?.[col.key] || 1)
            return (
              <div
                key={col.key}
                className="rounded-[8px] border p-5"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                }}
              >
                <div
                  className="flex items-baseline justify-between border-b pb-3"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
                    {col.title}
                  </h3>
                  <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {col.total} {col.unit}
                  </span>
                </div>
                <div className="mt-4 space-y-3.5">
                  {ranked.map((item, idx) => {
                    const val = item[col.key]
                    const pct = val > 0 ? Math.max(8, Math.round((val / maxVal) * 100)) : 0
                    return (
                      <Link
                        key={item.id}
                        prefetch={false}
                        href={`/tags/${encodeURIComponent(item.slug)}?type=${col.key}`}
                        className="group block w-full text-left"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="w-4 shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                              {idx + 1}
                            </span>
                            <span className="truncate font-medium group-hover:underline" style={{ color: 'var(--text)' }}>
                              {item.name}
                            </span>
                          </span>
                          <span className="shrink-0 tabular-nums font-medium" style={{ color: 'var(--text-secondary)' }}>
                            {val}
                          </span>
                        </div>
                        <div
                          className="mt-1.5 h-[2px] w-full overflow-hidden rounded-[2px]"
                          style={{ backgroundColor: 'var(--surface-muted)' }}
                        >
                          <div
                            className="h-full transition-[width] duration-300"
                            style={{ width: `${pct}%`, backgroundColor: 'var(--text)' }}
                          />
                        </div>
                      </Link>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
