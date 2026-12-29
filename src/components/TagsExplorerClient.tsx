'use client'

import { ArrowRight, Hash, Search } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'

import { Input, Select } from '@/components/ui/FormControls'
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
  const [query, setQuery] = useState('')

  useEffect(() => {
    setChannel(initialChannel)
  }, [initialChannel])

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
    key: 'galleries' | 'videos' | 'articles'
    title: string
    unit: string
    total: number
  }> = [
    {
      key: 'galleries',
      title: '写真与图集',
      unit: '套',
      total: tags.reduce((sum, t) => sum + t.galleries, 0),
    },
    {
      key: 'videos',
      title: '视频频道',
      unit: '部',
      total: tags.reduce((sum, t) => sum + t.videos, 0),
    },
    {
      key: 'articles',
      title: '专栏文章',
      unit: '篇',
      total: tags.reduce((sum, t) => sum + t.articles, 0),
    },
  ]

  return (
    <div className="space-y-8">
      {/* 极简标签广场页头 */}
      <header
        className="flex flex-col justify-between gap-4 border-b pb-5 md:flex-row md:items-end"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="page-title">热门标签</h1>
            <span
              className="tabular-nums inline-flex h-6 items-center rounded-full px-2.5 text-[11.5px] font-medium"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
            >
              {tags.length} 个标签
            </span>
          </div>
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            按主题标签快速探索全站人像写真、高清视频与深度专栏
          </p>
        </div>

        <div className="flex w-full items-center gap-2 md:w-auto">
          <div className="min-w-0 flex-1 md:w-56 md:flex-initial">
            <Input
              type="search"
              controlSize="md"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="筛选标签名称..."
              aria-label="搜索标签名称"
              leftIcon={<Search className="h-4 w-4" />}
              className="rounded-full"
            />
          </div>
          <div className="w-[118px] shrink-0">
            <Select
              controlSize="md"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="标签排序"
              className="rounded-full"
            >
              <option value="total">综合热度</option>
              <option value="galleries">按写真数</option>
              <option value="videos">按视频数</option>
              <option value="articles">按文章数</option>
            </Select>
          </div>
        </div>
      </header>

      {/* 频道切换 + 精致标签云 */}
      <section className="space-y-5">
        <div
          className="inline-flex items-center rounded-full border p-[2px]"
          style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
        >
          {(
            [
              ['all', '全部'],
              ['galleries', '写真'],
              ['videos', '视频'],
              ['articles', '文章'],
            ] as const
          ).map(([k, l]) => {
            const active = channel === k
            return (
              <button
                key={k}
                type="button"
                onClick={() => setChannel(k)}
                className={`h-7.5 rounded-full px-3.5 text-[12.5px] font-medium transition-all ${
                  active ? 'shadow-xs' : 'hover:text-[var(--text)]'
                }`}
                style={
                  active
                    ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                    : { color: 'var(--text-muted)' }
                }
              >
                {l}
              </button>
            )
          })}
        </div>

        {filtered.length === 0 ? (
          <div
            className="rounded-[16px] border border-dashed py-12 text-center text-sm"
            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
          >
            未找到匹配的标签
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {filtered.map((t) => (
              <Link
                key={t.id}
                prefetch={false}
                href={`/tags/${encodeURIComponent(t.slug)}`}
                className="group inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-[13px] text-[var(--text)] transition-all hover:border-[var(--text)] hover:bg-[var(--surface-subtle)]"
              >
                <Hash className="h-3.5 w-3.5 opacity-45 transition-opacity group-hover:opacity-80" />
                <span className="font-medium">{t.name}</span>
                <span
                  className="tabular-nums rounded-full px-1.5 py-0.5 text-[10.5px] font-medium"
                  style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-muted)' }}
                >
                  {activeNum(t)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* 三频道分榜统计 */}
      <section className="space-y-4 border-t pt-8" style={{ borderColor: 'var(--border)' }}>
        <div className="flex items-baseline justify-between">
          <h2 className="section-title">频道标签排行</h2>
          <Link
            prefetch={false}
            href="/categories"
            className="inline-flex items-center gap-1 text-[12.5px] font-medium transition-colors hover:text-[var(--text)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>浏览全部栏目</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {channelCols.map((col) => {
            const ranked = [...tags].sort((a, b) => b[col.key] - a[col.key]).slice(0, 5)
            const maxVal = Math.max(1, ranked[0]?.[col.key] || 1)
            return (
              <div
                key={col.key}
                className="rounded-[16px] border p-5"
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
                  <span
                    className="tabular-nums rounded-full px-2 py-0.5 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-muted)' }}
                  >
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
                        <div className="flex items-center justify-between gap-2 text-[12.5px]">
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className="tabular-nums flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                              style={
                                idx === 0
                                  ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                                  : { backgroundColor: 'var(--surface-subtle)', color: 'var(--text-muted)' }
                              }
                            >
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
                          className="mt-2 h-[3px] w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: 'var(--surface-subtle)' }}
                        >
                          <div
                            className="h-full rounded-full transition-[width] duration-300"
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
