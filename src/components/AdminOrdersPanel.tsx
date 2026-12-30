'use client'

import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Receipt,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { ChineseDatePicker } from '@/components/ui/AdminControls'
import { CopyButton } from '@/components/ui/CopyButton'

type OrderRow = {
  id: number
  orderNo: string
  providerTradeNo: string
  userId: number
  userEmail: string
  userName: string
  planName: string
  durationDays: number
  amountCents: number
  currency: string
  provider: string
  status: 'pending' | 'paid' | 'failed' | 'refunded'
  createdAt: string
  paidAt: string | null
  adminUrl: string
}

type OrderSummary = {
  totalMatched: number
  paidCount: number
  refundedCount: number
  paidCnyCents: number
  paidUsdCents: number
}

const STATUS_META: Record<OrderRow['status'], { label: string; bg: string; color: string }> = {
  paid: { label: '已支付', bg: 'var(--success-soft)', color: 'var(--success)' },
  pending: { label: '待支付', bg: 'var(--warning-soft)', color: 'var(--warning)' },
  failed: { label: '已关闭', bg: 'var(--surface-muted)', color: 'var(--text-muted)' },
  refunded: { label: '已退款', bg: 'var(--danger-soft)', color: 'var(--danger)' },
}

const PROVIDER_LABELS: Record<string, string> = {
  stripe: 'Stripe',
  epay_alipay: '易支付 · 支付宝',
  epay_wxpay: '易支付 · 微信',
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return iso
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function formatAmount(cents: number, currency: string): string {
  const symbol = currency === 'USD' ? '$' : '¥'
  return `${symbol}${(Number(cents || 0) / 100).toFixed(2)}`
}

export function AdminOrdersPanel({
  onMessage,
}: {
  onMessage: (type: 'ok' | 'err', text: string) => void
}) {
  const [items, setItems] = useState<OrderRow[]>([])
  const [summary, setSummary] = useState<OrderSummary>({
    totalMatched: 0,
    paidCount: 0,
    refundedCount: 0,
    paidCnyCents: 0,
    paidUsdCents: 0,
  })
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('all')
  const [providerFilter, setProviderFilter] = useState('all')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [qInput, setQInput] = useState('')
  const [appliedQ, setAppliedQ] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  const [selectedOrder, setSelectedOrder] = useState<OrderRow | null>(null)
  const [copiedNo, setCopiedNo] = useState<string | null>(null)
  const [confirmAction, setConfirmAction] = useState<'paid' | 'failed' | 'refunded' | null>(null)
  const [actionNote, setActionNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const reqIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const buildQueryString = useCallback(
    (extra?: Record<string, string>) => {
      const qs = new URLSearchParams()
      if (statusFilter !== 'all') qs.set('status', statusFilter)
      if (providerFilter !== 'all') qs.set('provider', providerFilter)
      if (startDate) qs.set('startDate', startDate)
      if (endDate) qs.set('endDate', endDate)
      if (appliedQ.trim()) qs.set('q', appliedQ.trim())
      if (extra) {
        for (const [k, v] of Object.entries(extra)) qs.set(k, v)
      }
      return qs.toString()
    },
    [appliedQ, endDate, providerFilter, startDate, statusFilter],
  )

  const loadOrders = useCallback(
    async (targetPage = page) => {
      const reqId = ++reqIdRef.current
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setLoading(true)
      try {
        const qs = buildQueryString({ page: String(targetPage), limit: '20' })
        const res = await fetch(`/site-api/admin/orders?${qs}`, {
          cache: 'no-store',
          signal: controller.signal,
        })
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          error?: string
          items?: OrderRow[]
          page?: number
          totalPages?: number
          summary?: OrderSummary
        }
        if (reqId !== reqIdRef.current) return
        if (!res.ok || !json.ok) {
          onMessage('err', json.error || '加载订单列表失败')
          return
        }
        setItems(json.items || [])
        if (json.summary) setSummary(json.summary)
        setPage(json.page || 1)
        setTotalPages(json.totalPages || 1)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (reqId === reqIdRef.current) onMessage('err', '网络异常，加载订单列表失败')
      } finally {
        if (reqId === reqIdRef.current) setLoading(false)
      }
    },
    [buildQueryString, onMessage, page],
  )

  useEffect(() => {
    void loadOrders(1)
    return () => abortRef.current?.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, providerFilter, startDate, endDate, appliedQ])

  useEffect(() => {
    if (!selectedOrder) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedOrder(null)
    }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [selectedOrder])

  const copyOrderNo = async (no: string) => {
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(no)
      } else {
        const ta = document.createElement('textarea')
        ta.value = no
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setCopiedNo(no)
      setTimeout(() => setCopiedNo((prev) => (prev === no ? null : prev)), 1800)
    } catch {
      onMessage('err', '复制失败')
    }
  }

  const handleUpdateOrderStatus = async (nextStatus: 'paid' | 'failed' | 'refunded') => {
    if (!selectedOrder) return
    setSubmitting(true)
    try {
      const res = await fetch('/site-api/admin/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_status',
          orderId: selectedOrder.id,
          status: nextStatus,
          note: actionNote.trim(),
        }),
      })
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string }
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '更新订单状态失败')
        return
      }
      onMessage('ok', json.message || '订单状态已更新')
      setConfirmAction(null)
      setActionNote('')
      setSelectedOrder(null)
      await loadOrders(page)
    } catch {
      onMessage('err', '网络异常，更新订单状态失败')
    } finally {
      setSubmitting(false)
    }
  }

  const hasActiveFilter =
    statusFilter !== 'all' ||
    providerFilter !== 'all' ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    Boolean(appliedQ.trim())

  const csvExportHref = `/site-api/admin/orders?${buildQueryString({ format: 'csv' })}`
  const inputStyle: React.CSSProperties = {
    backgroundColor: 'var(--surface-subtle)',
    borderColor: 'var(--border)',
    color: 'var(--text)',
  }

  return (
    <div className="space-y-4">
      {/* 对账汇总 KPI */}
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        <div className="rounded-[10px] border p-3.5" style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>匹配订单总数</p>
          <p className="tabular-nums mt-1 text-xl font-semibold" style={{ color: 'var(--text)' }}>{summary.totalMatched}</p>
        </div>
        <div className="rounded-[10px] border p-3.5" style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>已支付 / 已退款</p>
          <p className="tabular-nums mt-1 text-xl font-semibold" style={{ color: 'var(--text)' }}>
            {summary.paidCount}
            <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
              / 退 {summary.refundedCount}
            </span>
          </p>
        </div>
        <div className="rounded-[10px] border p-3.5" style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>人民币实收合计</p>
          <p className="tabular-nums mt-1 text-xl font-semibold" style={{ color: 'var(--text)' }}>
            ¥{(summary.paidCnyCents / 100).toFixed(2)}
          </p>
        </div>
        <div className="rounded-[10px] border p-3.5" style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>美元实收合计</p>
          <p className="tabular-nums mt-1 text-xl font-semibold" style={{ color: 'var(--text)' }}>
            ${(summary.paidUsdCents / 100).toFixed(2)}
          </p>
        </div>
      </div>

      {/* 筛选与 CSV 导出栏 */}
      <div
        className="space-y-3 rounded-[10px] border p-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              订单明细筛选与对账导出
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={csvExportHref}
              className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium hover:bg-[var(--surface-hover)]"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text)', backgroundColor: 'var(--surface)' }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出当前筛选 CSV</span>
            </a>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadOrders(page)}
              className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium"
              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--surface-subtle)' }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 @xl:grid-cols-2 @4xl:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setAppliedQ(qInput.trim())
            }}
            className="flex items-center gap-1.5 @xl:col-span-2 @4xl:col-span-6"
          >
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder="搜订单号 / 交易号 / 邮箱 / 套餐"
                className="h-11 w-full min-w-0 rounded-[6px] border pl-9 pr-3 text-base sm:h-10 sm:text-xs"
                style={inputStyle}
              />
            </div>
            <button
              type="submit"
              className="touch-manipulation inline-flex h-11 shrink-0 items-center rounded-[6px] px-3.5 text-xs font-medium sm:h-10"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              搜索
            </button>
          </form>

          <select
            aria-label="按订单状态筛选"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-11 rounded-[6px] border px-3 text-base sm:h-10 sm:text-xs @4xl:col-span-3"
            style={inputStyle}
          >
            <option value="all">全部状态</option>
            <option value="paid">已支付</option>
            <option value="pending">待支付</option>
            <option value="refunded">已退款</option>
            <option value="failed">已关闭/失败</option>
          </select>

          <select
            aria-label="按支付渠道筛选"
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            className="h-11 rounded-[6px] border px-3 text-base sm:h-10 sm:text-xs @4xl:col-span-3"
            style={inputStyle}
          >
            <option value="all">全部渠道</option>
            <option value="stripe">Stripe</option>
            <option value="epay_alipay">易支付 · 支付宝</option>
            <option value="epay_wxpay">易支付 · 微信</option>
          </select>

          <ChineseDatePicker
            compact
            value={startDate}
            onChange={setStartDate}
            placeholder="开始日期"
            ariaLabel="订单开始日期"
            className="@4xl:col-span-3"
          />

          <ChineseDatePicker
            compact
            align="right"
            value={endDate}
            onChange={setEndDate}
            placeholder="结束日期"
            ariaLabel="订单结束日期"
            className="@4xl:col-span-3"
          />
        </div>
      </div>

      {/* 订单列表 */}
      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center py-12 text-xs" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          正在加载订单记录...
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-[8px] border py-10 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
          {hasActiveFilter ? '暂无符合条件的订单记录' : '暂无订单记录'}
        </p>
      ) : (
        <>
          {/* 窄容器卡片视图 */}
          <div className="space-y-2.5 @3xl:hidden">
            {items.map((o) => {
              const st = STATUS_META[o.status] || STATUS_META.pending
              return (
                <div
                  key={o.id}
                  className="space-y-2 rounded-[10px] border p-3.5 text-xs"
                  style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-mono font-semibold" style={{ color: 'var(--text)' }}>
                        {o.orderNo}
                      </span>
                      <CopyButton
                        size="xs"
                        iconOnly
                        text={o.orderNo}
                        title="复制订单号"
                        ariaLabel={`复制订单号 ${o.orderNo}`}
                        onError={(msg) => onMessage('err', msg)}
                      />
                    </div>
                    <span
                      className="shrink-0 rounded-[4px] px-2 py-0.5 text-[10.5px] font-semibold"
                      style={{ backgroundColor: st.bg, color: st.color }}
                    >
                      {st.label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                      {o.planName} · {PROVIDER_LABELS[o.provider] || o.provider}
                    </span>
                    <span className="tabular-nums shrink-0 text-sm font-semibold" style={{ color: 'var(--text)' }}>
                      {formatAmount(o.amountCents, o.currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <div className="flex min-w-0 items-center gap-1">
                      <span className="truncate">{o.userEmail || o.userName}</span>
                      {o.userEmail && (
                        <CopyButton
                          size="xs"
                          iconOnly
                          text={o.userEmail}
                          title="复制用户邮箱"
                          ariaLabel={`复制用户邮箱 ${o.userEmail}`}
                          onError={(msg) => onMessage('err', msg)}
                        />
                      )}
                    </div>
                    <span className="tabular-nums shrink-0">{formatDateTime(o.paidAt || o.createdAt)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOrder(o)
                      setConfirmAction(null)
                      setActionNote('')
                    }}
                    className="touch-manipulation inline-flex min-h-[42px] w-full items-center justify-center rounded-[6px] border text-xs font-medium hover:bg-[var(--surface-hover)]"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                  >
                    查看订单详情与对账操作
                  </button>
                </div>
              )
            })}
          </div>

          {/* 宽容器表格视图 */}
          <div className="hidden overflow-x-auto rounded-[10px] border @3xl:block" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b text-[11px]" style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                  <th className="px-3.5 py-2.5 font-medium">订单号</th>
                  <th className="px-3 py-2.5 font-medium">下单用户</th>
                  <th className="px-3 py-2.5 font-medium">套餐与渠道</th>
                  <th className="px-3 py-2.5 font-medium">金额</th>
                  <th className="px-3 py-2.5 font-medium">状态</th>
                  <th className="px-3 py-2.5 font-medium">时间</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {items.map((o) => {
                  const st = STATUS_META[o.status] || STATUS_META.pending
                  return (
                    <tr key={o.id} className="hover:bg-[var(--surface-subtle)]">
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-medium" style={{ color: 'var(--text)' }}>
                            {o.orderNo}
                          </span>
                          <CopyButton
                            size="xs"
                            iconOnly
                            text={o.orderNo}
                            title="复制订单号"
                            ariaLabel={`复制订单号 ${o.orderNo}`}
                            onError={(msg) => onMessage('err', msg)}
                          />
                        </div>
                        {o.providerTradeNo && (
                          <div className="mt-0.5 flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                            <span className="max-w-[160px] truncate font-mono" title={o.providerTradeNo}>
                              {o.providerTradeNo}
                            </span>
                            <CopyButton
                              size="xs"
                              iconOnly
                              text={o.providerTradeNo}
                              title="复制第三方交易号"
                              ariaLabel={`复制交易号 ${o.providerTradeNo}`}
                              onError={(msg) => onMessage('err', msg)}
                            />
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium" style={{ color: 'var(--text)' }}>{o.userName}</div>
                        {o.userEmail && (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            <span className="truncate">{o.userEmail}</span>
                            <CopyButton
                              size="xs"
                              iconOnly
                              text={o.userEmail}
                              title="复制用户邮箱"
                              ariaLabel={`复制邮箱 ${o.userEmail}`}
                              onError={(msg) => onMessage('err', msg)}
                            />
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div style={{ color: 'var(--text)' }}>{o.planName}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {PROVIDER_LABELS[o.provider] || o.provider}
                        </div>
                      </td>
                      <td className="tabular-nums px-3 py-2.5 font-semibold" style={{ color: 'var(--text)' }}>
                        {formatAmount(o.amountCents, o.currency)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className="rounded-[4px] px-2 py-0.5 text-[10.5px] font-semibold"
                          style={{ backgroundColor: st.bg, color: st.color }}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {formatDateTime(o.paidAt || o.createdAt)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedOrder(o)
                              setConfirmAction(null)
                              setActionNote('')
                            }}
                            className="touch-manipulation inline-flex min-h-8 items-center rounded-[5px] border px-2.5 text-[11px] font-medium hover:bg-[var(--surface-hover)]"
                            style={{ borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                          >
                            详情
                          </button>
                          <a
                            href={o.adminUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="在 Payload 后台打开"
                            aria-label={`在原生后台打开订单 ${o.orderNo}`}
                            className="touch-manipulation inline-flex h-8 w-8 items-center justify-center rounded-[5px] border hover:bg-[var(--surface-hover)]"
                            style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <span className="tabular-nums">第 {page} / {totalPages} 页</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => void loadOrders(page - 1)}
              className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded-[6px] border px-3 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>上一页</span>
            </button>
            <button
              type="button"
              disabled={loading || page >= totalPages}
              onClick={() => void loadOrders(page + 1)}
              className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded-[6px] border px-3 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <span>下一页</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 订单详情抽屉（Portal 至 body 且 z-[60]，彻底避让顶栏裁切） */}
      {selectedOrder &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-label="订单详情与人工对账"
          >
            <div
              className="animate-backdrop-in fixed inset-0 bg-black/45 backdrop-blur-[2px]"
              onClick={() => setSelectedOrder(null)}
            />
            <div
              className="animate-drawer-right relative z-10 flex h-full w-[480px] max-w-[94vw] flex-col border-l"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
            <div className="flex items-center justify-between gap-2 border-b px-5 py-4" style={{ borderColor: 'var(--border)' }}>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="truncate font-mono text-sm font-semibold" style={{ color: 'var(--text)' }}>
                    {selectedOrder.orderNo}
                  </h3>
                  <CopyButton
                    size="xs"
                    iconOnly
                    text={selectedOrder.orderNo}
                    title="复制订单号"
                    ariaLabel="复制订单号"
                    onError={(msg) => onMessage('err', msg)}
                  />
                </div>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  订单详情与状态核对
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="关闭订单详情"
                className="touch-manipulation inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] border hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 pb-[calc(2rem+env(safe-area-inset-bottom))]">
              <dl className="divide-y divide-[var(--border)] rounded-[8px] border text-xs" style={{ borderColor: 'var(--border)' }}>
                {[
                  { k: '订单状态', v: (STATUS_META[selectedOrder.status] || STATUS_META.pending).label, copyValue: '' },
                  { k: '订单金额', v: `${formatAmount(selectedOrder.amountCents, selectedOrder.currency)} (${selectedOrder.currency})`, copyValue: '' },
                  { k: '购买套餐', v: `${selectedOrder.planName}（${selectedOrder.durationDays === 0 ? '永久 VIP' : `${selectedOrder.durationDays} 天`}）`, copyValue: '' },
                  { k: '支付渠道', v: PROVIDER_LABELS[selectedOrder.provider] || selectedOrder.provider, copyValue: '' },
                  { k: '第三方交易号', v: selectedOrder.providerTradeNo || '暂无回调单号', copyValue: selectedOrder.providerTradeNo || '' },
                  { k: '下单用户', v: `${selectedOrder.userName}${selectedOrder.userEmail ? ` (${selectedOrder.userEmail})` : ''}`, copyValue: selectedOrder.userEmail || '' },
                  { k: '创建时间', v: formatDateTime(selectedOrder.createdAt), copyValue: '' },
                  { k: '支付时间', v: formatDateTime(selectedOrder.paidAt), copyValue: '' },
                ].map((row) => (
                  <div key={row.k} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                    <dt className="shrink-0" style={{ color: 'var(--text-muted)' }}>{row.k}</dt>
                    <dd className="tabular-nums flex items-center justify-end gap-1.5 break-all text-right font-medium" style={{ color: 'var(--text)' }}>
                      <span>{row.v}</span>
                      {row.copyValue && (
                        <CopyButton
                          size="xs"
                          iconOnly
                          text={row.copyValue}
                          title={`复制${row.k}`}
                          ariaLabel={`复制${row.k}`}
                          onError={(msg) => onMessage('err', msg)}
                        />
                      )}
                    </dd>
                  </div>
                ))}
              </dl>

              {/* 人工对账操作（均带二次确认） */}
              <div className="space-y-3 rounded-[8px] border p-4" style={{ borderColor: 'var(--border)' }}>
                <p className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                  人工对账与状态修正
                </p>
                <div className="flex flex-wrap gap-2">
                  {selectedOrder.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setConfirmAction('paid')}
                        className="touch-manipulation min-h-[40px] rounded-[6px] px-3.5 text-xs font-medium"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        手动确认已到账（补发 VIP）
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction('failed')}
                        className="touch-manipulation min-h-[40px] rounded-[6px] border px-3.5 text-xs font-medium"
                        style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
                      >
                        关闭超时订单
                      </button>
                    </>
                  )}
                  {selectedOrder.status === 'paid' && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction('refunded')}
                      className="touch-manipulation min-h-[40px] rounded-[6px] border px-3.5 text-xs font-medium"
                      style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
                    >
                      标记已退款（自动扣减 VIP）
                    </button>
                  )}
                  <a
                    href={selectedOrder.adminUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded-[6px] border px-3 text-xs font-medium hover:bg-[var(--surface-hover)]"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                  >
                    <span>在 Payload 后台编辑</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>

                {confirmAction && (
                  <div
                    className="space-y-2.5 rounded-[6px] border p-3"
                    style={{
                      borderColor: confirmAction === 'refunded' ? 'var(--danger-border)' : 'var(--border-strong)',
                      backgroundColor: confirmAction === 'refunded' ? 'var(--danger-soft)' : 'var(--surface-subtle)',
                    }}
                  >
                    <p className="text-xs font-medium" style={{ color: 'var(--text)' }}>
                      {confirmAction === 'paid'
                        ? '确认将此订单标记为「已支付」？系统将自动为用户补发对应 VIP 天数并发送站内通知。'
                        : confirmAction === 'refunded'
                          ? '确认将此订单标记为「已退款」？系统将自动扣减或收回对应 VIP 权益。'
                          : '确认关闭此待支付订单？'}
                    </p>
                    <input
                      type="text"
                      value={actionNote}
                      onChange={(e) => setActionNote(e.target.value)}
                      placeholder="对账备注（选填，将记录到操作日志）"
                      className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleUpdateOrderStatus(confirmAction)}
                        className="touch-manipulation min-h-[38px] rounded-[6px] px-3.5 text-xs font-medium disabled:opacity-50"
                        style={
                          confirmAction === 'refunded'
                            ? { backgroundColor: 'var(--danger)', color: '#ffffff' }
                            : { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                        }
                      >
                        {submitting ? '提交中...' : '确认执行'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction(null)}
                        className="touch-manipulation min-h-[38px] rounded-[6px] border px-3 text-xs"
                        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>,
          document.body,
        )}
    </div>
  )
}
