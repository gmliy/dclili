'use client'

import { ChevronDown, Hash, Search, SlidersHorizontal, Tag as TagIcon, Users, X } from 'lucide-react'
import Link from 'next/link'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { SortPreferenceSync } from '@/components/SortPreferenceSync'
import { lockBodyScroll } from '@/lib/scrollLock'
import type { Category, Tag } from '@/payload-types'

type SortMode = 'latest' | 'views' | 'likes'
type AccessFilterMode = 'all' | 'free' | 'vip'

type ChannelType = 'photosets' | 'videos' | 'articles'

type ChannelFilterHeaderProps = {
  channelType: ChannelType
  title: string
  totalDocs: number
  basePath: string
  categories: Category[]
  tags: Tag[]
  activeCategory?: string
  activeTag?: string
  activeModel?: string
  activeSort: SortMode
  activeAccess: AccessFilterMode
  actionLink?: {
    href: string
    label: string
  }
  maxInlineCategories?: number
}

const CHANNEL_META: Record<
  ChannelType,
  {
    unit: string
    defaultSubtitle: string
  }
> = {
  photosets: {
    unit: '套',
    defaultSubtitle: '精选高清写真作品与摄影图集，支持瀑布流浏览与无损灯箱',
  },
  videos: {
    unit: '部',
    defaultSubtitle: '精选高清影像与专题视频，支持按分类、标签与热度筛选播放',
  },
  articles: {
    unit: '篇',
    defaultSubtitle: '深度图文专栏、人物访谈与视觉文化观察',
  },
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

export function ChannelFilterHeader({
  channelType,
  title,
  totalDocs,
  basePath,
  categories,
  tags,
  activeCategory,
  activeTag,
  activeModel,
  activeSort,
  activeAccess,
  actionLink,
  maxInlineCategories = 5,
}: ChannelFilterHeaderProps) {
  const [catOpen, setCatOpen] = useState(false)
  const [catQuery, setCatQuery] = useState('')
  const [tagsOpen, setTagsOpen] = useState(false)
  const [tagQuery, setTagQuery] = useState('')
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [mounted, setMounted] = useState(false)

  const catPopoverRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!mobileDrawerOpen) return
    return lockBodyScroll()
  }, [mobileDrawerOpen])

  useEffect(() => {
    if (!catOpen && !tagsOpen && !mobileDrawerOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCatOpen(false)
        setTagsOpen(false)
        setMobileDrawerOpen(false)
      }
    }
    const onClickOutside = (e: MouseEvent) => {
      if (catOpen && catPopoverRef.current && !catPopoverRef.current.contains(e.target as Node)) {
        setCatOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onClickOutside)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onClickOutside)
    }
  }, [catOpen, tagsOpen, mobileDrawerOpen])

  const buildHref = (
    cat?: string,
    tag?: string,
    sort?: SortMode,
    access?: AccessFilterMode,
    explicitLatest = false,
    model: string | undefined = activeModel,
  ) => {
    const params = new URLSearchParams()
    if (cat) params.set('category', cat)
    if (tag) params.set('tag', tag)
    if (model) params.set('model', model)
    if (sort && (sort !== 'latest' || explicitLatest)) params.set('sort', sort)
    if (access && access !== 'all') params.set('access', access)
    const query = params.toString()
    return query ? `${basePath}?${query}` : basePath
  }

  const hasOverflowCategories = categories.length > maxInlineCategories

  const inlineCategories = useMemo(() => {
    if (!hasOverflowCategories) return categories
    const head = categories.slice(0, maxInlineCategories)
    if (activeCategory && !head.some((c) => c.slug === activeCategory)) {
      const matched = categories.find((c) => c.slug === activeCategory)
      if (matched) {
        return [...head.slice(0, Math.max(1, maxInlineCategories - 1)), matched]
      }
    }
    return head
  }, [categories, hasOverflowCategories, maxInlineCategories, activeCategory])

  const filteredCategories = useMemo(() => {
    const q = catQuery.trim().toLowerCase()
    if (!q) return categories
    return categories.filter((c) => c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q))
  }, [categories, catQuery])

  const filteredTags = useMemo(() => {
    const q = tagQuery.trim().toLowerCase()
    if (!q) return tags
    return tags.filter((t) => t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q))
  }, [tags, tagQuery])

  const matchedCategory = activeCategory ? categories.find((c) => c.slug === activeCategory) : undefined
  const matchedTag = activeTag ? tags.find((t) => t.slug === activeTag) : undefined
  const activeSortLabel = SORT_OPTIONS.find((o) => o.value === activeSort)?.label
  const activeAccessLabel = ACCESS_OPTIONS.find((o) => o.value === activeAccess)?.label
  const mobileActiveCount =
    (activeSort !== 'latest' ? 1 : 0) +
    (activeAccess !== 'all' ? 1 : 0) +
    (matchedTag ? 1 : 0)

  const hasAnyActiveFilter = Boolean(activeCategory || matchedTag || activeModel || activeSort !== 'latest' || activeAccess !== 'all')

  const channelMeta = CHANNEL_META[channelType]
  const countWithUnit = `${totalDocs} ${channelMeta.unit}`

  const isCategoryState = Boolean(matchedCategory)
  const isTagOnlyState = Boolean(!matchedCategory && matchedTag)
  const isBothState = Boolean(matchedCategory && matchedTag)

  const displaySubtitle = matchedCategory
    ? matchedCategory.description?.trim() || null
    : matchedTag
      ? matchedTag.description?.trim() || null
      : activeModel
        ? `模特「${activeModel}」的${title}作品合集`
        : channelMeta.defaultSubtitle

  return (
    <div className="mb-5 sm:mb-6" data-testid="channel-filter-header">
      <Suspense fallback={null}>
        <SortPreferenceSync channelKey={basePath} activeSort={activeSort} />
      </Suspense>

      {/* 纯文字极简编辑风页头：无大图标、无灰底框 */}
      <header
        data-testid="channel-header"
        className="flex items-start justify-between gap-3 sm:items-center"
      >
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1.5">
            <h1
              className="truncate text-[22px] font-semibold leading-[1.2] tracking-[-0.02em] sm:text-[26px]"
              style={{ color: 'var(--text)' }}
            >
              {isCategoryState && matchedCategory ? (
                matchedCategory.name
              ) : isTagOnlyState && matchedTag ? (
                <>
                  <span className="mr-1 font-normal" style={{ color: 'var(--text-muted)' }}>
                    #
                  </span>
                  <span>{matchedTag.name}</span>
                </>
              ) : (
                title
              )}
            </h1>

            {isBothState && matchedTag && (
              <Link
                prefetch={false}
                href={buildHref(activeCategory, undefined, activeSort, activeAccess)}
                data-testid="channel-header-tag-chip"
                title="清除标签筛选"
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-normal transition-colors hover:border-[var(--text)] hover:text-[var(--text)]"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span className="opacity-60">#</span>
                <span className="max-w-[120px] truncate">{matchedTag.name}</span>
                <X className="h-3 w-3 shrink-0 opacity-70" />
              </Link>
            )}

            <span
              data-testid="channel-total-count"
              className="tabular-nums shrink-0 text-sm font-normal"
              style={{ color: 'var(--text-muted)' }}
            >
              {countWithUnit}
            </span>
          </div>

          {displaySubtitle ? (
            <p
              data-testid="channel-subtitle"
              className={`mt-1 text-[13px] leading-relaxed ${
                isCategoryState || isTagOnlyState ? 'line-clamp-2 max-w-2xl' : 'truncate'
              }`}
              style={{ color: 'var(--text-secondary)' }}
            >
              {displaySubtitle}
            </p>
          ) : null}
        </div>

        {actionLink && (
          <Link
            prefetch={false}
            href={actionLink.href}
            data-testid="channel-header-action"
            className="relative inline-flex h-8 shrink-0 items-center gap-1.5 text-[12.5px] font-medium transition-colors before:absolute before:-inset-y-1.5 before:-inset-x-1 before:content-[''] hover:text-[var(--text)] sm:text-[13px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Users className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.65} />
            <span className="whitespace-nowrap">{actionLink.label}</span>
          </Link>
        )}
      </header>

      {/* 细线分隔后衔接抗压筛选栏 */}
      <div
        data-testid="channel-filter-bar"
        className="mt-4 flex flex-col gap-2.5 border-t pt-4 lg:flex-row lg:flex-nowrap lg:items-center lg:justify-between lg:gap-3"
        style={{ borderColor: 'var(--border)' }}
      >
        {/* 左侧分类条：「全部」+ 最多 5 个分类 + 「更多分类 ⌄」 */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <div
            className="scroll-hint-x flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto py-0.5"
            aria-label="分类筛选"
          >
            <Link
              prefetch={false}
              href={buildHref(undefined, activeTag, activeSort, activeAccess)}
              aria-current={!activeCategory ? 'true' : undefined}
              className={`relative inline-flex h-[30px] shrink-0 items-center whitespace-nowrap rounded-full px-3 text-[12.5px] transition-colors before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] sm:h-8 sm:px-3.5 sm:text-[13px] ${
                !activeCategory
                  ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                  : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
              }`}
            >
              全部
            </Link>

            {inlineCategories.map((cat) => {
              const active = activeCategory === cat.slug
              return (
                <Link
                  prefetch={false}
                  key={cat.id}
                  href={buildHref(cat.slug, activeTag, activeSort, activeAccess)}
                  aria-current={active ? 'true' : undefined}
                  className={`relative inline-flex h-[30px] shrink-0 items-center whitespace-nowrap rounded-full px-3 text-[12.5px] transition-colors before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] sm:h-8 sm:px-3.5 sm:text-[13px] ${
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

          {/* 分类超出 5 个时收进带搜索框的「更多分类 ⌄」下拉弹层 */}
          {hasOverflowCategories && (
            <div ref={catPopoverRef} className="relative shrink-0">
              <button
                type="button"
                data-testid="channel-categories-trigger"
                aria-expanded={catOpen}
                onClick={() => {
                  setCatOpen((prev) => !prev)
                  setTagsOpen(false)
                }}
                className="relative inline-flex h-[30px] shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] hover:border-[var(--text)] hover:text-[var(--text)] sm:h-8 sm:px-3 sm:text-[13px]"
                style={{
                  borderColor: catOpen ? 'var(--text)' : 'var(--border)',
                  backgroundColor: 'var(--surface)',
                  color: catOpen ? 'var(--text)' : 'var(--text-secondary)',
                }}
              >
                <span className="whitespace-nowrap">更多分类</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${catOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {catOpen && (
                <div
                  data-testid="channel-categories-popover"
                  className="modal-card animate-fade-in absolute right-0 top-[calc(100%+6px)] z-40 w-[260px] rounded-[12px] p-3 sm:left-0 sm:right-auto sm:w-[320px]"
                >
                  <div className="relative mb-2.5">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                      style={{ color: 'var(--text-muted)' }}
                    />
                    <input
                      type="search"
                      value={catQuery}
                      onChange={(e) => setCatQuery(e.target.value)}
                      placeholder={`搜索 ${categories.length} 个分类...`}
                      aria-label="搜索分类"
                      className="h-9 w-full rounded-[8px] border pl-8 pr-7 text-[16px] sm:h-8 sm:text-xs"
                      style={{
                        borderColor: 'var(--border)',
                        backgroundColor: 'var(--surface-subtle)',
                        color: 'var(--text)',
                      }}
                    />
                    {catQuery && (
                      <button
                        type="button"
                        onClick={() => setCatQuery('')}
                        aria-label="清空分类搜索"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex max-h-[220px] flex-wrap gap-1.5 overflow-y-auto pr-0.5">
                    <Link
                      prefetch={false}
                      href={buildHref(undefined, activeTag, activeSort, activeAccess)}
                      onClick={() => setCatOpen(false)}
                      className={`inline-flex h-7 items-center rounded-full px-2.5 text-xs transition-colors ${
                        !activeCategory
                          ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                      }`}
                    >
                      全部分类
                    </Link>
                    {filteredCategories.map((cat) => {
                      const active = activeCategory === cat.slug
                      return (
                        <Link
                          prefetch={false}
                          key={cat.id}
                          href={buildHref(cat.slug, activeTag, activeSort, activeAccess)}
                          onClick={() => setCatOpen(false)}
                          className={`inline-flex h-7 items-center rounded-full px-2.5 text-xs transition-colors ${
                            active
                              ? 'bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                              : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                          }`}
                        >
                          {cat.name}
                        </Link>
                      )
                    })}
                    {filteredCategories.length === 0 && (
                      <p className="w-full py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                        未找到匹配分类
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 手机端紧凑「筛选」抽屉触发器（收起排序、权限、标签） */}
          <button
            type="button"
            data-testid="channel-mobile-filter-trigger"
            onClick={() => setMobileDrawerOpen(true)}
            aria-expanded={mobileDrawerOpen}
            className="relative inline-flex h-[30px] shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] md:hidden"
            style={{
              borderColor: mobileActiveCount > 0 ? 'var(--text)' : 'var(--border)',
              backgroundColor: mobileActiveCount > 0 ? 'var(--accent)' : 'var(--surface)',
              color: mobileActiveCount > 0 ? 'var(--accent-ink)' : 'var(--text-secondary)',
            }}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>筛选</span>
            {mobileActiveCount > 0 && (
              <span className="tabular-nums text-[11px] opacity-90">{mobileActiveCount}</span>
            )}
          </button>
        </div>

        {/* PC / iPad (>= 768px) 右侧紧凑控制区：统一 32px 高度、text-xs、细线浅灰风格 */}
        <div className="hidden shrink-0 items-center justify-end gap-1.5 md:flex lg:gap-2">
          <div
            className="inline-flex h-8 shrink-0 items-center rounded-full border p-[2px]"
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
                  className={`relative inline-flex h-[26px] shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition-all before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] ${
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
            className="inline-flex h-8 shrink-0 items-center rounded-full border p-[2px]"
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
                  className={`relative inline-flex h-[26px] shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition-all before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] ${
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
            <div
              className="inline-flex h-8 shrink-0 items-center rounded-full border transition-colors"
              style={{
                borderColor: tagsOpen || matchedTag ? 'var(--text)' : 'var(--border)',
                backgroundColor: 'var(--surface)',
              }}
            >
              <button
                type="button"
                data-testid="channel-tags-trigger"
                onClick={() => {
                  setTagsOpen((prev) => !prev)
                  setCatOpen(false)
                }}
                aria-expanded={tagsOpen}
                className={`relative inline-flex h-full shrink-0 items-center gap-1.5 text-xs font-medium transition-colors before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] hover:text-[var(--text)] ${
                  matchedTag ? 'pl-2.5 pr-1.5' : 'px-2.5'
                }`}
                style={{
                  color: tagsOpen || matchedTag ? 'var(--text)' : 'var(--text-secondary)',
                }}
              >
                <TagIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="max-w-[96px] truncate whitespace-nowrap">
                  {matchedTag ? matchedTag.name : '标签'}
                </span>
              </button>
              {matchedTag && (
                <Link
                  prefetch={false}
                  href={buildHref(activeCategory, undefined, activeSort, activeAccess)}
                  data-testid="channel-tags-clear"
                  aria-label="清除标签筛选"
                  title="清除标签筛选"
                  className="inline-flex h-full items-center pr-2 text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                >
                  <X className="h-3 w-3 shrink-0" />
                </Link>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 按需展开的热门标签面板 + 搜索框（默认收起，绝不铺满排标签） */}
      {tagsOpen && tags.length > 0 && (
        <div
          data-testid="channel-tags-panel"
          className="animate-fade-in mt-3 space-y-2.5 rounded-[12px] border p-3"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          aria-label="热门标签筛选"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1 sm:max-w-[260px]">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={tagQuery}
                onChange={(e) => setTagQuery(e.target.value)}
                placeholder={`搜索 ${tags.length} 个标签...`}
                aria-label="搜索标签"
                className="h-8 w-full rounded-[8px] border pl-8 pr-7 text-[16px] sm:text-[12.5px]"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--text)',
                }}
              />
              {tagQuery && (
                <button
                  type="button"
                  onClick={() => setTagQuery('')}
                  aria-label="清空标签搜索"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setTagsOpen(false)}
              aria-label="收起标签面板"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex max-h-[180px] flex-wrap items-center gap-1.5 overflow-y-auto">
            {filteredTags.map((tag) => {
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
                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                      : 'border-[var(--border)] bg-transparent text-[var(--text-secondary)] hover:border-[var(--text)] hover:text-[var(--text)]'
                  }`}
                >
                  <Hash className="h-3 w-3 opacity-55" />
                  <span>{tag.name}</span>
                </Link>
              )
            })}
            {filteredTags.length === 0 && (
              <p className="py-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                未找到匹配标签
              </p>
            )}
          </div>
        </div>
      )}

      {/* 已选模特 / 手机端已选筛选小芯片 + 清除 */}
      {(activeModel || mobileActiveCount > 0) && (
        <div
          data-testid="channel-active-filters"
          className={`mt-2.5 flex flex-wrap items-center gap-1.5 ${activeModel ? '' : 'md:hidden'}`}
        >
          {activeModel && (
            <Link
              prefetch={false}
              href={buildHref(activeCategory, activeTag, activeSort, activeAccess, false, undefined)}
              className="inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium transition-opacity hover:opacity-80"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
              title="清除模特筛选"
            >
              <Users className="h-3 w-3 opacity-60" />
              <span>模特：{activeModel}</span>
              <X className="h-3 w-3 opacity-70" />
            </Link>
          )}

          {matchedTag && (
            <Link
              prefetch={false}
              href={buildHref(activeCategory, undefined, activeSort, activeAccess)}
              className="inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium transition-opacity hover:opacity-80 md:hidden"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
              title="移除标签"
            >
              <Hash className="h-3 w-3 opacity-60" />
              <span>{matchedTag.name}</span>
              <X className="h-3 w-3 opacity-70" />
            </Link>
          )}

          {activeSort !== 'latest' && activeSortLabel && (
            <Link
              prefetch={false}
              href={buildHref(activeCategory, activeTag, 'latest', activeAccess, true)}
              className="inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium md:hidden"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
            >
              <span>{activeSortLabel}</span>
              <X className="h-3 w-3 opacity-70" />
            </Link>
          )}

          {activeAccess !== 'all' && activeAccessLabel && (
            <Link
              prefetch={false}
              href={buildHref(activeCategory, activeTag, activeSort, 'all')}
              className="inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium md:hidden"
              style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
            >
              <span>{activeAccessLabel}</span>
              <X className="h-3 w-3 opacity-70" />
            </Link>
          )}

          <Link
            prefetch={false}
            href={
              matchedTag && activeSort === 'latest' && activeAccess === 'all'
                ? buildHref(activeCategory, undefined, 'latest', 'all')
                : basePath
            }
            className="text-[11.5px] font-medium transition-colors hover:underline"
            style={{ color: 'var(--text-muted)' }}
          >
            清除
          </Link>
        </div>
      )}

      {/* 手机端紧凑筛选抽屉（排序 + 权限 + 标签搜索） */}
      {mounted && mobileDrawerOpen &&
        createPortal(
          <div className="fixed inset-0 z-[70] md:hidden" role="dialog" aria-modal="true" aria-label="筛选条件" data-testid="channel-mobile-filter-drawer">
            <div
              className="animate-backdrop-in fixed inset-0 bg-black/45 backdrop-blur-[2px]"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <div
              className="animate-drawer-right fixed inset-y-0 right-0 flex w-[min(320px,88vw)] flex-col border-l shadow-xl"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <div
                className="flex items-center justify-between border-b px-4 py-3.5"
                style={{ borderColor: 'var(--border)' }}
              >
                <span className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
                  筛选条件
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="关闭筛选抽屉"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
                <section className="space-y-2">
                  <h2 className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    排序方式
                  </h2>
                  <div className="grid grid-cols-3 gap-2">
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
                          onClick={() => setMobileDrawerOpen(false)}
                          className={`inline-flex h-9 items-center justify-center rounded-[8px] border text-[13px] font-medium transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                              : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {opt.label}
                        </Link>
                      )
                    })}
                  </div>
                </section>

                <section className="space-y-2">
                  <h2 className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    内容权限
                  </h2>
                  <div className="grid grid-cols-3 gap-2">
                    {ACCESS_OPTIONS.map((opt) => {
                      const active = activeAccess === opt.value
                      return (
                        <Link
                          prefetch={false}
                          key={opt.value}
                          href={buildHref(activeCategory, activeTag, activeSort, opt.value)}
                          onClick={() => setMobileDrawerOpen(false)}
                          className={`inline-flex h-9 items-center justify-center rounded-[8px] border text-[13px] font-medium transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                              : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {opt.label}
                        </Link>
                      )
                    })}
                  </div>
                </section>

                {tags.length > 0 && (
                  <section className="space-y-2.5">
                    <h2 className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      热门标签
                    </h2>
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                        style={{ color: 'var(--text-muted)' }}
                      />
                      <input
                        type="search"
                        value={tagQuery}
                        onChange={(e) => setTagQuery(e.target.value)}
                        placeholder={`搜索 ${tags.length} 个标签...`}
                        aria-label="搜索标签"
                        className="h-9 w-full rounded-[8px] border pl-8 pr-7 text-[16px]"
                        style={{
                          borderColor: 'var(--border)',
                          backgroundColor: 'var(--surface-subtle)',
                          color: 'var(--text)',
                        }}
                      />
                      {tagQuery && (
                        <button
                          type="button"
                          onClick={() => setTagQuery('')}
                          aria-label="清空标签搜索"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {filteredTags.map((tag) => {
                        const active = activeTag === tag.slug
                        const href = active
                          ? buildHref(activeCategory, undefined, activeSort, activeAccess)
                          : buildHref(activeCategory, tag.slug, activeSort, activeAccess)
                        return (
                          <Link
                            prefetch={false}
                            key={tag.id}
                            href={href}
                            onClick={() => setMobileDrawerOpen(false)}
                            className={`inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[12.5px] transition-colors ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent)] font-medium text-[var(--accent-ink)]'
                                : 'border-[var(--border)] bg-transparent text-[var(--text-secondary)]'
                            }`}
                          >
                            <Hash className="h-3 w-3 opacity-55" />
                            <span>{tag.name}</span>
                          </Link>
                        )
                      })}
                      {filteredTags.length === 0 && (
                        <p className="py-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          未找到匹配标签
                        </p>
                      )}
                    </div>
                  </section>
                )}
              </div>

              <div
                className="flex items-center gap-2 border-t px-4 py-3"
                style={{ borderColor: 'var(--border)' }}
              >
                {hasAnyActiveFilter && (
                  <Link
                    prefetch={false}
                    href={basePath}
                    onClick={() => setMobileDrawerOpen(false)}
                    className="btn-outline h-10 flex-1 rounded-[10px] text-[13px] font-medium"
                  >
                    重置全部
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="btn-primary h-10 flex-1 rounded-[10px] text-[13px] font-medium"
                >
                  完成
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
