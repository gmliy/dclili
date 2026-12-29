'use client'

import { ChevronLeft, ChevronRight, ClipboardList, Download, Loader2, RefreshCw, Search, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

type AuditLogItem = {
  id: number
  action: string
  operatorEmail: string
  targetType: string
  targetCount: number
  summary: string
  details: string
  createdAt: string
}

const ACTION_LABELS: Record<string, string> = {
  bulk_content: '批量内容管理',
  schedule_action: '排期调整',
  moderate_approve: '稿件审核通过',
  moderate_reject: '稿件驳回清理',
  moderate_comment_approve: '评论审核通过',
  moderate_comment_delete: '删除评论',
  moderate_report_resolve: '处理举报',
  moderate_report_dismiss: '忽略举报',
  redeem_batch_create: '批量生成卡密',
  redeem_manage: '卡密批次管理',
  vip_remind: 'VIP 到期提醒',
  site_config_update: '公告与站点配置',
  seo_config_update: 'SEO 与社媒配置',
  update_system_integrations: '服务与密钥集成',
  indexnow_test: 'IndexNow 推送测试',
  indexnow_batch: 'IndexNow 批量推送',
  image_settings_update: '图片压缩配置',
  'site.hot_keyword.add': '设为推荐热词',
  'search_logs.clear': '清理搜索日志',
  'asset_audit.run': '全站资源巡检',
  orphan_media_delete: '孤儿媒体清理',
  compress_media: '历史图片压缩',
  bulk_video_import: '批量导入视频',
  bulk_gallery_import: '批量导入图集',
  maintenance_run: '系统定时维护',
  broadcast_send: '全站群发通知',
}

const TARGET_LABELS: Record<string, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
  series: '专题合集',
  comments: '评论',
  reports: '举报',
  users: '用户',
  'redeem-codes': 'VIP 卡密',
  'site-settings': '站点配置',
  'search-logs': '搜索日志',
  media: '媒体文件',
  notifications: '站内通知',
  all: '全站内容',
  mixed: '混合内容',
}

function formatDateTime(iso: string): string {
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return iso
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

export function AdminAuditLogsPanel({
  onMessage,
}: {
  onMessage: (type: 'ok' | 'err', text: string) => void
}) {
  const [items, setItems] = useState<AuditLogItem[]>([])
  const [loading, setLoading] = useState(true)
  const [actionFilter, setActionFilter] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalDocs, setTotalDocs] = useState(0)
  const reqIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const loadLogs = useCallback(
    async (targetPage = page, targetAction = actionFilter, targetSearch = appliedSearch) => {
      const reqId = ++reqIdRef.current
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setLoading(true)
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: '25',
        })
        if (targetAction) params.set('action', targetAction)
        if (targetSearch.trim()) params.set('q', targetSearch.trim())
        const res = await fetch(`/site-api/admin/audit-logs?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (reqId !== reqIdRef.current) return
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          error?: string
          items?: AuditLogItem[]
          page?: number
          totalPages?: number
          totalDocs?: number
        }
        if (reqId !== reqIdRef.current) return
        if (!res.ok || !json.ok) {
          onMessage('err', json.error || '加载操作日志失败')
          return
        }
        setItems(json.items || [])
        setPage(json.page || 1)
        setTotalPages(json.totalPages || 1)
        setTotalDocs(json.totalDocs || 0)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (reqId === reqIdRef.current) {
          onMessage('err', '网络异常，加载操作日志失败')
        }
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false)
        }
      }
    },
    [actionFilter, appliedSearch, onMessage, page],
  )

  useEffect(() => {
    void loadLogs(1, actionFilter, appliedSearch)
    return () => {
      abortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionFilter, appliedSearch])

  const exportCsvUrl = (() => {
    const qs = new URLSearchParams({ type: 'audit_logs' })
    if (actionFilter) qs.set('action', actionFilter)
    if (appliedSearch.trim()) qs.set('q', appliedSearch.trim())
    return `/site-api/admin/export-csv?${qs.toString()}`
  })()

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            className="flex items-center gap-2 text-base font-semibold"
            style={{ color: 'var(--text)' }}
          >
            <ClipboardList className="h-4 w-4" />
            <span>后台操作审计日志</span>
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
            自动记录批量改状态/加专题、排期调整、卡密批次、公告配置、媒体清理与群发通知（共 {totalDocs} 条）
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setAppliedSearch(searchInput.trim())
            }}
            className="relative flex items-center"
          >
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜操作人/摘要/详情..."
              aria-label="搜索操作日志"
              className="h-9 w-44 rounded-[6px] border pl-8 pr-7 text-base sm:w-52 sm:text-xs"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
            {(searchInput || appliedSearch) && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => {
                  setSearchInput('')
                  setAppliedSearch('')
                }}
                className="absolute right-2 flex h-5 w-5 items-center justify-center rounded opacity-70 hover:opacity-100"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </form>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            aria-label="按操作类型筛选"
            className="h-9 rounded-[6px] border px-2.5 text-base sm:text-xs"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <option value="">全部操作类型</option>
            {Object.entries(ACTION_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <a
            href={exportCsvUrl}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出 CSV</span>
          </a>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadLogs(page, actionFilter, appliedSearch)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)]"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>刷新</span>
          </button>
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div
          className="flex items-center justify-center rounded-[8px] border py-12 text-xs"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          正在读取操作日志...
        </div>
      ) : items.length === 0 ? (
        <div
          className="rounded-[8px] border py-12 text-center text-xs"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          暂无匹配的操作审计记录。
        </div>
      ) : (
        <div
          className="overflow-hidden rounded-[8px] border"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-1.5 px-4 py-3 text-xs sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-[4px] border px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                      }}
                    >
                      {ACTION_LABELS[item.action] || item.action}
                    </span>
                    {item.targetType && (
                      <span
                        className="rounded-[4px] px-1.5 py-0.5 text-[11px]"
                        style={{
                          backgroundColor: 'var(--surface-muted)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {TARGET_LABELS[item.targetType] || item.targetType} · {item.targetCount} 条
                      </span>
                    )}
                    <span className="truncate font-medium" style={{ color: 'var(--text)' }}>
                      {item.summary}
                    </span>
                  </div>
                  {item.details && (
                    <p
                      className="break-all font-mono text-[11px] leading-relaxed"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {item.details}
                    </p>
                  )}
                </div>

                <div
                  className="flex shrink-0 items-center gap-3 text-[11px] sm:flex-col sm:items-end sm:gap-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span className="truncate max-w-[180px]">{item.operatorEmail}</span>
                  <span className="tabular-nums">{formatDateTime(item.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <span className="tabular-nums">
            第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => void loadLogs(page - 1, actionFilter, appliedSearch)}
              className="inline-flex min-h-8 items-center gap-1 rounded-[6px] border px-2.5 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>上一页</span>
            </button>
            <button
              type="button"
              disabled={loading || page >= totalPages}
              onClick={() => void loadLogs(page + 1, actionFilter, appliedSearch)}
              className="inline-flex min-h-8 items-center gap-1 rounded-[6px] border px-2.5 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <span>下一页</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
