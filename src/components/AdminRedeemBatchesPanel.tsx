'use client'

import { Ban, Download, Eye, FileText, Loader2, RefreshCw, Ticket, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { CopyButton } from '@/components/ui/CopyButton'

export type RedeemBatchRow = {
  batch: string
  total: number
  used: number
  unused: number
  disabled: number
  redeemRate: number
  latestCreatedAt: string
}

type BatchDetailCode = {
  id: number
  code: string
  durationDays: number
  status: 'unused' | 'used' | 'disabled'
  note: string
  createdAt: string
  usedAt: string | null
}

const CODE_STATUS_META: Record<BatchDetailCode['status'], { label: string; className: string }> = {
  unused: {
    label: '未使用',
    className: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  },
  used: {
    label: '已使用',
    className: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300',
  },
  disabled: {
    label: '已作废',
    className: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400',
  },
}

export function AdminRedeemBatchesPanel({
  onMessage,
  refreshKey = 0,
  onBatchesLoaded,
}: {
  onMessage: (type: 'ok' | 'err', text: string) => void
  refreshKey?: number
  onBatchesLoaded?: (batches: RedeemBatchRow[]) => void
}) {
  const [batches, setBatches] = useState<RedeemBatchRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busyBatch, setBusyBatch] = useState<string | null>(null)
  const [confirmDisableBatch, setConfirmDisableBatch] = useState<string | null>(null)

  // 批次明细抽屉状态
  const [detailBatch, setDetailBatch] = useState<RedeemBatchRow | null>(null)
  const [detailStatus, setDetailStatus] = useState<'all' | 'unused' | 'used' | 'disabled'>('all')
  const [detailItems, setDetailItems] = useState<BatchDetailCode[]>([])
  const [loadingDetail, setLoadingDetail] = useState(false)

  const reqIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const loadBatches = useCallback(async () => {
    const reqId = ++reqIdRef.current
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    try {
      const res = await fetch('/site-api/admin/redeem-codes/manage?mode=batches', {
        cache: 'no-store',
        signal: controller.signal,
      })
      if (reqId !== reqIdRef.current) return
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        batches?: RedeemBatchRow[]
      }
      if (reqId !== reqIdRef.current) return
      if (!res.ok || !data.ok) {
        onMessage('err', data.error || '加载卡密批次统计失败')
        return
      }
      const next = Array.isArray(data.batches) ? data.batches : []
      setBatches(next)
      onBatchesLoaded?.(next)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      if (reqId === reqIdRef.current) {
        onMessage('err', '网络异常，加载卡密批次统计失败')
      }
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false)
      }
    }
  }, [onMessage, onBatchesLoaded])

  useEffect(() => {
    void loadBatches()
    return () => {
      abortRef.current?.abort()
    }
  }, [loadBatches, refreshKey])

  const fetchBatchCodes = useCallback(
    async (batchName: string, status: 'all' | 'unused' | 'used' | 'disabled') => {
      const batchParam = batchName === '未分组批次' ? '__ungrouped__' : batchName
      const qs = new URLSearchParams({
        status,
        batch: batchParam,
        format: 'json',
      })
      const res = await fetch(`/site-api/admin/redeem-codes/manage?${qs.toString()}`, {
        cache: 'no-store',
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        items?: BatchDetailCode[]
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || '读取批次卡密失败')
      }
      return Array.isArray(data.items) ? data.items : []
    },
    [],
  )

  const openDetail = useCallback(
    async (batchRow: RedeemBatchRow, status: 'all' | 'unused' | 'used' | 'disabled' = 'all') => {
      setDetailBatch(batchRow)
      setDetailStatus(status)
      setLoadingDetail(true)
      try {
        const list = await fetchBatchCodes(batchRow.batch, status)
        setDetailItems(list)
      } catch (err) {
        onMessage('err', err instanceof Error ? err.message : '读取批次明细失败')
      } finally {
        setLoadingDetail(false)
      }
    },
    [fetchBatchCodes, onMessage],
  )

  useEffect(() => {
    if (!detailBatch) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailBatch(null)
    }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [detailBatch])

  const handleDisableBatch = async (batchName: string) => {
    const notePayload = batchName === '未分组批次' ? '__ungrouped__' : batchName
    setConfirmDisableBatch(null)
    setBusyBatch(batchName)
    try {
      const res = await fetch('/site-api/admin/redeem-codes/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'disable_batch', note: notePayload }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
      }
      if (!res.ok || !data.ok) {
        onMessage('err', data.error || '作废批次失败')
        return
      }
      onMessage('ok', data.message || `已作废批次「${batchName}」未用卡密`)
      await loadBatches()
      if (detailBatch?.batch === batchName) {
        const refreshed = await fetchBatchCodes(batchName, detailStatus).catch(() => [])
        setDetailItems(refreshed)
      }
    } catch {
      onMessage('err', '网络异常，作废失败')
    } finally {
      setBusyBatch(null)
    }
  }

  const getBatchExportUrl = (batchName: string, format: 'csv' | 'txt') => {
    const batchParam = batchName === '未分组批次' ? '__ungrouped__' : batchName
    return `/site-api/admin/redeem-codes/manage?status=all&batch=${encodeURIComponent(batchParam)}&format=${format}`
  }

  const getBatchUnusedCodesText = async (batchName: string) => {
    const items = await fetchBatchCodes(batchName, 'unused')
    if (items.length === 0) return ''
    return items.map((i) => i.code).join('\n')
  }

  return (
    <section
      className="space-y-3.5"
      data-testid="redeem-batches-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            <Ticket className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
            <span>卡密批次追踪与核销报表 ({batches.length} 个批次)</span>
          </h3>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            按生成时填写的批次备注自动归类，实时查看各渠道核销率，支持一键复制本批未用卡密、查看明细、导出或停用剩余卡密。
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadBatches()}
          className="touch-manipulation inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[6px] border border-neutral-200 bg-neutral-50 px-3 text-xs font-medium text-neutral-900 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-800 dark:bg-[#1a1a1d] dark:text-neutral-100 dark:hover:bg-neutral-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>刷新批次</span>
        </button>
      </div>

      {loading && batches.length === 0 ? (
        <div className="space-y-2.5" aria-busy="true" aria-label="正在汇总卡密批次数据">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-[72px] animate-pulse rounded-[8px] border border-neutral-200 bg-neutral-100/70 dark:border-neutral-800 dark:bg-neutral-900/60"
            />
          ))}
        </div>
      ) : batches.length === 0 ? (
        <p className="rounded-[8px] border border-neutral-200 py-8 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          暂无卡密记录，在上方生成卡密并填写批次备注后将自动出现在此报表。
        </p>
      ) : (
        <>
          {/* 手机/平板卡片视图 (<1024px)：所有操作按钮紧凑自适应宽度，绝不拉伸 100% 屏宽 */}
          <div className="space-y-2.5 lg:hidden">
            {batches.map((b) => {
              const csvUrl = getBatchExportUrl(b.batch, 'csv')
              const txtUrl = getBatchExportUrl(b.batch, 'txt')
              return (
                <div
                  key={b.batch}
                  className="space-y-3 rounded-[8px] border border-neutral-200 bg-neutral-50/70 p-3.5 dark:border-neutral-800 dark:bg-[#18181b]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {b.batch}
                    </span>
                    <span className="tabular-nums shrink-0 rounded-[4px] border border-neutral-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-neutral-900 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-100">
                      核销率 {b.redeemRate}%
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-[6px] border border-neutral-200 bg-white py-1.5 dark:border-neutral-800 dark:bg-[#141414]">
                      <p className="text-[10.5px] text-neutral-500 dark:text-neutral-400">总数</p>
                      <p className="tabular-nums text-xs font-semibold text-neutral-900 dark:text-neutral-100">{b.total}</p>
                    </div>
                    <div className="rounded-[6px] border border-neutral-200 bg-white py-1.5 dark:border-neutral-800 dark:bg-[#141414]">
                      <p className="text-[10.5px] text-neutral-500 dark:text-neutral-400">已核销</p>
                      <p className="tabular-nums text-xs font-semibold text-emerald-600 dark:text-emerald-400">{b.used}</p>
                    </div>
                    <div className="rounded-[6px] border border-neutral-200 bg-white py-1.5 dark:border-neutral-800 dark:bg-[#141414]">
                      <p className="text-[10.5px] text-neutral-500 dark:text-neutral-400">可用</p>
                      <p className="tabular-nums text-xs font-semibold text-neutral-900 dark:text-neutral-100">{b.unused}</p>
                    </div>
                    <div className="rounded-[6px] border border-neutral-200 bg-white py-1.5 dark:border-neutral-800 dark:bg-[#141414]">
                      <p className="text-[10.5px] text-neutral-500 dark:text-neutral-400">已作废</p>
                      <p className="tabular-nums text-xs font-semibold text-neutral-500 dark:text-neutral-400">{b.disabled}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2" data-testid="batch-action-group">
                    <CopyButton
                      size="sm"
                      disabled={b.unused === 0}
                      label="复制本批未用"
                      copiedLabel="已复制未用"
                      getText={() => getBatchUnusedCodesText(b.batch)}
                      onCopied={(txt) => onMessage('ok', `已复制批次「${b.batch}」共 ${txt.split('\n').length} 张未用卡密`)}
                      onError={(msg) => onMessage('err', msg)}
                    />
                    <button
                      type="button"
                      onClick={() => void openDetail(b, 'all')}
                      className="touch-manipulation inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-[5px] border border-neutral-200 bg-white px-2.5 text-xs font-medium text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-100 dark:hover:bg-neutral-800"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>查看明细</span>
                    </button>
                    <a
                      href={csvUrl}
                      className="touch-manipulation inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-[5px] border border-neutral-200 bg-white px-2.5 text-xs font-medium text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-100 dark:hover:bg-neutral-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>导出 CSV</span>
                    </a>
                    <a
                      href={txtUrl}
                      className="touch-manipulation inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-[5px] border border-neutral-200 bg-white px-2.5 text-xs font-medium text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-100 dark:hover:bg-neutral-800"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>导出 TXT</span>
                    </a>
                    {b.unused > 0 &&
                      (confirmDisableBatch === b.batch ? (
                        <span className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyBatch === b.batch}
                            onClick={() => void handleDisableBatch(b.batch)}
                            className="touch-manipulation inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-[5px] border border-red-300 bg-red-50 px-2.5 text-xs font-medium text-red-700 disabled:opacity-50 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>{busyBatch === b.batch ? '处理中...' : '确认停用'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDisableBatch(null)}
                            className="touch-manipulation inline-flex h-8 shrink-0 items-center rounded-[5px] border border-neutral-200 bg-white px-2.5 text-xs text-neutral-600 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-300"
                          >
                            取消
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyBatch === b.batch}
                          onClick={() => setConfirmDisableBatch(b.batch)}
                          data-testid="batch-disable-btn"
                          className="touch-manipulation inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-[5px] border border-red-200 bg-white px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:bg-[#141414] dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>停用剩余卡密 ({b.unused})</span>
                        </button>
                      ))}
                  </div>
                </div>
              )
            })}
          </div>

          {/* 桌面宽屏视图 (>=1024px)：紧凑表格，操作按钮自然宽度 */}
          <div className="hidden overflow-x-auto rounded-[8px] border border-neutral-200 lg:block dark:border-neutral-800">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] text-neutral-500 dark:border-neutral-800 dark:bg-[#18181b] dark:text-neutral-400">
                  <th className="px-3.5 py-2.5 font-medium">批次 / 渠道备注</th>
                  <th className="px-3 py-2.5 font-medium">总数</th>
                  <th className="px-3 py-2.5 font-medium">已核销</th>
                  <th className="px-3 py-2.5 font-medium">剩余可用</th>
                  <th className="px-3 py-2.5 font-medium">已作废</th>
                  <th className="px-3 py-2.5 font-medium">核销率</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {batches.map((b) => {
                  const csvUrl = getBatchExportUrl(b.batch, 'csv')
                  const txtUrl = getBatchExportUrl(b.batch, 'txt')
                  return (
                    <tr key={b.batch} className="hover:bg-neutral-50 dark:hover:bg-[#18181b]">
                      <td className="px-3.5 py-2.5 font-medium text-neutral-900 dark:text-neutral-100">
                        {b.batch}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-neutral-700 dark:text-neutral-300">
                        {b.total}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-emerald-600 dark:text-emerald-400">
                        {b.used}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-neutral-900 dark:text-neutral-100">
                        {b.unused}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-neutral-500 dark:text-neutral-400">
                        {b.disabled}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 font-semibold text-neutral-900 dark:text-neutral-100">
                        {b.redeemRate}%
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5" data-testid="batch-action-group">
                          <CopyButton
                            size="sm"
                            disabled={b.unused === 0}
                            label="复制本批未用"
                            copiedLabel="已复制"
                            getText={() => getBatchUnusedCodesText(b.batch)}
                            onCopied={(txt) => onMessage('ok', `已复制批次「${b.batch}」共 ${txt.split('\n').length} 张未用卡密`)}
                            onError={(msg) => onMessage('err', msg)}
                          />
                          <button
                            type="button"
                            onClick={() => void openDetail(b, 'all')}
                            className="touch-manipulation inline-flex h-8 shrink-0 items-center gap-1 rounded-[5px] border border-neutral-200 bg-white px-2.5 text-[11px] font-medium text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-100 dark:hover:bg-neutral-800"
                          >
                            <Eye className="h-3 w-3" />
                            <span>查看明细</span>
                          </button>
                          <a
                            href={csvUrl}
                            className="touch-manipulation inline-flex h-8 shrink-0 items-center gap-1 rounded-[5px] border border-neutral-200 bg-white px-2.5 text-[11px] font-medium text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-100 dark:hover:bg-neutral-800"
                          >
                            <Download className="h-3 w-3" />
                            <span>导出 CSV</span>
                          </a>
                          <a
                            href={txtUrl}
                            className="touch-manipulation inline-flex h-8 shrink-0 items-center gap-1 rounded-[5px] border border-neutral-200 bg-white px-2.5 text-[11px] font-medium text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-100 dark:hover:bg-neutral-800"
                          >
                            <FileText className="h-3 w-3" />
                            <span>导出 TXT</span>
                          </a>
                          {b.unused > 0 &&
                            (confirmDisableBatch === b.batch ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busyBatch === b.batch}
                                  onClick={() => void handleDisableBatch(b.batch)}
                                  className="touch-manipulation inline-flex h-8 shrink-0 items-center gap-1 rounded-[5px] border border-red-300 bg-red-50 px-2.5 text-[11px] font-medium text-red-700 disabled:opacity-50 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300"
                                >
                                  <Ban className="h-3 w-3" />
                                  <span>{busyBatch === b.batch ? '处理中...' : '确认停用'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDisableBatch(null)}
                                  className="touch-manipulation inline-flex h-8 shrink-0 items-center rounded-[5px] border border-neutral-200 bg-white px-2 text-[11px] text-neutral-600 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-300"
                                >
                                  取消
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busyBatch === b.batch}
                                onClick={() => setConfirmDisableBatch(b.batch)}
                                data-testid="batch-disable-btn"
                                className="touch-manipulation inline-flex h-8 shrink-0 items-center gap-1 rounded-[5px] border border-red-200 bg-white px-2.5 text-[11px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:bg-[#141414] dark:text-red-400 dark:hover:bg-red-950/40"
                              >
                                <Ban className="h-3 w-3" />
                                <span>{busyBatch === b.batch ? '处理中...' : '停用剩余卡密'}</span>
                              </button>
                            ))}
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

      {/* 批次卡密明细抽屉（带 dc-admin-embed 作用域 + 显式不透明实色背景） */}
      {detailBatch &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="dc-admin-embed fixed inset-0 z-[90] flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-label={`批次「${detailBatch.batch}」卡密明细`}
          >
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
              onClick={() => setDetailBatch(null)}
            />
            <div className="relative z-10 flex h-full w-[520px] max-w-[94vw] flex-col border-l border-neutral-200 bg-white text-neutral-900 shadow-2xl dark:border-neutral-800 dark:bg-[#141414] dark:text-neutral-100">
              <div className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-white px-5 py-4 dark:border-neutral-800 dark:bg-[#141414]">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-neutral-900 dark:text-neutral-100">
                    {detailBatch.batch}
                  </h3>
                  <p className="tabular-nums text-xs text-neutral-500 dark:text-neutral-400">
                    共 {detailBatch.total} 张 · 可用 {detailBatch.unused} · 已用 {detailBatch.used} · 已作废 {detailBatch.disabled}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailBatch(null)}
                  aria-label="关闭卡密明细抽屉"
                  className="touch-manipulation inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-neutral-200 bg-white text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:border-neutral-800 dark:bg-[#1a1a1d] dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-white px-5 py-3 dark:border-neutral-800 dark:bg-[#141414]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: 'all', label: '全部' },
                      { key: 'unused', label: '未使用' },
                      { key: 'used', label: '已使用' },
                      { key: 'disabled', label: '已作废' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => void openDetail(detailBatch, tab.key)}
                      className={`touch-manipulation h-8 rounded-[5px] border px-2.5 text-xs font-medium transition-colors ${
                        detailStatus === tab.key
                          ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950'
                          : 'border-neutral-200 bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <CopyButton
                  size="sm"
                  disabled={detailBatch.unused === 0}
                  label="复制本批未用"
                  copiedLabel="已复制"
                  getText={() => getBatchUnusedCodesText(detailBatch.batch)}
                  onCopied={(txt) => onMessage('ok', `已复制批次「${detailBatch.batch}」共 ${txt.split('\n').length} 张未用卡密`)}
                  onError={(msg) => onMessage('err', msg)}
                />
              </div>

              <div className="flex-1 overflow-y-auto bg-white p-5 pb-[calc(2rem+env(safe-area-inset-bottom))] dark:bg-[#141414]">
                {loadingDetail ? (
                  <div className="flex items-center justify-center py-12 text-xs text-neutral-500 dark:text-neutral-400">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    正在读取本批卡密明细...
                  </div>
                ) : detailItems.length === 0 ? (
                  <p className="py-10 text-center text-xs text-neutral-500 dark:text-neutral-400">
                    当前筛选状态下暂无卡密
                  </p>
                ) : (
                  <div className="divide-y divide-neutral-200 rounded-[8px] border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                    {detailItems.map((item) => {
                      const st = CODE_STATUS_META[item.status] || CODE_STATUS_META.unused
                      return (
                        <div key={item.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <code className="whitespace-nowrap font-mono text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                                {item.code}
                              </code>
                              <span className={`shrink-0 rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold ${st.className}`}>
                                {st.label}
                              </span>
                            </div>
                            <p className="tabular-nums mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                              {item.durationDays === 0 ? '永久' : `${item.durationDays} 天`}
                            </p>
                          </div>
                          <CopyButton
                            size="xs"
                            text={item.code}
                            label="复制"
                            copiedLabel="已复制"
                            onError={(msg) => onMessage('err', msg)}
                          />
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </section>
  )
}
