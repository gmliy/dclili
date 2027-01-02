'use client'

import { useListQuery } from '@payloadcms/ui'
import { Check, ChevronDown, Copy, Download, Loader2, Plus, Ticket, X } from 'lucide-react'
import dynamic from 'next/dynamic'
import React, { useCallback, useMemo, useState } from 'react'

import { CopyButton, copyTextToClipboard } from '@/components/ui/CopyButton'

function RedeemBatchesSkeleton() {
  const buildExportUrl = useCallback(
    (format: 'csv' | 'txt') => {
      const params = new URLSearchParams()
      params.set('status', exportOnlyUnused ? 'unused' : exportStatus)
      const trimmedNote = exportNote.trim()
      if (trimmedNote) params.set('note', trimmedNote)
      params.set('format', format)
      return `/site-api/admin/redeem-codes/manage?${params.toString()}`
    },
    [exportOnlyUnused, exportStatus, exportNote],
  )

  return (
    <div className="space-y-3" aria-busy="true" aria-label="正在加载批次管理面板">
      <div className="flex items-center justify-between gap-2">
        <div className="h-5 w-48 animate-pulse rounded bg-neutral-200/70 dark:bg-neutral-800/70" />
        <div className="h-8 w-20 animate-pulse rounded-[6px] bg-neutral-200/70 dark:bg-neutral-800/70" />
      </div>
      <div className="space-y-2">
        {[1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="h-[72px] animate-pulse rounded-[8px] border border-neutral-200 bg-neutral-100/70 dark:border-neutral-800 dark:bg-neutral-900/60"
          />
        ))}
      </div>
    </div>
  )
}

const AdminRedeemBatchesPanel = dynamic(
  () => import('@/components/AdminRedeemBatchesPanel').then((m) => m.AdminRedeemBatchesPanel),
  { ssr: false, loading: () => <RedeemBatchesSkeleton /> },
)

export function RedeemListActions() {
  const { data, handlePageChange } = useListQuery()
  const [copiedCount, setCopiedCount] = useState<number | null>(null)
  const [activePanel, setActivePanel] = useState<'none' | 'generate' | 'batches' | 'export'>('none')
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // 批量导出筛选
  const [exportOnlyUnused, setExportOnlyUnused] = useState(true)
  const [exportStatus, setExportStatus] = useState<'all' | 'used' | 'disabled'>('all')
  const [exportNote, setExportNote] = useState('')

  // 批量生成卡密表单
  const [count, setCount] = useState('10')
  const [durationDays, setDurationDays] = useState('30')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([])
  const [refreshKey, setRefreshKey] = useState(0)

  const unusedCodes = useMemo(() => {
    const docs = Array.isArray(data?.docs) ? (data.docs as Array<{ code?: unknown; status?: unknown }>) : []
    return docs
      .filter((d) => d && d.status === 'unused' && typeof d.code === 'string' && d.code.trim().length > 0)
      .map((d) => String(d.code).trim())
  }, [data?.docs])

  const handleCopyPageUnused = async () => {
    if (unusedCodes.length === 0) return
    const ok = await copyTextToClipboard(unusedCodes.join('\n'))
    if (ok) {
      setCopiedCount(unusedCodes.length)
      window.setTimeout(() => setCopiedCount(null), 2000)
    }
  }

  const showMsg = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text })
  }, [])

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setNotice(null)
    try {
      const res = await fetch('/site-api/admin/redeem-codes/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          count: Number(count),
          durationDays: Number(durationDays),
          note: note.trim(),
        }),
      })
      const json = (await res.json().catch(() => ({}))) as {
        error?: string
        message?: string
        codes?: string[]
      }
      if (!res.ok) throw new Error(json.error || '生成卡密失败')
      setGeneratedCodes(Array.isArray(json.codes) ? json.codes : [])
      setRefreshKey((k) => k + 1)
      showMsg('ok', json.message || `已成功生成 ${json.codes?.length || 0} 张兑换码`)
      void handlePageChange?.(1)
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '生成卡密失败')
    } finally {
      setBusy(false)
    }
  }

  const buildExportUrl = useCallback(
    (format: 'csv' | 'txt') => {
      const params = new URLSearchParams()
      params.set('status', exportOnlyUnused ? 'unused' : exportStatus)
      const trimmedNote = exportNote.trim()
      if (trimmedNote) params.set('note', trimmedNote)
      params.set('format', format)
      return `/site-api/admin/redeem-codes/manage?${params.toString()}`
    },
    [exportOnlyUnused, exportStatus, exportNote],
  )

  return (
    <div className="dc-admin-embed dc-list-toolbar" data-testid="redeem-list-toolbar">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
        <button
          type="button"
          onClick={() => setActivePanel((p) => (p === 'generate' ? 'none' : 'generate'))}
          className="dc-list-toolbar__btn dc-list-toolbar__btn--primary justify-center sm:justify-start"
          aria-expanded={activePanel === 'generate'}
        >
          <Plus size={14} strokeWidth={2} />
          <span>生成卡密</span>
          <ChevronDown
            size={13}
            className={`transition-transform ${activePanel === 'generate' ? 'rotate-180' : ''}`}
          />
        </button>

        <button
          type="button"
          onClick={() => setActivePanel((p) => (p === 'batches' ? 'none' : 'batches'))}
          className="dc-list-toolbar__btn justify-center sm:justify-start"
          aria-expanded={activePanel === 'batches'}
        >
          <Ticket size={14} strokeWidth={1.8} />
          <span>批次管理</span>
          <ChevronDown
            size={13}
            className={`transition-transform ${activePanel === 'batches' ? 'rotate-180' : ''}`}
          />
        </button>

        <button
          type="button"
          disabled={unusedCodes.length === 0}
          onClick={() => void handleCopyPageUnused()}
          className="dc-list-toolbar__btn justify-center sm:justify-start"
        >
          {copiedCount !== null ? <Check size={14} strokeWidth={2.2} /> : <Copy size={14} strokeWidth={2} />}
          <span>
            {copiedCount !== null ? `已复制 (${copiedCount})` : `复制未用 (${unusedCodes.length})`}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActivePanel((p) => (p === 'export' ? 'none' : 'export'))}
          className="dc-list-toolbar__btn justify-center sm:justify-start"
          aria-expanded={activePanel === 'export'}
          data-testid="redeem-export-toggle"
        >
          <Download size={14} strokeWidth={1.8} />
          <span>导出卡密</span>
          <ChevronDown
            size={13}
            className={`transition-transform ${activePanel === 'export' ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {notice ? (
        <div className={`dc-list-toolbar__notice ${notice.type === 'ok' ? 'is-ok' : 'is-err'}`}>
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="关闭提示"
            className="inline-flex h-6 w-6 items-center justify-center border-0 bg-transparent text-current"
          >
            <X size={13} />
          </button>
        </div>
      ) : null}

      {activePanel === 'generate' ? (
        <div className="dc-list-toolbar__panel space-y-3">
          <form
            onSubmit={(e) => void handleGenerate(e)}
            className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
          >
            <div className="w-full sm:w-36 sm:shrink-0">
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                生成数量（1-200）
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={count}
                onChange={(e) => setCount(e.target.value)}
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              />
            </div>
            <div className="w-full sm:w-40 sm:shrink-0">
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                VIP 天数（0=永久）
              </label>
              <input
                type="number"
                min={0}
                max={3650}
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              />
            </div>
            <div className="min-w-[180px] flex-1">
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                批次备注（选填）
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="如：4月渠道批次"
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="dc-list-toolbar__btn dc-list-toolbar__btn--primary h-9 w-full shrink-0 justify-center sm:w-auto sm:px-4"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Ticket size={14} />}
              <span>{busy ? '生成中...' : '立即生成'}</span>
            </button>
          </form>

          {generatedCodes.length > 0 ? (
            <div className="space-y-2 rounded-[8px] border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium" style={{ color: 'var(--text)' }}>
                  本次新生成 {generatedCodes.length} 张兑换码
                </span>
                <CopyButton text={generatedCodes.join('\n')} label="复制全部" />
              </div>
              <pre
                className="max-h-36 overflow-auto rounded-[6px] border p-2.5 font-mono text-xs leading-relaxed"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text)' }}
              >
                {generatedCodes.join('\n')}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}

      {activePanel === 'batches' ? (
        <div className="dc-list-toolbar__panel">
          <AdminRedeemBatchesPanel onMessage={showMsg} refreshKey={refreshKey} />
        </div>
      ) : null}

      {activePanel === 'export' ? (
        <div className="dc-list-toolbar__panel space-y-3" data-testid="redeem-export-panel">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <label
              className="inline-flex h-9 cursor-pointer items-center gap-2 text-xs font-medium select-none"
              style={{ color: 'var(--text)' }}
            >
              <input
                type="checkbox"
                checked={exportOnlyUnused}
                onChange={(e) => setExportOnlyUnused(e.target.checked)}
                className="h-4 w-4 rounded border"
              />
              <span>仅导出未使用</span>
            </label>

            {!exportOnlyUnused ? (
              <div className="w-full sm:w-36 sm:shrink-0">
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  状态筛选
                </label>
                <select
                  value={exportStatus}
                  onChange={(e) => setExportStatus(e.target.value as 'all' | 'used' | 'disabled')}
                  className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
                >
                  <option value="all">全部状态</option>
                  <option value="used">已使用</option>
                  <option value="disabled">已作废</option>
                </select>
              </div>
            ) : null}

            <div className="min-w-[180px] flex-1">
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                批次备注关键字（选填）
              </label>
              <input
                type="text"
                value={exportNote}
                onChange={(e) => setExportNote(e.target.value)}
                placeholder="留空导出全部批次，如：4月渠道"
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
              <a
                href={buildExportUrl('csv')}
                className="dc-list-toolbar__btn dc-list-toolbar__btn--primary h-9 justify-center whitespace-nowrap"
                data-testid="redeem-export-csv-btn"
              >
                <Download size={14} strokeWidth={1.8} />
                <span>导出 CSV</span>
              </a>
              <a
                href={buildExportUrl('txt')}
                className="dc-list-toolbar__btn h-9 justify-center whitespace-nowrap"
                data-testid="redeem-export-txt-btn"
              >
                <Download size={14} strokeWidth={1.8} />
                <span>导出 TXT</span>
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
