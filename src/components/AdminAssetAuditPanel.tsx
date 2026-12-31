'use client'

import { AlertTriangle, CheckCircle2, Download, ExternalLink, ImageOff, Loader2, ShieldAlert, Wrench } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

type AuditCollection = 'videos' | 'galleries' | 'articles' | 'series'

type AuditItem = {
  collection: AuditCollection
  id: number
  title: string
  status: string
  href: string
  adminUrl: string
  issues: string[]
  categories: string[]
}

type AuditResult = {
  scope: 'published' | 'all'
  checkCoverHttp: boolean
  checkSeoGaps?: boolean
  summary: {
    scanned: number
    issueItems: number
    missingCover: number
    missingSourceOrEmpty: number
    cover404: number
    missingSeo?: number
    httpProbedCount: number
  }
  items: AuditItem[]
}

const COL_LABEL: Record<AuditCollection, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
  series: '专题',
}

export function AdminAssetAuditPanel({
  onMessage,
}: {
  onMessage: (type: 'ok' | 'err', text: string) => void
}) {
  const [scope, setScope] = useState<'published' | 'all'>('published')
  const [checkCoverHttp, setCheckCoverHttp] = useState(false)
  const [checkSeoGaps, setCheckSeoGaps] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [result, setResult] = useState<AuditResult | null>(null)
  const [filterCol, setFilterCol] = useState<'all' | AuditCollection>('all')
  const abortRef = useRef<AbortController | null>(null)
  const reqIdRef = useRef(0)

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  const runAudit = async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const reqId = ++reqIdRef.current
    setScanning(true)
    try {
      const res = await fetch('/site-api/admin/asset-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, checkCoverHttp, checkSeoGaps }),
        signal: controller.signal,
      })
      const json = (await res.json().catch(() => ({}))) as AuditResult & { ok?: boolean; error?: string }
      if (reqId !== reqIdRef.current) return
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '全站资源巡检失败')
        return
      }
      setResult({
        scope: json.scope,
        checkCoverHttp: json.checkCoverHttp,
        checkSeoGaps: json.checkSeoGaps,
        summary: json.summary,
        items: json.items || [],
      })
      setFilterCol('all')
      onMessage(
        'ok',
        json.summary.issueItems === 0
          ? `巡检完成：共扫描 ${json.summary.scanned} 条，未发现异常资源`
          : `巡检完成：共扫描 ${json.summary.scanned} 条，发现 ${json.summary.issueItems} 条待修复`,
      )
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      if (reqId !== reqIdRef.current) return
      onMessage('err', '网络异常，资源巡检失败')
    } finally {
      if (reqId === reqIdRef.current) {
        setScanning(false)
      }
    }
  }

  const filteredItems = (result?.items || []).filter((item) =>
    filterCol === 'all' ? true : item.collection === filterCol,
  )

  const handleExportAuditCsv = () => {
    if (!result || result.items.length === 0) return
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const header = ['频道', 'ID', '标题', '发布状态', '异常项', '后台修复路径', '前台路径']
    const rows = filteredItems.map((it) => [
      COL_LABEL[it.collection],
      it.id,
      it.title,
      it.status === 'published' ? '已发布' : '草稿',
      it.issues.join(' / '),
      it.adminUrl,
      it.href,
    ])
    const csv = `\uFEFF${[header.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n')}`
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `dclili-asset-audit-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    onMessage('ok', `已导出 ${filteredItems.length} 条资源巡检异常记录`)
  }

  return (
    <section
      className="space-y-4 rounded-[10px] border p-4 sm:p-5"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold sm:text-[15px]" style={{ color: 'var(--text)' }}>
            <ImageOff className="h-4 w-4 shrink-0" />
            404 资源巡检
          </h3>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            扫描视频、写真、文章、专题中缺失封面、坏图引用、空内容与 404 封面链接。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-[6px] p-0.5"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          >
            {(
              [
                { key: 'published', label: '仅已发布' },
                { key: 'all', label: '全部含草稿' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                disabled={scanning}
                onClick={() => setScope(opt.key)}
                className="touch-manipulation min-h-8 whitespace-nowrap rounded-[5px] border-0 px-2.5 text-xs font-medium transition-colors"
                style={
                  scope === opt.key
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                    : { backgroundColor: 'transparent', color: 'var(--text-secondary)' }
                }
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={scanning}
            onClick={runAudit}
            className="touch-manipulation inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-4 text-xs font-medium disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5" />}
            {scanning ? '巡检中...' : '开始巡检'}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5">
        <label
          className="inline-flex cursor-pointer items-center gap-2 text-xs"
          style={{ color: 'var(--text-secondary)' }}
        >
          <input
            type="checkbox"
            checked={checkCoverHttp}
            onChange={(e) => setCheckCoverHttp(e.target.checked)}
            disabled={scanning}
            className="h-4 w-4 shrink-0 rounded accent-[var(--accent)]"
          />
          <span>探测封面 HTTP 404（最多前 60 张）</span>
        </label>
        <label
          className="inline-flex cursor-pointer items-center gap-2 text-xs"
          style={{ color: 'var(--text-secondary)' }}
        >
          <input
            type="checkbox"
            checked={checkSeoGaps}
            onChange={(e) => setCheckSeoGaps(e.target.checked)}
            disabled={scanning}
            className="h-4 w-4 shrink-0 rounded accent-[var(--accent)]"
          />
          <span>检查 SEO 描述缺失</span>
        </label>
      </div>

      {result && (
        <div className="space-y-4 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
          <div className={`grid grid-cols-2 gap-2.5 ${result.checkSeoGaps ? "sm:grid-cols-3 lg:grid-cols-6" : "sm:grid-cols-5"}`}>
            <div className="rounded-[6px] border p-3" style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>扫描总数</div>
              <div className="tabular-nums mt-1 text-lg font-bold" style={{ color: 'var(--text)' }}>
                {result.summary.scanned}
              </div>
            </div>
            <div className="rounded-[6px] border p-3" style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>异常条目</div>
              <div
                className="tabular-nums mt-1 text-lg font-bold"
                style={{ color: result.summary.issueItems > 0 ? 'var(--danger)' : 'var(--success)' }}
              >
                {result.summary.issueItems}
              </div>
            </div>
            <div className="rounded-[6px] border p-3" style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>缺封面/坏媒体</div>
              <div className="tabular-nums mt-1 text-lg font-bold" style={{ color: 'var(--text)' }}>
                {result.summary.missingCover}
              </div>
            </div>
            <div className="rounded-[6px] border p-3" style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>缺源/空内容</div>
              <div className="tabular-nums mt-1 text-lg font-bold" style={{ color: 'var(--text)' }}>
                {result.summary.missingSourceOrEmpty}
              </div>
            </div>
            <div className="rounded-[6px] border p-3" style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                404 封面{result.checkCoverHttp ? `（测 ${result.summary.httpProbedCount}）` : ''}
              </div>
              <div className="tabular-nums mt-1 text-lg font-bold" style={{ color: result.summary.cover404 > 0 ? 'var(--danger)' : 'var(--text)' }}>
                {result.summary.cover404}
              </div>
            </div>
            {result.checkSeoGaps && (
              <div className="rounded-[6px] border p-3" style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>缺 SEO 描述</div>
                <div
                  className="tabular-nums mt-1 text-lg font-bold"
                  style={{ color: (result.summary.missingSeo ?? 0) > 0 ? 'var(--warning)' : 'var(--text)' }}
                >
                  {result.summary.missingSeo ?? 0}
                </div>
              </div>
            )}
          </div>

          {result.items.length === 0 ? (
            <div
              className="flex items-center gap-2 rounded-[6px] border px-4 py-3 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--success)',
              }}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              全站内容封面、媒体引用、视频源与正文均完整，未发现异常条目。
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'videos', 'galleries', 'articles', 'series'] as const).map((col) => {
                    const cnt =
                      col === 'all'
                        ? result.items.length
                        : result.items.filter((i) => i.collection === col).length
                    return (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setFilterCol(col)}
                        className="touch-manipulation min-h-8 rounded-[5px] border px-2.5 text-xs font-medium transition-colors"
                        style={
                          filterCol === col
                            ? {
                                backgroundColor: 'var(--accent)',
                                borderColor: 'var(--accent)',
                                color: 'var(--accent-ink)',
                              }
                            : {
                                backgroundColor: 'var(--surface)',
                                borderColor: 'var(--border)',
                                color: 'var(--text-secondary)',
                              }
                        }
                      >
                        {col === 'all' ? '全部' : COL_LABEL[col]} ({cnt})
                      </button>
                    )
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleExportAuditCsv}
                  className="touch-manipulation inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium hover:bg-[var(--surface-hover)]"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text)', backgroundColor: 'var(--surface)' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>导出巡检 CSV ({filteredItems.length})</span>
                </button>
              </div>

              <div className="max-h-96 space-y-2 overflow-y-auto pr-0.5">
                {filteredItems.map((item) => (
                  <div
                    key={`${item.collection}-${item.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border px-3.5 py-2.5"
                    style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className="rounded-[4px] border px-1.5 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                        >
                          {COL_LABEL[item.collection]}
                        </span>
                        <span className="truncate font-semibold" style={{ color: 'var(--text)' }}>
                          {item.title}
                        </span>
                        {item.status !== 'published' && (
                          <span className="rounded-[4px] px-1.5 py-0.5 text-[11px]" style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}>
                            草稿
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.issues.map((issue) => (
                          <span
                            key={issue}
                            className="inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium"
                            style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                          >
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {issue}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.status === 'published' && (
                        <Link
                          prefetch={false}
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-ghost inline-flex min-h-8 items-center gap-1 px-2.5 text-xs"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          查看
                        </Link>
                      )}
                      <Link
                        prefetch={false}
                        href={item.adminUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-primary inline-flex min-h-8 items-center gap-1 px-2.5 text-xs"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                        去修复
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
