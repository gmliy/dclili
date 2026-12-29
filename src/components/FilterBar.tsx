import Link from 'next/link'
import type { ReactNode } from 'react'
import { Suspense } from 'react'

import { SortPreferenceSync } from '@/components/SortPreferenceSync'
import type { Category, Tag } from '@/payload-types'

type SortMode = 'latest' | 'views' | 'likes'
type AccessFilterMode = 'all' | 'free' | 'vip'

export function resolveSort(raw?: string): { mode: SortMode; field: string } {
  if (raw === 'views') return { mode: 'views', field: '-viewCount' }
  if (raw === 'likes') return { mode: 'likes', field: '-likeCount' }
  return { mode: 'latest', field: '-publishedAt' }
}

export type ChannelTab = 'all' | 'videos' | 'galleries' | 'articles'
export type BasicSortMode = 'latest' | 'views'

export function resolveChannelTab(raw?: string): ChannelTab {
  if (raw === 'videos' || raw === 'galleries' || raw === 'articles') return raw
  return 'all'
}

export function resolveBasicSort(raw?: string): { mode: BasicSortMode; field: string } {
  if (raw === 'views') return { mode: 'views', field: '-viewCount' }
  return { mode: 'latest', field: '-publishedAt' }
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
    <div className="mb-8 space-y-3">
      {showSort && (
        <Suspense fallback={null}>
          <SortPreferenceSync channelKey={basePath} activeSort={activeSort} />
        </Suspense>
      )}
      {/* 单行分类下划线导航 + 右侧轻量排序与权限筛选 */}
      <div
        className={`flex justify-between gap-3 border-b pb-1 ${
          rightSlot && !showSort && !showAccessFilter
            ? 'flex-row items-center'
            : 'flex-col md:flex-row md:items-center'
        }`}
        style={{ borderColor: 'var(--border)' }}
      >
        {categories.length > 0 ? (
          <div className="flex items-center gap-5 overflow-x-auto no-scrollbar" aria-label="分类筛选">
            <Link
              prefetch={false}
              href={buildHref(undefined, activeTag, activeSort, activeAccess)}
              aria-current={!activeCategory ? 'true' : undefined}
              className={`relative inline-flex min-h-11 shrink-0 items-center text-sm transition-colors hover:text-[var(--text)] ${
                !activeCategory ? 'font-semibold text-[var(--text)]' : 'font-normal text-[var(--text-secondary)]'
              }`}
            >
              <span>全部</span>
              {!activeCategory && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[1.5px]"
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
                  className={`relative inline-flex min-h-11 shrink-0 items-center text-sm transition-colors hover:text-[var(--text)] ${
                    active ? 'font-semibold text-[var(--text)]' : 'font-normal text-[var(--text-secondary)]'
                  }`}
                >
                  <span>{cat.name}</span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[1.5px]"
                      style={{ backgroundColor: 'var(--text)' }}
                    />
                  )}
                </Link>
              )
            })}
          </div>
        ) : (
          <div />
        )}

        {(showSort || showAccessFilter || rightSlot) && (
          <div className="flex shrink-0 items-center gap-1 overflow-x-auto pb-2 no-scrollbar md:pb-1">
            {showSort &&
              SORT_OPTIONS.map((opt) => {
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
                    className={`inline-flex min-h-8 shrink-0 items-center rounded-[6px] px-2.5 text-xs transition-colors ${
                      active
                        ? 'bg-[var(--surface-muted)] font-semibold text-[var(--text)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </Link>
                )
              })}

            {showSort && showAccessFilter && (
              <span
                aria-hidden="true"
                className="mx-1.5 h-3.5 w-px shrink-0"
                style={{ backgroundColor: 'var(--border-strong)' }}
              />
            )}

            {showAccessFilter &&
              ACCESS_OPTIONS.map((opt) => {
                const active = activeAccess === opt.value
                const isVipOpt = opt.value === 'vip'
                return (
                  <Link
              prefetch={false}
                    key={opt.value}
                    href={buildHref(activeCategory, activeTag, activeSort, opt.value)}
                    aria-current={active ? 'true' : undefined}
                    className={`inline-flex min-h-8 shrink-0 items-center rounded-[6px] px-2.5 text-xs transition-colors ${
                      active
                        ? isVipOpt
                          ? 'bg-[var(--vip)] font-semibold text-[var(--vip-ink)]'
                          : 'bg-[var(--surface-muted)] font-semibold text-[var(--text)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </Link>
                )
              })}
            {rightSlot && <div className="shrink-0">{rightSlot}</div>}
          </div>
        )}
      </div>

      {/* 轻量标签筛选条 */}
      {tags.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar" aria-label="标签筛选">
          <Link
            prefetch={false}
            href={buildHref(activeCategory, undefined, activeSort, activeAccess)}
            aria-current={!activeTag ? 'true' : undefined}
            className={`inline-flex min-h-8 shrink-0 items-center rounded-[6px] px-2.5 text-xs transition-colors ${
              !activeTag
                ? 'bg-[var(--surface-muted)] font-semibold text-[var(--text)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
            }`}
          >
            全部标签
          </Link>
          {tags.map((tag) => {
            const active = activeTag === tag.slug
            return (
              <Link
              prefetch={false}
                key={tag.id}
                href={buildHref(activeCategory, tag.slug, activeSort, activeAccess)}
                aria-current={active ? 'true' : undefined}
                className={`inline-flex min-h-8 shrink-0 items-center rounded-[6px] px-2.5 text-xs transition-colors ${
                  active
                    ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-body)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                #{tag.name}
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
