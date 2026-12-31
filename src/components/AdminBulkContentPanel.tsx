'use client'

import {
  CheckSquare,
  ChevronUp,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  MoreHorizontal,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { CopyButton } from '@/components/ui/CopyButton'
import type { AccessLevel, TargetCollection } from '@/payload-types'

type BulkItem = {
  id: number
  title: string
  slug: string
  modelName?: string
  status: 'published' | 'draft'
  isScheduled?: boolean
  isPinned?: boolean
  coverUrl?: string | null
  accessLevel: AccessLevel
  categories: string[]
  tags: string[]
  viewCount: number
  publishedAt: string | null
  createdAt: string
  adminUrl: string
}

type AdminBulkContentPanelProps = {
  categories: Array<{ id: number; name: string }>
  initialCollection?: TargetCollection
  onMessage: (type: 'ok' | 'err', text: string) => void
  onChanged?: () => void
}

const COLLECTION_LABELS: Record<TargetCollection, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
}

const LEVEL_LABELS: Record<AccessLevel, string> = {
  public: '公开',
  login: '登录可见',
  vip: 'VIP 专属',
}

export function AdminBulkContentPanel({
  categories,
  initialCollection,
  onMessage,
  onChanged,
}: AdminBulkContentPanelProps) {
  const [collection, setCollection] = useState<TargetCollection>(initialCollection || 'videos')

  useEffect(() => {
    if (initialCollection) {
      setCollection(initialCollection)
      setPage(1)
    }
  }, [initialCollection])

  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [levelFilter, setLevelFilter] = useState<string>('all')
  const [sortBy, setSortBy] = useState<'created' | 'published' | 'views'>('created')
  const [categoryFilter, setCategoryFilter] = useState<string>('')
  const [tagFilter, setTagFilter] = useState<string>('')
  const [keyword, setKeyword] = useState('')
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false)

  const reqIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalDocs, setTotalDocs] = useState(0)
  const [items, setItems] = useState<BulkItem[]>([])
  const [tags, setTags] = useState<Array<{ id: number; name: string }>>([])
  const [seriesList, setSeriesList] = useState<Array<{ id: number; title: string }>>([])
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [moreActionsOpen, setMoreActionsOpen] = useState(false)
  const moreActionsRef = useRef<HTMLDivElement | null>(null)

  // 批量操作参数
  const [targetLevel, setTargetLevel] = useState<AccessLevel>('vip')
  const [targetCategoryId, setTargetCategoryId] = useState('')
  const [targetTagId, setTargetTagId] = useState('')
  const [targetSeriesId, setTargetSeriesId] = useState('')
  const [targetModelName, setTargetModelName] = useState('')

  const activeMobileFilterCount = [
    statusFilter !== 'all',
    levelFilter !== 'all',
    sortBy !== 'created',
    Boolean(categoryFilter),
    Boolean(tagFilter),
  ].filter(Boolean).length

  useEffect(() => {
    if (!moreActionsOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (moreActionsRef.current && !moreActionsRef.current.contains(e.target as Node)) {
        setMoreActionsOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreActionsOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [moreActionsOpen])

  useEffect(() => {
    if (selectedIds.length === 0) {
      setMoreActionsOpen(false)
      setConfirmDelete(false)
    }
  }, [selectedIds.length])

  useEffect(() => {
    if (!filterDrawerOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterDrawerOpen(false)
    }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [filterDrawerOpen])

  const loadList = useCallback(
    async (targetPage = page) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      const reqId = ++reqIdRef.current
      setLoading(true)
      setSelectedIds([])
      setConfirmDelete(false)
      try {
        const params = new URLSearchParams({
          collection,
          status: statusFilter,
          accessLevel: levelFilter,
          sort: sortBy,
          page: String(targetPage),
        })
        if (categoryFilter) params.set('categoryId', categoryFilter)
        if (tagFilter) params.set('tagId', tagFilter)
        if (keyword.trim()) params.set('q', keyword.trim())

        const res = await fetch(`/site-api/admin/bulk-content?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        })
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          error?: string
          items?: BulkItem[]
          tags?: Array<{ id: number; name: string }>
          seriesList?: Array<{ id: number; title: string }>
          page?: number
          totalPages?: number
          totalDocs?: number
        }
        if (reqId !== reqIdRef.current) return
        if (!res.ok || !data.ok) {
          onMessage('err', data.error || '加载内容列表失败')
          return
        }
        setItems(data.items || [])
        if (Array.isArray(data.tags)) setTags(data.tags)
        if (Array.isArray(data.seriesList)) setSeriesList(data.seriesList)
        setPage(data.page || targetPage)
        setTotalPages(data.totalPages || 1)
        setTotalDocs(data.totalDocs || 0)
        setSelectedIds([])
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (reqId === reqIdRef.current) {
          onMessage('err', '网络异常，加载内容列表失败')
        }
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false)
        }
      }
    },
    [collection, statusFilter, levelFilter, sortBy, categoryFilter, tagFilter, keyword, page, onMessage],
  )

  useEffect(() => {
    void loadList(1)
    return () => {
      abortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collection, statusFilter, levelFilter, sortBy, categoryFilter, tagFilter])

  const allSelected = items.length > 0 && selectedIds.length === items.length

  const toggleSelectAll = () => {
    setConfirmDelete(false)
    if (allSelected) setSelectedIds([])
    else setSelectedIds(items.map((i) => i.id))
  }

  const toggleOne = (id: number) => {
    setConfirmDelete(false)
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const resetFilters = () => {
    setStatusFilter('all')
    setLevelFilter('all')
    setSortBy('created')
    setCategoryFilter('')
    setTagFilter('')
    setKeyword('')
  }

  const runBatchAction = async (
    action:
      | 'publish'
      | 'draft'
      | 'setAccessLevel'
      | 'setCategory'
      | 'addTag'
      | 'removeTag'
      | 'pin'
      | 'unpin'
      | 'delete'
      | 'addToSeries'
      | 'setModelName',
    overrideModelName?: string,
  ) => {
    if (selectedIds.length === 0) {
      onMessage('err', '请先勾选要操作的内容')
      return
    }
    if (action === 'setCategory' && !targetCategoryId) {
      onMessage('err', '请先选择目标分类')
      return
    }
    if ((action === 'addTag' || action === 'removeTag') && !targetTagId) {
      onMessage('err', action === 'addTag' ? '请先选择要添加的标签' : '请先选择要移除的标签')
      return
    }
    if (action === 'addToSeries' && !targetSeriesId) {
      onMessage('err', '请先选择目标专题合集')
      return
    }
    if (action === 'delete' && !confirmDelete) {
      setConfirmDelete(true)
      return
    }

    setConfirmDelete(false)
    setSubmitting(true)
    try {
      const res = await fetch('/site-api/admin/bulk-content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collection,
          ids: selectedIds,
          action,
          ...(action === 'setAccessLevel' ? { accessLevel: targetLevel } : {}),
          ...(action === 'setCategory' ? { categoryId: Number(targetCategoryId) } : {}),
          ...(action === 'addTag' || action === 'removeTag' ? { tagId: Number(targetTagId) } : {}),
          ...(action === 'addToSeries' ? { seriesId: Number(targetSeriesId) } : {}),
          ...(action === 'setModelName'
            ? { modelName: overrideModelName !== undefined ? overrideModelName : targetModelName.trim() }
            : {}),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
      }
      if (!res.ok || !data.ok) {
        onMessage('err', data.error || '批量操作失败')
        return
      }
      onMessage('ok', data.message || '批量操作成功')
      setMoreActionsOpen(false)
      await loadList(page)
      onChanged?.()
    } catch {
      onMessage('err', '网络异常，批量操作失败')
    } finally {
      setSubmitting(false)
    }
  }

  const selectStyle: React.CSSProperties = {
    backgroundColor: 'var(--surface-subtle)',
    borderColor: 'var(--border)',
    color: 'var(--text)',
  }

  return (
    <div className="space-y-4">
      {/* 筛选栏：手机端首屏仅保留频道切换 + 搜索 + 快捷分类 + 筛选抽屉按钮；桌面/iPad 展开完整多维筛选 */}
      <div
        className="space-y-3 rounded-[10px] border p-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['videos', 'galleries', 'articles'] as const).map((col) => {
              const active = collection === col
              return (
                <button
                  key={col}
                  type="button"
                  onClick={() => setCollection(col)}
                  className="touch-manipulation min-h-[40px] rounded-[6px] border px-3.5 text-xs font-medium transition-colors"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--accent)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent-ink)',
                        }
                      : {
                          backgroundColor: 'var(--surface-subtle)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-secondary)',
                        }
                  }
                >
                  {COLLECTION_LABELS[col]}
                </button>
              )
            })}
          </div>
          <span className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
            共 {totalDocs} 条匹配
          </span>
        </div>

        {/* 手机端首屏：搜索 + 筛选抽屉触发器 + 快捷分类胶囊 */}
        <div className="space-y-2.5 md:hidden">
          <div className="flex items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void loadList(1)
              }}
              className="relative flex-1"
            >
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索标题关键词..."
                className="h-11 w-full rounded-[6px] border pl-9 pr-3 text-base"
                style={selectStyle}
              />
            </form>
            <button
              type="button"
              onClick={() => setFilterDrawerOpen(true)}
              aria-label="打开筛选抽屉"
              className="touch-manipulation inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium"
              style={{
                backgroundColor: activeMobileFilterCount > 0 ? 'var(--accent)' : 'var(--surface-subtle)',
                borderColor: activeMobileFilterCount > 0 ? 'var(--accent)' : 'var(--border-strong)',
                color: activeMobileFilterCount > 0 ? 'var(--accent-ink)' : 'var(--text)',
              }}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>筛选</span>
              {activeMobileFilterCount > 0 && (
                <span className="tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none" style={{ backgroundColor: 'var(--accent-badge-hover)' }}>
                  {activeMobileFilterCount}
                </span>
              )}
            </button>
          </div>

          {categories.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('')}
                className="touch-manipulation min-h-8 rounded-full border px-2.5 text-[11.5px] font-medium"
                style={
                  !categoryFilter
                    ? { backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }
                    : { backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                }
              >
                全部分类
              </button>
              {categories.slice(0, 6).map((c) => {
                const active = categoryFilter === String(c.id)
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategoryFilter(active ? '' : String(c.id))}
                    className="touch-manipulation min-h-8 rounded-full border px-2.5 text-[11.5px] font-medium"
                    style={
                      active
                        ? { backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }
                        : { backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                    }
                  >
                    {c.name}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* iPad / PC 多维内联筛选网格（1280px 桌面端单行排布，避免全部标签单独掉行） */}
        <div className="hidden gap-2 md:grid md:grid-cols-6 @3xl:grid-cols-[minmax(180px,1.8fr)_repeat(5,minmax(0,1fr))]">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void loadList(1)
            }}
            className="flex min-w-0 items-center gap-1.5 md:col-span-6 @3xl:col-span-1"
          >
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索标题关键词..."
                className="h-10 w-full min-w-0 rounded-[6px] border pl-8 pr-2.5 text-xs"
                style={selectStyle}
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              aria-label="搜索并刷新列表"
              className="touch-manipulation inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] border text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text)',
              }}
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            </button>
          </form>

          <select
            aria-label="按发布状态筛选"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 min-w-0 rounded-[6px] border px-2 text-xs md:col-span-2 @3xl:col-span-1"
            style={selectStyle}
          >
            <option value="all">全部状态</option>
            <option value="published">已发布</option>
            <option value="scheduled">定时发布</option>
            <option value="draft">草稿/下架</option>
          </select>

          <select
            aria-label="按权限等级筛选"
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="h-10 min-w-0 rounded-[6px] border px-2 text-xs md:col-span-2 @3xl:col-span-1"
            style={selectStyle}
          >
            <option value="all">全部权限</option>
            <option value="public">公开</option>
            <option value="login">登录可见</option>
            <option value="vip">VIP 专属</option>
          </select>

          <select
            aria-label="排序方式"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'created' | 'published' | 'views')}
            className="h-10 min-w-0 rounded-[6px] border px-2 text-xs md:col-span-2 @3xl:col-span-1"
            style={selectStyle}
          >
            <option value="created">按最新创建</option>
            <option value="published">按发布时间</option>
            <option value="views">按最多浏览</option>
          </select>

          <select
            aria-label="按分类筛选"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-10 min-w-0 rounded-[6px] border px-2 text-xs md:col-span-3 @3xl:col-span-1"
            style={selectStyle}
          >
            <option value="">全部分类</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="按标签筛选"
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="h-10 min-w-0 rounded-[6px] border px-2 text-xs md:col-span-3 @3xl:col-span-1"
            style={selectStyle}
          >
            <option value="">全部标签</option>
            {tags.map((t) => (
              <option key={t.id} value={String(t.id)}>
                #{t.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 手机端筛选抽屉（Portal 至 body 且 z-[60]，避免顶栏裁切） */}
      {filterDrawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex justify-end md:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="内容筛选抽屉"
          >
            <div
              className="animate-backdrop-in fixed inset-0 bg-black/45 backdrop-blur-[2px]"
              onClick={() => setFilterDrawerOpen(false)}
            />
            <div
              className="animate-drawer-right relative z-10 flex h-full w-[320px] max-w-[88vw] flex-col border-l p-4 pb-[calc(2rem+env(safe-area-inset-bottom))]"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
            <div className="mb-4 flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border)' }}>
              <span className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                筛选条件
              </span>
              <button
                type="button"
                onClick={() => setFilterDrawerOpen(false)}
                aria-label="关闭筛选抽屉"
                className="touch-manipulation inline-flex h-11 w-11 items-center justify-center rounded-[8px] border"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto">
              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>发布状态</label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-11 w-full rounded-[6px] border px-3 text-base"
                  style={selectStyle}
                >
                  <option value="all">全部状态</option>
                  <option value="published">已发布</option>
                  <option value="scheduled">定时发布</option>
                  <option value="draft">草稿/下架</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>访问权限</label>
                <select
                  value={levelFilter}
                  onChange={(e) => setLevelFilter(e.target.value)}
                  className="h-11 w-full rounded-[6px] border px-3 text-base"
                  style={selectStyle}
                >
                  <option value="all">全部权限</option>
                  <option value="public">公开</option>
                  <option value="login">登录可见</option>
                  <option value="vip">VIP 专属</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>排序方式</label>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'created' | 'published' | 'views')}
                  className="h-11 w-full rounded-[6px] border px-3 text-base"
                  style={selectStyle}
                >
                  <option value="created">按最新创建</option>
                  <option value="published">按发布时间</option>
                  <option value="views">按最多浏览</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>内容分类</label>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="h-11 w-full rounded-[6px] border px-3 text-base"
                  style={selectStyle}
                >
                  <option value="">全部分类</option>
                  {categories.map((c) => (
                    <option key={c.id} value={String(c.id)}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>内容标签</label>
                <select
                  value={tagFilter}
                  onChange={(e) => setTagFilter(e.target.value)}
                  className="h-11 w-full rounded-[6px] border px-3 text-base"
                  style={selectStyle}
                >
                  <option value="">全部标签</option>
                  {tags.map((t) => (
                    <option key={t.id} value={String(t.id)}>#{t.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                onClick={resetFilters}
                className="touch-manipulation min-h-[44px] flex-1 rounded-[6px] border text-xs font-medium"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text)' }}
              >
                重置全部
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterDrawerOpen(false)
                  void loadList(1)
                }}
                className="touch-manipulation min-h-[44px] flex-1 rounded-[6px] text-xs font-medium"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                应用筛选
              </button>
            </div>
          </div>
        </div>,
          document.body,
        )}

      {/* 列表顶栏：全选本页 + 提示 */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
        <button
          type="button"
          onClick={toggleSelectAll}
          className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] border px-3 font-medium transition-colors hover:bg-[var(--surface-hover)]"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text)',
          }}
        >
          {allSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
          <span>{allSelected ? '取消全选本页' : '全选本页'}</span>
          {selectedIds.length > 0 && (
            <span className="tabular-nums font-semibold">（已选 {selectedIds.length}）</span>
          )}
        </button>
        <span style={{ color: 'var(--text-muted)' }}>
          {selectedIds.length === 0 ? '勾选内容条目后底部浮现批量操作栏' : `已选中 ${selectedIds.length} 项，请在底部浮栏执行批量操作`}
        </span>
      </div>

      {/* 内容列表：补齐封面缩略图、置顶徽章与清晰标签间距 */}
      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center py-12 text-xs" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          正在加载内容列表...
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-[8px] border py-10 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
          暂无符合条件的内容
        </p>
      ) : (
        <div
          className="divide-y divide-[var(--border)] overflow-hidden rounded-[10px] border"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          {items.map((item) => {
            const checked = selectedIds.includes(item.id)
            return (
              <div
                key={item.id}
                className="flex items-start gap-3 px-3.5 py-3 text-xs transition-colors"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: checked ? 'var(--surface-subtle)' : 'var(--surface)',
                }}
              >
                <button
                  type="button"
                  aria-label={`选择 ${item.title}`}
                  onClick={() => toggleOne(item.id)}
                  className="touch-manipulation -ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-[6px]"
                  style={{ color: checked ? 'var(--text)' : 'var(--text-muted)' }}
                >
                  {checked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                </button>

                {/* 封面缩略图 */}
                <div
                  className="relative h-11 w-14 shrink-0 overflow-hidden rounded-[6px] border"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
                >
                  {item.coverUrl ? (
                    <img
                      src={item.coverUrl}
                      alt={item.title}
                      width={56}
                      height={44}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center" style={{ color: 'var(--text-faint)' }}>
                      <ImageIcon className="h-4 w-4" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.isPinned && (
                      <span
                        className="inline-flex items-center gap-0.5 rounded-[4px] border px-1.5 py-0.5 text-[10.5px] font-semibold"
                        style={{
                          backgroundColor: 'var(--accent)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent-ink)',
                        }}
                      >
                        <Pin className="h-2.5 w-2.5" />
                        置顶
                      </span>
                    )}
                    <span
                      className="rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold"
                      style={
                        item.isScheduled
                          ? { backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }
                          : item.status === 'published'
                            ? { backgroundColor: 'var(--success-soft)', color: 'var(--success)' }
                            : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-muted)' }
                      }
                    >
                      {item.isScheduled ? '定时发布' : item.status === 'published' ? '已发布' : '草稿'}
                    </span>
                    <span
                      className="rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold"
                      style={
                        item.accessLevel === 'vip'
                          ? { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                          : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }
                      }
                    >
                      {LEVEL_LABELS[item.accessLevel]}
                    </span>
                    <span className="min-w-0 truncate text-[13px] font-medium" style={{ color: 'var(--text)' }}>
                      {item.title}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <span className="tabular-nums">#{item.id}</span>
                    <span className="tabular-nums">{item.viewCount} 浏览</span>
                    {item.modelName && (
                      <span style={{ color: 'var(--text-secondary)' }}>模特：{item.modelName}</span>
                    )}
                    {item.categories.length > 0 && (
                      <span>分类：{item.categories.join(' / ')}</span>
                    )}
                  </div>

                  {item.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {item.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded-[4px] border px-1.5 py-0.5 text-[10.5px] leading-none"
                          style={{
                            backgroundColor: 'var(--surface-subtle)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  {item.slug && (
                    <>
                      <a
                        href={`/${collection === 'galleries' ? 'photos' : collection}/${encodeURIComponent(item.slug)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="在新窗口预览前台页面"
                        className="touch-manipulation inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-[6px] border px-2.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--surface-hover)]"
                        style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                      >
                        <span>前台预览</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <CopyButton
                        size="sm"
                        label="复制链接"
                        copiedLabel="已复制"
                        title="复制前台访问链接"
                        getText={async () => {
                          const origin = typeof window !== 'undefined' ? window.location.origin : ''
                          return `${origin}/${collection === 'galleries' ? 'photos' : collection}/${encodeURIComponent(item.slug)}`
                        }}
                        onError={(msg) => onMessage('err', msg)}
                        className="min-h-[36px]"
                      />
                    </>
                  )}
                  <a
                    href={item.adminUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="在 Payload 后台编辑"
                    className="touch-manipulation inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-[6px] border px-2.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--surface-hover)]"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                  >
                    <span>编辑</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs">
          <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
            第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => void loadList(page - 1)}
              className="touch-manipulation min-h-[40px] rounded-[6px] border px-3.5 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              上一页
            </button>
            <button
              type="button"
              disabled={loading || page >= totalPages}
              onClick={() => void loadList(page + 1)}
              className="touch-manipulation min-h-[40px] rounded-[6px] border px-3.5 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              下一页
            </button>
          </div>
        </div>
      )}

      {/* 勾选后底部 Sticky 浮现的紧凑单行批量操作栏（不透明高对比背景，多余操作收进弹层） */}
      {selectedIds.length > 0 && (
        <div
          ref={moreActionsRef}
          role="region"
          aria-label="已选内容批量操作栏"
          className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 rounded-[10px] border px-3 py-2.5 md:bottom-4"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-lg)',
          }}
        >
          {/* 展开的「更多批量操作」弹层 */}
          {moreActionsOpen && (
            <div
              role="dialog"
              aria-label="更多批量操作"
              className="mb-2.5 space-y-2.5 rounded-[8px] border p-3"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                  更多批量操作（已选 {selectedIds.length} 项）
                </span>
                <button
                  type="button"
                  onClick={() => setMoreActionsOpen(false)}
                  aria-label="收起更多操作"
                  className="touch-manipulation inline-flex h-7 w-7 items-center justify-center rounded-[5px] border hover:bg-[var(--surface-hover)]"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void runBatchAction('pin')}
                  className="touch-manipulation inline-flex min-h-[36px] items-center gap-1 rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
                  style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                >
                  <Pin className="h-3.5 w-3.5" />
                  <span>批量置顶</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void runBatchAction('unpin')}
                  className="touch-manipulation inline-flex min-h-[36px] items-center gap-1 rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
                  style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                >
                  <PinOff className="h-3.5 w-3.5" />
                  <span>取消置顶</span>
                </button>

                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="目标权限等级"
                    value={targetLevel}
                    onChange={(e) => setTargetLevel(e.target.value as AccessLevel)}
                    className="h-[36px] rounded-[6px] border px-2 text-base sm:text-xs"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                  >
                    <option value="public">改为公开</option>
                    <option value="login">改为登录可见</option>
                    <option value="vip">改为 VIP 专属</option>
                  </select>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void runBatchAction('setAccessLevel')}
                    className="touch-manipulation min-h-[36px] rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                  >
                    改权限
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="目标分类"
                    value={targetCategoryId}
                    onChange={(e) => setTargetCategoryId(e.target.value)}
                    className="h-[36px] max-w-[140px] rounded-[6px] border px-2 text-base sm:text-xs"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                  >
                    <option value="">选择分类...</option>
                    {categories.map((c) => (
                      <option key={c.id} value={String(c.id)}>{c.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={submitting || !targetCategoryId}
                    onClick={() => void runBatchAction('setCategory')}
                    className="touch-manipulation min-h-[36px] rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                  >
                    设分类
                  </button>
                </div>

                {tags.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="目标标签"
                      value={targetTagId}
                      onChange={(e) => setTargetTagId(e.target.value)}
                      className="h-[36px] max-w-[140px] rounded-[6px] border px-2 text-base sm:text-xs"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    >
                      <option value="">选择标签...</option>
                      {tags.map((t) => (
                        <option key={t.id} value={String(t.id)}>#{t.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={submitting || !targetTagId}
                      onClick={() => void runBatchAction('addTag')}
                      className="touch-manipulation min-h-[36px] rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                    >
                      加标签
                    </button>
                    <button
                      type="button"
                      disabled={submitting || !targetTagId}
                      onClick={() => void runBatchAction('removeTag')}
                      className="touch-manipulation min-h-[36px] rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                    >
                      移标签
                    </button>
                  </div>
                )}

                {(collection === 'galleries' || collection === 'videos') && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="出镜模特姓名"
                      value={targetModelName}
                      onChange={(e) => setTargetModelName(e.target.value)}
                      placeholder="出镜模特姓名..."
                      maxLength={60}
                      className="h-[36px] w-[140px] rounded-[6px] border px-2.5 text-base sm:text-xs"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    />
                    <button
                      type="button"
                      disabled={submitting || !targetModelName.trim()}
                      onClick={() => void runBatchAction('setModelName')}
                      className="touch-manipulation min-h-[36px] rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                    >
                      设模特
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void runBatchAction('setModelName', '')}
                      className="touch-manipulation min-h-[36px] rounded-[6px] border px-2 text-xs font-medium disabled:opacity-45"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                    >
                      清空
                    </button>
                  </div>
                )}

                {seriesList.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="目标专题合集"
                      value={targetSeriesId}
                      onChange={(e) => setTargetSeriesId(e.target.value)}
                      className="h-[36px] max-w-[150px] rounded-[6px] border px-2 text-base sm:text-xs"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    >
                      <option value="">选择专题...</option>
                      {seriesList.map((s) => (
                        <option key={s.id} value={String(s.id)}>{s.title}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={submitting || !targetSeriesId}
                      onClick={() => void runBatchAction('addToSeries')}
                      className="touch-manipulation min-h-[36px] rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                    >
                      加入专题
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 紧凑单行主操作栏 */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="tabular-nums shrink-0 text-xs font-semibold" style={{ color: 'var(--text)' }}>
                已选 {selectedIds.length} 项
              </span>
              <button
                type="button"
                aria-label="清空已选内容"
                title="清空已选内容"
                onClick={() => {
                  setSelectedIds([])
                  setConfirmDelete(false)
                  setMoreActionsOpen(false)
                }}
                className="touch-manipulation inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border transition-colors hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--surface-subtle)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {confirmDelete ? (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void runBatchAction('delete')}
                    className="touch-manipulation inline-flex min-h-[36px] items-center gap-1 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-45"
                    style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>确认删除 ({selectedIds.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="touch-manipulation min-h-[36px] rounded-[6px] border px-2.5 text-xs"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--surface-subtle)' }}
                  >
                    取消
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void runBatchAction('publish')}
                    className="touch-manipulation min-h-[36px] rounded-[6px] px-3 text-xs font-medium disabled:opacity-45"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    发布
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void runBatchAction('draft')}
                    className="touch-manipulation min-h-[36px] rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
                    style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                  >
                    下架
                  </button>
                  <button
                    type="button"
                    aria-expanded={moreActionsOpen}
                    onClick={() => setMoreActionsOpen((v) => !v)}
                    className="touch-manipulation inline-flex min-h-[36px] items-center gap-1 rounded-[6px] border px-2.5 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)]"
                    style={{
                      backgroundColor: moreActionsOpen ? 'var(--surface-hover)' : 'var(--surface-subtle)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text)',
                    }}
                  >
                    {moreActionsOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <MoreHorizontal className="h-3.5 w-3.5" />}
                    <span className="hidden sm:inline">更多</span>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirmDelete(true)}
                    aria-label="批量删除已选内容"
                    title="批量删除"
                    className="touch-manipulation inline-flex min-h-[36px] items-center gap-1 rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
                    style={{ borderColor: 'var(--danger)', color: 'var(--danger)', backgroundColor: 'var(--surface)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">删除</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
