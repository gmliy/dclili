'use client'

import { Ban, Download, Loader2, RefreshCw, Ticket } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

export type RedeemBatchRow = {
  batch: string
  total: number
  used: number
  unused: number
  disabled: number
  redeemRate: number
  latestCreatedAt: string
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

  const handleDisableBatch = async (batchName: string) => {
    if (batchName === '未分组批次') {
      onMessage('err', '未填写批次备注的卡密暂不支持按批次作废，请通过筛选导出核对')
      return
    }
    setConfirmDisableBatch(null)
    setBusyBatch(batchName)
    try {
      const res = await fetch('/site-api/admin/redeem-codes/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'disable_batch', note: batchName }),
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
    } catch {
      onMessage('err', '网络异常，作废失败')
    } finally {
      setBusyBatch(null)
    }
  }

  return (
    <section
      className="col-span-full space-y-4 rounded-[10px] border p-5"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
            <Ticket className="h-4 w-4" />
            <span>卡密批次追踪与核销报表 ({batches.length} 个批次)</span>
          </h3>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
            按生成时填写的批次备注自动归类，实时查看各渠道核销率，支持单批次导出 CSV 或一键停用剩余卡密。
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadBatches()}
          className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
          }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>刷新批次</span>
        </button>
      </div>

      {loading && batches.length === 0 ? (
        <div className="flex items-center justify-center py-8 text-xs" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          正在汇总卡密批次数据...
        </div>
      ) : batches.length === 0 ? (
        <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          暂无卡密记录，在上方批量生成并填写批次备注后将自动出现在此报表。
        </p>
      ) : (
        <>
          {/* 手机/窄容器视图：清爽卡片列表，零横向挤压 */}
          <div className="space-y-2.5 @2xl:hidden">
            {batches.map((b) => {
              const isUngrouped = b.batch === '未分组批次'
              const csvUrl = isUngrouped
                ? '/site-api/admin/redeem-codes/manage?status=all&batch=__ungrouped__&format=csv'
                : `/site-api/admin/redeem-codes/manage?status=all&batch=${encodeURIComponent(b.batch)}&format=csv`
              return (
                <div
                  key={b.batch}
                  className="space-y-3 rounded-[8px] border p-3.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold" style={{ color: 'var(--text)' }}>
                      {b.batch}
                    </span>
                    <span
                      className="tabular-nums shrink-0 rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    >
                      核销率 {b.redeemRate}%
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-[6px] border py-1.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                      <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>总数</p>
                      <p className="tabular-nums text-xs font-semibold" style={{ color: 'var(--text)' }}>{b.total}</p>
                    </div>
                    <div className="rounded-[6px] border py-1.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                      <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>已核销</p>
                      <p className="tabular-nums text-xs font-semibold" style={{ color: 'var(--success)' }}>{b.used}</p>
                    </div>
                    <div className="rounded-[6px] border py-1.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                      <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>可用</p>
                      <p className="tabular-nums text-xs font-semibold" style={{ color: 'var(--text)' }}>{b.unused}</p>
                    </div>
                    <div className="rounded-[6px] border py-1.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                      <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>已作废</p>
                      <p className="tabular-nums text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>{b.disabled}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={csvUrl}
                      className="touch-manipulation inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>导出 CSV</span>
                    </a>
                    {!isUngrouped && b.unused > 0 && (
                      confirmDisableBatch === b.batch ? (
                        <>
                          <button
                            type="button"
                            disabled={busyBatch === b.batch}
                            onClick={() => void handleDisableBatch(b.batch)}
                            className="touch-manipulation inline-flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-50"
                            style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>{busyBatch === b.batch ? '处理中...' : '确认停用'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDisableBatch(null)}
                            className="touch-manipulation inline-flex min-h-[44px] items-center rounded-[6px] border px-3 text-xs"
                            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busyBatch === b.batch}
                          onClick={() => setConfirmDisableBatch(b.batch)}
                          className="touch-manipulation inline-flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-50"
                          style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--surface)', color: 'var(--danger)' }}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>停用未用</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {/* 平板 / PC 视图：完整宽表格 */}
          <div className="hidden overflow-x-auto rounded-[8px] border @2xl:block" style={{ borderColor: 'var(--border)' }}>
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr
                  className="border-b text-[11px]"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <th className="px-3.5 py-2.5 font-medium">批次 / 渠道备注</th>
                  <th className="px-3 py-2.5 font-medium">总数</th>
                  <th className="px-3 py-2.5 font-medium">已核销</th>
                  <th className="px-3 py-2.5 font-medium">剩余可用</th>
                  <th className="px-3 py-2.5 font-medium">已作废</th>
                  <th className="px-3 py-2.5 font-medium">核销率</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border)' }}>
                {batches.map((b) => {
                  const isUngrouped = b.batch === '未分组批次'
                  const csvUrl = isUngrouped
                    ? '/site-api/admin/redeem-codes/manage?status=all&batch=__ungrouped__&format=csv'
                    : `/site-api/admin/redeem-codes/manage?status=all&batch=${encodeURIComponent(b.batch)}&format=csv`
                  return (
                    <tr key={b.batch} className="hover:bg-[var(--surface-subtle)]">
                      <td className="px-3.5 py-2.5 font-medium" style={{ color: 'var(--text)' }}>
                        {b.batch}
                      </td>
                      <td className="tabular-nums px-3 py-2.5" style={{ color: 'var(--text-body)' }}>
                        {b.total}
                      </td>
                      <td className="tabular-nums px-3 py-2.5" style={{ color: 'var(--success)' }}>
                        {b.used}
                      </td>
                      <td className="tabular-nums px-3 py-2.5" style={{ color: 'var(--text)' }}>
                        {b.unused}
                      </td>
                      <td className="tabular-nums px-3 py-2.5" style={{ color: 'var(--text-muted)' }}>
                        {b.disabled}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 font-semibold" style={{ color: 'var(--text)' }}>
                        {b.redeemRate}%
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={csvUrl}
                            className="touch-manipulation inline-flex min-h-8 items-center gap-1 rounded-[5px] border px-2.5 text-[11px] font-medium hover:bg-[var(--surface-hover)]"
                            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                          >
                            <Download className="h-3 w-3" />
                            <span>导出 CSV</span>
                          </a>
                          {!isUngrouped && b.unused > 0 && (
                            confirmDisableBatch === b.batch ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busyBatch === b.batch}
                                  onClick={() => void handleDisableBatch(b.batch)}
                                  className="touch-manipulation inline-flex min-h-8 items-center gap-1 rounded-[5px] border px-2.5 text-[11px] font-medium disabled:opacity-50"
                                  style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                                >
                                  <Ban className="h-3 w-3" />
                                  <span>{busyBatch === b.batch ? '处理中...' : '确认停用'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDisableBatch(null)}
                                  className="touch-manipulation inline-flex min-h-8 items-center rounded-[5px] border px-2 text-[11px]"
                                  style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                                >
                                  取消
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busyBatch === b.batch}
                                onClick={() => setConfirmDisableBatch(b.batch)}
                                className="touch-manipulation inline-flex min-h-8 items-center gap-1 rounded-[5px] border px-2.5 text-[11px] font-medium disabled:opacity-50"
                                style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
                              >
                                <Ban className="h-3 w-3" />
                                <span>{busyBatch === b.batch ? '处理中...' : '停用未用'}</span>
                              </button>
                            )
                          )}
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
    </section>
  )
}
