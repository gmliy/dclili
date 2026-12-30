'use client'

import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ChineseDatePicker } from '@/components/ui/AdminControls'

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
  update_webhook_alert: '推送告警配置',
  indexnow_test: 'IndexNow 推送测试',
  indexnow_batch: 'IndexNow 批量推送',
  image_settings_update: '图片压缩配置',
  'site.hot_keyword.add': '设为推荐热词',
  'search_logs.clear': '清理搜索日志',
  'search_logs.blacklist': '拉黑搜索热词',
  'search_logs.delete_keyword': '删除搜索热词',
  'asset_audit.run': '全站资源巡检',
  orphan_media_delete: '孤儿媒体清理',
  compress_media: '历史图片压缩',
  bulk_video_import: '批量导入视频',
  bulk_gallery_import: '批量导入图集',
  maintenance_run: '系统定时维护',
  broadcast_send: '全站群发通知',
  user_ban: '封禁用户账号',
  user_unban: '解封用户账号',
  user_reset_password: '重置用户密码',
  order_status_update: '人工调整订单状态',
}

const TARGET_LABELS: Record<string, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
  series: '专题合集',
  comments: '评论',
  reports: '举报',
  users: '用户',
  orders: '支付订单',
  'redeem-codes': 'VIP 卡密',
  'site-settings': '站点配置',
  'system-integrations': '服务集成',
  'search-logs': '搜索日志',
  media: '媒体文件',
  notifications: '站内通知',
  all: '全站内容',
  mixed: '混合内容',
}

const FIELD_LABELS: Record<string, string> = {
  siteName: '站点名称',
  logoText: 'Logo 徽标',
  siteTagline: '站点副标题',
  footerText: '页脚文案',
  allowRegistration: '开放注册',
  requireEmailVerification: '注册邮箱验证',
  commentRequireApproval: '评论先审后发',
  announcementEnabled: '启用公告栏',
  announcement: '公告文案',
  announcementLink: '公告跳转链接',
  announcementTone: '公告样式',
  announcementExpiresAt: '公告下线时间',
  hotSearchKeywords: '推荐热词',
  seoDefaultKeywords: '默认 SEO 关键词',
  indexNowKey: 'IndexNow 密钥',
  googleSiteVerification: 'Google 验证码',
  bingSiteVerification: 'Bing 验证码',
  baiduSiteVerification: '百度验证码',
  yandexSiteVerification: 'Yandex 验证码',
  twitterHandle: 'X (Twitter)',
  telegramChannel: 'Telegram 频道',
  instagramUrl: 'Instagram',
  socialOtherUrls: '其他社媒',
  googleAnalyticsId: 'GA4 ID',
  umamiScriptUrl: 'Umami 脚本',
  umamiWebsiteId: 'Umami 站点 ID',
  clarityProjectId: 'Clarity ID',
  baiduTongjiId: '百度统计 ID',
  cloudflareBeaconToken: 'CF Beacon Token',
  emailEnabled: '启用邮件发信',
  smtpFrom: '发件人 From',
  smtpHost: 'SMTP 主机',
  smtpPort: 'SMTP 端口',
  smtpSecure: 'SMTP 加密模式',
  smtpUser: 'SMTP 用户名',
  smtpPass: 'SMTP 密码/授权码',
  resendApiKey: 'Resend API Key',
  stripeEnabled: '启用 Stripe 支付',
  stripeSecretKey: 'Stripe Secret Key',
  stripeWebhookSecret: 'Stripe Webhook Secret',
  epayEnabled: '启用易支付',
  epayApiUrl: '易支付网关',
  epayPid: '易支付商户 ID',
  epayKey: '易支付商户密钥',
  turnstileEnabled: '启用 Turnstile',
  turnstileSiteKey: 'Turnstile Site Key',
  turnstileSecretKey: 'Turnstile Secret Key',
  s3Enabled: '启用 S3/R2',
  s3Bucket: 'S3 存储桶',
  s3Region: 'S3 区域',
  s3Endpoint: 'S3 Endpoint',
  s3AccessKeyId: 'S3 Access Key',
  s3SecretAccessKey: 'S3 Secret Key',
  s3PublicUrl: '公开 CDN 域名',
  s3SignedUrls: '启用私有预签名',
  s3SignedUrlTtl: '预签名有效期(秒)',
  enabled: '启用开关',
  telegramChatId: 'Telegram Chat ID',
  telegramBotToken: 'Telegram Bot Token',
  webhookUrl: 'Webhook 地址',
  orderNo: '订单号',
  status: '状态',
  note: '备注',
}

function formatDateTime(iso: string): string {
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return iso
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function formatDiffVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return '（空）'
  if (typeof val === 'boolean') return val ? '开启' : '关闭'
  if (typeof val === 'object') return JSON.stringify(val)
  return String(val)
}

function parseDetailsPayload(raw: string): {
  changes: Array<{ field: string; label: string; before: string; after: string }>
  flatEntries: Array<{ key: string; value: string }>
  rawText: string
} {
  if (!raw || !raw.trim()) return { changes: [], flatEntries: [], rawText: '' }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (parsed.changes && typeof parsed.changes === 'object' && !Array.isArray(parsed.changes)) {
        const changesObj = parsed.changes as Record<string, { before?: unknown; after?: unknown }>
        const changes = Object.entries(changesObj).map(([field, diff]) => ({
          field,
          label: FIELD_LABELS[field] || field,
          before: formatDiffVal(diff?.before),
          after: formatDiffVal(diff?.after),
        }))
        return { changes, flatEntries: [], rawText: '' }
      }
      const flatEntries = Object.entries(parsed).map(([key, value]) => ({
        key: FIELD_LABELS[key] || key,
        value: formatDiffVal(value),
      }))
      return { changes: [], flatEntries, rawText: '' }
    }
  } catch {
    // non-json text
  }
  return { changes: [], flatEntries: [], rawText: raw }
}

function toCnDateStr(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400_000 + 8 * 3600_000)
  return d.toISOString().slice(0, 10)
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
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [expandedIds, setExpandedIds] = useState<number[]>([])
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalDocs, setTotalDocs] = useState(0)
  const reqIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const loadLogs = useCallback(
    async (
      targetPage = page,
      targetAction = actionFilter,
      targetSearch = appliedSearch,
      targetStart = startDate,
      targetEnd = endDate,
    ) => {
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
        if (targetStart) params.set('startDate', targetStart)
        if (targetEnd) params.set('endDate', targetEnd)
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
    [actionFilter, appliedSearch, endDate, onMessage, page, startDate],
  )

  useEffect(() => {
    void loadLogs(1, actionFilter, appliedSearch, startDate, endDate)
    return () => {
      abortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionFilter, appliedSearch, startDate, endDate])

  const exportCsvUrl = (() => {
    const qs = new URLSearchParams({ type: 'audit_logs' })
    if (actionFilter) qs.set('action', actionFilter)
    if (appliedSearch.trim()) qs.set('q', appliedSearch.trim())
    if (startDate) qs.set('startDate', startDate)
    if (endDate) qs.set('endDate', endDate)
    return `/site-api/admin/export-csv?${qs.toString()}`
  })()

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold" style={{ color: 'var(--text)' }}>
            <ClipboardList className="h-4 w-4" />
            <span>后台操作审计日志</span>
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
            记录审核、内容管理、卡密、用户管控、订单对账及站点配置变更（共 {totalDocs} 条），支持按日期检索与展开变更 Diff
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={exportCsvUrl}
            className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)]"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出 CSV</span>
          </a>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadLogs(page, actionFilter, appliedSearch, startDate, endDate)}
            className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)]"
            style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            <span>刷新</span>
          </button>
        </div>
      </div>

      {/* 筛选栏：关键词 + 操作类型 + 日期范围 */}
      <div
        className="space-y-3 rounded-[8px] border p-3.5"
        style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
      >
        <div className="grid grid-cols-1 gap-2.5 @xl:grid-cols-2 @4xl:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setAppliedSearch(searchInput.trim())
            }}
            className="relative flex items-center @4xl:col-span-4"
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
              className="h-10 w-full rounded-[6px] border pl-8 pr-7 text-base sm:text-xs"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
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
            className="h-10 rounded-[6px] border px-2.5 text-base sm:text-xs @4xl:col-span-4"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <option value="">全部操作类型</option>
            {Object.entries(ACTION_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <ChineseDatePicker
            compact
            value={startDate}
            onChange={setStartDate}
            placeholder="开始日期"
            ariaLabel="日志开始日期"
            className="@4xl:col-span-2"
          />

          <ChineseDatePicker
            compact
            align="right"
            value={endDate}
            onChange={setEndDate}
            placeholder="结束日期"
            ariaLabel="日志结束日期"
            className="@4xl:col-span-2"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span style={{ color: 'var(--text-muted)' }}>快捷日期：</span>
          {[
            { label: '今天', start: toCnDateStr(0), end: toCnDateStr(0) },
            { label: '近 7 天', start: toCnDateStr(-6), end: toCnDateStr(0) },
            { label: '近 30 天', start: toCnDateStr(-29), end: toCnDateStr(0) },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setStartDate(preset.start)
                setEndDate(preset.end)
              }}
              className="touch-manipulation min-h-7 rounded-[5px] border px-2.5 hover:bg-[var(--surface-hover)]"
              style={{
                borderColor: startDate === preset.start && endDate === preset.end ? 'var(--accent)' : 'var(--border)',
                backgroundColor: 'var(--surface)',
                color: 'var(--text-secondary)',
              }}
            >
              {preset.label}
            </button>
          ))}
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate('')
                setEndDate('')
              }}
              className="touch-manipulation min-h-7 rounded-[5px] px-2 underline underline-offset-2"
              style={{ color: 'var(--text-muted)' }}
            >
              清空日期
            </button>
          )}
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
          <div className="divide-y divide-[var(--border)]">
            {items.map((item) => {
              const parsed = parseDetailsPayload(item.details)
              const hasExpandable =
                parsed.changes.length > 0 || parsed.flatEntries.length > 0 || Boolean(parsed.rawText)
              const expanded = expandedIds.includes(item.id)
              return (
                <div key={item.id} className="space-y-2 px-4 py-3 text-xs">
                  <div className="flex flex-col gap-1.5 @xl:flex-row @xl:items-start @xl:justify-between">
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
                            className="tabular-nums rounded-[4px] px-1.5 py-0.5 text-[11px]"
                            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
                          >
                            {TARGET_LABELS[item.targetType] || item.targetType} · {item.targetCount} 条
                          </span>
                        )}
                        <span className="font-medium" style={{ color: 'var(--text)' }}>
                          {item.summary}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <span className="max-w-[180px] truncate">{item.operatorEmail}</span>
                      <span className="tabular-nums">{formatDateTime(item.createdAt)}</span>
                      {hasExpandable ? (
                        <button
                          type="button"
                          onClick={() => toggleExpand(item.id)}
                          aria-expanded={expanded}
                          className="touch-manipulation inline-flex min-h-8 items-center gap-1 rounded-[5px] border px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--surface-hover)]"
                          style={{
                            borderColor: 'var(--border-strong)',
                            backgroundColor: expanded ? 'var(--surface-subtle)' : 'var(--surface)',
                            color: 'var(--text)',
                          }}
                        >
                          <span>
                            {parsed.changes.length > 0
                              ? expanded
                                ? '收起变更 Diff'
                                : `展开变更 Diff (${parsed.changes.length})`
                              : expanded
                                ? '收起明细'
                                : '展开明细'}
                          </span>
                          <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`} />
                        </button>
                      ) : (
                        <span
                          className="inline-flex min-h-8 items-center rounded-[5px] border px-2 text-[11px]"
                          style={{
                            borderColor: 'var(--border)',
                            backgroundColor: 'var(--surface-subtle)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          无明细记录
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 展开的变更 Diff 或结构化明细 */}
                  {expanded && hasExpandable && (
                    <div
                      className="rounded-[6px] border p-3"
                      style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                    >
                      {parsed.changes.length > 0 ? (
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[420px] border-collapse text-left text-[11.5px]">
                            <thead>
                              <tr className="border-b" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                                <th className="pb-1.5 pr-3 font-medium">修改配置项</th>
                                <th className="pb-1.5 pr-3 font-medium">变更前</th>
                                <th className="pb-1.5 font-medium">变更后</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border)]">
                              {parsed.changes.map((c) => (
                                <tr key={c.field}>
                                  <td className="py-1.5 pr-3 font-medium" style={{ color: 'var(--text)' }}>
                                    {c.label}
                                  </td>
                                  <td className="break-all py-1.5 pr-3 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                    {c.before}
                                  </td>
                                  <td className="break-all py-1.5 font-mono text-[11px] font-medium" style={{ color: 'var(--text)' }}>
                                    {c.after}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : parsed.flatEntries.length > 0 ? (
                        <dl className="grid grid-cols-1 gap-1.5 @xl:grid-cols-2">
                          {parsed.flatEntries.map((entry) => (
                            <div key={entry.key} className="flex items-start gap-2 text-[11px]">
                              <dt className="shrink-0 font-medium" style={{ color: 'var(--text-secondary)' }}>
                                {entry.key}：
                              </dt>
                              <dd className="break-all font-mono" style={{ color: 'var(--text)' }}>
                                {entry.value}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className="break-all font-mono text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {parsed.rawText}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <span className="tabular-nums">第 {page} / {totalPages} 页</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => void loadLogs(page - 1, actionFilter, appliedSearch, startDate, endDate)}
              className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded-[6px] border px-3 disabled:opacity-45"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>上一页</span>
            </button>
            <button
              type="button"
              disabled={loading || page >= totalPages}
              onClick={() => void loadLogs(page + 1, actionFilter, appliedSearch, startDate, endDate)}
              className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded-[6px] border px-3 disabled:opacity-45"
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
