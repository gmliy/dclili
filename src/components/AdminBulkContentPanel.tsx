'use client'

import { CheckSquare, ExternalLink, Loader2, RefreshCw, Search, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { AccessLevel, TargetCollection } from '@/payload-types'

type BulkItem = {
  id: number
  title: string
  slug: string
  status: 'published' | 'draft'
  isScheduled?: boolean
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
  galleries: '图集/写真',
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
  const [keyword, setKeyword] = useState('')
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

  // 批量操作参数
  const [targetLevel, setTargetLevel] = useState<AccessLevel>('vip')
  const [targetCategoryId, setTargetCategoryId] = useState('')
  const [targetTagId, setTargetTagId] = useState('')
  const [targetSeriesId, setTargetSeriesId] = useState('')

  const loadList = useCallback(
    async (targetPage = page) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      const reqId = ++reqIdRef.current
      setLoading(true)
      setSelectedIds([])
      try {
        const params = new URLSearchParams({
          collection,
          status: statusFilter,
          accessLevel: levelFilter,
          sort: sortBy,
          page: String(targetPage),
        })
        if (categoryFilter) params.set('categoryId', categoryFilter)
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
    [collection, statusFilter, levelFilter, sortBy, categoryFilter, keyword, page, onMessage],
  )

  useEffect(() => {
    void loadList(1)
    return () => {
      abortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collection, statusFilter, levelFilter, sortBy, categoryFilter])

  const allSelected = items.length > 0 && selectedIds.length === items.length

  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds([])
    else setSelectedIds(items.map((i) => i.id))
  }

  const toggleOne = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const runBatchAction = async (
    action: 'publish' | 'draft' | 'setAccessLevel' | 'setCategory' | 'addTag' | 'addToSeries',
  ) => {
    if (selectedIds.length === 0) {
      onMessage('err', '请先勾选要操作的内容')
      return
    }
    if (action === 'setCategory' && !targetCategoryId) {
      onMessage('err', '请先选择目标分类')
      return
    }
    if (action === 'addTag' && !targetTagId) {
      onMessage('err', '请先选择要添加的标签')
      return
    }
    if (action === 'addToSeries' && !targetSeriesId) {
      onMessage('err', '请先选择目标专题合集')
      return
    }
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
          ...(action === 'addTag' ? { tagId: Number(targetTagId) } : {}),
          ...(action === 'addToSeries' ? { seriesId: Number(targetSeriesId) } : {}),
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
      await loadList(page)
      onChanged?.()
    } catch {
      onMessage('err', '网络异常，批量操作失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* 筛选栏 */}
      <div
        className="space-y-3 rounded-[8px] border p-4"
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
                  className="min-h-9 rounded-[6px] border px-3.5 text-xs font-medium transition-colors"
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

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <select
            aria-label="按发布状态筛选"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 rounded-[6px] border px-3 text-base sm:text-xs"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <option value="all">全部状态</option>
            <option value="published">已发布</option>
            <option value="scheduled">定时发布</option>
            <option value="draft">草稿/下架</option>
          </select>

          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="h-10 rounded-[6px] border px-3 text-base sm:text-xs"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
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
            className="h-10 rounded-[6px] border px-3 text-base sm:text-xs"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <option value="created">按最新创建</option>
            <option value="published">按发布时间</option>
            <option value="views">按最多浏览</option>
          </select>

          <select
            aria-label="按分类筛选"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-10 rounded-[6px] border px-3 text-base sm:text-xs"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <option value="">全部分类</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              void loadList(1)
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索标题..."
                className="h-10 w-full rounded-[6px] border pl-8 pr-2.5 text-base sm:text-xs"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-[6px] border px-3 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text)',
              }}
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            </button>
          </form>
        </div>
      </div>

      {/* 批量操作工具条 */}
      <div
        className="flex flex-wrap items-center gap-2.5 rounded-[8px] border p-3.5"
        style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
      >
        <button
          type="button"
          onClick={toggleSelectAll}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text)',
          }}
        >
          {allSelected ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
          <span>{allSelected ? '取消全选' : '全选本页'}</span>
          <span className="tabular-nums opacity-75">({selectedIds.length})</span>
        </button>

        <button
          type="button"
          disabled={submitting || selectedIds.length === 0}
          onClick={() => runBatchAction('publish')}
          className="min-h-9 rounded-[6px] px-3 text-xs font-medium disabled:opacity-45"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          批量发布
        </button>

        <button
          type="button"
          disabled={submitting || selectedIds.length === 0}
          onClick={() => runBatchAction('draft')}
          className="min-h-9 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-45"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text)',
          }}
        >
          批量下架
        </button>

        <div className="flex items-center gap-1.5">
          <select
            value={targetLevel}
            onChange={(e) => setTargetLevel(e.target.value as AccessLevel)}
            className="h-9 rounded-[6px] border px-2 text-base sm:text-xs"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <option value="public">改为公开</option>
            <option value="login">改为登录可见</option>
            <option value="vip">改为 VIP 专属</option>
          </select>
          <button
            type="button"
            disabled={submitting || selectedIds.length === 0}
            onClick={() => runBatchAction('setAccessLevel')}
            className="min-h-9 rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text)',
            }}
          >
            改权限
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={targetCategoryId}
            onChange={(e) => setTargetCategoryId(e.target.value)}
            className="h-9 max-w-[140px] rounded-[6px] border px-2 text-base sm:text-xs"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <option value="">选择分类...</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={submitting || selectedIds.length === 0 || !targetCategoryId}
            onClick={() => runBatchAction('setCategory')}
            className="min-h-9 rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text)',
            }}
          >
            设分类
          </button>
        </div>

        {tags.length > 0 && (
          <div className="flex items-center gap-1.5">
            <select
              value={targetTagId}
              onChange={(e) => setTargetTagId(e.target.value)}
              className="h-9 max-w-[140px] rounded-[6px] border px-2 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              <option value="">选择标签...</option>
              {tags.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  #{t.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={submitting || selectedIds.length === 0 || !targetTagId}
              onClick={() => runBatchAction('addTag')}
              className="min-h-9 rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text)',
              }}
            >
              加标签
            </button>
          </div>
        )}

        {seriesList.length > 0 && (
          <div className="flex items-center gap-1.5">
            <select
              value={targetSeriesId}
              onChange={(e) => setTargetSeriesId(e.target.value)}
              className="h-9 max-w-[150px] rounded-[6px] border px-2 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              <option value="">选择专题合集...</option>
              {seriesList.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={submitting || selectedIds.length === 0 || !targetSeriesId}
              onClick={() => runBatchAction('addToSeries')}
              className="min-h-9 rounded-[6px] border px-2.5 text-xs font-medium disabled:opacity-45"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text)',
              }}
            >
              加入专题
            </button>
          </div>
        )}
      </div>

      {/* 内容列表 */}
      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center py-12 text-xs" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          正在加载内容列表...
        </div>
      ) : items.length === 0 ? (
        <p className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          暂无符合条件的内容
        </p>
      ) : (
        <div
          className="divide-y overflow-hidden rounded-[8px] border"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          {items.map((item) => {
            const checked = selectedIds.includes(item.id)
            return (
              <div
                key={item.id}
                className="flex items-start gap-3 px-4 py-3 text-xs transition-colors"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: checked ? 'var(--surface-subtle)' : 'var(--surface)',
                }}
              >
                <button
                  type="button"
                  aria-label={`选择 ${item.title}`}
                  onClick={() => toggleOne(item.id)}
                  className="-ml-1.5 -mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px]"
                  style={{ color: checked ? 'var(--text)' : 'var(--text-muted)' }}
                >
                  {checked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                </button>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium" style={{ color: 'var(--text)' }}>
                      {item.title}
                    </span>
                    <span
                      className="rounded-[4px] px-1.5 py-0.5 text-[11px] font-semibold"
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
                      className="rounded-[4px] px-1.5 py-0.5 text-[11px] font-semibold"
                      style={
                        item.accessLevel === 'vip'
                          ? { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                          : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }
                      }
                    >
                      {LEVEL_LABELS[item.accessLevel]}
                    </span>
                  </div>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    ID #{item.id}
                    {item.categories.length > 0 ? ` · 分类：${item.categories.join(' / ')}` : ''}
                    {item.tags.length > 0 ? ` · 标签：${item.tags.map((t) => `#${t}`).join(' ')}` : ''}
                    {` · ${item.viewCount} 浏览`}
                  </p>
                </div>

                <a
                  href={item.adminUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-[5px] border px-2.5 text-[11px] hover:underline"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                >
                  <span>编辑</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )
          })}
        </div>
      )}

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs">
          <span style={{ color: 'var(--text-muted)' }}>
            第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => void loadList(page - 1)}
              className="min-h-9 rounded-[6px] border px-3 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              上一页
            </button>
            <button
              type="button"
              disabled={loading || page >= totalPages}
              onClick={() => void loadList(page + 1)}
              className="min-h-9 rounded-[6px] border px-3 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              下一页
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
