'use client'

import { SlidersHorizontal, Users, X } from 'lucide-react'
import Link from 'next/link'
import { Suspense, useState } from 'react'

import { SortPreferenceSync } from '@/components/SortPreferenceSync'
import type { Category, Tag } from '@/payload-types'

type SortMode = 'latest' | 'views' | 'likes'
type AccessFilterMode = 'all' | 'free' | 'vip'

type VideoFilterHeaderProps = {
  totalDocs: number
  categories: Category[]
  tags: Tag[]
  activeCategory?: string
  activeTag?: string
  activeSort: SortMode
  activeAccess: AccessFilterMode
}

const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: 'latest', label: '最新' },
  { value: 'views', label: '热门' },
  { value: 'likes', label: '推荐' },
]

const ACCESS_OPTIONS: { value: AccessFilterMode; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'free', label: '免费' },
  { value: 'vip', label: 'VIP' },
]

export function VideoFilterHeader({
  totalDocs,
  categories,
  tags,
  activeCategory,
  activeTag,
  activeSort,
  activeAccess,
}: VideoFilterHeaderProps) {
  const [tagsOpen, setTagsOpen] = useState(false)
  const matchedTag = activeTag ? tags.find((t) => t.slug === activeTag) : undefined

  const buildHref = (
    cat?: string,
    tag?: string,
    sort?: SortMode,
    access?: AccessFilterMode,
    explicitLatest = false,
  ) => {
    const params = new URLSearchParams()
    if (cat) params.set('category', cat)
    if (tag) params.set('tag', tag)
    if (sort && (sort !== 'latest' || explicitLatest)) params.set('sort', sort)
    if (access && access !== 'all') params.set('access', access)
    const query = params.toString()
    return query ? `/videos?${query}` : '/videos'
  }

  return (
    <div className="mb-5 space-y-3">
      <Suspense fallback={null}>
        <SortPreferenceSync channelKey="/videos" activeSort={activeSort} />
      </Suspense>

      {/* Row 1: 极简底线分类导航 + 轻量化模特入口 */}
      <div
        className="flex items-center justify-between gap-4 border-b"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="scroll-hint-x flex min-w-0 items-center gap-5 overflow-x-auto" aria-label="视频分类">
          <Link
            prefetch={false}
            href={buildHref(undefined, activeTag, activeSort, activeAccess)}
            aria-current={!activeCategory ? 'true' : undefined}
            className="relative inline-flex h-11 shrink-0 items-center gap-1.5 text-[14px] transition-colors"
            style={{
              color: !activeCategory ? 'var(--text)' : 'var(--text-muted)',
              fontWeight: !activeCategory ? 600 : 400,
            }}
          >
            <span>全部视频</span>
            {!activeCategory && totalDocs > 0 && (
              <span className="tabular-nums text-[11.5px] font-normal" style={{ color: 'var(--text-muted)' }}>
                {totalDocs}
              </span>
            )}
            {!activeCategory && (
              <span
                className="absolute inset-x-0 bottom-0 h-[2px] rounded-full"
                style={{ backgroundColor: 'var(--text)' }}
              />
            )}
          </Link>

          {categories.map((cat) => {
            const active = activeCategory === cat.slug
            return (
              <Link
                prefetch={false}
                key={cat.id}
                href={buildHref(cat.slug, activeTag, activeSort, activeAccess)}
                aria-current={active ? 'true' : undefined}
                className="relative inline-flex h-11 shrink-0 items-center text-[14px] transition-colors hover:text-[var(--text)]"
                style={{
                  color: active ? 'var(--text)' : 'var(--text-muted)',
                  fontWeight: active ? 600 : 400,
                }}
              >
                <span>{cat.name}</span>
                {active && (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[2px] rounded-full"
                    style={{ backgroundColor: 'var(--text)' }}
                  />
                )}
              </Link>
            )
          })}
        </div>

        <Link
          prefetch={false}
          href="/videos/models"
          className="inline-flex h-8 shrink-0 items-center gap-1 text-[12.5px] font-medium transition-colors hover:text-[var(--text)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Users className="h-3.5 w-3.5" />
          <span>模特</span>
        </Link>
      </div>

      {/* Row 2: 轻排版排序 + 权限 + 按需展开标签筛选（告别多层灰色药丸墙） */}
      <div className="flex items-center justify-between gap-3">
        <div className="scroll-hint-x flex min-w-0 items-center gap-3 overflow-x-auto">
          <div className="flex shrink-0 items-center gap-3" aria-label="排序方式">
            {SORT_OPTIONS.map((opt) => {
              const active = activeSort === opt.value
              return (
                <Link
                  prefetch={false}
                  key={opt.value}
                  href={buildHref(
                    activeCategory,
                    activeTag,
                    opt.value,
                    activeAccess,
                    opt.value === 'latest' && activeSort !== 'latest',
                  )}
                  aria-current={active ? 'true' : undefined}
                  className="text-[12.5px] transition-colors hover:text-[var(--text)]"
                  style={{
                    color: active ? 'var(--text)' : 'var(--text-muted)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {opt.label}
                </Link>
              )
            })}
          </div>

          <span className="h-3 w-px shrink-0" style={{ backgroundColor: 'var(--border-strong)' }} aria-hidden="true" />

          <div className="flex shrink-0 items-center gap-2.5" aria-label="权限筛选">
            {ACCESS_OPTIONS.map((opt) => {
              const active = activeAccess === opt.value
              return (
                <Link
                  prefetch={false}
                  key={opt.value}
                  href={buildHref(activeCategory, activeTag, activeSort, opt.value)}
                  aria-current={active ? 'true' : undefined}
                  className="text-[12.5px] transition-colors hover:text-[var(--text)]"
                  style={{
                    color: active ? 'var(--text)' : 'var(--text-muted)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {opt.label}
                </Link>
              )
            })}
          </div>
        </div>

        {tags.length > 0 && (
          <div className="flex shrink-0 items-center gap-1.5">
            {matchedTag && (
              <Link
                prefetch={false}
                href={buildHref(activeCategory, undefined, activeSort, activeAccess)}
                className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium transition-opacity hover:opacity-80"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                title="清除标签筛选"
              >
                <span>{matchedTag.name}</span>
                <X className="h-3 w-3" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setTagsOpen((prev) => !prev)}
              aria-expanded={tagsOpen}
              className="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] font-medium transition-colors hover:border-[var(--text)] hover:text-[var(--text)]"
              style={{
                borderColor: tagsOpen ? 'var(--text)' : 'var(--border)',
                color: tagsOpen ? 'var(--text)' : 'var(--text-secondary)',
                backgroundColor: 'var(--surface)',
              }}
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>标签</span>
            </button>
          </div>
        )}
      </div>

      {/* 按需展开的干净标签托盘 */}
      {tagsOpen && tags.length > 0 && (
        <div
          className="animate-fade-in flex flex-wrap items-center gap-1.5 rounded-[12px] border p-3"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          aria-label="标签筛选"
        >
          {tags.map((tag) => {
            const active = activeTag === tag.slug
            const href = active
              ? buildHref(activeCategory, undefined, activeSort, activeAccess)
              : buildHref(activeCategory, tag.slug, activeSort, activeAccess)
            return (
              <Link
                prefetch={false}
                key={tag.id}
                href={href}
                onClick={() => setTagsOpen(false)}
                aria-current={active ? 'true' : undefined}
                className={`inline-flex h-7 items-center rounded-full border px-3 text-[12px] transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                    : 'border-[var(--border)] bg-transparent text-[var(--text-secondary)] hover:border-[var(--text)] hover:text-[var(--text)]'
                }`}
              >
                {tag.name}
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
