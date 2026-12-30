'use client'

import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'

import { Input } from '@/components/ui/FormControls'
import type { TagChannelStat } from '@/lib/taxonomyStats'

type ChannelKey = 'all' | 'galleries' | 'videos' | 'articles'
type SortKey = 'hot' | 'name'

const CHANNELS: ReadonlyArray<{ key: ChannelKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'galleries', label: '写真' },
  { key: 'videos', label: '视频' },
  { key: 'articles', label: '文章' },
]

const SORT_OPTIONS: ReadonlyArray<{ key: SortKey; label: string }> = [
  { key: 'hot', label: '热度' },
  { key: 'name', label: '名称' },
]

const TOP_COUNT = 8
const DEFAULT_REST_LIMIT = 20

function getChannelCount(tag: TagChannelStat, channel: ChannelKey): number {
  if (channel === 'galleries') return tag.galleries
  if (channel === 'videos') return tag.videos
  if (channel === 'articles') return tag.articles
  return tag.total
}

function compareByHot(a: TagChannelStat, b: TagChannelStat, channel: ChannelKey): number {
  const diff = getChannelCount(b, channel) - getChannelCount(a, channel)
  if (diff !== 0) return diff
  const totalDiff = b.total - a.total
  if (totalDiff !== 0) return totalDiff
  return a.name.localeCompare(b.name, 'zh-CN')
}

function compareByName(a: TagChannelStat, b: TagChannelStat): number {
  return a.name.localeCompare(b.name, 'zh-CN')
}

export function TagsExplorerClient({
  tags,
  initialChannel = 'all',
}: {
  tags: TagChannelStat[]
  initialChannel?: ChannelKey
}) {
  const [channel, setChannel] = useState<ChannelKey>(initialChannel)
  const [sortBy, setSortBy] = useState<SortKey>('hot')
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    setChannel(initialChannel)
  }, [initialChannel])

  const trimmedQuery = query.trim().toLowerCase()
  const isSearching = trimmedQuery.length > 0

  const channelTags = useMemo(() => {
    return tags.filter((t) => {
      if (channel === 'videos') return t.videos > 0
      if (channel === 'galleries') return t.galleries > 0
      if (channel === 'articles') return t.articles > 0
      return true
    })
  }, [channel, tags])

  const searchResults = useMemo(() => {
    if (!isSearching) return []
    const matched = channelTags.filter(
      (t) =>
        t.name.toLowerCase().includes(trimmedQuery) ||
        t.slug.toLowerCase().includes(trimmedQuery),
    )
    return matched.sort((a, b) =>
      sortBy === 'name' ? compareByName(a, b) : compareByHot(a, b, channel),
    )
  }, [channel, channelTags, isSearching, sortBy, trimmedQuery])

  const { topTags, restTags } = useMemo(() => {
    if (isSearching) return { topTags: [] as TagChannelStat[], restTags: [] as TagChannelStat[] }
    const byHot = [...channelTags].sort((a, b) => compareByHot(a, b, channel))
    const top = byHot.slice(0, TOP_COUNT)
    const topIds = new Set(top.map((t) => t.id))
    const rest = channelTags
      .filter((t) => !topIds.has(t.id))
      .sort((a, b) =>
        sortBy === 'name' ? compareByName(a, b) : compareByHot(a, b, channel),
      )
    return { topTags: top, restTags: rest }
  }, [channel, channelTags, isSearching, sortBy])

  const visibleRestTags = expanded ? restTags : restTags.slice(0, DEFAULT_REST_LIMIT)
  const remainingCount = Math.max(0, restTags.length - DEFAULT_REST_LIMIT)

  const handleChannelChange = (next: ChannelKey) => {
    setChannel(next)
    setExpanded(false)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (next === 'all') url.searchParams.delete('channel')
      else url.searchParams.set('channel', next)
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
    }
  }

  const buildTagHref = (slug: string) =>
    channel === 'all'
      ? `/tags/${encodeURIComponent(slug)}`
      : `/tags/${encodeURIComponent(slug)}?type=${channel}`

  return (
    <div className="space-y-8">
      {/* 极简页头：标题「标签」+ 浅灰总数，无副标题 */}
      <header className="space-y-4">
        <div className="flex items-baseline gap-2.5">
          <h1 className="page-title">标签</h1>
          <span
            className="tabular-nums text-[14px] font-normal"
            style={{ color: 'var(--text-muted)' }}
          >
            {channelTags.length}
          </span>
        </div>

        {/* 频道下划线 Tab + 紧凑搜索与排序栏 */}
        <div
          className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:border-b"
          style={{ borderColor: 'var(--border)' }}
        >
          <div
            role="tablist"
            aria-label="频道筛选"
            className="scroll-hint-x flex items-center gap-6 overflow-x-auto border-b sm:gap-7 md:border-b-0"
            style={{ borderColor: 'var(--border)' }}
          >
            {CHANNELS.map((item) => {
              const active = channel === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleChannelChange(item.key)}
                  className={`relative inline-flex min-h-[42px] shrink-0 items-center whitespace-nowrap px-0.5 text-[14px] transition-colors ${
                    active
                      ? 'font-semibold text-[var(--text)]'
                      : 'font-normal text-[var(--text-secondary)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px]"
                      style={{ backgroundColor: 'var(--text)' }}
                    />
                  )}
                </button>
              )
            })}
          </div>

          <div className="flex min-w-0 items-center gap-2 md:pb-2">
            <div className="min-w-0 flex-1 md:w-52 md:flex-initial">
              <Input
                type="search"
                controlSize="sm"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索标签..."
                aria-label="搜索标签"
                leftIcon={<Search className="h-3.5 w-3.5" strokeWidth={1.6} />}
                rightElement={
                  query ? (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="清空搜索"
                      className="flex h-6 w-6 items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--surface-subtle)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.6} />
                    </button>
                  ) : undefined
                }
                className="h-9 rounded-[7px] md:h-8"
              />
            </div>

            <div
              role="group"
              aria-label="排序方式"
              className="inline-flex h-9 shrink-0 items-center rounded-[7px] border border-[var(--border)] bg-[var(--surface)] p-0.5 md:h-8"
            >
              {SORT_OPTIONS.map((opt) => {
                const active = sortBy === opt.key
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSortBy(opt.key)}
                    className={`inline-flex h-full items-center rounded-[5px] px-2.5 text-[12.5px] whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </header>

      {/* 内容区：搜索态直接展示全部匹配结果；默认态展示「热门 Top 8」无框网格 + 其余标签 */}
      {isSearching ? (
        <section aria-label="匹配标签" className="space-y-4">
          <div className="flex items-center justify-between text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            <span>
              匹配结果 <span className="tabular-nums">{searchResults.length}</span>
            </span>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="transition-colors hover:text-[var(--text)]"
            >
              清除筛选
            </button>
          </div>

          {searchResults.length === 0 ? (
            <div
              className="border-t py-14 text-center text-[13.5px]"
              style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
            >
              未找到匹配的标签
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-5 sm:grid-cols-3 sm:gap-x-7 lg:grid-cols-4 lg:gap-x-8">
              {searchResults.map((tag) => (
                <Link
                  key={tag.id}
                  prefetch={false}
                  href={buildTagHref(tag.slug)}
                  className="group flex min-h-[44px] min-w-0 items-center justify-between gap-3 border-b border-[var(--border)] py-2.5 transition-colors hover:border-[var(--text)]"
                >
                  <span
                    className="min-w-0 truncate text-[14px] font-medium transition-opacity group-hover:opacity-70"
                    style={{ color: 'var(--text)' }}
                  >
                    {tag.name}
                  </span>
                  <span
                    className="shrink-0 tabular-nums text-[12.5px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {getChannelCount(tag, channel)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      ) : channelTags.length === 0 ? (
        <div
          className="border-t py-14 text-center text-[13.5px]"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          当前频道暂无标签
        </div>
      ) : (
        <div className="space-y-10">
          {/* 热门 Top 8：极简无框网格（手机 2 列 / 平板 3 列 / PC 4 列，发丝底线分隔） */}
          <section aria-label="热门 Top 8" className="space-y-3">
            <h2
              className="text-[12px] font-medium tracking-[0.04em]"
              style={{ color: 'var(--text-muted)' }}
            >
              热门 Top 8
            </h2>
            <div className="grid grid-cols-2 gap-x-5 sm:grid-cols-3 sm:gap-x-7 lg:grid-cols-4 lg:gap-x-8">
              {topTags.map((tag) => (
                <Link
                  key={tag.id}
                  prefetch={false}
                  href={buildTagHref(tag.slug)}
                  className="group flex min-h-[44px] min-w-0 items-center justify-between gap-3 border-b border-[var(--border)] py-2.5 transition-colors hover:border-[var(--text)]"
                >
                  <span
                    className="min-w-0 truncate text-[14px] font-medium transition-opacity group-hover:opacity-70"
                    style={{ color: 'var(--text)' }}
                  >
                    {tag.name}
                  </span>
                  <span
                    className="shrink-0 tabular-nums text-[12.5px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {getChannelCount(tag, channel)}
                  </span>
                </Link>
              ))}
            </div>
          </section>

          {/* 其余标签：纯文字 + 右侧浅灰等宽数字，默认最多 20 个 + 轻量展开按钮 */}
          {restTags.length > 0 && (
            <section aria-label="更多标签" className="space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2
                  className="text-[12px] font-medium tracking-[0.04em]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  更多标签
                </h2>
                <span
                  className="tabular-nums text-[12px]"
                  style={{ color: 'var(--text-faint)' }}
                >
                  {restTags.length}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {visibleRestTags.map((tag) => (
                  <Link
                    key={tag.id}
                    prefetch={false}
                    href={buildTagHref(tag.slug)}
                    className="inline-flex min-h-[34px] max-w-full items-center gap-2 rounded-[6px] border border-[var(--border)] px-3 py-1 text-[13px] text-[var(--text-body)] transition-colors hover:border-[var(--text)] hover:text-[var(--text)]"
                  >
                    <span className="min-w-0 truncate">{tag.name}</span>
                    <span
                      className="shrink-0 tabular-nums text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {getChannelCount(tag, channel)}
                    </span>
                  </Link>
                ))}
              </div>

              {remainingCount > 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => !prev)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[6px] px-2.5 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                  >
                    {expanded ? (
                      <>
                        <span>收起</span>
                        <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.6} />
                      </>
                    ) : (
                      <>
                        <span>展开全部（其余 {remainingCount} 个）</span>
                        <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.6} />
                      </>
                    )}
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  )
}
