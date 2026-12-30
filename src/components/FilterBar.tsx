import { Hash } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Suspense } from 'react'

import { SortPreferenceSync } from '@/components/SortPreferenceSync'
import type { Category, Tag } from '@/payload-types'

type SortMode = 'latest' | 'views' | 'likes'
type AccessFilterMode = 'all' | 'free' | 'vip'

export function resolveSort(raw?: string): { mode: SortMode; field: string | string[] } {
  if (raw === 'views') return { mode: 'views', field: '-viewCount' }
  if (raw === 'likes') return { mode: 'likes', field: '-likeCount' }
  return { mode: 'latest', field: ['-isPinned', '-pinOrder', '-publishedAt'] }
}

export type ChannelTab = 'all' | 'videos' | 'galleries' | 'articles'
export type BasicSortMode = 'latest' | 'views'

export function resolveChannelTab(raw?: string): ChannelTab {
  if (raw === 'videos' || raw === 'galleries' || raw === 'articles') return raw
  return 'all'
}

export function resolveBasicSort(raw?: string): { mode: BasicSortMode; field: string | string[] } {
  if (raw === 'views') return { mode: 'views', field: '-viewCount' }
  return { mode: 'latest', field: ['-isPinned', '-pinOrder', '-publishedAt'] }
}

export function resolveAccessFilter(raw?: string): AccessFilterMode {
  if (raw === 'free' || raw === 'vip') return raw
  return 'all'
}

type FilterBarProps = {
  basePath: string
  categories: Category[]
  tags?: Tag[]
  activeCategory?: string
  activeTag?: string
  showSort?: boolean
  activeSort?: SortMode
  showAccessFilter?: boolean
  activeAccess?: AccessFilterMode
  rightSlot?: ReactNode
  compact?: boolean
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

export function FilterBar({
  basePath,
  categories,
  tags = [],
  activeCategory,
  activeTag,
  showSort = false,
  activeSort = 'latest',
  showAccessFilter = false,
  activeAccess = 'all',
  rightSlot,
  compact = false,
}: FilterBarProps) {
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
    return query ? `${basePath}?${query}` : basePath
  }

  if (categories.length === 0 && tags.length === 0 && !showSort && !showAccessFilter && !rightSlot) return null

  return (
    <div className={compact ? 'mb-5 space-y-2.5' : 'mb-6 space-y-3'}>
      {showSort && (
        <Suspense fallback={null}>
          <SortPreferenceSync channelKey={basePath} activeSort={activeSort} />
        </Suspense>
      )}

      {/* 精致分段筛选栏：分类胶囊 + 柔和浮起分段切换器 */}
      <div className="flex flex-col justify-between gap-2.5 md:flex-row md:items-center">
        {categories.length > 0 ? (
          <div className="scroll-hint-x flex items-center gap-1.5 overflow-x-auto py-0.5" aria-label="分类筛选">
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
                  className={`inline-flex h-8 shrink-0 items-center rounded-full px-3.5 text-[12.5px] transition-colors ${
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
        ) : null}

        {(showSort || showAccessFilter || rightSlot) && (
          <div className="scroll-hint-x flex items-center justify-between gap-2 overflow-x-auto sm:justify-start md:justify-end">
            {showSort && (
              <div
                className={`inline-flex shrink-0 items-center rounded-full p-[2px] ${compact ? '' : 'border'}`}
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: compact ? undefined : 'var(--border)',
                }}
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
            )}

            {showAccessFilter && (
              <div
                className={`inline-flex shrink-0 items-center rounded-full p-[2px] ${compact ? '' : 'border'}`}
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: compact ? undefined : 'var(--border)',
                }}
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
            )}

            {rightSlot && <div className="shrink-0">{rightSlot}</div>}
          </div>
        )}
      </div>

      {tags.length > 0 && (
        <div className="scroll-hint-x flex items-center gap-1.5 overflow-x-auto pb-0.5" aria-label="标签筛选">
          {!compact && (
            <Link
              prefetch={false}
              href={buildHref(activeCategory, undefined, activeSort, activeAccess)}
              aria-current={!activeTag ? 'true' : undefined}
              className={`inline-flex h-7 shrink-0 items-center rounded-full border px-3 text-[12px] transition-colors ${
                !activeTag
                  ? 'border-[var(--text)] bg-[var(--surface)] font-medium text-[var(--text)]'
                  : 'border-[var(--border)] bg-transparent text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
              }`}
            >
              全部标签
            </Link>
          )}
          {tags.map((tag) => {
            const active = activeTag === tag.slug
            const href =
              compact && active
                ? buildHref(activeCategory, undefined, activeSort, activeAccess)
                : buildHref(activeCategory, tag.slug, activeSort, activeAccess)
            return (
              <Link
                prefetch={false}
                key={tag.id}
                href={href}
                aria-current={active ? 'true' : undefined}
                className={
                  compact
                    ? `inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-[12px] transition-colors ${
                        active
                          ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                      }`
                    : `inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-3 text-[12px] transition-colors ${
                        active
                          ? 'border-[var(--text)] bg-[var(--surface)] font-medium text-[var(--text)]'
                          : 'border-transparent bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                      }`
                }
              >
                {!compact && <Hash className="h-3 w-3 opacity-55" />}
                <span>{tag.name}</span>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
