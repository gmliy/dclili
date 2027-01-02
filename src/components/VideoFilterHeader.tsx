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
    <div className="mb-6 space-y-3">
      <Suspense fallback={null}>
        <SortPreferenceSync channelKey="/videos" activeSort={activeSort} />
      </Suspense>

      {/* 频道头：与 /photosets 保持一致的视觉层级与高度节奏 */}
      <header
        className="flex flex-col justify-between gap-3.5 border-b pb-4 sm:flex-row sm:items-end"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="page-title">视频频道</h1>
            {totalDocs > 0 && (
              <span
                className="tabular-nums inline-flex h-6 items-center rounded-full px-2.5 text-[11.5px] font-medium"
                style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
              >
                {totalDocs} 部
              </span>
            )}
          </div>
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            精选高清视频与独家影像，支持按分类、标签与权限筛选
          </p>
        </div>

        <nav className="scroll-hint-x flex items-center gap-1.5 overflow-x-auto" aria-label="视频频道切换">
          <Link
            prefetch={false}
            href="/videos"
            aria-current="page"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--text)',
              color: 'var(--text)',
            }}
          >
            <span>全部视频</span>
          </Link>
          <Link
            prefetch={false}
            href="/videos/models"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <Users className="h-3.5 w-3.5" />
            <span>出镜模特</span>
          </Link>
        </nav>
      </header>

      {/* 统一分段筛选栏：与 /photosets FilterBar 一致的分类胶囊 + 柔和浮起分段切换器 */}
      <div className="flex flex-col justify-between gap-2.5 md:flex-row md:items-center">
        <div
          className="scroll-hint-x flex min-w-0 items-center gap-1.5 overflow-x-auto py-0.5 pr-2"
          aria-label="视频分类"
        >
          <Link
            prefetch={false}
            href={buildHref(undefined, activeTag, activeSort, activeAccess)}
            aria-current={!activeCategory ? 'true' : undefined}
            className={`inline-flex h-8 shrink-0 items-center rounded-full px-3.5 text-[12.5px] transition-colors ${
              !activeCategory
                ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
            }`}
          >
            全部
          </Link>

          {categories.map((cat) => {
            const active = activeCategory === cat.slug
            return (
              <Link
                prefetch={false}
                key={cat.id}
                href={buildHref(cat.slug, activeTag, activeSort, activeAccess)}
                aria-current={active ? 'true' : undefined}
                className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-[12.5px] transition-colors ${
                  active
                    ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                }`}
              >
                {cat.name}
              </Link>
            )
          })}
        </div>

        <div className="scroll-hint-x flex shrink-0 items-center justify-between gap-2 overflow-x-auto sm:justify-start md:justify-end">
          <div
            className="inline-flex shrink-0 items-center rounded-full border p-[2px]"
            style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            aria-label="排序方式"
          >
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
                  className={`inline-flex h-7 shrink-0 items-center rounded-full px-3 text-[12px] font-medium transition-all ${
                    active ? 'shadow-xs' : 'hover:text-[var(--text)]'
                  }`}
                  style={
                    active
                      ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  {opt.label}
                </Link>
              )
            })}
          </div>

          <div
            className="inline-flex shrink-0 items-center rounded-full border p-[2px]"
            style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            aria-label="权限筛选"
          >
            {ACCESS_OPTIONS.map((opt) => {
              const active = activeAccess === opt.value
              return (
                <Link
                  prefetch={false}
                  key={opt.value}
                  href={buildHref(activeCategory, activeTag, activeSort, opt.value)}
                  aria-current={active ? 'true' : undefined}
                  className={`inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-[12px] font-medium transition-all ${
                    active ? 'shadow-xs' : 'hover:text-[var(--text)]'
                  }`}
                  style={
                    active
                      ? { backgroundColor: 'var(--surface)', color: 'var(--text)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  {opt.label}
                </Link>
              )
            })}
          </div>

          {tags.length > 0 && (
            <div className="flex shrink-0 items-center gap-1.5">
              {matchedTag && (
                <Link
                  prefetch={false}
                  href={buildHref(activeCategory, undefined, activeSort, activeAccess)}
                  className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-opacity hover:opacity-80"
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
                className="inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[12px] font-medium transition-colors hover:border-[var(--text)] hover:text-[var(--text)]"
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
