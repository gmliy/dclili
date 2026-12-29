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
    <div className="mb-6 space-y-2.5">
      {showSort && (
        <Suspense fallback={null}>
          <SortPreferenceSync channelKey={basePath} activeSort={activeSort} />
        </Suspense>
      )}

      {/* 结构化筛选控制卡：左侧分类胶囊条 + 右侧排序/权限分段器 */}
      <div
        className="card-surface flex flex-col justify-between gap-2.5 px-3 py-2.5 md:flex-row md:items-center md:px-4"
      >
        {categories.length > 0 ? (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto" aria-label="分类筛选">
            <Link
              prefetch={false}
              href={buildHref(undefined, activeTag, activeSort, activeAccess)}
              aria-current={!activeCategory ? 'true' : undefined}
              className={`inline-flex h-8 shrink-0 items-center rounded-[6px] px-3 text-[13px] transition-colors ${
                !activeCategory
                  ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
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
                  className={`inline-flex h-8 shrink-0 items-center rounded-[6px] px-3 text-[13px] transition-colors ${
                    active
                      ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                  }`}
                >
                  {cat.name}
                </Link>
              )
            })}
          </div>
        ) : (
          <div className="hidden text-[12px] font-medium md:block" style={{ color: 'var(--text-muted)' }}>
            筛选与排序
          </div>
        )}

        {(showSort || showAccessFilter || rightSlot) && (
          <div className="no-scrollbar flex shrink-0 items-center gap-2 overflow-x-auto">
            {showSort && (
              <div
                className="inline-flex items-center rounded-[7px] border p-0.5"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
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
                      className={`inline-flex h-7 shrink-0 items-center rounded-[5px] px-2.5 text-[12px] transition-all ${
                        active
                          ? 'bg-[var(--surface)] font-semibold text-[var(--text)] shadow-[var(--shadow-xs)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                      }`}
                    >
                      {opt.label}
                    </Link>
                  )
                })}
              </div>
            )}

            {showAccessFilter && (
              <div
                className="inline-flex items-center rounded-[7px] border p-0.5"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
              >
                {ACCESS_OPTIONS.map((opt) => {
                  const active = activeAccess === opt.value
                  return (
                    <Link
                      prefetch={false}
                      key={opt.value}
                      href={buildHref(activeCategory, activeTag, activeSort, opt.value)}
                      aria-current={active ? 'true' : undefined}
                      className={`inline-flex h-7 shrink-0 items-center rounded-[5px] px-2.5 text-[12px] transition-all ${
                        active
                          ? 'bg-[var(--surface)] font-semibold text-[var(--text)] shadow-[var(--shadow-xs)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                      }`}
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
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5" aria-label="标签筛选">
          <Link
            prefetch={false}
            href={buildHref(activeCategory, undefined, activeSort, activeAccess)}
            aria-current={!activeTag ? 'true' : undefined}
            className={`inline-flex h-7 shrink-0 items-center rounded-[6px] border px-2.5 text-[12px] transition-colors ${
              !activeTag
                ? 'border-[var(--accent)] bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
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
                className={`inline-flex h-7 shrink-0 items-center rounded-[6px] border px-2.5 text-[12px] transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-body)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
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
