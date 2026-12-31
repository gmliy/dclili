'use client'

import {
  Activity,
  AlertTriangle,
  Archive,
  BarChart3,
  Bell,
  CheckCircle2,
  ClipboardCopy,
  ClipboardList,
  Clock,
  Crown,
  Download,
  ExternalLink,
  Film,
  Folder,
  FolderUp,
  HardDrive,
  Image as ImageIcon,
  Images,
  Link2,
  Loader2,
  Mail,
  PanelLeft,
  Receipt,
  RefreshCw,
  Send,
  ListChecks,
  ShieldCheck,
  Ticket,
  Trash2,
  Upload,
  Users,
  Wrench,
  X,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import type { RedeemBatchRow } from '@/components/AdminRedeemBatchesPanel'
import { FileDropPicker, ToggleSwitch } from '@/components/ui/AdminControls'
import { CopyButton } from '@/components/ui/CopyButton'
import { Skeleton } from '@/components/ui/Skeleton'
import { getReportReasonLabel, getReportTargetTypeLabel } from '@/lib/reportLabels'

const AdminAnalyticsPanel = dynamic(
  () => import('@/components/AdminAnalyticsPanel').then((m) => m.AdminAnalyticsPanel),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-[8px] border p-8 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
        正在加载运营数据与排期看板...
      </div>
    ),
  },
)
const AdminBulkContentPanel = dynamic(
  () => import('@/components/AdminBulkContentPanel').then((m) => m.AdminBulkContentPanel),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-[8px] border p-8 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
        正在加载批量内容管理面板...
      </div>
    ),
  },
)
const AdminRedeemBatchesPanel = dynamic(
  () => import('@/components/AdminRedeemBatchesPanel').then((m) => m.AdminRedeemBatchesPanel),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-[8px] border p-6 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
        正在加载卡密批次追踪报表...
      </div>
    ),
  },
)
const AdminSiteConfigPanel = dynamic(
  () => import('@/components/AdminSiteConfigPanel').then((m) => m.AdminSiteConfigPanel),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-[8px] border p-6 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
        正在加载公告、热词与 SEO 自检面板...
      </div>
    ),
  },
)

const AdminAssetAuditPanel = dynamic(
  () => import('@/components/AdminAssetAuditPanel').then((m) => m.AdminAssetAuditPanel),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-[8px] border p-8 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
        正在加载全站失效资源与封面巡检工具...
      </div>
    ),
  },
)

const AdminAuditLogsPanel = dynamic(
  () => import('@/components/AdminAuditLogsPanel').then((m) => m.AdminAuditLogsPanel),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-[8px] border p-8 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
        正在加载后台操作审计日志...
      </div>
    ),
  },
)

const AdminIntegrationsPanel = dynamic(
  () => import('@/components/AdminIntegrationsPanel').then((m) => m.AdminIntegrationsPanel),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-[8px] border p-8 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
        正在加载服务与密钥集成中心...
      </div>
    ),
  },
)

const AdminUsersPanel = dynamic(
  () => import('@/components/AdminUsersPanel').then((m) => m.AdminUsersPanel),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-[8px] border p-8 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
        正在加载用户管理面板...
      </div>
    ),
  },
)

const AdminOrdersPanel = dynamic(
  () => import('@/components/AdminOrdersPanel').then((m) => m.AdminOrdersPanel),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-[8px] border p-8 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
        正在加载订单对账面板...
      </div>
    ),
  },
)

type ToolTab =
  | 'review'
  | 'manage'
  | 'analytics'
  | 'bulk'
  | 'users'
  | 'orders'
  | 'vip'
  | 'inspect'
  | 'notify'
  | 'integrations'
  | 'audit'

type InspectSubTab = 'media' | 'links' | 'maintenance'

type OverviewData = {
  stats: {
    users: number
    activeVips: number
    videos: number
    galleries: number
    articles: number
    scheduledTotal?: number
    pendingDrafts: number
    pendingComments: number
    pendingReports: number
    paidOrders: number
    revenueCnyCents: number
    revenueUsdCents: number
  }
  drafts: Array<{
    id: number
    type: 'videos' | 'galleries' | 'articles'
    title: string
    slug: string
    meta: string
    authorName: string
    createdAt: string
    adminUrl: string
  }>
  pendingComments: Array<{
    id: number
    targetType: string
    targetId: number
    content: string
    authorName: string
    createdAt: string
    adminUrl: string
  }>
  pendingReports: Array<{
    id: number
    targetType: string
    targetId: number
    reason: string
    details: string
    reporterId?: number | null
    reporterName: string
    createdAt: string
    adminUrl: string
    targetAdminUrl: string
  }>
  handledReports?: Array<{
    id: number
    targetType: string
    targetId: number
    reason: string
    details: string
    status: 'resolved' | 'dismissed'
    reporterId?: number | null
    reporterName: string
    createdAt: string
    updatedAt: string
    handledNote: string
    handledBy: string
    adminUrl: string
    targetAdminUrl: string
  }>
  categories: Array<{ id: number; name: string }>
}

type OrphanItem = {
  id: number
  filename: string
  alt: string
  filesize: number
  accessLevel: string
  url: string | null
  createdAt: string
}

type BrokenLinkItem = {
  videoId: number
  title: string
  slug: string
  sourceLabel: string
  url: string
  status: number | null
  error: string
  latencyMs?: number
  adminUrl: string
}

type ServerFileEntry = {
  name: string
  relPath: string
  kind: 'folder' | 'archive' | 'image'
  size: number
  mtime: string
}

type GalleryImportJob = {
  id: string
  title: string
  source: 'upload' | 'server'
  status: 'queued' | 'extracting' | 'importing' | 'completed' | 'failed'
  stageText: string
  totalImages: number
  processedImages: number
  galleryId: number | null
  gallerySlug: string | null
  adminUrl: string | null
  viewUrl: string | null
  error: string | null
  canRetry?: boolean
  createdAt: string
  updatedAt: string
  finishedAt: string | null
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return iso
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

const TYPE_LABEL_MAP: Record<string, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
  comments: '评论',
}

type ModerationSubTab = 'reports' | 'drafts' | 'comments'

export type EmbeddedAdminView = 'moderation' | 'batch' | 'maintenance'

export function AdminToolsClient({
  adminEmail,
  embeddedView,
}: {
  adminEmail: string
  embeddedView?: EmbeddedAdminView
}) {
  const initialTab: ToolTab =
    embeddedView === 'batch'
      ? 'manage'
      : embeddedView === 'maintenance'
        ? 'inspect'
        : 'review'
  const [activeTab, setActiveTab] = useState<ToolTab>(initialTab)
  const [inspectSubTab, setInspectSubTab] = useState<InspectSubTab>('media')
  const [healthInfo, setHealthInfo] = useState<{
    loading: boolean
    ok: boolean | null
    status?: string
    uptimeSec?: number
    dbOk?: boolean
    checkedAt?: string
  }>({ loading: false, ok: null })
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [manageCollection, setManageCollection] = useState<'videos' | 'galleries' | 'articles'>('videos')
  const [rejectDraftTarget, setRejectDraftTarget] = useState<{ type: 'videos' | 'galleries' | 'articles'; id: number } | null>(null)
  const [rejectDraftReason, setRejectDraftReason] = useState('')
  const [confirmDisableBatch, setConfirmDisableBatch] = useState(false)
  const [confirmDeleteOrphans, setConfirmDeleteOrphans] = useState(false)
  const [confirmMaintenance, setConfirmMaintenance] = useState(false)

  // 待办审核增强状态：主 Tab、举报分栏、备注、站内信通知开关、批量勾选
  const [moderationSubTab, setModerationSubTab] = useState<ModerationSubTab>('reports')
  const moderationTabInitializedRef = useRef(false)
  const [reportViewTab, setReportViewTab] = useState<'pending' | 'resolved' | 'dismissed'>('pending')
  const [reportNotes, setReportNotes] = useState<Record<number, string>>({})
  const [reportNotifyMap, setReportNotifyMap] = useState<Record<number, boolean>>({})
  const [selectedCommentIds, setSelectedCommentIds] = useState<number[]>([])
  const [selectedReportIds, setSelectedReportIds] = useState<number[]>([])
  const [batchReportNote, setBatchReportNote] = useState('')

  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search)
      const tabParam = sp.get('tab')
      const subParam = sp.get('sub')
      if (embeddedView === 'moderation') {
        setActiveTab('review')
        return
      }
      if (embeddedView === 'batch') {
        setActiveTab(tabParam === 'bulk' ? 'bulk' : 'manage')
        return
      }
      if (embeddedView === 'maintenance') {
        setActiveTab('inspect')
        if (subParam === 'media' || subParam === 'links' || subParam === 'maintenance') {
          setInspectSubTab(subParam)
        }
        return
      }
      if (tabParam === 'media' || tabParam === 'links' || tabParam === 'maintenance') {
        setActiveTab('inspect')
        setInspectSubTab(tabParam)
        return
      }
      const validTabs: ToolTab[] = ['review', 'manage', 'analytics', 'bulk', 'users', 'orders', 'vip', 'inspect', 'notify', 'integrations', 'audit']
      if (tabParam && validTabs.includes(tabParam as ToolTab)) {
        setActiveTab(tabParam as ToolTab)
        if (tabParam === 'inspect' && (subParam === 'media' || subParam === 'links' || subParam === 'maintenance')) {
          setInspectSubTab(subParam)
        }
      }
    } catch {
      // ignore
    }
  }, [embeddedView])

  useEffect(() => {
    if (!drawerOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [drawerOpen])

  const switchTab = useCallback((nextTab: ToolTab, nextSub?: InspectSubTab) => {
    setActiveTab(nextTab)
    if (nextTab === 'inspect' && nextSub) {
      setInspectSubTab(nextSub)
    }
    setDrawerOpen(false)
    try {
      const url = new URL(window.location.href)
      url.searchParams.set('tab', nextTab)
      if (nextTab === 'inspect') {
        url.searchParams.set('sub', nextSub || inspectSubTab)
      } else {
        url.searchParams.delete('sub')
      }
      window.history.replaceState({}, '', url.toString())
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
  }, [inspectSubTab])

  const checkSystemHealth = useCallback(async () => {
    setHealthInfo((prev) => ({ ...prev, loading: true }))
    try {
      const res = await fetch('/site-api/health', { cache: 'no-store' })
      const data = (await res.json().catch(() => ({}))) as {
        status?: string
        ok?: boolean
        uptime?: number
        database?: string
      }
      setHealthInfo({
        loading: false,
        ok: res.ok && (data.ok !== false),
        status: data.status || (res.ok ? 'ok' : `HTTP ${res.status}`),
        uptimeSec: typeof data.uptime === 'number' ? Math.round(data.uptime) : undefined,
        dbOk: data.database ? data.database === 'ok' || data.database === 'connected' : res.ok,
        checkedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      })
    } catch {
      setHealthInfo({
        loading: false,
        ok: false,
        status: '连接失败',
        checkedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      })
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'inspect' && healthInfo.ok === null && !healthInfo.loading) {
      void checkSystemHealth()
    }
  }, [activeTab, healthInfo.ok, healthInfo.loading, checkSystemHealth])

  const switchInspectSub = useCallback((sub: InspectSubTab) => {
    setInspectSubTab(sub)
    try {
      const url = new URL(window.location.href)
      if (!embeddedView) {
        url.searchParams.set('tab', 'inspect')
      }
      url.searchParams.set('sub', sub)
      window.history.replaceState({}, '', url.toString())
    } catch {
      // ignore
    }
  }, [embeddedView])
  const [overview, setOverview] = useState<OverviewData | null>(null)
  const [loadingOverview, setLoadingOverview] = useState(true)
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  // 批量图集上传 & 服务器本地导入状态
  const [gallerySourceMode, setGallerySourceMode] = useState<'upload' | 'server'>('upload')
  const [galleryTitle, setGalleryTitle] = useState('')
  const [galleryModelName, setGalleryModelName] = useState('')
  const [galleryDesc, setGalleryDesc] = useState('')
  const [galleryType, setGalleryType] = useState<'portrait' | 'photo'>('portrait')
  const [galleryLevel, setGalleryLevel] = useState<'public' | 'login' | 'vip'>('public')
  const [galleryPreview, setGalleryPreview] = useState('2')
  const [galleryStatus, setGalleryStatus] = useState<'published' | 'draft'>('published')
  const [galleryCat, setGalleryCat] = useState('')
  const [galleryFiles, setGalleryFiles] = useState<File[]>([])
  const [uploadPercent, setUploadPercent] = useState<number | null>(null)

  // 服务器本地文件浏览状态
  const [serverRootDir, setServerRootDir] = useState('')
  const [serverCurrentDir, setServerCurrentDir] = useState('')
  const [serverParentDir, setServerParentDir] = useState<string | null>(null)
  const [serverFiles, setServerFiles] = useState<ServerFileEntry[]>([])
  const [selectedServerPaths, setSelectedServerPaths] = useState<string[]>([])
  const [deleteSourceAfterImport, setDeleteSourceAfterImport] = useState(false)
  const [loadingServerFiles, setLoadingServerFiles] = useState(false)

  // 后台导入任务队列状态
  const [importJobs, setImportJobs] = useState<GalleryImportJob[]>([])

  // 批量视频导入状态
  const [videoLines, setVideoLines] = useState('')
  const [videoModelName, setVideoModelName] = useState('')
  const [videoLevel, setVideoLevel] = useState<'public' | 'login' | 'vip'>('public')
  const [videoStatus, setVideoStatus] = useState<'published' | 'draft'>('published')
  const [videoCat, setVideoCat] = useState('')
  const [showVideoPreview, setShowVideoPreview] = useState(false)

  // 视频批量导入前端 dry-run 格式校验预览
  const videoDryRun = useMemo(() => {
    const rawLines = videoLines.split(/\r?\n/)
    const rows: Array<{
      lineNo: number
      raw: string
      title: string
      videoUrl: string
      duration: string
      quality: string
      description: string
      errors: string[]
      warnings: string[]
      isDuplicate: boolean
    }> = []
    const seenTitles = new Set<string>()
    let nonEmptyIdx = 0
    for (let i = 0; i < rawLines.length; i += 1) {
      const trimmed = rawLines[i].trim()
      if (!trimmed) continue
      nonEmptyIdx += 1
      const parts = trimmed.split('|').map((s) => s.trim())
      const title = parts[0] || ''
      const videoUrl = parts[1] || ''
      const duration = parts[2] || ''
      const quality = (parts[3] || '1080P').toUpperCase()
      const description = parts[4] || ''
      const errors: string[] = []
      const warnings: string[] = []
      if (nonEmptyIdx > 50) {
        errors.push('超出单次最多 50 条限制')
      }
      if (!title || title.length < 2) {
        errors.push('标题为空或少于 2 个字')
      } else if (title.length > 120) {
        errors.push('标题超过 120 字')
      }
      if (!videoUrl) {
        errors.push('缺少播放地址')
      } else if (!/^https?:\/\/[^\s]+$/i.test(videoUrl)) {
        errors.push('播放地址须以 http:// 或 https:// 开头')
      } else if (!/\.(m3u8|mp4|webm|mov)(\?|$)/i.test(videoUrl)) {
        warnings.push('地址不含常见视频后缀，请确认可播放')
      }
      if (duration && !/^\d{1,3}:\d{2}(:\d{2})?$/.test(duration)) {
        warnings.push('时长建议格式 mm:ss')
      }
      if (parts[3] && !['4K', '1080P', '720P', 'HDR'].includes(quality)) {
        warnings.push(`清晰度「${parts[3]}」非标准值，将默认 1080P`)
      }
      const normTitle = title.toLowerCase()
      const isDuplicate = Boolean(normTitle && seenTitles.has(normTitle))
      if (normTitle) seenTitles.add(normTitle)
      if (isDuplicate) {
        warnings.push('当前批次内存在重名标题')
      }
      rows.push({
        lineNo: i + 1,
        raw: trimmed,
        title,
        videoUrl,
        duration,
        quality,
        description,
        errors,
        warnings,
        isDuplicate,
      })
    }
    const validCount = rows.filter((r) => r.errors.length === 0).length
    const errorCount = rows.filter((r) => r.errors.length > 0).length
    const dupCount = rows.filter((r) => r.isDuplicate).length
    return { rows, validCount, errorCount, dupCount }
  }, [videoLines])

  // 卡密与 VIP 工具状态
  const [codeCount, setCodeCount] = useState('10')
  const [codeDays, setCodeDays] = useState('30')
  const [codeNote, setCodeNote] = useState('')
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([])
  const [exportStatus, setExportStatus] = useState('unused')
  const [exportNote, setExportNote] = useState('')
  const [disableBatchNote, setDisableBatchNote] = useState('')
  const [redeemBatches, setRedeemBatches] = useState<RedeemBatchRow[]>([])
  const [redeemRefreshKey, setRedeemRefreshKey] = useState(0)
  const [grantEmail, setGrantEmail] = useState('')
  const [grantDays, setGrantDays] = useState('30')
  const [grantNote, setGrantNote] = useState('')

  // Telegram / Webhook 手机告警后台表单状态
  const [webhookMeta, setWebhookMeta] = useState<{
    enabled: boolean
    hasCredentials: boolean
    state: 'enabled' | 'configured_disabled' | 'unconfigured'
    source: 'admin' | 'env' | 'none'
    telegramChatId: string
    telegramTokenConfigured: boolean
    maskedTelegramToken: string
    webhookUrlConfigured: boolean
    maskedWebhookUrl: string
  } | null>(null)
  const [webhookEnabled, setWebhookEnabled] = useState(false)
  const [webhookChatId, setWebhookChatId] = useState('')
  const [webhookTokenInput, setWebhookTokenInput] = useState('')
  const [webhookUrlInput, setWebhookUrlInput] = useState('')
  const [clearWebhookToken, setClearWebhookToken] = useState(false)
  const [clearWebhookUrl, setClearWebhookUrl] = useState(false)
  const [webhookLoaded, setWebhookLoaded] = useState(false)

  // 孤儿媒体状态
  const [compressScan, setCompressScan] = useState<{
    minKb: number
    totalOversized: number
    totalBytes: number
    s3Enabled?: boolean
    items: Array<{ id: number; filename: string; filesize: number; width: number | null; height: number | null }>
  } | null>(null)
  const [compressMinKb, setCompressMinKb] = useState(500)
  const [compressExcludeIds, setCompressExcludeIds] = useState<number[]>([])
  const [imgCfg, setImgCfg] = useState<{
    autoCompress: boolean
    maxDimension: number
    webpQuality: number
    keepOriginal: boolean
    deleteImportArchiveAfterSuccess: boolean
    bulkImportDuplicateStrategy: 'skip' | 'overwrite'
  }>({
    autoCompress: true,
    maxDimension: 2400,
    webpQuality: 80,
    keepOriginal: false,
    deleteImportArchiveAfterSuccess: true,
    bulkImportDuplicateStrategy: 'skip',
  })
  const [imgCfgLoaded, setImgCfgLoaded] = useState(false)
  const [originalsDirHint, setOriginalsDirHint] = useState('')

  const [maintenanceStats, setMaintenanceStats] = useState<{
    orderHours: number
    stalePendingOrders: number
    expiredVipUsers: number
    scheduledContent: { videos: number; galleries: number; articles: number; total: number }
    systemMetrics?: {
      disk: { usedBytes: number; totalBytes: number; usedPercent: number } | null
      memory: { rssBytes: number; usedBytes: number; totalBytes: number; usedPercent: number }
      uptimeSeconds: number
    }
  } | null>(null)

  const [orphanData, setOrphanData] = useState<{
    totalMedia: number
    orphanCount: number
    totalBytes: number
    items: OrphanItem[]
  } | null>(null)
  const [selectedOrphans, setSelectedOrphans] = useState<number[]>([])

  // 死链巡检状态
  const [linkPage, setLinkPage] = useState(1)
  const [linkResult, setLinkResult] = useState<{
    page: number
    checkedVideos: number
    checkedLinks: number
    healthyLinks?: number
    hasNextPage: boolean
    totalVideos: number
    broken: BrokenLinkItem[]
  } | null>(null)

  // 发信与群发状态
  const [testEmailTo, setTestEmailTo] = useState(adminEmail)
  const [broadcastAudience, setBroadcastAudience] = useState<'all' | 'vip' | 'member'>('all')
  const [broadcastTitle, setBroadcastTitle] = useState('')
  const [broadcastMessage, setBroadcastMessage] = useState('')
  const [broadcastLink, setBroadcastLink] = useState('')

  const toastTimerRef = useRef<number | null>(null)
  const showMsg = useCallback((type: 'ok' | 'err', text: string) => {
    setBanner({ type, text })
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current)
    }
    toastTimerRef.current = window.setTimeout(() => {
      setBanner((prev) => (prev?.text === text ? null : prev))
    }, 4000)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  const overviewAbortRef = useRef<AbortController | null>(null)
  const overviewReqIdRef = useRef(0)
  const serverFilesAbortRef = useRef<AbortController | null>(null)
  const serverFilesReqIdRef = useRef(0)

  const loadOverview = useCallback(async (forceFresh = false) => {
    overviewAbortRef.current?.abort()
    const controller = new AbortController()
    overviewAbortRef.current = controller
    const reqId = ++overviewReqIdRef.current
    setLoadingOverview(true)
    try {
      const res = await fetch(forceFresh ? '/site-api/admin/overview?fresh=1' : '/site-api/admin/overview', {
        cache: 'no-store',
        signal: controller.signal,
      })
      const data = await res.json().catch(() => ({}))
      if (reqId !== overviewReqIdRef.current) return
      if (!res.ok) throw new Error(data.error || '加载失败')
      setOverview(data)
      if (!moderationTabInitializedRef.current) {
        moderationTabInitializedRef.current = true
        const pendingReportsLen = Array.isArray(data.pendingReports) ? data.pendingReports.length : 0
        const draftsLen = Array.isArray(data.drafts) ? data.drafts.length : 0
        const commentsLen = Array.isArray(data.pendingComments) ? data.pendingComments.length : 0
        if (pendingReportsLen > 0) {
          setModerationSubTab('reports')
        } else if (draftsLen > 0) {
          setModerationSubTab('drafts')
        } else if (commentsLen > 0) {
          setModerationSubTab('comments')
        } else {
          setModerationSubTab('reports')
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      if (reqId !== overviewReqIdRef.current) return
      showMsg('err', err instanceof Error ? err.message : '加载运营概览失败')
    } finally {
      if (reqId === overviewReqIdRef.current) {
        setLoadingOverview(false)
      }
    }
  }, [])

  const loadImportJobs = useCallback(async () => {
    try {
      const res = await fetch('/site-api/admin/bulk-gallery', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok && Array.isArray(data.jobs)) {
        setImportJobs(data.jobs)
        if (data.importRoot) setServerRootDir(data.importRoot)
      }
    } catch {
      // ignore polling errors
    }
  }, [])

  const loadServerFiles = useCallback(async (dir = '') => {
    serverFilesAbortRef.current?.abort()
    const controller = new AbortController()
    serverFilesAbortRef.current = controller
    const reqId = ++serverFilesReqIdRef.current
    setLoadingServerFiles(true)
    try {
      const qs = dir ? `?dir=${encodeURIComponent(dir)}` : ''
      const res = await fetch(`/site-api/admin/server-files${qs}`, {
        cache: 'no-store',
        signal: controller.signal,
      })
      const data = await res.json().catch(() => ({}))
      if (reqId !== serverFilesReqIdRef.current) return
      if (!res.ok) throw new Error(data.error || '读取服务器目录失败')
      setServerRootDir(data.rootDir || '')
      setServerCurrentDir(data.currentDir || '')
      setServerParentDir(data.parentDir ?? null)
      setServerFiles(data.items || [])
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      if (reqId !== serverFilesReqIdRef.current) return
      showMsg('err', err instanceof Error ? err.message : '读取服务器目录失败')
    } finally {
      if (reqId === serverFilesReqIdRef.current) {
        setLoadingServerFiles(false)
      }
    }
  }, [])

  useEffect(() => {
    void loadOverview()
    void loadImportJobs()
    return () => {
      overviewAbortRef.current?.abort()
      serverFilesAbortRef.current?.abort()
    }
  }, [loadOverview, loadImportJobs])

  // 当存在进行中的后台导入任务时，每 3 秒自动轮询进度
  const hasActiveImportJob = importJobs.some(
    (j) => j.status === 'queued' || j.status === 'extracting' || j.status === 'importing',
  )
  useEffect(() => {
    if (!hasActiveImportJob) return
    const timer = window.setInterval(() => {
      void loadImportJobs()
    }, 3000)
    return () => window.clearInterval(timer)
  }, [hasActiveImportJob, loadImportJobs])

  const serverFilesLoadedRef = useRef(false)

  // 切换到“从服务器目录选择”时自动加载根目录内容（仅首次，避免进入空子目录时被重置回根目录）
  useEffect(() => {
    if (activeTab === 'bulk' && gallerySourceMode === 'server' && !serverFilesLoadedRef.current) {
      serverFilesLoadedRef.current = true
      void loadServerFiles('')
    }
  }, [activeTab, gallerySourceMode, loadServerFiles])

  const handleBatchModerate = async (
    type: 'comments' | 'reports',
    ids: number[],
    action: 'approve' | 'delete' | 'resolve' | 'dismiss',
    customReason?: string,
  ) => {
    if (ids.length === 0) return
    const key = `batch:${type}:${action}`
    setBusyKey(key)
    try {
      const res = await fetch('/site-api/admin/moderate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, ids, action, reason: (customReason || '').trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '批量操作失败')
      showMsg('ok', data.message || '批量操作成功')
      if (type === 'comments') setSelectedCommentIds([])
      if (type === 'reports') {
        setSelectedReportIds([])
        setBatchReportNote('')
      }
      await loadOverview(true)
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '批量操作失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleModerate = async (
    type: 'videos' | 'galleries' | 'articles' | 'comments' | 'reports',
    id: number,
    action: 'approve' | 'reject' | 'delete' | 'resolve' | 'dismiss',
    customReason?: string,
    notifyReporter?: boolean,
  ) => {
    const reason = (customReason || '').trim()
    const key = `${type}:${id}:${action}`
    setBusyKey(key)
    try {
      const res = await fetch('/site-api/admin/moderate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          id,
          action,
          reason,
          ...(type === 'reports' ? { notifyReporter: Boolean(notifyReporter) } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '操作失败')
      if (type === 'reports') {
        setReportNotes((prev) => {
          const next = { ...prev }
          delete next[id]
          return next
        })
      }
      showMsg('ok', data.message || '操作成功')
      await loadOverview(true)
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '操作失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleRetryImportJob = async (jobId: string) => {
    const key = `retry-job:${jobId}`
    setBusyKey(key)
    try {
      const res = await fetch('/site-api/admin/bulk-gallery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'retry', jobId }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) throw new Error(data.error || '重试任务失败')
      showMsg('ok', data.message || '已重新加入后台导入队列')
      await loadImportJobs()
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '重试任务失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleBulkGallerySubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!galleryTitle.trim()) {
      showMsg('err', '请填写图集标题')
      return
    }

    // 模式 A：从服务器本地目录直接入队（秒级返回，无需等待上传）
    if (gallerySourceMode === 'server') {
      if (selectedServerPaths.length === 0) {
        showMsg('err', '请至少勾选 1 个服务器文件、压缩包或文件夹')
        return
      }
      setBusyKey('bulk-gallery')
      try {
        const res = await fetch('/site-api/admin/bulk-gallery', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: galleryTitle.trim(),
            modelName: galleryModelName.trim() || undefined,
            description: galleryDesc.trim(),
            galleryType,
            accessLevel: galleryLevel,
            freePreviewCount: Number(galleryPreview) || 0,
            status: galleryStatus,
            categoryId: galleryCat ? Number(galleryCat) : null,
            paths: selectedServerPaths,
            deleteSourceAfterImport,
          }),
        })
        const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
        if (!res.ok) throw new Error(data.error || '提交失败')
        showMsg('ok', data.message || '已提交至后台队列')
        setGalleryTitle('')
        setGalleryModelName('')
        setGalleryDesc('')
        setSelectedServerPaths([])
        await loadImportJobs()
      } catch (err) {
        showMsg('err', err instanceof Error ? err.message : '提交失败')
      } finally {
        setBusyKey(null)
      }
      return
    }

    // 模式 B：浏览器（手机/电脑）上传，带实时上传进度条；传完后立即交由服务端后台异步解压入库
    if (galleryFiles.length === 0) {
      showMsg('err', '请选择至少 1 张图片或 1 个压缩包')
      return
    }

    setBusyKey('bulk-gallery')
    setUploadPercent(0)
    try {
      const sorted = [...galleryFiles].sort((a, b) =>
        a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
      )
      const fd = new FormData()
      fd.set('title', galleryTitle.trim())
      if (galleryModelName.trim()) fd.set('modelName', galleryModelName.trim())
      fd.set('description', galleryDesc.trim())
      fd.set('galleryType', galleryType)
      fd.set('accessLevel', galleryLevel)
      fd.set('freePreviewCount', galleryPreview)
      fd.set('status', galleryStatus)
      if (galleryCat) fd.set('categoryId', galleryCat)
      for (const file of sorted) {
        fd.append('images', file)
      }

      const data = await new Promise<{ ok?: boolean; message?: string; error?: string }>(
        (resolve, reject) => {
          const xhr = new XMLHttpRequest()
          xhr.open('POST', '/site-api/admin/bulk-gallery')
          xhr.upload.onprogress = (evt) => {
            if (evt.lengthComputable && evt.total > 0) {
              setUploadPercent(Math.min(100, Math.round((evt.loaded / evt.total) * 100)))
            }
          }
          xhr.onload = () => {
            try {
              const parsed = JSON.parse(xhr.responseText || '{}')
              if (xhr.status >= 200 && xhr.status < 300) {
                resolve(parsed)
              } else {
                reject(new Error(parsed.error || `上传失败 (HTTP ${xhr.status})`))
              }
            } catch {
              reject(new Error(`上传失败 (HTTP ${xhr.status})`))
            }
          }
          xhr.onerror = () => reject(new Error('网络中断或超过代理上传限制'))
          xhr.send(fd)
        },
      )

      showMsg('ok', data.message || '文件已传至服务器并加入后台队列，现在可以安全关闭浏览器。')
      setGalleryTitle('')
      setGalleryModelName('')
      setGalleryDesc('')
      setGalleryFiles([])
      await loadImportJobs()
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '上传失败')
    } finally {
      setBusyKey(null)
      setUploadPercent(null)
    }
  }

  const handleBulkVideoSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const lines = videoLines
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length === 0) {
      showMsg('err', '请按格式粘贴至少 1 行视频数据')
      return
    }

    const items = lines.map((line) => {
      const parts = line.split('|').map((s) => s.trim())
      return {
        title: parts[0] || '',
        videoUrl: parts[1] || '',
        duration: parts[2] || '',
        quality: (parts[3] || '1080P').toUpperCase(),
        description: parts[4] || '',
      }
    })

    setBusyKey('bulk-videos')
    try {
      const res = await fetch('/site-api/admin/bulk-videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items,
          modelName: videoModelName.trim() || undefined,
          accessLevel: videoLevel,
          status: videoStatus,
          categoryId: videoCat ? Number(videoCat) : null,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '导入失败')
      const parts: string[] = []
      if (data.createdCount > 0) parts.push(`新增 ${data.createdCount} 条`)
      if (data.updatedCount > 0) parts.push(`覆盖更新 ${data.updatedCount} 条`)
      if (data.skippedCount > 0) parts.push(`跳过已存在 ${data.skippedCount} 条`)
      const summaryText = parts.length > 0 ? parts.join('，') : '成功导入 0 条'
      const failText =
        data.failed && data.failed.length > 0
          ? `；失败 ${data.failed.length} 条（第 ${data.failed.map((f: { line: number }) => f.line).join(', ')} 行）`
          : ''
      showMsg('ok', `视频批量导入完成：${summaryText}${failText}`)
      if (!data.failed || data.failed.length === 0) {
        setVideoLines('')
        setVideoModelName('')
      }
      await loadOverview()
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '导入失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleGenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusyKey('gen-codes')
    try {
      const res = await fetch('/site-api/admin/redeem-codes/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          count: Number(codeCount),
          durationDays: Number(codeDays),
          note: codeNote,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '生成失败')
      setGeneratedCodes(data.codes || [])
      setRedeemRefreshKey((k) => k + 1)
      showMsg('ok', `已生成 ${data.count} 张 VIP 兑换码`)
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '生成失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleDisableBatch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!disableBatchNote.trim()) {
      showMsg('err', '请先从下拉框选择要作废的批次')
      return
    }
    if (!confirmDisableBatch) {
      setConfirmDisableBatch(true)
      return
    }
    setConfirmDisableBatch(false)
    setBusyKey('disable-batch')
    try {
      const res = await fetch('/site-api/admin/redeem-codes/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'disable_batch', note: disableBatchNote.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '作废失败')
      showMsg('ok', data.message)
      setDisableBatchNote('')
      setRedeemRefreshKey((k) => k + 1)
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '作废失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleGrantVip = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusyKey('grant-vip')
    try {
      const res = await fetch('/site-api/admin/redeem-codes/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'grant_vip',
          email: grantEmail.trim(),
          durationDays: Number(grantDays),
          note: grantNote.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '赠送失败')
      showMsg('ok', data.message)
      setGrantEmail('')
      setGrantNote('')
      await loadOverview()
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '赠送失败')
    } finally {
      setBusyKey(null)
    }
  }

  const loadWebhookConfig = useCallback(async () => {
    try {
      const res = await fetch('/site-api/admin/broadcast', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok && data.webhook) {
        setWebhookMeta(data.webhook)
        setWebhookEnabled(Boolean(data.webhook.enabled))
        setWebhookChatId(data.webhook.telegramChatId || '')
        setWebhookTokenInput('')
        setWebhookUrlInput('')
        setClearWebhookToken(false)
        setClearWebhookUrl(false)
        setWebhookLoaded(true)
      }
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'notify' && !webhookLoaded) {
      void loadWebhookConfig()
    }
  }, [activeTab, webhookLoaded, loadWebhookConfig])

  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusyKey('save-webhook')
    try {
      const res = await fetch('/site-api/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_webhook',
          enabled: webhookEnabled,
          telegramBotToken: webhookTokenInput,
          telegramChatId: webhookChatId,
          webhookUrl: webhookUrlInput,
          clearTelegramToken: clearWebhookToken,
          clearWebhookUrl: clearWebhookUrl,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '保存告警配置失败')
      if (data.webhook) {
        setWebhookMeta(data.webhook)
        setWebhookEnabled(Boolean(data.webhook.enabled))
        setWebhookChatId(data.webhook.telegramChatId || '')
      }
      setWebhookTokenInput('')
      setWebhookUrlInput('')
      setClearWebhookToken(false)
      setClearWebhookUrl(false)
      showMsg('ok', data.message || '告警推送配置已保存')
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '保存告警配置失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleLoadImageSettings = async () => {
    try {
      const res = await fetch('/site-api/admin/image-settings', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.settings) {
        setImgCfg(data.settings)
        setOriginalsDirHint(data.originalsDir || '')
        setImgCfgLoaded(true)
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (((activeTab === 'inspect' && inspectSubTab === 'media') || activeTab === 'bulk') && !imgCfgLoaded) {
      void handleLoadImageSettings()
    }
  }, [activeTab, inspectSubTab, imgCfgLoaded])

  const handleSaveImageSettings = async () => {
    setBusyKey('save-img-cfg')
    try {
      const res = await fetch('/site-api/admin/image-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(imgCfg),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '保存失败')
      if (data.settings) {
        setImgCfg(data.settings)
      }
      showMsg('ok', '图片压缩与存储策略已保存，立即对后续上传生效')
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '保存设置失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleScanOversized = async (resetExcluded = true) => {
    setBusyKey('scan-compress')
    if (resetExcluded) {
      setCompressExcludeIds([])
    }
    try {
      const res = await fetch(`/site-api/admin/compress-media?minKb=${compressMinKb}`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '扫描失败')
      setCompressScan(data)
      showMsg(
        'ok',
        data.s3Enabled
          ? `扫描完成：发现 ${data.totalOversized} 张超过 ${data.minKb} KB 的图片（当前为 S3/R2 模式，仅新上传图片自动压缩）`
          : `扫描完成：发现 ${data.totalOversized} 张超过 ${data.minKb} KB 的图片（合计约 ${formatBytes(data.totalBytes)}）`,
      )
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '大图扫描失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleRunCompressBatch = async () => {
    setBusyKey('run-compress')
    try {
      const res = await fetch('/site-api/admin/compress-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minKb: compressMinKb,
          batchSize: 20,
          excludeIds: compressExcludeIds,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '压缩失败')
      if (data.s3Enabled) {
        showMsg('err', data.warning || '当前已启用 S3/R2 云存储，本地批量压缩不适用')
        return
      }
      if (Array.isArray(data.attemptedIds) && data.attemptedIds.length > 0) {
        setCompressExcludeIds((prev) => Array.from(new Set([...prev, ...data.attemptedIds])))
      }
      const pct = data.bytesBefore > 0 ? Math.round((data.savedBytes / data.bytesBefore) * 100) : 0
      showMsg(
        'ok',
        data.processed > 0
          ? `本批压缩 ${data.processed} 张图片，节省 ${formatBytes(data.savedBytes)}（瘦身 ${pct}%）${data.skipped > 0 ? `，跳过 ${data.skipped} 张不可再压缩图片` : ''}`
          : data.skipped > 0
            ? `本批 ${data.skipped} 张图片已无法进一步压缩，已自动跳过，可继续点下一批`
            : '没有更多可压缩的本地大图了（点击“扫描大图”可重置跳过记录）',
      )
      await handleScanOversized(false)
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '批量压缩失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleLoadMaintenance = useCallback(async (silent = false) => {
    setBusyKey('check-maintenance')
    setConfirmMaintenance(false)
    try {
      const res = await fetch('/site-api/admin/maintenance', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '查询失败')
      setMaintenanceStats(data)
      if (!silent) {
        showMsg(
          'ok',
          `预检完成：超时订单 ${data.stalePendingOrders} 笔，到期 VIP ${data.expiredVipUsers} 位，定时待发布 ${data.scheduledContent?.total ?? 0} 条`,
        )
      }
    } catch (err) {
      if (!silent) {
        showMsg('err', err instanceof Error ? err.message : '维护状态检查失败')
      }
    } finally {
      setBusyKey(null)
    }
  }, [showMsg])

  useEffect(() => {
    if (activeTab === 'inspect' && !maintenanceStats) {
      void handleLoadMaintenance(true)
    }
  }, [activeTab, maintenanceStats, handleLoadMaintenance])

  const handleRevalidateCache = async () => {
    setBusyKey('revalidate-cache')
    try {
      const res = await fetch('/site-api/admin/maintenance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revalidate' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '缓存刷新失败')
      showMsg('ok', '全站缓存已刷新，最新配置与内容已生效')
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '缓存刷新失败')
    } finally {
      setBusyKey(null)
    }
  }

  const formatUptime = (sec: number): string => {
    if (!Number.isFinite(sec) || sec < 60) return `${Math.max(0, Math.floor(sec))} 秒`
    const days = Math.floor(sec / 86400)
    const hours = Math.floor((sec % 86400) / 3600)
    const mins = Math.floor((sec % 3600) / 60)
    if (days > 0) return `${days} 天 ${hours} 小时`
    if (hours > 0) return `${hours} 小时 ${mins} 分钟`
    return `${mins} 分钟`
  }

  const handleRunMaintenance = async () => {
    setConfirmMaintenance(false)
    setBusyKey('run-maintenance')
    try {
      const res = await fetch('/site-api/admin/maintenance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expirePendingOrders: true, demoteExpiredVips: true, orderHours: 24 }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '清理失败')
      showMsg(
        'ok',
        `清理完成：关闭超时订单 ${data.closedOrders} 笔，回收过期 VIP 角色 ${data.demotedVips} 位`,
      )
      await handleLoadMaintenance(true)
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '维护清理失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleScanOrphans = async () => {
    setBusyKey('scan-orphans')
    try {
      const res = await fetch('/site-api/admin/orphan-media', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '扫描失败')
      setOrphanData(data)
      setSelectedOrphans([])
      showMsg(
        'ok',
        `扫描完成：共 ${data.totalMedia} 个媒体文件，发现 ${data.orphanCount} 个未引用文件（约 ${formatBytes(data.totalBytes)}）`,
      )
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '扫描失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleDeleteOrphans = async (ids: number[]) => {
    if (ids.length === 0) return
    setConfirmDeleteOrphans(false)
    setBusyKey('delete-orphans')
    try {
      const res = await fetch('/site-api/admin/orphan-media', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '清理失败')
      showMsg('ok', `已清理 ${data.deletedCount} 个孤儿媒体文件`)
      await handleScanOrphans()
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '清理失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleCheckLinks = async (targetPage = linkPage) => {
    setBusyKey('check-links')
    try {
      const res = await fetch('/site-api/admin/check-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: targetPage }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '巡检失败')
      setLinkPage(targetPage)
      setLinkResult(data)
      showMsg(
        data.broken.length > 0 ? 'err' : 'ok',
        `第 ${targetPage} 批巡检完成：检测 ${data.checkedLinks} 条播放线路，发现 ${data.broken.length} 条异常`,
      )
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '巡检失败')
    } finally {
      setBusyKey(null)
    }
  }

  const handleBroadcastAction = async (payloadBody: Record<string, unknown>, key: string) => {
    setBusyKey(key)
    try {
      const res = await fetch('/site-api/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadBody),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || '操作失败')
      showMsg('ok', data.message || '执行成功')
      if (key === 'send-notify') {
        setBroadcastTitle('')
        setBroadcastMessage('')
        setBroadcastLink('')
      }
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '操作失败')
    } finally {
      setBusyKey(null)
    }
  }

  const pendingTotal = overview
    ? overview.stats.pendingDrafts +
      overview.stats.pendingComments +
      overview.stats.pendingReports
    : 0

  const activeJobsCount = importJobs.filter(
    (j) => j.status === 'queued' || j.status === 'extracting' || j.status === 'importing',
  ).length

  const tabs: Array<{
    key: ToolTab
    label: string
    desc: string
    group: 'ops' | 'assets' | 'system'
    icon: React.ReactNode
    badge?: number
  }> = [
    { key: 'review', label: '待办审核', desc: '集中处理待审核投稿草稿、评论与内容举报', group: 'ops', icon: <ShieldCheck className="h-4 w-4" />, badge: pendingTotal },
    { key: 'manage', label: '批量管理', desc: '按分类、权限与状态批量筛选和修改内容', group: 'ops', icon: <ListChecks className="h-4 w-4" /> },
    { key: 'bulk', label: '批量发布', desc: '图集整包上传、服务器目录导入与视频批量入库', group: 'ops', icon: <Upload className="h-4 w-4" />, badge: activeJobsCount },
    { key: 'analytics', label: '数据与排期', desc: '站内转化趋势、搜索热词与定时发布排期', group: 'ops', icon: <BarChart3 className="h-4 w-4" /> },
    { key: 'users', label: '用户管理', desc: '检索用户资料、查看 VIP/订单/评论，支持封禁解封与重置密码', group: 'assets', icon: <Users className="h-4 w-4" /> },
    { key: 'orders', label: '订单对账', desc: '按渠道、状态与日期筛选订单明细、人工核账与导出 CSV', group: 'assets', icon: <Receipt className="h-4 w-4" /> },
    { key: 'vip', label: '卡密与 VIP', desc: '批量生成 VIP 兑换码、渠道核销报表与手动赠卡', group: 'assets', icon: <Ticket className="h-4 w-4" /> },
    { key: 'inspect', label: '巡检与维护', desc: '媒体压缩与孤儿清理、资源死链测活、过期订单与到期 VIP 清理', group: 'system', icon: <Activity className="h-4 w-4" /> },
    { key: 'notify', label: '站点设置与通知', desc: '站点基础信息、注册安全、全站公告、SEO 与消息推送', group: 'system', icon: <Bell className="h-4 w-4" /> },
    { key: 'integrations', label: '服务集成', desc: '邮件发信（SMTP / Resend）、在线支付、人机验证与对象存储', group: 'system', icon: <Wrench className="h-4 w-4" /> },
    { key: 'audit', label: '操作日志', desc: '追溯管理员在后台执行的全部关键配置与审核记录', group: 'system', icon: <ClipboardList className="h-4 w-4" /> },
  ]

  const navGroups: Array<{ key: 'ops' | 'assets' | 'system'; label: string }> = [
    { key: 'ops', label: '日常运营' },
    { key: 'assets', label: '会员与资产' },
    { key: 'system', label: '站点与系统' },
  ]

  const currentTabMeta = tabs.find((t) => t.key === activeTab) || tabs[0]

  const exportUrl = (fmt: 'csv' | 'txt') => {
    const qs = new URLSearchParams({ status: exportStatus, format: fmt })
    if (exportNote.trim()) qs.set('note', exportNote.trim())
    return `/site-api/admin/redeem-codes/manage?${qs.toString()}`
  }

  const toggleServerPath = (relPath: string) => {
    setSelectedServerPaths((prev) =>
      prev.includes(relPath) ? prev.filter((p) => p !== relPath) : [...prev, relPath],
    )
  }

  return (
    <div className={embeddedView ? 'min-w-0 overflow-x-clip' : 'mx-auto min-w-0 max-w-[1440px] overflow-x-clip'}>
      {/* 仅非嵌入模式下渲染独立壳子；已整合至 Payload 原生 /admin 后不再显示独立壳子与「数据后台 ↗」 */}
      {!embeddedView && (
      <div
        className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border px-3 py-2.5 xl:hidden"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="打开工具箱功能导航抽屉"
          aria-expanded={drawerOpen}
          className="touch-manipulation inline-flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-[8px] border px-3 text-left transition-colors hover:bg-[var(--surface-hover)] sm:flex-initial"
          style={{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--surface-subtle)',
            color: 'var(--text)',
          }}
        >
          <PanelLeft className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
            {currentTabMeta.label}
          </span>
          {typeof currentTabMeta.badge === 'number' && currentTabMeta.badge > 0 && (
            <span
              className="tabular-nums shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {currentTabMeta.badge}
            </span>
          )}
          <span className="shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            切换
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              void loadOverview(true)
              void loadImportJobs()
            }}
            disabled={loadingOverview}
            className="touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-[7px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
            style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--surface)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
        </div>
      </div>
      )}

      {/* 可折叠分组侧栏抽屉（仅非嵌入模式） */}
      {!embeddedView && drawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex xl:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="运营工具箱导航抽屉"
          >
          <div
            className="animate-backdrop-in fixed inset-0 bg-black/45 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            className="relative z-10 flex h-full w-[280px] max-w-[85vw] flex-col overflow-y-auto border-r p-4 pb-[calc(2rem+env(safe-area-inset-bottom))]"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <div className="mb-4 flex items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
              <div>
                <p className="text-sm font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                  站长运营工具箱
                </p>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  选择模块切换工作区
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="关闭导航抽屉"
                className="touch-manipulation inline-flex h-11 w-11 items-center justify-center rounded-[8px] border hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="flex-1 space-y-5">
              {navGroups.map((group) => (
                <div key={group.key} className="space-y-1">
                  <p
                    className="px-2.5 text-[11px] font-semibold tracking-wide"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {group.label}
                  </p>
                  <div className="space-y-1">
                    {tabs
                      .filter((t) => t.group === group.key)
                      .map((tab) => {
                        const active = activeTab === tab.key
                        return (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => switchTab(tab.key)}
                            aria-current={active ? 'page' : undefined}
                            className="touch-manipulation flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[8px] px-3 text-left text-[13.5px] transition-colors"
                            style={{
                              backgroundColor: active ? 'var(--surface-hover)' : 'transparent',
                              color: active ? 'var(--text)' : 'var(--text-secondary)',
                              fontWeight: active ? 600 : 450,
                            }}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}>{tab.icon}</span>
                              <span className="truncate">{tab.label}</span>
                            </span>
                            {typeof tab.badge === 'number' && tab.badge > 0 && (
                              <span
                                className="tabular-nums rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none"
                                style={{
                                  backgroundColor: active ? 'var(--accent)' : 'var(--surface-subtle)',
                                  color: active ? 'var(--accent-ink)' : 'var(--text-secondary)',
                                }}
                              >
                                {tab.badge}
                              </span>
                            )}
                          </button>
                        )
                      })}
                  </div>
                </div>
              ))}
            </nav>

            <div className="mt-4 space-y-1.5 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false)
                  void loadOverview(true)
                  void loadImportJobs()
                }}
                disabled={loadingOverview}
                className="touch-manipulation flex min-h-[44px] w-full items-center gap-2 rounded-[8px] px-3 text-xs font-medium hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
                <span>刷新统计数据</span>
              </button>
              <Link
                prefetch={false}
                href="/admin"
                onClick={() => setDrawerOpen(false)}
                className="touch-manipulation flex min-h-[44px] w-full items-center gap-2 rounded-[8px] px-3 text-xs font-medium hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>返回数据后台</span>
              </Link>
            </div>
          </aside>
        </div>,
          document.body,
        )}

      {/* 主工作区：嵌入 Payload 原生 /admin 时全宽渲染，不再重复嵌套侧栏 */}
      <div className={embeddedView ? 'min-w-0' : 'grid grid-cols-1 items-start gap-7 xl:grid-cols-[240px_minmax(0,1fr)]'}>
        {!embeddedView && (
        <aside
          aria-label="运营工具箱导航"
          className="hidden xl:sticky xl:top-[calc(var(--site-header-height,106px)+16px)] xl:flex xl:flex-col xl:gap-5 xl:border-r xl:pr-5"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="space-y-0.5 px-2">
            <h1 className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              站长运营工具箱
            </h1>
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              与原生数据后台实时同步
            </p>
          </div>

          <nav className="space-y-5">
            {navGroups.map((group) => (
              <div key={group.key} className="space-y-1">
                <p
                  className="px-2.5 text-[11px] font-semibold tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {group.label}
                </p>
                <div className="space-y-0.5">
                  {tabs
                    .filter((t) => t.group === group.key)
                    .map((tab) => {
                      const active = activeTab === tab.key
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => switchTab(tab.key)}
                          aria-current={active ? 'page' : undefined}
                          className="touch-manipulation flex h-9 w-full items-center justify-between gap-2 rounded-[8px] px-2.5 text-left text-[13px] transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--surface-hover)' : 'transparent',
                            color: active ? 'var(--text)' : 'var(--text-secondary)',
                            fontWeight: active ? 600 : 450,
                          }}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}>{tab.icon}</span>
                            <span className="truncate">{tab.label}</span>
                          </span>
                          {typeof tab.badge === 'number' && tab.badge > 0 && (
                            <span
                              className="tabular-nums rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold leading-none"
                              style={{
                                backgroundColor: active ? 'var(--accent)' : 'var(--surface-subtle)',
                                color: active ? 'var(--accent-ink)' : 'var(--text-secondary)',
                              }}
                            >
                              {tab.badge}
                            </span>
                          )}
                        </button>
                      )
                    })}
                </div>
              </div>
            ))}
          </nav>

          <div className="space-y-1.5 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
            <button
              type="button"
              onClick={() => {
                void loadOverview(true)
                void loadImportJobs()
              }}
              disabled={loadingOverview}
              className="touch-manipulation flex h-9 w-full items-center gap-2 rounded-[7px] px-2.5 text-xs font-medium transition-colors hover:bg-[var(--surface-subtle)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
              <span>刷新统计数据</span>
            </button>
          </div>
        </aside>
        )}

        {/* 右侧清爽内容区：启用 @container 按容器宽自适应分列 */}
        <div className="@container min-w-0 space-y-6">
          {/* 批量工具双 Tab 切换条（嵌入模式，与设置页纯下划线 Tab 样式完全统一） */}
          {embeddedView === 'batch' && (
            <div
              role="tablist"
              aria-label="批量工具切换"
              className="flex items-center gap-x-5 overflow-x-auto border-b"
              style={{ borderColor: 'var(--border)' }}
            >
              {(
                [
                  { key: 'manage' as const, label: '批量管理' },
                  { key: 'bulk' as const, label: '批量发布' },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.key
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setActiveTab(tab.key)
                      try {
                        const url = new URL(window.location.href)
                        url.searchParams.set('tab', tab.key)
                        window.history.replaceState({}, '', url.toString())
                      } catch {
                        // ignore
                      }
                    }}
                    className="touch-manipulation relative inline-flex shrink-0 items-center whitespace-nowrap border-0 bg-transparent px-0.5 pb-3 pt-2.5 text-[13.5px] transition-colors"
                    style={{
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                      fontWeight: active ? 600 : 500,
                    }}
                  >
                    <span>{tab.label}</span>
                    {active && (
                      <span
                        className="absolute inset-x-0 -bottom-px h-[2px] rounded-t-[2px]"
                        style={{ backgroundColor: 'var(--accent)' }}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {/* 审核中心紧凑标题行（嵌入模式：刷新按钮收至标题行右侧，不单独占一行） */}
          {embeddedView === 'moderation' && (
            <header className="dc-admin-view__header !mb-0 !pb-3.5">
              <div className="min-w-0 flex-1">
                <h1 className="dc-admin-view__title">审核中心</h1>
                <p className="dc-admin-view__desc">集中处理投稿草稿、待审评论与用户举报反馈</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void loadOverview(true)
                }}
                disabled={loadingOverview}
                aria-label="刷新审核队列"
                className="touch-manipulation inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[7px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--surface)' }}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
                <span>刷新</span>
              </button>
            </header>
          )}

          {/* 当前模块页头（仅非嵌入模式） */}
          {!embeddedView && (
          <div className="border-b pb-4" style={{ borderColor: 'var(--border)' }}>
            <h2 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              {currentTabMeta.label}
            </h2>
            <p className="mt-1 text-pretty text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {currentTabMeta.desc}
            </p>
          </div>
          )}

          {/* 全局 Toast 提示（浮层 + 可关闭，确保滚动后依然可见） */}
          {banner && (
            <div
              role="status"
              aria-live="polite"
              className="fixed bottom-5 right-4 z-[90] flex max-w-[calc(100vw-2rem)] items-center justify-between gap-3 rounded-[9px] border px-4 py-3 text-sm shadow-lg sm:right-6"
              style={{
                borderColor: banner.type === 'ok' ? 'var(--success)' : 'var(--danger)',
                backgroundColor: banner.type === 'ok' ? 'var(--success-soft)' : 'var(--danger-soft)',
                color: 'var(--text)',
                boxShadow: 'var(--shadow-md)',
              }}
            >
              <span className="min-w-0 break-words font-medium">{banner.text}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="shrink-0 text-xs opacity-75 hover:opacity-100"
              >
                关闭
              </button>
            </div>
          )}

          {/* 概览指标卡仅在非嵌入模式展示；/admin/moderation 彻底删除顶部 6 张重复统计卡 */}
          {!embeddedView && activeTab === 'review' && !overview && loadingOverview && (
            <div
              aria-label="正在加载运营概览指标"
              className="grid grid-cols-2 gap-3 @2xl:grid-cols-3 @5xl:grid-cols-6"
            >
              {Array.from({ length: 6 }, (_, idx) => (
                <div
                  key={idx}
                  className="space-y-2 rounded-[10px] border p-3.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                >
                  <Skeleton className="h-3.5 w-16" />
                  <Skeleton className="h-7 w-14" />
                  <Skeleton className="h-3 w-24" />
                </div>
              ))}
            </div>
          )}

          {!embeddedView && activeTab === 'review' && overview && (
            <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-3 @5xl:grid-cols-6">
              {(
                [
                  {
                    label: '注册用户',
                    value: overview.stats.users,
                    sub: `有效 VIP ${overview.stats.activeVips} 人`,
                    tab: 'users' as ToolTab,
                  },
                  {
                    label: '已发视频',
                    value: overview.stats.videos,
                    sub: '直达视频管理',
                    tab: 'manage' as ToolTab,
                    collection: 'videos' as const,
                  },
                  {
                    label: '已发图集',
                    value: overview.stats.galleries,
                    sub: '直达图集管理',
                    tab: 'manage' as ToolTab,
                    collection: 'galleries' as const,
                  },
                  {
                    label: '已发文章',
                    value: overview.stats.articles,
                    sub: (overview.stats.scheduledTotal ?? 0) > 0 ? `${overview.stats.scheduledTotal} 篇定时待发` : '直达文章管理',
                    tab: 'manage' as ToolTab,
                    collection: 'articles' as const,
                  },
                  {
                    label: '待审待办',
                    value: pendingTotal,
                    sub: `投稿 ${overview.stats.pendingDrafts} · 评论 ${overview.stats.pendingComments} · 举报 ${overview.stats.pendingReports}`,
                    tab: 'review' as ToolTab,
                  },
                  {
                    label: '已付订单',
                    value: overview.stats.paidOrders,
                    sub: `¥${(overview.stats.revenueCnyCents / 100).toFixed(2)}${overview.stats.revenueUsdCents > 0 ? ` / $${(overview.stats.revenueUsdCents / 100).toFixed(2)}` : ''}`,
                    tab: 'orders' as ToolTab,
                  },
                ] as Array<{ label: string; value: number; sub: string; tab?: ToolTab; collection?: 'videos' | 'galleries' | 'articles'; href?: string }>
              ).map((card) => {
                const inner = (
                  <>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {card.label}
                    </p>
                    <p className="mt-1 tabular-nums text-xl font-semibold" style={{ color: 'var(--text)' }}>
                      {card.value}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                      {card.sub}
                    </p>
                  </>
                )
                const cardCls =
                  'block w-full min-w-0 rounded-[10px] border p-3.5 text-left transition-[border-color,background-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] active:scale-[0.99]'
                const cardSty = { borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }
                if (card.href) {
                  return (
                    <a
                      key={card.label}
                      href={card.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cardCls}
                      style={cardSty}
                    >
                      {inner}
                    </a>
                  )
                }
                return (
                  <button
                    key={card.label}
                    type="button"
                    onClick={() => {
                      if (card.collection) setManageCollection(card.collection)
                      if (card.tab) switchTab(card.tab)
                    }}
                    className={cardCls}
                    style={cardSty}
                  >
                    {inner}
                  </button>
                )
              })}
            </div>
          )}

          {/* Tab 1: 聚合待办审核（3 个纯下划线主 Tab，首屏直达队列） */}
          {activeTab === 'review' && (
        <div className="space-y-5">
          {/* 3 主 Tab 切换条（与设置页/批量工具纯下划线 Tab 样式完全统一） */}
          <div
            role="tablist"
            aria-label="审核队列分类"
            className="dc-no-scrollbar flex items-center gap-x-5 overflow-x-auto border-b"
            style={{ borderColor: 'var(--border)' }}
          >
            {(
              [
                {
                  key: 'reports' as const,
                  label: '举报反馈',
                  count: overview?.pendingReports.length ?? 0,
                },
                {
                  key: 'drafts' as const,
                  label: '投稿草稿',
                  count: overview?.drafts.length ?? 0,
                },
                {
                  key: 'comments' as const,
                  label: '待审评论',
                  count: overview?.pendingComments.length ?? 0,
                },
              ] as const
            ).map((tab) => {
              const active = moderationSubTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setModerationSubTab(tab.key)}
                  className="touch-manipulation relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-0 bg-transparent px-0.5 pb-3 pt-1 text-[14px] transition-colors"
                  style={{
                    color: active ? 'var(--text)' : 'var(--text-muted)',
                    fontWeight: active ? 600 : 500,
                  }}
                >
                  <span>
                    {tab.label} ({tab.count})
                  </span>
                  {active && (
                    <span
                      className="absolute inset-x-0 -bottom-px h-[2px] rounded-t-[2px]"
                      style={{ backgroundColor: 'var(--accent)' }}
                    />
                  )}
                </button>
              )
            })}
          </div>

          {/* 子视图 A：举报反馈 */}
          {moderationSubTab === 'reports' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                {/* 干净单层分段条（去掉双层重叠边框） */}
                <div
                  role="tablist"
                  aria-label="举报状态切换"
                  className="inline-flex items-center gap-1 rounded-[8px] p-1 text-xs"
                  style={{ backgroundColor: 'var(--surface-subtle)' }}
                >
                  {(
                    [
                      { key: 'pending', label: '待处理', count: overview?.pendingReports.length ?? 0 },
                      {
                        key: 'resolved',
                        label: '已处理',
                        count: (overview?.handledReports || []).filter((r) => r.status === 'resolved').length,
                      },
                      {
                        key: 'dismissed',
                        label: '已忽略',
                        count: (overview?.handledReports || []).filter((r) => r.status === 'dismissed').length,
                      },
                    ] as const
                  ).map((rt) => {
                    const active = reportViewTab === rt.key
                    return (
                      <button
                        key={rt.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setReportViewTab(rt.key)}
                        className="touch-manipulation min-h-8 rounded-[6px] border-0 px-3 text-xs font-medium transition-colors"
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--accent)',
                                color: 'var(--accent-ink)',
                              }
                            : {
                                backgroundColor: 'transparent',
                                color: 'var(--text-secondary)',
                              }
                        }
                      >
                        {rt.label} ({rt.count})
                      </button>
                    )
                  })}
                </div>

                {reportViewTab === 'pending' && overview && overview.pendingReports.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedReportIds((prev) =>
                        prev.length === overview.pendingReports.length
                          ? []
                          : overview.pendingReports.map((r) => r.id),
                      )
                    }
                    className="touch-manipulation min-h-8 rounded-[6px] border px-2.5 text-xs transition-colors hover:bg-[var(--surface-hover)]"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--surface)' }}
                  >
                    {selectedReportIds.length === overview.pendingReports.length ? '取消全选' : '全选待处理'}
                  </button>
                )}
              </div>

              {/* 待处理举报批量操作条 */}
              {reportViewTab === 'pending' && selectedReportIds.length > 0 && (
                <div
                  className="flex flex-wrap items-center gap-2 rounded-[8px] border p-3 text-xs"
                  style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--surface-subtle)' }}
                >
                  <span className="tabular-nums font-medium" style={{ color: 'var(--text)' }}>
                    已选 {selectedReportIds.length} 条举报：
                  </span>
                  <input
                    type="text"
                    value={batchReportNote}
                    onChange={(e) => setBatchReportNote(e.target.value)}
                    placeholder="统一处理备注（选填，将写入操作日志）"
                    className="h-9 min-w-[180px] flex-1 rounded-[6px] border px-2.5 text-base sm:text-sm"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                  />
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleBatchModerate('reports', selectedReportIds, 'resolve', batchReportNote)}
                    className="touch-manipulation min-h-9 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    批量已处理
                  </button>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleBatchModerate('reports', selectedReportIds, 'dismiss', batchReportNote)}
                    className="touch-manipulation min-h-9 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-50"
                    style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
                  >
                    批量忽略
                  </button>
                </div>
              )}

              {reportViewTab === 'pending' ? (
                !overview || overview.pendingReports.length === 0 ? (
                  <p className="rounded-[8px] border p-5 text-sm" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)', backgroundColor: 'var(--surface)' }}>
                    暂无待处理举报。
                  </p>
                ) : (
                  <div className="space-y-3">
                    {overview.pendingReports.map((r) => {
                      const checked = selectedReportIds.includes(r.id)
                      const noteVal = reportNotes[r.id] || ''
                      const hasReporterUser = typeof r.reporterId === 'number' && r.reporterId > 0
                      const notifyChecked = hasReporterUser ? (reportNotifyMap[r.id] ?? true) : false
                      return (
                        <article
                          key={r.id}
                          data-report-card={r.id}
                          className="space-y-3 rounded-[10px] border p-4"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                        >
                          {/* 顶部行：勾选框 + 举报类型标签 + 紧凑文字链「查看目标 ↗」 */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                aria-label={`勾选举报 #${r.id}`}
                                checked={checked}
                                onChange={() =>
                                  setSelectedReportIds((prev) =>
                                    prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id],
                                  )
                                }
                                className="h-4 w-4 shrink-0 accent-[var(--accent)]"
                              />
                              <span
                                className="inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-xs font-medium"
                                style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
                              >
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                <span>{getReportReasonLabel(r.reason, r.targetType, r.targetId)}</span>
                              </span>
                              <span className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                                {r.targetId === 0
                                  ? `全站留言 #${r.id}`
                                  : `${getReportTargetTypeLabel(r.targetType)} #${r.targetId}`}
                              </span>
                            </div>

                            <Link
                              prefetch={false}
                              href={r.targetAdminUrl || r.adminUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 text-xs font-medium underline-offset-4 hover:underline"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              <span>{r.targetAdminUrl ? '查看目标 ↗' : '查看记录 ↗'}</span>
                            </Link>
                          </div>

                          {/* 中间内容：反馈正文、反馈人与提交时间 */}
                          <div className="space-y-1.5 pl-6">
                            {r.details ? (
                              <p className="whitespace-pre-line text-sm leading-relaxed" style={{ color: 'var(--text)' }}>
                                {r.details}
                              </p>
                            ) : (
                              <p className="text-xs italic" style={{ color: 'var(--text-muted)' }}>
                                未填写补充说明
                              </p>
                            )}
                            <p className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                              反馈人：{r.reporterName} · 提交时间：{formatDateTimeShort(r.createdAt)}
                            </p>
                          </div>

                          {/* 底部处理区：紧凑输入框 + 通知反馈人勾选 + 处理并提交/忽略 */}
                          <div className="space-y-2.5 border-t pt-3 pl-6" style={{ borderColor: 'var(--border)' }}>
                            <input
                              type="text"
                              value={noteVal}
                              onChange={(e) => setReportNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                              placeholder="填写回复内容或处理备注..."
                              className="h-10 w-full rounded-[7px] border px-3 text-base sm:h-9 sm:text-sm"
                              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2.5">
                              <label
                                className={`inline-flex items-center gap-2 text-xs select-none ${hasReporterUser ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                <input
                                  type="checkbox"
                                  data-report-notify-checkbox="true"
                                  disabled={!hasReporterUser}
                                  checked={notifyChecked}
                                  onChange={(e) =>
                                    setReportNotifyMap((prev) => ({ ...prev, [r.id]: e.target.checked }))
                                  }
                                  className="h-4 w-4 shrink-0 accent-[var(--accent)]"
                                />
                                <span>
                                  同时发站内信通知反馈人
                                  {!hasReporterUser ? '（访客不可通知）' : ''}
                                </span>
                              </label>

                              <div className="flex shrink-0 items-center gap-2">
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() => void handleModerate('reports', r.id, 'dismiss', noteVal, false)}
                                  className="touch-manipulation inline-flex h-9 items-center justify-center rounded-[7px] border px-3.5 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
                                  style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--surface)' }}
                                >
                                  忽略
                                </button>
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() =>
                                    void handleModerate('reports', r.id, 'resolve', noteVal, notifyChecked)
                                  }
                                  className="touch-manipulation inline-flex h-9 items-center justify-center rounded-[7px] border px-3.5 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                                  style={{ backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                                >
                                  处理并提交
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )
              ) : (
                (() => {
                  const hist = (overview?.handledReports || []).filter((r) => r.status === reportViewTab)
                  if (hist.length === 0) {
                    return (
                      <p className="rounded-[8px] border p-5 text-sm" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)', backgroundColor: 'var(--surface)' }}>
                        暂无「{reportViewTab === 'resolved' ? '已处理' : '已忽略'}」历史举报记录。
                      </p>
                    )
                  }
                  return (
                    <div className="divide-y divide-[var(--border)] rounded-[10px] border" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                      {hist.map((r) => (
                        <div key={r.id} className="flex flex-col justify-between gap-2 p-4 @xl:flex-row @xl:items-center">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span
                                className="rounded-[4px] px-1.5 py-0.5 text-[11px] font-semibold"
                                style={
                                  r.status === 'resolved'
                                    ? { backgroundColor: 'var(--success-soft)', color: 'var(--success)' }
                                    : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-muted)' }
                                }
                              >
                                {r.status === 'resolved' ? '已处理' : '已忽略'}
                              </span>
                              <span className="font-medium" style={{ color: 'var(--text)' }}>
                                {getReportReasonLabel(r.reason, r.targetType, r.targetId)}
                              </span>
                              <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                {r.targetId === 0
                                  ? `全站留言 #${r.id}`
                                  : `${getReportTargetTypeLabel(r.targetType)} #${r.targetId}`}
                              </span>
                            </div>
                            {r.details && <p className="whitespace-pre-line text-xs" style={{ color: 'var(--text-secondary)' }}>用户反馈：{r.details}</p>}
                            {r.handledNote && (
                              <p className="text-xs font-medium" style={{ color: 'var(--text)' }}>
                                处理备注：{r.handledNote}
                              </p>
                            )}
                            <p className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              反馈人：{r.reporterName} · 提交于 {formatDateTimeShort(r.createdAt)} · 处理于 {formatDateTimeShort(r.updatedAt)}
                              {r.handledBy ? `（${r.handledBy}）` : ''}
                            </p>
                          </div>
                          <Link
                            prefetch={false}
                            href={r.targetAdminUrl || r.adminUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center text-xs font-medium underline-offset-4 hover:underline"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {r.targetAdminUrl ? '查看目标 ↗' : '查看记录 ↗'}
                          </Link>
                        </div>
                      ))}
                    </div>
                  )
                })()
              )}
            </section>
          )}

          {/* 子视图 B：投稿草稿 */}
          {moderationSubTab === 'drafts' && (
            <section className="space-y-3">
              {!overview || overview.drafts.length === 0 ? (
                <p className="rounded-[8px] border p-5 text-sm" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)', backgroundColor: 'var(--surface)' }}>
                  暂无待审核的视频、图集或文章草稿。
                </p>
              ) : (
                <div className="divide-y divide-[var(--border)] rounded-[10px] border" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                  {overview.drafts.map((item) => (
                    <div key={`${item.type}-${item.id}`} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-[4px] px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}>
                            {TYPE_LABEL_MAP[item.type]}
                          </span>
                          <span className="truncate text-sm font-medium" style={{ color: 'var(--text)' }}>
                            {item.title}
                          </span>
                        </div>
                        <p className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                          投稿人：{item.authorName} · {item.meta} · 提交于 {formatDateTimeShort(item.createdAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Link
                          prefetch={false}
                          href={item.adminUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-[6px] border px-2.5 py-1.5 text-xs hover:bg-[var(--surface-hover)]"
                          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                        >
                          详情
                        </Link>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleModerate(item.type, item.id, 'approve')}
                          className="rounded-[6px] border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                          style={{ backgroundColor: 'var(--success-soft)', borderColor: 'var(--success)', color: 'var(--success)' }}
                        >
                          通过发布
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => {
                            setRejectDraftTarget({ type: item.type, id: item.id })
                            setRejectDraftReason('')
                          }}
                          className="rounded-[6px] border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                          style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                        >
                          驳回
                        </button>
                      </div>
                      {rejectDraftTarget?.type === item.type && rejectDraftTarget?.id === item.id && (
                        <div
                          className="mt-2 flex w-full flex-wrap items-center gap-2 border-t pt-2.5"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <input
                            type="text"
                            value={rejectDraftReason}
                            onChange={(e) => setRejectDraftReason(e.target.value)}
                            placeholder="输入驳回原因（可选，将通知投稿作者）"
                            className="h-9 min-w-[200px] flex-1 rounded-[6px] border px-3 text-base sm:text-sm"
                            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                          />
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={async () => {
                              const r = rejectDraftReason
                              setRejectDraftTarget(null)
                              setRejectDraftReason('')
                              await handleModerate(item.type, item.id, 'reject', r)
                            }}
                            className="h-9 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-50"
                            style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                          >
                            确认驳回
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectDraftTarget(null)
                              setRejectDraftReason('')
                            }}
                            className="h-9 rounded-[6px] border px-3 text-xs"
                            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                          >
                            取消
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 子视图 C：待审评论 */}
          {moderationSubTab === 'comments' && (
            <section className="space-y-3">
              {overview && overview.pendingComments.length > 0 && (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedCommentIds((prev) =>
                        prev.length === overview.pendingComments.length
                          ? []
                          : overview.pendingComments.map((c) => c.id),
                      )
                    }
                    className="touch-manipulation min-h-8 rounded-[6px] border px-2.5 text-xs"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--surface)' }}
                  >
                    {selectedCommentIds.length === overview.pendingComments.length ? '取消全选' : '全选评论'}
                  </button>
                  {selectedCommentIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleBatchModerate('comments', selectedCommentIds, 'approve')}
                        className="touch-manipulation min-h-8 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-50"
                        style={{ backgroundColor: 'var(--success-soft)', borderColor: 'var(--success)', color: 'var(--success)' }}
                      >
                        批量通过 ({selectedCommentIds.length})
                      </button>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleBatchModerate('comments', selectedCommentIds, 'delete')}
                        className="touch-manipulation min-h-8 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-50"
                        style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                      >
                        批量删除 ({selectedCommentIds.length})
                      </button>
                    </>
                  )}
                </div>
              )}
              {!overview || overview.pendingComments.length === 0 ? (
                <p className="rounded-[8px] border p-5 text-sm" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)', backgroundColor: 'var(--surface)' }}>
                  暂无待审核评论。
                </p>
              ) : (
                <div className="divide-y divide-[var(--border)] rounded-[10px] border" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                  {overview.pendingComments.map((c) => {
                    const checked = selectedCommentIds.includes(c.id)
                    return (
                      <div key={c.id} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 items-start gap-3">
                          <input
                            type="checkbox"
                            aria-label={`勾选评论 #${c.id}`}
                            checked={checked}
                            onChange={() =>
                              setSelectedCommentIds((prev) =>
                                prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                              )
                            }
                            className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
                          />
                          <div className="min-w-0 space-y-1">
                            <p className="text-sm" style={{ color: 'var(--text)' }}>{c.content}</p>
                            <p className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                              用户：{c.authorName} · 目标：{TYPE_LABEL_MAP[c.targetType] || c.targetType}#{c.targetId} · 提交于 {formatDateTimeShort(c.createdAt)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleModerate('comments', c.id, 'approve')}
                            className="touch-manipulation min-h-9 rounded-[6px] border px-3 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                            style={{ backgroundColor: 'var(--success-soft)', borderColor: 'var(--success)', color: 'var(--success)' }}
                          >
                            通过
                          </button>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleModerate('comments', c.id, 'delete')}
                            className="touch-manipulation min-h-9 rounded-[6px] border px-3 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                            style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                          >
                            删除
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Tab 2: 批量发布（导入去重策略 + 图集整包/压缩包/服务器本地后台导入 + 视频批量导入） */}
      {activeTab === 'bulk' && (
        <div className="space-y-6">
          {/* 批量导入去重策略（从孤儿清理归位至批量发布） */}
          <div
            className="flex flex-col justify-between gap-3 rounded-[8px] border p-4 @2xl:flex-row @2xl:items-center"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                批量导入去重策略
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                控制图集与视频批量导入遇到同名内容时的处理方式，保存后即时生效。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="批量导入去重策略"
                value={imgCfg.bulkImportDuplicateStrategy}
                onChange={(e) =>
                  setImgCfg((prev) => ({
                    ...prev,
                    bulkImportDuplicateStrategy: e.target.value === 'overwrite' ? 'overwrite' : 'skip',
                  }))
                }
                className="h-10 min-w-[200px] rounded-[6px] border px-3 text-base sm:text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
              >
                <option value="skip">跳过已存在内容（默认安全）</option>
                <option value="overwrite">覆盖更新同名内容</option>
              </select>
              <button
                type="button"
                disabled={busyKey === 'save-img-cfg'}
                onClick={() => void handleSaveImageSettings()}
                className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] px-4 text-xs font-medium disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busyKey === 'save-img-cfg' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                保存策略
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 items-stretch gap-6 @4xl:grid-cols-2">
            {/* 图集整包上传 / 服务器导入 */}
            <form
              onSubmit={handleBulkGallerySubmit}
              className="@container flex h-full flex-col gap-4 rounded-[8px] border p-5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Images className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                  <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                    图集整包后台导入
                  </h2>
                </div>

                {/* 来源切换：手机电脑上传 vs 服务器本地目录 */}
                <div
                  className="inline-flex rounded-[6px] border p-0.5 text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
                >
                  <button
                    type="button"
                    onClick={() => setGallerySourceMode('upload')}
                    className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded-[5px] px-3 py-1.5 transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] sm:min-h-[36px] sm:px-3"
                    style={
                      gallerySourceMode === 'upload'
                        ? {
                            backgroundColor: 'var(--surface)',
                            color: 'var(--text)',
                            fontWeight: 600,
                            border: '1px solid var(--border-strong)',
                            boxShadow: 'var(--shadow-xs)',
                          }
                        : {
                            backgroundColor: 'transparent',
                            color: 'var(--text-secondary)',
                            fontWeight: 500,
                            border: '1px solid transparent',
                          }
                    }
                  >
                    <Upload className="h-3.5 w-3.5" />
                    本地上传
                  </button>
                  <button
                    type="button"
                    onClick={() => setGallerySourceMode('server')}
                    className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded-[5px] px-3 py-1.5 transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] sm:min-h-[36px] sm:px-3"
                    style={
                      gallerySourceMode === 'server'
                        ? {
                            backgroundColor: 'var(--surface)',
                            color: 'var(--text)',
                            fontWeight: 600,
                            border: '1px solid var(--border-strong)',
                            boxShadow: 'var(--shadow-xs)',
                          }
                        : {
                            backgroundColor: 'transparent',
                            color: 'var(--text-secondary)',
                            fontWeight: 500,
                            border: '1px solid transparent',
                          }
                    }
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    服务器文件
                  </button>
                </div>
              </div>

              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {gallerySourceMode === 'upload'
                  ? '支持不限数量与体积的多图或压缩包（.zip / .tar.gz / .tgz / .tar / .7z / .rar）。文件传到服务器后立即转入后台异步解压与入库，传输进度达到 100% 后即可关闭浏览器或锁屏。'
                  : '直接选择服务器导入目录中的压缩包、整个文件夹或图片，点击即刻进入后台队列，无需经过浏览器上传，可随时关闭页面。'}
              </p>

              <input
                type="text"
                required
                placeholder="图集标题（必填）"
                value={galleryTitle}
                onChange={(e) => setGalleryTitle(e.target.value)}
                className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-sm"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
              />

              <input
                type="text"
                placeholder="出镜模特（选填，留空则自动按标签归类）"
                value={galleryModelName}
                onChange={(e) => setGalleryModelName(e.target.value)}
                maxLength={60}
                className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-sm"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
              />

              <textarea
                rows={2}
                placeholder="图集简介（选填）"
                value={galleryDesc}
                onChange={(e) => setGalleryDesc(e.target.value)}
                className="w-full rounded-[6px] border p-3 text-base sm:text-sm"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
              />

              <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
                <select
                  aria-label="图集类型"
                  value={galleryType}
                  onChange={(e) => setGalleryType(e.target.value as 'portrait' | 'photo')}
                  className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  <option value="portrait">人像图集（3:4 竖图）</option>
                  <option value="photo">精选图集（4:3 横图）</option>
                </select>

                <select
                  aria-label="图集访问权限"
                  value={galleryLevel}
                  onChange={(e) => setGalleryLevel(e.target.value as 'public' | 'login' | 'vip')}
                  className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  <option value="public">完全公开</option>
                  <option value="login">登录后可见</option>
                  <option value="vip">VIP 专属</option>
                </select>

                <select
                  aria-label="图集所属分类"
                  value={galleryCat}
                  onChange={(e) => setGalleryCat(e.target.value)}
                  className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  <option value="">不选分类</option>
                  {(overview?.categories || []).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>

                <select
                  aria-label="图集导入后状态"
                  value={galleryStatus}
                  onChange={(e) => setGalleryStatus(e.target.value as 'published' | 'draft')}
                  className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  <option value="published">导入后直接发布</option>
                  <option value="draft">导入后存为草稿</option>
                </select>
              </div>

              {galleryLevel !== 'public' && (
                <div className="flex items-center gap-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <span>免费预览张数：</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={galleryPreview}
                    onChange={(e) => setGalleryPreview(e.target.value)}
                    className="h-8 w-20 rounded-[6px] border px-2 text-base sm:text-sm"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                  />
                </div>
              )}

              {gallerySourceMode === 'upload' ? (
                <div className="space-y-2.5">
                  <FileDropPicker
                    files={galleryFiles}
                    onChange={setGalleryFiles}
                    accept="image/jpeg,image/png,image/webp,image/gif,image/avif,.zip,.tar,.tar.gz,.tgz,.7z,.rar"
                    multiple
                    disabled={busyKey === 'bulk-gallery'}
                    buttonLabel="选择图片或压缩包"
                    emptyHint="点击选择或拖拽文件至此处，支持多图及 .zip / .tar.gz / .tgz / .7z / .rar"
                  />
                  {uploadPercent !== null && (
                    <div className="space-y-1 pt-1 text-left">
                      <div className="flex justify-between text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        <span>{uploadPercent < 100 ? '正在上传至服务器，传完后即可关闭页面...' : '文件已传完，正在加入后台队列...'}</span>
                        <span className="tabular-nums font-medium">{uploadPercent}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                        <div
                          className="h-full transition-[width] duration-200"
                          style={{ width: `${uploadPercent}%`, backgroundColor: 'var(--accent)' }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3 rounded-[6px] border p-3.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span style={{ color: 'var(--text-muted)' }}>当前导入目录：</span>
                      <code className="break-all font-mono" style={{ color: 'var(--text)' }}>
                        imports{serverCurrentDir ? `/${serverCurrentDir}` : ''}
                      </code>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {serverParentDir !== null && (
                        <button
                          type="button"
                          onClick={() => void loadServerFiles(serverParentDir)}
                          className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded border px-3 text-xs hover:bg-[var(--surface-hover)] sm:min-h-9 sm:px-2.5 sm:text-[11px]"
                          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                        >
                          <FolderUp className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                          上级
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void loadServerFiles(serverCurrentDir)}
                        disabled={loadingServerFiles}
                        className="touch-manipulation inline-flex min-h-[40px] items-center gap-1 rounded border px-3 text-xs hover:bg-[var(--surface-hover)] sm:min-h-9 sm:px-2.5 sm:text-[11px]"
                        style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                      >
                        <RefreshCw className={`h-3.5 w-3.5 sm:h-3 sm:w-3 ${loadingServerFiles ? 'animate-spin' : ''}`} />
                        刷新
                      </button>
                    </div>
                  </div>

                  {serverFiles.length === 0 ? (
                    <p className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                      该目录暂无压缩包或图片。请将 .zip / .tar.gz 或图片文件夹上传到服务器的 <code className="font-mono">imports/</code> 目录后点击刷新。
                    </p>
                  ) : (
                    <div className="max-h-56 divide-y divide-[var(--border)] overflow-y-auto rounded border" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                      {serverFiles.map((item) => {
                        const checked = selectedServerPaths.includes(item.relPath)
                        return (
                          <div key={item.relPath} className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs">
                            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleServerPath(item.relPath)}
                              />
                              {item.kind === 'folder' ? (
                                <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--warning)' }} />
                              ) : item.kind === 'archive' ? (
                                <Archive className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                              ) : (
                                <ImageIcon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--success)' }} />
                              )}
                              <span className="truncate" style={{ color: 'var(--text)' }}>{item.name}</span>
                            </label>
                            <div className="flex shrink-0 items-center gap-2">
                              {item.kind !== 'folder' && (
                                <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                  {formatBytes(item.size)}
                                </span>
                              )}
                              {item.kind === 'folder' && (
                                <button
                                  type="button"
                                  onClick={() => void loadServerFiles(item.relPath)}
                                  className="touch-manipulation inline-flex min-h-[36px] items-center rounded border px-2.5 text-xs hover:bg-[var(--surface-hover)] sm:min-h-8 sm:text-[11px]"
                                  style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                                >
                                  打开
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>
                      已勾选 <strong>{selectedServerPaths.length}</strong> 项
                      {selectedServerPaths.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedServerPaths([])}
                          className="ml-2 underline opacity-80 hover:opacity-100"
                        >
                          清空
                        </button>
                      )}
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                      <input
                        type="checkbox"
                        checked={deleteSourceAfterImport}
                        onChange={(e) => setDeleteSourceAfterImport(e.target.checked)}
                      />
                      <span>导入成功后删除服务器源文件</span>
                    </label>
                  </div>
                </div>
              )}

              <div className="mt-auto flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={busyKey === 'bulk-gallery'}
                  className="touch-manipulation inline-flex h-10 w-full items-center justify-center gap-2 rounded-[6px] px-5 text-xs font-medium disabled:opacity-50 sm:w-auto"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {busyKey === 'bulk-gallery' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  {busyKey === 'bulk-gallery'
                    ? gallerySourceMode === 'upload'
                      ? `正在上传 (${uploadPercent ?? 0}%)...`
                      : '正在提交后台任务...'
                    : gallerySourceMode === 'upload'
                      ? '上传并交由后台解压入库'
                      : '立即提交后台导入'}
                </button>
              </div>
            </form>

            {/* 视频批量导入（含格式校验预览 dry-run） */}
            <form
              onSubmit={handleBulkVideoSubmit}
              className="@container flex h-full flex-col gap-4 rounded-[8px] border p-5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Film className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                  <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                    视频批量导入（每次最多 50 条）
                  </h2>
                </div>
                {videoDryRun.rows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowVideoPreview((v) => !v)}
                    className="touch-manipulation inline-flex min-h-8 items-center gap-1 rounded-[5px] border px-2.5 text-[11px] font-medium hover:bg-[var(--surface-hover)]"
                    style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                  >
                    <span>{showVideoPreview ? '收起校验预览' : `格式校验预览 (${videoDryRun.rows.length})`}</span>
                  </button>
                )}
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                每行一条，用竖线 <code className="font-mono">|</code> 分隔：
                <br />
                <code className="font-mono">标题 | 播放地址(.m3u8/.mp4) | 时长(选填) | 清晰度(4K/1080P/720P/HDR) | 简介(选填)</code>
              </p>

              <textarea
                rows={9}
                required
                placeholder={'示例一 | https://cdn.example.com/v1.m3u8 | 12:35 | 4K | 幕后花絮\n示例二 | https://cdn.example.com/v2.mp4 | 08:20 | 1080P'}
                value={videoLines}
                onChange={(e) => setVideoLines(e.target.value)}
                className="w-full rounded-[6px] border p-3 font-mono text-base sm:text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
              />

              {/* 实时格式校验（dry-run）摘要与明细 */}
              {videoDryRun.rows.length > 0 && (
                <div
                  className="space-y-2 rounded-[6px] border p-3 text-xs"
                  style={{
                    borderColor: videoDryRun.errorCount > 0 ? 'var(--danger-border)' : 'var(--border)',
                    backgroundColor: videoDryRun.errorCount > 0 ? 'var(--danger-soft)' : 'var(--surface-subtle)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="tabular-nums flex flex-wrap items-center gap-2">
                      <span style={{ color: 'var(--text)' }}>
                        已识别 <strong>{videoDryRun.rows.length}</strong> 行
                      </span>
                      <span style={{ color: 'var(--success)' }}>有效 {videoDryRun.validCount} 条</span>
                      {videoDryRun.errorCount > 0 && (
                        <span style={{ color: 'var(--danger)' }}>格式异常 {videoDryRun.errorCount} 条</span>
                      )}
                      {videoDryRun.dupCount > 0 && (
                        <span style={{ color: 'var(--warning)' }}>批内重名 {videoDryRun.dupCount} 条</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {videoDryRun.errorCount > 0 && videoDryRun.validCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const kept = videoDryRun.rows
                              .filter((r) => r.errors.length === 0)
                              .map((r) => r.raw)
                              .join('\n')
                            setVideoLines(kept)
                            showMsg('ok', `已剔除 ${videoDryRun.errorCount} 条格式异常行，保留 ${videoDryRun.validCount} 条有效数据`)
                          }}
                          className="touch-manipulation rounded-[5px] border px-2 py-1 text-[11px] font-medium"
                          style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                        >
                          仅保留有效行
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowVideoPreview((v) => !v)}
                        className="text-[11px] underline underline-offset-2"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {showVideoPreview ? '收起' : '查看每行校验'}
                      </button>
                    </div>
                  </div>

                  {(showVideoPreview || videoDryRun.errorCount > 0) && (
                    <div
                      className="max-h-44 divide-y divide-[var(--border)] overflow-y-auto rounded-[5px] border text-[11px]"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                    >
                      {(showVideoPreview ? videoDryRun.rows : videoDryRun.rows.filter((r) => r.errors.length > 0 || r.warnings.length > 0)).map((row) => (
                        <div key={row.lineNo} className="space-y-0.5 px-2.5 py-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="truncate font-medium" style={{ color: 'var(--text)' }}>
                              <span className="tabular-nums mr-1.5" style={{ color: 'var(--text-muted)' }}>
                                L{row.lineNo}
                              </span>
                              {row.title || '（未填标题）'}
                            </span>
                            <span
                              className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                              style={
                                row.errors.length > 0
                                  ? { backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }
                                  : row.warnings.length > 0
                                    ? { backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }
                                    : { backgroundColor: 'var(--success-soft)', color: 'var(--success)' }
                              }
                            >
                              {row.errors.length > 0 ? '格式错误' : row.warnings.length > 0 ? '需注意' : `${row.quality} · 通过`}
                            </span>
                          </div>
                          {(row.errors.length > 0 || row.warnings.length > 0) && (
                            <p style={{ color: row.errors.length > 0 ? 'var(--danger)' : 'var(--warning)' }}>
                              {[...row.errors, ...row.warnings].join('；')}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <input
                type="text"
                placeholder="出镜模特（选填，应用于本批导入视频）"
                value={videoModelName}
                onChange={(e) => setVideoModelName(e.target.value)}
                maxLength={60}
                className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-sm"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
              />

              <div className="grid grid-cols-1 gap-2.5 @md:grid-cols-3">
                <select
                  aria-label="视频访问权限"
                  value={videoLevel}
                  onChange={(e) => setVideoLevel(e.target.value as 'public' | 'login' | 'vip')}
                  className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base sm:h-10 sm:text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  <option value="public">完全公开</option>
                  <option value="login">登录后看</option>
                  <option value="vip">VIP 专属</option>
                </select>

                <select
                  aria-label="视频所属分类"
                  value={videoCat}
                  onChange={(e) => setVideoCat(e.target.value)}
                  className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base sm:h-10 sm:text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  <option value="">不选分类</option>
                  {(overview?.categories || []).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>

                <select
                  aria-label="视频导入后状态"
                  value={videoStatus}
                  onChange={(e) => setVideoStatus(e.target.value as 'published' | 'draft')}
                  className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base sm:h-10 sm:text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  <option value="published">直接发布</option>
                  <option value="draft">存为草稿</option>
                </select>
              </div>

              <div className="mt-auto flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={busyKey === 'bulk-videos' || (videoDryRun.rows.length > 0 && videoDryRun.validCount === 0)}
                  className="touch-manipulation inline-flex h-10 w-full items-center justify-center gap-2 rounded-[6px] px-5 text-xs font-medium disabled:opacity-50 sm:w-auto"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {busyKey === 'bulk-videos' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Film className="h-4 w-4" />}
                  {busyKey === 'bulk-videos'
                    ? '正在批量导入...'
                    : videoDryRun.validCount > 0
                      ? `开始导入（预计 ${videoDryRun.validCount} 条有效）`
                      : '开始批量导入视频'}
                </button>
              </div>
            </form>
          </div>

          {/* 后台导入任务进度面板 */}
          <div
            className="space-y-3 rounded-[6px] border p-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                  后台解压与导入任务队列 ({importJobs.length})
                </h3>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  任务在服务器后台自动串行执行，关闭浏览器不会中断；完成后会自动发送站内通知与推送提醒。
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadImportJobs()}
                className="touch-manipulation inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-[6px] border px-3 text-xs hover:bg-[var(--surface-hover)] sm:min-h-8"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${hasActiveImportJob ? 'animate-spin' : ''}`} />
                刷新进度
              </button>
            </div>

            {importJobs.length === 0 ? (
              <p className="rounded-[6px] border p-4 text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                暂无后台导入任务记录。
              </p>
            ) : (
              <div className="divide-y divide-[var(--border)] rounded-[6px] border" style={{ borderColor: 'var(--border)' }}>
                {importJobs.map((job) => {
                  const pct =
                    job.status === 'completed'
                      ? 100
                      : job.totalImages > 0
                        ? Math.round((job.processedImages / job.totalImages) * 100)
                        : job.status === 'extracting'
                          ? 15
                          : 5
                  return (
                    <div key={job.id} className="space-y-2 p-3.5">
                      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="rounded px-2 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor:
                                job.status === 'completed'
                                  ? 'var(--success-soft)'
                                  : job.status === 'failed'
                                    ? 'var(--danger-soft)'
                                    : 'var(--surface-muted)',
                              color:
                                job.status === 'completed'
                                  ? 'var(--success)'
                                  : job.status === 'failed'
                                    ? 'var(--danger)'
                                    : 'var(--text)',
                            }}
                          >
                            {job.status === 'queued'
                              ? '排队中'
                              : job.status === 'extracting'
                                ? '解压中'
                                : job.status === 'importing'
                                  ? '入库中'
                                  : job.status === 'completed'
                                    ? '已完成'
                                    : '失败'}
                          </span>
                          <span className="rounded border px-1.5 py-0.5 text-[11px]" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                            {job.source === 'server' ? '服务器本地' : '浏览器上传'}
                          </span>
                          <span className="text-sm font-medium" style={{ color: 'var(--text)' }}>
                            {job.title}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {job.status === 'failed' && job.canRetry && (
                            <button
                              type="button"
                              disabled={busyKey === `retry-job:${job.id}`}
                              onClick={() => void handleRetryImportJob(job.id)}
                              className="inline-flex min-h-8 items-center gap-1 rounded border px-2.5 py-1 text-xs transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
                              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                            >
                              {busyKey === `retry-job:${job.id}` ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5" />
                              )}
                              重试任务
                            </button>
                          )}
                          {job.viewUrl && (
                            <Link
                              prefetch={false}
                              href={job.viewUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded border px-2.5 py-1 text-xs hover:bg-[var(--surface-hover)]"
                              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                            >
                              查看前台
                            </Link>
                          )}
                          {job.adminUrl && (
                            <Link
                              prefetch={false}
                              href={job.adminUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded border px-2.5 py-1 text-xs hover:bg-[var(--surface-hover)]"
                              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                            >
                              编辑后台
                            </Link>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                        <span>{job.error ? `错误：${job.error}` : job.stageText}</span>
                        {job.totalImages > 0 && (
                          <span className="tabular-nums">
                            {job.processedImages} / {job.totalImages} 张 ({pct}%)
                          </span>
                        )}
                      </div>

                      {job.status !== 'failed' && (
                        <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                          <div
                            className="h-full transition-[width] duration-200"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: job.status === 'completed' ? 'var(--success)' : 'var(--accent)',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: 卡密与 VIP 管理 */}
      {activeTab === 'vip' && (
        <div className="grid grid-cols-1 items-start gap-6 @4xl:grid-cols-2">
          <form
            onSubmit={handleGenerateCodes}
            className="space-y-4 rounded-[10px] border p-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
              批量生成 VIP 兑换码
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>数量（1-50）</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={codeCount}
                  onChange={(e) => setCodeCount(e.target.value)}
                  className="tabular-nums h-11 w-full rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>有效天数（0 为永久）</label>
                <input
                  type="number"
                  min={0}
                  max={3650}
                  value={codeDays}
                  onChange={(e) => setCodeDays(e.target.value)}
                  className="tabular-nums h-11 w-full rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>批次备注（建议按渠道与月份命名）</label>
              <input
                type="text"
                placeholder="如：2026-12-发卡网月卡（便于导出与按批次作废）"
                value={codeNote}
                onChange={(e) => setCodeNote(e.target.value)}
                className="h-11 w-full rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
              />
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={busyKey === 'gen-codes'}
                className="touch-manipulation inline-flex h-10 w-full items-center justify-center gap-2 rounded-[6px] px-5 text-xs font-medium disabled:opacity-50 sm:w-auto"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busyKey === 'gen-codes' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ticket className="h-4 w-4" />}
                立即生成卡密
              </button>
            </div>

            {generatedCodes.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span style={{ color: 'var(--text-secondary)' }}>本次已生成 {generatedCodes.length} 张：</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <CopyButton
                      size="sm"
                      text={generatedCodes.join('\n')}
                      label="一键复制全部"
                      copiedLabel="已复制全部"
                      onCopied={() => showMsg('ok', `已复制全部 ${generatedCodes.length} 张卡密`)}
                      onError={(msg) => showMsg('err', msg)}
                    />
                    <CopyButton
                      size="sm"
                      label="仅复制未用"
                      copiedLabel="已复制未用"
                      getText={async () => {
                        const res = await fetch('/site-api/admin/redeem-codes/manage?status=unused&format=json', { cache: 'no-store' })
                        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; items?: Array<{ code: string }> }
                        if (!res.ok || !data.ok || !Array.isArray(data.items)) {
                          return generatedCodes.join('\n')
                        }
                        const unusedSet = new Set(data.items.map((i) => i.code))
                        const unusedGenerated = generatedCodes.filter((c) => unusedSet.has(c))
                        return unusedGenerated.join('\n')
                      }}
                      onCopied={(txt) => showMsg('ok', `已复制本次生成中 ${txt.split('\n').length} 张未用卡密`)}
                      onError={(msg) => showMsg('err', msg)}
                    />
                  </div>
                </div>
                <div
                  className="max-h-60 divide-y divide-[var(--border)] overflow-y-auto rounded-[6px] border"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
                >
                  {generatedCodes.map((code) => (
                    <div key={code} className="flex items-center justify-between gap-2 px-3 py-2">
                      <code className="min-w-0 truncate font-mono text-xs font-medium" style={{ color: 'var(--text)' }}>
                        {code}
                      </code>
                      <CopyButton
                        size="xs"
                        text={code}
                        label="复制"
                        copiedLabel="已复制"
                        onError={(msg) => showMsg('err', msg)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>

          <div className="space-y-5">
            {/* 独立卡片 1：导出卡密 */}
            <div
              className="space-y-4 rounded-[10px] border p-5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            >
              <div>
                <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                  导出卡密
                </h2>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  按使用状态或批次备注筛选导出 CSV 表格或纯文本发卡文件。
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
                <select
                  aria-label="导出卡密状态筛选"
                  value={exportStatus}
                  onChange={(e) => setExportStatus(e.target.value)}
                  className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  <option value="unused">仅未使用</option>
                  <option value="used">仅已使用</option>
                  <option value="disabled">仅已作废</option>
                  <option value="all">全部状态</option>
                </select>
                <input
                  type="text"
                  placeholder="按备注关键字筛选（选填）"
                  value={exportNote}
                  onChange={(e) => setExportNote(e.target.value)}
                  className="h-11 w-full rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
              </div>
              <div className="flex flex-wrap gap-2.5">
                <a
                  href={exportUrl('csv')}
                  className="touch-manipulation inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium hover:bg-[var(--surface-hover)] sm:min-h-10"
                  style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  导出 CSV 表格
                </a>
                <a
                  href={exportUrl('txt')}
                  className="touch-manipulation inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium hover:bg-[var(--surface-hover)] sm:min-h-10"
                  style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  导出纯文本 TXT
                </a>
              </div>
            </div>

            {/* 独立卡片 2：按批次下拉作废未用卡密 */}
            <form
              onSubmit={handleDisableBatch}
              className="space-y-3 rounded-[10px] border p-5"
              style={{ borderColor: 'var(--danger-border)', backgroundColor: 'var(--surface)' }}
            >
              <div>
                <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                  按批次批量作废未用卡密
                </h2>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  从已有批次下拉选择，仅停用该批次尚未兑换的卡密，不影响已兑换用户。
                </p>
              </div>
              <div className="flex flex-col gap-2 @sm:flex-row">
                <select
                  aria-label="选择要作废的卡密批次"
                  value={disableBatchNote}
                  onChange={(e) => {
                    setDisableBatchNote(e.target.value)
                    setConfirmDisableBatch(false)
                  }}
                  className="h-11 min-w-0 flex-1 rounded-[6px] border px-3 text-base sm:h-10 sm:text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                >
                  <option value="">
                    {redeemBatches.filter((b) => b.unused > 0).length > 0
                      ? '请选择包含未用卡密的批次...'
                      : '当前没有可作废的未用批次'}
                  </option>
                  {redeemBatches
                    .filter((b) => b.unused > 0)
                    .map((b) => (
                      <option
                        key={b.batch}
                        value={b.batch === '未分组批次' ? '__ungrouped__' : b.batch}
                      >
                        {b.batch}（剩余 {b.unused} 张未用 / 共 {b.total} 张）
                      </option>
                    ))}
                </select>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="submit"
                    disabled={busyKey === 'disable-batch' || !disableBatchNote}
                    className="touch-manipulation min-h-[44px] flex-1 rounded-[6px] border px-4 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-45 sm:min-h-10 @sm:flex-initial"
                    style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                  >
                    {confirmDisableBatch ? '确认作废该批次' : '批量作废'}
                  </button>
                  {confirmDisableBatch && (
                    <button
                      type="button"
                      onClick={() => setConfirmDisableBatch(false)}
                      className="touch-manipulation min-h-[44px] rounded-[6px] border px-3 text-xs sm:min-h-10"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                    >
                      取消
                    </button>
                  )}
                </div>
              </div>
            </form>

            {/* 独立卡片 3：手动给用户开通 / 延期 VIP（带天数标签、快捷档位与备注） */}
            <form
              onSubmit={handleGrantVip}
              className="space-y-3.5 rounded-[10px] border p-5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            >
              <div className="flex items-center gap-2">
                <Crown className="h-4 w-4" style={{ color: 'var(--vip-text)' }} />
                <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                  手动给用户开通 / 延期 VIP
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-3 @sm:grid-cols-3">
                <div className="space-y-1 @sm:col-span-2">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    用户注册邮箱
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="user@example.com"
                    value={grantEmail}
                    onChange={(e) => setGrantEmail(e.target.value)}
                    className="h-11 w-full rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    赠送天数（0=永久）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={3650}
                    value={grantDays}
                    onChange={(e) => setGrantDays(e.target.value)}
                    className="tabular-nums h-11 w-full rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { label: '7 天', days: '7' },
                  { label: '30 天', days: '30' },
                  { label: '90 天', days: '90' },
                  { label: '365 天', days: '365' },
                  { label: '永久 VIP', days: '0' },
                ].map((preset) => (
                  <button
                    key={preset.days}
                    type="button"
                    onClick={() => setGrantDays(preset.days)}
                    className="touch-manipulation min-h-8 rounded-[5px] border px-2.5 text-[11px] font-medium transition-colors"
                    style={
                      grantDays === preset.days
                        ? { backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }
                        : { backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                    }
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  开通原因 / 备注（选填，将写入站内通知与操作日志）
                </label>
                <input
                  type="text"
                  maxLength={120}
                  placeholder="例如：线下转账补单 / 活动奖励 / 创作者激励"
                  value={grantNote}
                  onChange={(e) => setGrantNote(e.target.value)}
                  className="h-11 w-full rounded-[6px] border px-3 text-base sm:h-10 sm:text-sm"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
              </div>
              <button
                type="submit"
                disabled={busyKey === 'grant-vip'}
                className="touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-4 text-xs font-medium disabled:opacity-50 sm:min-h-10"
                style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                确认赠送并通知用户
              </button>
            </form>
          </div>

          <AdminRedeemBatchesPanel
            onMessage={showMsg}
            refreshKey={redeemRefreshKey}
            onBatchesLoaded={setRedeemBatches}
          />
        </div>
      )}

      {/* Tab 4: 维护巡检（图片与存储 / 死链测活 / 例行清理） */}
      {activeTab === 'inspect' && (
        <div className="space-y-5">
          {/* 服务健康检查与系统指标概览 */}
          <div
            className="space-y-3 rounded-[10px] border p-4 sm:p-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
                  <Activity className="h-4 w-4 shrink-0" />
                  服务健康检查
                </span>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor:
                      healthInfo.ok === true
                        ? 'var(--success-soft)'
                        : healthInfo.ok === false
                          ? 'var(--danger-soft)'
                          : 'var(--surface-subtle)',
                    color:
                      healthInfo.ok === true
                        ? 'var(--success)'
                        : healthInfo.ok === false
                          ? 'var(--danger)'
                          : 'var(--text-muted)',
                  }}
                >
                  {healthInfo.loading
                    ? '检测中...'
                    : healthInfo.ok === true
                      ? '运行正常'
                      : healthInfo.ok === false
                        ? `异常 (${healthInfo.status || 'error'})`
                        : '待检测'}
                </span>
                {healthInfo.checkedAt ? (
                  <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {healthInfo.checkedAt}
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="maintenance-revalidate-btn"
                  disabled={busyKey === 'revalidate-cache'}
                  onClick={() => void handleRevalidateCache()}
                  className="touch-manipulation inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-2.5 text-xs font-medium hover:bg-[var(--surface-hover)] disabled:opacity-50"
                  style={{ borderColor: 'var(--border)', color: 'var(--text)', backgroundColor: 'var(--surface)' }}
                >
                  {busyKey === 'revalidate-cache' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  <span>刷新缓存</span>
                </button>
                <button
                  type="button"
                  disabled={healthInfo.loading || busyKey === 'check-maintenance'}
                  onClick={() => {
                    void checkSystemHealth()
                    void handleLoadMaintenance(true)
                  }}
                  className="touch-manipulation inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-2.5 text-xs font-medium hover:bg-[var(--surface-hover)] disabled:opacity-50"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--surface)' }}
                >
                  <RefreshCw className={`h-3 w-3 ${healthInfo.loading ? 'animate-spin' : ''}`} />
                  <span>重新检查</span>
                </button>
              </div>
            </div>

            {maintenanceStats?.systemMetrics ? (
              <div
                data-testid="maintenance-system-metrics"
                className="grid grid-cols-1 gap-2.5 border-t pt-3 sm:grid-cols-3"
                style={{ borderColor: 'var(--border)' }}
              >
                <div
                  className="rounded-[8px] border px-3.5 py-2.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)' }}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <span>磁盘占用</span>
                    {maintenanceStats.systemMetrics.disk ? (
                      <span className="tabular-nums font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {maintenanceStats.systemMetrics.disk.usedPercent}%
                      </span>
                    ) : null}
                  </div>
                  <div className="tabular-nums mt-1 text-xs font-semibold" style={{ color: 'var(--text)' }}>
                    {maintenanceStats.systemMetrics.disk
                      ? `${formatBytes(maintenanceStats.systemMetrics.disk.usedBytes)} / ${formatBytes(maintenanceStats.systemMetrics.disk.totalBytes)}`
                      : '不可用'}
                  </div>
                  {maintenanceStats.systemMetrics.disk ? (
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-muted)' }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${maintenanceStats.systemMetrics.disk.usedPercent}%`,
                          backgroundColor:
                            maintenanceStats.systemMetrics.disk.usedPercent >= 85
                              ? 'var(--danger)'
                              : maintenanceStats.systemMetrics.disk.usedPercent >= 70
                                ? 'var(--warning)'
                                : 'var(--accent)',
                        }}
                      />
                    </div>
                  ) : null}
                </div>

                <div
                  className="rounded-[8px] border px-3.5 py-2.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)' }}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <span>内存占用</span>
                    <span className="tabular-nums font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {maintenanceStats.systemMetrics.memory.usedPercent}%
                    </span>
                  </div>
                  <div className="tabular-nums mt-1 text-xs font-semibold" style={{ color: 'var(--text)' }}>
                    {formatBytes(maintenanceStats.systemMetrics.memory.usedBytes)} / {formatBytes(maintenanceStats.systemMetrics.memory.totalBytes)}
                    <span className="ml-1.5 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                      · 进程 {formatBytes(maintenanceStats.systemMetrics.memory.rssBytes)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-muted)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${maintenanceStats.systemMetrics.memory.usedPercent}%`,
                        backgroundColor:
                          maintenanceStats.systemMetrics.memory.usedPercent >= 85
                            ? 'var(--danger)'
                            : maintenanceStats.systemMetrics.memory.usedPercent >= 75
                              ? 'var(--warning)'
                              : 'var(--accent)',
                      }}
                    />
                  </div>
                </div>

                <div
                  className="rounded-[8px] border px-3.5 py-2.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)' }}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <span>运行时长</span>
                    <Clock className="h-3 w-3 shrink-0" />
                  </div>
                  <div className="tabular-nums mt-1 text-xs font-semibold" style={{ color: 'var(--text)' }}>
                    {formatUptime(maintenanceStats.systemMetrics.uptimeSeconds)}
                  </div>
                  <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    当前应用进程持续运行
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <div
            role="tablist"
            aria-label="巡检与维护子模块"
            className="dc-no-scrollbar flex items-center gap-6 overflow-x-auto border-b"
            style={{ borderColor: 'var(--border)' }}
          >
            {(
              [
                { key: 'media', label: '图片与存储', icon: <HardDrive className="h-3.5 w-3.5 shrink-0" /> },
                { key: 'links', label: '死链测活', icon: <Link2 className="h-3.5 w-3.5 shrink-0" /> },
                { key: 'maintenance', label: '例行清理', icon: <Clock className="h-3.5 w-3.5 shrink-0" /> },
              ] as const
            ).map((sub) => {
              const active = inspectSubTab === sub.key
              return (
                <button
                  key={sub.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => switchInspectSub(sub.key)}
                  className="touch-manipulation relative inline-flex min-h-[42px] shrink-0 appearance-none items-center gap-1.5 whitespace-nowrap border-0 bg-transparent px-0 py-2 text-[13px] shadow-none transition-colors"
                  style={{
                    color: active ? 'var(--text)' : 'var(--text-muted)',
                    fontWeight: active ? 600 : 500,
                  }}
                >
                  {sub.icon}
                  <span>{sub.label}</span>
                  {active && (
                    <span
                      className="absolute inset-x-0 -bottom-px h-[2px] rounded-full"
                      style={{ backgroundColor: 'var(--accent)' }}
                    />
                  )}
                </button>
              )
            })}
          </div>

          {inspectSubTab === 'media' && (
        <div className="space-y-4">
          <div
            className="space-y-4 rounded-[10px] border p-4 sm:p-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-sm font-semibold sm:text-[15px]" style={{ color: 'var(--text)' }}>
                  <Wrench className="h-4 w-4 shrink-0" />
                  压缩参数设置
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-pretty" style={{ color: 'var(--text-muted)' }}>
                  控制单图上传、压缩包导入与历史大图压缩的画质和尺寸。
                </p>
              </div>
              <button
                type="button"
                disabled={busyKey === 'save-img-cfg'}
                onClick={() => void handleSaveImageSettings()}
                className="touch-manipulation inline-flex min-h-9 w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-4 text-xs font-medium disabled:opacity-50 sm:w-auto"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busyKey === 'save-img-cfg' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                保存设置
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <label className="block text-xs font-medium" style={{ color: 'var(--text)' }}>
                  最大长边像素（800 ~ 4096 px）
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={800}
                    max={4096}
                    step={100}
                    value={imgCfg.maxDimension}
                    onChange={(e) => setImgCfg((prev) => ({ ...prev, maxDimension: Number(e.target.value) || 2400 }))}
                    className="h-9 w-24 shrink-0 rounded-[6px] border px-2.5 text-base sm:text-xs"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)', color: 'var(--text)' }}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[1600, 1920, 2400, 3200].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setImgCfg((prev) => ({ ...prev, maxDimension: preset }))}
                        className="touch-manipulation min-h-8 rounded-[6px] border px-2.5 text-xs sm:min-h-7 sm:px-2 sm:text-[11px]"
                        style={{
                          borderColor: imgCfg.maxDimension === preset ? 'var(--accent)' : 'var(--border)',
                          backgroundColor: imgCfg.maxDimension === preset ? 'var(--surface-subtle)' : 'var(--surface)',
                          color: imgCfg.maxDimension === preset ? 'var(--text)' : 'var(--text-muted)',
                        }}
                      >
                        {preset}px
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="min-w-0 space-y-1.5">
                <label className="block text-xs font-medium" style={{ color: 'var(--text)' }}>
                  WebP 压缩画质：<strong className="tabular-nums">{imgCfg.webpQuality}%</strong>（推荐 75 ~ 82）
                </label>
                <input
                  type="range"
                  min={50}
                  max={95}
                  step={1}
                  value={imgCfg.webpQuality}
                  onChange={(e) => setImgCfg((prev) => ({ ...prev, webpQuality: Number(e.target.value) }))}
                  className="w-full accent-[var(--accent)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 pt-1 md:grid-cols-3">
              <label
                className="flex cursor-pointer items-start gap-2.5 rounded-[8px] border p-3 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)' }}
              >
                <input
                  type="checkbox"
                  checked={imgCfg.autoCompress}
                  onChange={(e) => setImgCfg((prev) => ({ ...prev, autoCompress: e.target.checked }))}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[var(--accent)]"
                />
                <span className="min-w-0">
                  <strong className="block" style={{ color: 'var(--text)' }}>上传自动压缩</strong>
                  <span style={{ color: 'var(--text-muted)' }}>关闭则原样保存上传文件</span>
                </span>
              </label>

              <label
                className="flex cursor-pointer items-start gap-2.5 rounded-[8px] border p-3 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)' }}
              >
                <input
                  type="checkbox"
                  checked={imgCfg.keepOriginal}
                  onChange={(e) => setImgCfg((prev) => ({ ...prev, keepOriginal: e.target.checked }))}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[var(--accent)]"
                />
                <span className="min-w-0">
                  <strong className="block" style={{ color: 'var(--text)' }}>保留未压缩原图</strong>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {imgCfg.keepOriginal
                      ? `开启：备份至 ${originalsDirHint || './media-originals'}`
                      : '关闭：不保留原图，最省硬盘'}
                  </span>
                </span>
              </label>

              <label
                className="flex cursor-pointer items-start gap-2.5 rounded-[8px] border p-3 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)' }}
              >
                <input
                  type="checkbox"
                  checked={imgCfg.deleteImportArchiveAfterSuccess}
                  onChange={(e) =>
                    setImgCfg((prev) => ({ ...prev, deleteImportArchiveAfterSuccess: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[var(--accent)]"
                />
                <span className="min-w-0">
                  <strong className="block" style={{ color: 'var(--text)' }}>导入后删源压缩包</strong>
                  <span style={{ color: 'var(--text-muted)' }}>控制服务器导入目录源文件清理</span>
                </span>
              </label>
            </div>
          </div>

          <div
            className="space-y-4 rounded-[10px] border p-4 sm:p-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-sm font-semibold sm:text-[15px]" style={{ color: 'var(--text)' }}>
                  <ImageIcon className="h-4 w-4 shrink-0" />
                  大图批量压缩
                </h2>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  扫描并批量压缩历史上已入库的超大原图，每次最多处理 20 张。
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <select
                  aria-label="大图扫描体积阈值"
                  value={compressMinKb}
                  onChange={(e) => {
                    setCompressMinKb(Number(e.target.value))
                    setCompressExcludeIds([])
                  }}
                  className="h-9 shrink-0 rounded-[6px] border px-2.5 text-base sm:text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)', color: 'var(--text)' }}
                >
                  <option value={300}>大于 300 KB</option>
                  <option value={500}>大于 500 KB</option>
                  <option value={1024}>大于 1 MB</option>
                  <option value={2048}>大于 2 MB</option>
                </select>
                <button
                  type="button"
                  disabled={busyKey === 'scan-compress'}
                  onClick={() => void handleScanOversized()}
                  className="touch-manipulation inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-3.5 text-xs font-medium disabled:opacity-50"
                  style={{ borderColor: 'var(--border)', color: 'var(--text)', backgroundColor: 'var(--surface)' }}
                >
                  {busyKey === 'scan-compress' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  扫描大图
                </button>
                <button
                  type="button"
                  disabled={
                    busyKey === 'run-compress' ||
                    !compressScan ||
                    compressScan.totalOversized === 0 ||
                    Boolean(compressScan.s3Enabled)
                  }
                  title={
                    !compressScan
                      ? '请先点击「扫描大图」检测可压缩图片'
                      : compressScan.s3Enabled
                        ? '当前已启用 S3/R2 对象存储，本地批量压缩不可用'
                        : compressScan.totalOversized === 0
                          ? '未扫出超过当前阈值的大图'
                          : '压缩本批最多 20 张本地大图'
                  }
                  onClick={() => void handleRunCompressBatch()}
                  className="touch-manipulation inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-4 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {busyKey === 'run-compress' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  批量压缩
                </button>
              </div>
            </div>

            {compressScan && (
              <div className="space-y-2">
                {compressScan.s3Enabled && (
                  <div
                    className="rounded-[6px] border px-3 py-2 text-xs"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)', color: 'var(--text-secondary)' }}
                  >
                    提示：当前已启用 S3/R2 云存储，本地磁盘批量压缩工具不适用；新上传及批量导入的图片已在入库前自动压缩。
                  </div>
                )}
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  发现 <strong>{compressScan.totalOversized}</strong> 张超过 {compressScan.minKb} KB 的图片（合计约 {formatBytes(compressScan.totalBytes)}）
                  {compressExcludeIds.length > 0 && ` · 本轮已处理/跳过 ${compressExcludeIds.length} 张`}
                </div>
                {compressScan.items.length > 0 && (
                  <div className="max-h-48 overflow-y-auto rounded-[6px] border text-xs" style={{ borderColor: 'var(--border)' }}>
                    {compressScan.items.slice(0, 15).map((img) => (
                      <div
                        key={img.id}
                        className="flex items-center justify-between border-b px-3 py-1.5 last:border-b-0"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <span className="truncate pr-3" style={{ color: 'var(--text)' }}>
                          {img.filename}
                        </span>
                        <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {img.width && img.height ? `${img.width}×${img.height} · ` : ''}
                          {formatBytes(img.filesize)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div
            className="space-y-4 rounded-[10px] border p-4 sm:p-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-sm font-semibold sm:text-[15px]" style={{ color: 'var(--text)' }}>
                <Trash2 className="h-4 w-4 shrink-0" />
                孤儿文件清理
              </h2>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                比对视频、写真、文章、头像与横幅引用，定位未被引用的冗余媒体文件。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyKey === 'scan-orphans'}
                onClick={() => void handleScanOrphans()}
                className="touch-manipulation inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-4 text-xs font-medium disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busyKey === 'scan-orphans' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                开始扫描
              </button>
              {orphanData && orphanData.items.length > 0 && (
                confirmDeleteOrphans ? (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyKey === 'delete-orphans' || selectedOrphans.length === 0}
                      onClick={() => void handleDeleteOrphans(selectedOrphans)}
                      className="touch-manipulation inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-4 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      确认删除 ({selectedOrphans.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOrphans(false)}
                      className="touch-manipulation inline-flex min-h-9 items-center rounded-[6px] border px-3 text-xs"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                    >
                      取消
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyKey === 'delete-orphans' || selectedOrphans.length === 0}
                    onClick={() => setConfirmDeleteOrphans(true)}
                    className="touch-manipulation inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-4 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                    style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    清理已选 ({selectedOrphans.length})
                  </button>
                )
              )}
            </div>
          </div>

          {orphanData && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span>
                  共 {orphanData.totalMedia} 个媒体文件，发现 <strong>{orphanData.orphanCount}</strong> 个未引用文件（合计约 {formatBytes(orphanData.totalBytes)}）
                </span>
                {orphanData.items.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedOrphans(
                        selectedOrphans.length === Math.min(orphanData.items.length, 100)
                          ? []
                          : orphanData.items.slice(0, 100).map((i) => i.id),
                      )
                    }
                    className="hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    {selectedOrphans.length > 0 ? '取消全选' : '全选（最多 100 项）'}
                  </button>
                )}
              </div>

              {orphanData.items.length === 0 ? (
                <p className="rounded-[6px] border p-4 text-sm" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                  媒体库非常干净，没有检测到孤儿文件。
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {orphanData.items.map((item) => {
                    const checked = selectedOrphans.includes(item.id)
                    return (
                      <label
                        key={item.id}
                        className="flex cursor-pointer items-center gap-3 rounded-[8px] border p-2.5 text-xs"
                        style={{
                          borderColor: checked ? 'var(--accent)' : 'var(--border)',
                          backgroundColor: 'var(--surface-subtle)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedOrphans((prev) =>
                              prev.includes(item.id)
                                ? prev.filter((id) => id !== item.id)
                                : [...prev, item.id].slice(0, 100),
                            )
                          }
                          className="h-4 w-4 shrink-0 rounded accent-[var(--accent)]"
                        />
                        {item.url ? (
                          <img src={item.url} alt={item.filename} width={40} height={40} loading="lazy" decoding="async" className="h-10 w-10 shrink-0 rounded object-cover" />
                        ) : (
                          <div className="h-10 w-10 shrink-0 rounded bg-black/10" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium" style={{ color: 'var(--text)' }}>{item.filename}</p>
                          <p style={{ color: 'var(--text-muted)' }}>
                            #{item.id} · {formatBytes(item.filesize)} · {item.accessLevel}
                          </p>
                        </div>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
          )}
          </div>
        </div>
      )}

      {/* 子模块 3：例行清理 */}
      {inspectSubTab === 'maintenance' && (
        <div className="space-y-4">
          <div
            className="space-y-4 rounded-[10px] border p-4 sm:p-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-sm font-semibold sm:text-[15px]" style={{ color: 'var(--text)' }}>
                  <Clock className="h-4 w-4 shrink-0" />
                  过期订单与 VIP 清理
                </h2>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  先统计受影响条目数，经二次确认后关闭超时待支付订单并回收过期 VIP 权限。
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyKey === 'check-maintenance'}
                  onClick={() => void handleLoadMaintenance(false)}
                  className="touch-manipulation inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-3.5 text-xs font-medium disabled:opacity-50"
                  style={{ borderColor: 'var(--border)', color: 'var(--text)', backgroundColor: 'var(--surface)' }}
                >
                  {busyKey === 'check-maintenance' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  重新预检
                </button>
                <button
                  type="button"
                  disabled={
                    busyKey === 'run-maintenance' ||
                    !maintenanceStats ||
                    (maintenanceStats.stalePendingOrders === 0 && maintenanceStats.expiredVipUsers === 0)
                  }
                  onClick={() => setConfirmMaintenance(true)}
                  className="touch-manipulation inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-4 text-xs font-medium disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {busyKey === 'run-maintenance' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  立即清理
                </button>
              </div>
            </div>

            {confirmMaintenance && maintenanceStats && (
              <div
                className="flex flex-col justify-between gap-3 rounded-[8px] border p-4 text-xs sm:flex-row sm:items-center"
                style={{ borderColor: 'var(--warning-border)', backgroundColor: 'var(--warning-soft)' }}
              >
                <div className="space-y-1">
                  <p className="font-semibold" style={{ color: 'var(--text)' }}>
                    二次确认：即将清理以下过期数据
                  </p>
                  <p className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    将关闭超时未支付订单 <strong>{maintenanceStats.stalePendingOrders}</strong> 笔，并将 <strong>{maintenanceStats.expiredVipUsers}</strong> 位已到期 VIP 账号降级为普通用户。
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={busyKey === 'run-maintenance'}
                    onClick={() => void handleRunMaintenance()}
                    className="touch-manipulation min-h-9 rounded-[6px] px-3.5 text-xs font-medium disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    确认清理
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmMaintenance(false)}
                    className="touch-manipulation min-h-9 rounded-[6px] border px-3 text-xs"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {maintenanceStats ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div
                    className="rounded-[8px] border p-3.5"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)' }}
                  >
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      待关闭超时订单（&gt;{maintenanceStats.orderHours}h）
                    </div>
                    <div className="tabular-nums mt-1 text-xl font-bold" style={{ color: 'var(--text)' }}>
                      {maintenanceStats.stalePendingOrders} 笔
                    </div>
                  </div>
                  <div
                    className="rounded-[8px] border p-3.5"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)' }}
                  >
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      待降级已到期 VIP
                    </div>
                    <div className="tabular-nums mt-1 text-xl font-bold" style={{ color: 'var(--text)' }}>
                      {maintenanceStats.expiredVipUsers} 位
                    </div>
                  </div>
                  <div
                    className="rounded-[8px] border p-3.5"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)' }}
                  >
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      定时待上线内容
                    </div>
                    <div className="tabular-nums mt-1 text-xl font-bold" style={{ color: 'var(--text)' }}>
                      {maintenanceStats.scheduledContent.total} 条
                      <span className="ml-2 text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                        ({maintenanceStats.scheduledContent.videos}/{maintenanceStats.scheduledContent.galleries}/{maintenanceStats.scheduledContent.articles})
                      </span>
                    </div>
                  </div>
                </div>
                {maintenanceStats.stalePendingOrders === 0 && maintenanceStats.expiredVipUsers === 0 && (
                  <p className="text-xs" style={{ color: 'var(--success)' }}>
                    当前无超时待支付订单或到期未降级 VIP，无需清理。
                  </p>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 py-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在预检统计...</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 子模块 2：死链测活 */}
      {inspectSubTab === 'links' && (
        <div className="space-y-4">
          <AdminAssetAuditPanel onMessage={showMsg} />
          <div
            className="space-y-4 rounded-[10px] border p-4 sm:p-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-sm font-semibold sm:text-[15px]" style={{ color: 'var(--text)' }}>
                <Link2 className="h-4 w-4 shrink-0" />
                视频链接测活
              </h2>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                每批并发检测 40 部已发布视频的主线路与备用线路，自动拦截内网地址。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyKey === 'check-links'}
                onClick={() => void handleCheckLinks(1)}
                className="touch-manipulation inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-4 text-xs font-medium disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busyKey === 'check-links' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                {busyKey === 'check-links' ? '检测中...' : '开始测活'}
              </button>
              {linkResult?.hasNextPage && (
                <button
                  type="button"
                  disabled={busyKey === 'check-links'}
                  onClick={() => void handleCheckLinks(linkPage + 1)}
                  className="touch-manipulation inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-3.5 text-xs font-medium hover:bg-[var(--surface-hover)]"
                  style={{ borderColor: 'var(--border)', color: 'var(--text)', backgroundColor: 'var(--surface)' }}
                >
                  下一批 (第 {linkPage + 1} 批)
                </button>
              )}
            </div>
          </div>

          {linkResult && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="tabular-nums text-xs" style={{ color: 'var(--text-secondary)' }}>
                  第 {linkResult.page} 批：已检测 {linkResult.checkedVideos} 部视频 / {linkResult.checkedLinks} 条播放线路（全站共 {linkResult.totalVideos} 部），正常{' '}
                  <strong>{linkResult.healthyLinks ?? Math.max(0, linkResult.checkedLinks - linkResult.broken.length)}</strong> 条，异常{' '}
                  <strong>{linkResult.broken.length}</strong> 条。
                </p>
                {linkResult.broken.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
                      const header = ['视频ID', '标题', '线路名称', '异常链接', '错误原因', '耗时(ms)', '后台编辑路径']
                      const rows = linkResult.broken.map((b) => [
                        b.videoId,
                        b.title,
                        b.sourceLabel,
                        b.url,
                        b.error,
                        typeof b.latencyMs === 'number' ? b.latencyMs : '',
                        b.adminUrl,
                      ])
                      const csv = `\uFEFF${[header.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n')}`
                      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
                      const url = URL.createObjectURL(blob)
                      const a = document.createElement('a')
                      a.href = url
                      a.download = `dclili-broken-links-p${linkResult.page}-${new Date().toISOString().slice(0, 10)}.csv`
                      document.body.appendChild(a)
                      a.click()
                      document.body.removeChild(a)
                      URL.revokeObjectURL(url)
                      showMsg('ok', `已导出 ${linkResult.broken.length} 条异常视频线路 CSV`)
                    }}
                    className="touch-manipulation inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium hover:bg-[var(--surface-hover)]"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text)', backgroundColor: 'var(--surface)' }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>导出异常链接 CSV</span>
                  </button>
                )}
              </div>
              {linkResult.broken.length === 0 ? (
                <p className="rounded-[6px] border p-4 text-sm" style={{ borderColor: 'var(--border)', color: 'var(--success)' }}>
                  本批次所有视频播放链接均正常可访问！
                </p>
              ) : (
                <div className="divide-y divide-[var(--border)] rounded-[6px] border" style={{ borderColor: 'var(--border)' }}>
                  {linkResult.broken.map((item, idx) => (
                    <div key={`${item.videoId}-${idx}`} className="flex flex-col justify-between gap-2 p-3.5 sm:flex-row sm:items-center">
                      <div className="min-w-0 space-y-1">
                        <p className="truncate text-sm font-medium" style={{ color: 'var(--text)' }}>
                          {item.title} <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>({item.sourceLabel})</span>
                        </p>
                        <p className="truncate font-mono text-xs" style={{ color: 'var(--danger)' }}>{item.url}</p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          原因：{item.error}
                          {typeof item.latencyMs === 'number' ? ` · 耗时 ${item.latencyMs}ms` : ''}
                        </p>
                      </div>
                      <Link
                        prefetch={false}
                        href={item.adminUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[6px] border px-3 text-xs hover:bg-[var(--surface-hover)]"
                        style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                      >
                        去修复 <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          </div>
        </div>
      )}
        </div>
      )}

      {/* Tab 6: 发信测试、推送测试与站内信群发 */}
      {activeTab === 'manage' && (
        <AdminBulkContentPanel
          categories={overview?.categories || []}
          initialCollection={manageCollection}
          onMessage={showMsg}
          onChanged={() => void loadOverview()}
        />
      )}

      {activeTab === 'analytics' && <AdminAnalyticsPanel onMessage={showMsg} />}

      {activeTab === 'users' && <AdminUsersPanel onMessage={showMsg} />}

      {activeTab === 'orders' && <AdminOrdersPanel onMessage={showMsg} />}

      {activeTab === 'integrations' && <AdminIntegrationsPanel onMessage={showMsg} />}

      {activeTab === 'notify' && (
        <AdminSiteConfigPanel
          onMessage={showMsg}
          onOpenIntegrations={() => switchTab('integrations')}
          notificationSection={
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void handleBroadcastAction(
                {
                  action: 'notify',
                  audience: broadcastAudience,
                  title: broadcastTitle,
                  message: broadcastMessage,
                  link: broadcastLink,
                },
                'send-notify',
              )
            }}
            className="space-y-4 rounded-[6px] border p-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                站内通知群发
              </h2>
            </div>

            <select
              value={broadcastAudience}
              onChange={(e) => setBroadcastAudience(e.target.value as 'all' | 'vip' | 'member')}
              className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-sm"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
            >
              <option value="all">全部注册用户</option>
              <option value="vip">仅有效 VIP 会员</option>
              <option value="member">仅普通用户</option>
            </select>

            <input
              type="text"
              required
              placeholder="通知标题（必填）"
              value={broadcastTitle}
              onChange={(e) => setBroadcastTitle(e.target.value)}
              className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-sm"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
            />

            <textarea
              rows={3}
              placeholder="通知正文内容（选填）"
              value={broadcastMessage}
              onChange={(e) => setBroadcastMessage(e.target.value)}
              className="w-full rounded-[6px] border p-3 text-base sm:text-sm"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
            />

            <input
              type="text"
              placeholder="点击跳转链接（选填，例如 /vip 或 /photos）"
              value={broadcastLink}
              onChange={(e) => setBroadcastLink(e.target.value)}
              className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-sm"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
            />

            <button
              type="submit"
              disabled={busyKey === 'send-notify'}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[6px] text-sm font-medium disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Send className="h-4 w-4" />
              {busyKey === 'send-notify' ? '正在发送...' : '发送站内通知'}
            </button>
          </form>

          <div className="space-y-6">
            <div
              className="space-y-3 rounded-[6px] border p-5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                  <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                    SMTP / Resend 邮件连通性测试
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => switchTab('integrations')}
                  className="text-xs font-medium underline underline-offset-4 transition-opacity hover:opacity-75"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  前往服务集成配置
                </button>
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                在「服务集成」或 .env 完成 SMTP / Resend 配置后，可在此一键发送测试邮件，验证注册邮箱验证与找回密码发信通道。
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="email"
                  value={testEmailTo}
                  onChange={(e) => setTestEmailTo(e.target.value)}
                  placeholder="收件邮箱"
                  className="h-10 min-w-0 flex-1 rounded-[6px] border px-3 text-base sm:text-sm"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                />
                <button
                  type="button"
                  disabled={busyKey === 'test-email'}
                  onClick={() =>
                    void handleBroadcastAction({ action: 'test_email', to: testEmailTo }, 'test-email')
                  }
                  className="h-10 shrink-0 rounded-[6px] px-4 text-xs font-medium disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  发测试邮件
                </button>
              </div>
            </div>

            <form
              onSubmit={handleSaveWebhook}
              className="space-y-4 rounded-[10px] border p-5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
                <div className="flex flex-wrap items-center gap-2">
                  <Send className="h-4 w-4" style={{ color: 'var(--text-secondary)' }} />
                  <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                    Telegram / Webhook 手机实时告警
                  </h2>
                  {webhookMeta && (
                    <span
                      className="inline-flex items-center rounded-[5px] border px-2 py-0.5 text-[11px] font-medium"
                      style={
                        webhookMeta.state === 'enabled'
                          ? { backgroundColor: 'var(--success-soft)', borderColor: 'var(--success-border)', color: 'var(--success)' }
                          : webhookMeta.state === 'configured_disabled'
                            ? { backgroundColor: 'var(--warning-soft)', borderColor: 'var(--warning-border)', color: 'var(--warning)' }
                            : { backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text-muted)' }
                      }
                    >
                      {webhookMeta.state === 'enabled'
                        ? webhookMeta.source === 'env'
                          ? '已启用 · 环境变量'
                          : '已启用'
                        : webhookMeta.state === 'configured_disabled'
                          ? '已配置未启用'
                          : '未配置'}
                    </span>
                  )}
                </div>
                <ToggleSwitch
                  checked={webhookEnabled}
                  onChange={setWebhookEnabled}
                  label="启用推送"
                />
              </div>

              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                配置后，新支付订单、新投稿、新举报及后台图集导入完成将自动推到手机；密钥采用 AES-256 加密保存，留空自动回退服务器环境变量。
              </p>

              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Telegram Bot Token（选填）
                    </label>
                    {webhookMeta?.telegramTokenConfigured && (
                      <button
                        type="button"
                        onClick={() => {
                          setClearWebhookToken((v) => !v)
                          setWebhookTokenInput('')
                        }}
                        className="text-[11px] hover:underline"
                        style={{ color: clearWebhookToken ? 'var(--danger)' : 'var(--text-muted)' }}
                      >
                        {clearWebhookToken ? '已标记清除（点击撤销）' : `已保存 ${webhookMeta.maskedTelegramToken} · 清除`}
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    autoComplete="new-password"
                    disabled={clearWebhookToken}
                    value={webhookTokenInput}
                    onChange={(e) => setWebhookTokenInput(e.target.value)}
                    placeholder={
                      clearWebhookToken
                        ? '保存后将清空 Bot Token'
                        : webhookMeta?.telegramTokenConfigured
                          ? `留空保持已加密 Token (${webhookMeta.maskedTelegramToken})`
                          : '例如：123456789:AAH...'
                    }
                    className="h-11 w-full rounded-[6px] border px-3 text-base disabled:opacity-50 sm:h-10 sm:text-xs"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Telegram Chat ID（配合 Bot Token 使用）
                  </label>
                  <input
                    type="text"
                    value={webhookChatId}
                    onChange={(e) => setWebhookChatId(e.target.value)}
                    placeholder="例如：-1001234567890 或个人数字 ID"
                    className="h-11 w-full rounded-[6px] border px-3 text-base sm:h-10 sm:text-xs"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      通用 Webhook 地址（飞书 / 钉钉 / 企业微信 / Bark）
                    </label>
                    {webhookMeta?.webhookUrlConfigured && (
                      <button
                        type="button"
                        onClick={() => {
                          setClearWebhookUrl((v) => !v)
                          setWebhookUrlInput('')
                        }}
                        className="text-[11px] hover:underline"
                        style={{ color: clearWebhookUrl ? 'var(--danger)' : 'var(--text-muted)' }}
                      >
                        {clearWebhookUrl ? '已标记清除（点击撤销）' : `已保存 ${webhookMeta.maskedWebhookUrl} · 清除`}
                      </button>
                    )}
                  </div>
                  <input
                    type="url"
                    disabled={clearWebhookUrl}
                    value={webhookUrlInput}
                    onChange={(e) => setWebhookUrlInput(e.target.value)}
                    placeholder={
                      clearWebhookUrl
                        ? '保存后将清空 Webhook 地址'
                        : webhookMeta?.webhookUrlConfigured
                          ? `留空保持已加密地址 (${webhookMeta.maskedWebhookUrl})`
                          : 'https://open.feishu.cn/open-apis/bot/v2/hook/...'
                    }
                    className="h-11 w-full rounded-[6px] border px-3 text-base disabled:opacity-50 sm:h-10 sm:text-xs"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={busyKey === 'save-webhook'}
                  className="touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-4 text-xs font-medium disabled:opacity-50 sm:min-h-10"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {busyKey === 'save-webhook' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  <span>保存告警配置</span>
                </button>
                <button
                  type="button"
                  disabled={busyKey === 'test-webhook'}
                  onClick={() => void handleBroadcastAction({ action: 'test_webhook' }, 'test-webhook')}
                  className="touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border px-4 text-xs font-medium hover:bg-[var(--surface-hover)] disabled:opacity-50 sm:min-h-10"
                  style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>发送测试推送</span>
                </button>
              </div>
            </form>
          </div>
          </div>
          }
        />
      )}

      {activeTab === 'audit' && (
        <div
          className="rounded-[10px] border p-4 sm:p-6"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <AdminAuditLogsPanel onMessage={showMsg} />
        </div>
      )}
        </div>
      </div>
    </div>
  )
}
