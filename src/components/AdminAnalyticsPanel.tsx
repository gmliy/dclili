'use client'

import { Ban, Bell, Bookmark, CalendarClock, Check, CheckSquare, Copy, Crown, Download, ExternalLink, Eye, Flame, Heart, Loader2, MessageSquare, Plus, Receipt, RefreshCw, Search, Send, Square, Trash2, TrendingUp, X } from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ChineseDateTimePicker } from '@/components/ui/AdminControls'

type AnalyticsData = {
  conversion: {
    users7d: number
    users30d: number
    views7d?: number
    views30d?: number
    orders7d: { count: number; cnyCents: number; usdCents: number }
    orders30d: { count: number; cnyCents: number; usdCents: number }
    codesTotal: number
    codesUsed: number
    codesUnused: number
    codesDisabled?: number
    redeemRate: number
    vipRenewal?: {
      totalPayingUsers: number
      repeatPayingUsers: number
      renewalRate: number
    }
  }
  engagementTotals?: {
    totalViews: number
    totalLikes: number
    totalBookmarks?: number
    totalComments?: number
    byType: { videos: number; galleries: number; articles: number }
  }
  todaySummary?: {
    date: string
    newUsers: number
    newUsersDelta: number
    paidOrders: number
    paidOrdersDelta: number
    cnyCents: number
    usdCents: number
    publishedTotal: number
    publishedDelta: number
    publishedVideos: number
    publishedGalleries: number
    publishedArticles: number
    activeViews?: number
    activeViewsDelta?: number
  } | null
  recentPaidOrders?: Array<{
    id: number
    orderNo: string
    userLabel: string
    userEmail: string
    planName: string
    amountCents: number
    currency: string
    provider: string
    paidAt: string
    adminUrl: string
  }>
  trendDays?: number
  dailyTrend?: Array<{
    date: string
    label: string
    newUsers: number
    paidOrders: number
    cnyCents: number
    usdCents: number
    publishedVideos?: number
    publishedGalleries?: number
    publishedArticles?: number
    publishedTotal?: number
    activeViews?: number
  }>
  scheduledQueue: Array<{
    id: number
    type: 'videos' | 'galleries' | 'articles'
    title: string
    accessLevel: string
    publishedAt: string
    adminUrl: string
  }>
  expiringVips: Array<{
    id: number
    name: string
    email: string
    vipExpiresAt: string
    daysLeft: number
    adminUrl: string
  }>
  topVipContent: Array<{
    id: number
    type: 'videos' | 'galleries' | 'articles'
    title: string
    href: string
    adminUrl?: string
    viewCount: number
    likeCount: number
    bookmarkCount?: number
  }>
  contentDistribution?: {
    videos: { published: number; draft: number; scheduled: number; publicCount: number; loginCount: number; vipCount: number }
    galleries: { published: number; draft: number; scheduled: number; publicCount: number; loginCount: number; vipCount: number }
    articles: { published: number; draft: number; scheduled: number; publicCount: number; loginCount: number; vipCount: number }
  }
  topAllContent?: Array<{
    id: number
    type: 'videos' | 'galleries' | 'articles'
    title: string
    href: string
    adminUrl: string
    accessLevel: string
    viewCount: number
    likeCount: number
    bookmarkCount?: number
  }>
  topLikedContent?: Array<{
    id: number
    type: 'videos' | 'galleries' | 'articles'
    title: string
    href: string
    adminUrl: string
    accessLevel: string
    viewCount: number
    likeCount: number
    bookmarkCount?: number
  }>
  topBookmarkedContent?: Array<{
    id: number
    type: 'videos' | 'galleries' | 'articles'
    title: string
    href: string
    adminUrl: string
    accessLevel: string
    viewCount: number
    likeCount: number
    bookmarkCount?: number
  }>
  periodComparison?: {
    days: number
    current: {
      newUsers: number
      paidOrders: number
      cnyCents: number
      usdCents: number
      publishedTotal: number
    }
    previous: {
      newUsers: number
      paidOrders: number
      cnyCents: number
      usdCents: number
      publishedTotal: number
    }
  }
  revenueBreakdown?: {
    byProvider: Array<{ provider: string; count: number; cnyCents: number; usdCents: number }>
    byPlan: Array<{ planName: string; count: number; cnyCents: number; usdCents: number }>
  }
}

type SearchStatsData = {
  days: number
  blacklist?: string[]
  summary: {
    totalSearches: number
    zeroResultSearches: number
    zeroResultRate: number
    uniqueKeywords: number
  }
  topKeywords: Array<{
    keyword: string
    count: number
    avgResults: number
    zeroCount: number
    lastSearchedAt: string
    isHot: boolean
  }>
  zeroResultKeywords: Array<{
    keyword: string
    zeroCount: number
    totalCount: number
    lastSearchedAt: string
  }>
}

const TYPE_LABEL: Record<string, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
}

function safeTruncateChars(raw: string, maxChars = 24): string {
  const cleaned = raw.replace(/\uFFFD+/g, '').trim()
  const chars = Array.from(cleaned)
  if (chars.length <= maxChars) return cleaned
  return `${chars.slice(0, maxChars).join('')}…`
}

const SEG_ACTIVE_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--surface)',
  color: 'var(--text)',
  fontWeight: 600,
  boxShadow: 'var(--shadow-xs)',
  border: '1px solid var(--border)',
}

const SEG_IDLE_STYLE: React.CSSProperties = {
  backgroundColor: 'transparent',
  color: 'var(--text-secondary)',
  border: '1px solid transparent',
}

function formatRevenue(cnyCents: number, usdCents: number): string {
  const parts: string[] = []
  if (cnyCents > 0 || usdCents === 0) parts.push(`¥${(cnyCents / 100).toFixed(2)}`)
  if (usdCents > 0) parts.push(`$${(usdCents / 100).toFixed(2)}`)
  return parts.join(' + ')
}

function formatDelta(delta: number): string {
  if (delta > 0) return `较昨日 +${delta}`
  if (delta < 0) return `较昨日 ${delta}`
  return '与昨日持平'
}

function formatPeriodGrowth(curr: number, prev: number): { label: string; tone: 'up' | 'down' | 'flat' } {
  if (prev <= 0) {
    if (curr > 0) return { label: `上期 0 · 新增 +${curr}`, tone: 'up' }
    return { label: '与上期持平', tone: 'flat' }
  }
  const pct = Math.round(((curr - prev) / prev) * 1000) / 10
  if (pct > 0) return { label: `环比 +${pct}%`, tone: 'up' }
  if (pct < 0) return { label: `环比 ${pct}%`, tone: 'down' }
  return { label: '环比持平', tone: 'flat' }
}

export function AdminAnalyticsPanel({
  onMessage,
}: {
  onMessage: (type: 'ok' | 'err', text: string) => void
}) {
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [reminding, setReminding] = useState(false)
  const [selectedSched, setSelectedSched] = useState<string[]>([])
  const [schedBusy, setSchedBusy] = useState(false)
  const [customSchedDate, setCustomSchedDate] = useState('')
  const [trendDays, setTrendDays] = useState<7 | 14 | 30 | 90>(14)
  const [trendMetric, setTrendMetric] = useState<'newUsers' | 'paidOrders' | 'revenue' | 'published' | 'activeViews'>('newUsers')
  const [trendView, setTrendView] = useState<'chart' | 'table'>('chart')
  const [selectedTrendIdx, setSelectedTrendIdx] = useState<number | null>(null)
  const [viewSection, setViewSection] = useState<'all' | 'revenue' | 'content' | 'search_orders'>('all')
  const [storageReady, setStorageReady] = useState(false)
  const [copiedBrief, setCopiedBrief] = useState(false)
  const [topFilter, setTopFilter] = useState<'all' | 'videos' | 'galleries' | 'articles'>('all')
  const [schedFilter, setSchedFilter] = useState<'all' | 'videos' | 'galleries' | 'articles'>('all')
  const [topSort, setTopSort] = useState<'views' | 'likes' | 'bookmarks' | 'engagement'>('views')
  const [topKeyword, setTopKeyword] = useState('')
  const [searchStats, setSearchStats] = useState<SearchStatsData | null>(null)
  const [promotingKw, setPromotingKw] = useState<string | null>(null)
  const [busySearchKw, setBusySearchKw] = useState<string | null>(null)
  const [newBlacklistKw, setNewBlacklistKw] = useState('')
  const [clearingSearch, setClearingSearch] = useState(false)
  const [orderFilter, setOrderFilter] = useState('')
  const [copiedOrderNo, setCopiedOrderNo] = useState<string | null>(null)
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>('')
  const [autoRefresh, setAutoRefresh] = useState(false)
  const requestIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const exportMenuRef = useRef<HTMLDetailsElement | null>(null)
  const briefTimerRef = useRef<number | null>(null)
  const jumpTimerRef = useRef<number | null>(null)
  const orderCopyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const menu = exportMenuRef.current
      if (menu && menu.open && !menu.contains(e.target as Node)) {
        menu.open = false
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && exportMenuRef.current?.open) {
        exportMenuRef.current.open = false
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      if (briefTimerRef.current !== null) window.clearTimeout(briefTimerRef.current)
      if (jumpTimerRef.current !== null) window.clearTimeout(jumpTimerRef.current)
      if (orderCopyTimerRef.current !== null) window.clearTimeout(orderCopyTimerRef.current)
    }
  }, [])

  const closeExportMenu = () => {
    if (exportMenuRef.current) {
      exportMenuRef.current.open = false
    }
  }

  const handleCopyOrderNo = async (orderNo: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(orderNo)
      } else {
        const ta = document.createElement('textarea')
        ta.value = orderNo
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(ta)
        if (!ok) throw new Error('copy failed')
      }
      setCopiedOrderNo(orderNo)
      if (orderCopyTimerRef.current !== null) window.clearTimeout(orderCopyTimerRef.current)
      orderCopyTimerRef.current = window.setTimeout(() => {
        setCopiedOrderNo((prev) => (prev === orderNo ? null : prev))
        orderCopyTimerRef.current = null
      }, 1800)
    } catch {
      onMessage('err', '复制订单号失败，请手动复制')
    }
  }

  useEffect(() => {
    try {
      const savedDays = Number(sessionStorage.getItem('dclili:admin:trendDays'))
      if (savedDays === 7 || savedDays === 14 || savedDays === 30 || savedDays === 90) {
        setTrendDays(savedDays)
      }
      const savedSection = sessionStorage.getItem('dclili:admin:viewSection')
      if (
        savedSection === 'all' ||
        savedSection === 'revenue' ||
        savedSection === 'content' ||
        savedSection === 'search_orders'
      ) {
        setViewSection(savedSection)
      }
      const savedTrendView = sessionStorage.getItem('dclili:admin:trendView')
      if (savedTrendView === 'chart' || savedTrendView === 'table') {
        setTrendView(savedTrendView)
      }
      const savedTrendMetric = sessionStorage.getItem('dclili:admin:trendMetric')
      if (
        savedTrendMetric === 'newUsers' ||
        savedTrendMetric === 'paidOrders' ||
        savedTrendMetric === 'revenue' ||
        savedTrendMetric === 'published' ||
        savedTrendMetric === 'activeViews'
      ) {
        setTrendMetric(savedTrendMetric)
      }
    } catch {
      // ignore
    } finally {
      setStorageReady(true)
    }
  }, [])

  useEffect(() => {
    if (!storageReady) return
    try {
      sessionStorage.setItem('dclili:admin:trendDays', String(trendDays))
      sessionStorage.setItem('dclili:admin:viewSection', viewSection)
      sessionStorage.setItem('dclili:admin:trendView', trendView)
      sessionStorage.setItem('dclili:admin:trendMetric', trendMetric)
    } catch {
      // ignore
    }
  }, [storageReady, trendDays, viewSection, trendView, trendMetric])

  const loadData = useCallback(async (forceFresh = false) => {
    const activeDays = trendDays
    const reqId = ++requestIdRef.current
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    try {
      const freshQs = forceFresh ? '&fresh=1' : ''
      const [res, searchRes] = await Promise.all([
        fetch(`/site-api/admin/analytics?days=${activeDays}${freshQs}`, {
          cache: 'no-store',
          signal: controller.signal,
        }),
        fetch(`/site-api/admin/search-stats?days=${activeDays}${freshQs}`, {
          cache: 'no-store',
          signal: controller.signal,
        }).catch(() => null),
      ])
      if (reqId !== requestIdRef.current) return
      const json = (await res.json().catch(() => ({}))) as AnalyticsData & {
        ok?: boolean
        error?: string
      }
      if (reqId !== requestIdRef.current) return
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '加载运营数据看板失败')
        return
      }
      setData({
        todaySummary: json.todaySummary ?? null,
        recentPaidOrders: json.recentPaidOrders || [],
        trendDays: json.trendDays || activeDays,
        conversion: json.conversion,
        engagementTotals: json.engagementTotals,
        contentDistribution: json.contentDistribution,
        dailyTrend: json.dailyTrend || [],
        scheduledQueue: json.scheduledQueue || [],
        expiringVips: json.expiringVips || [],
        topVipContent: json.topVipContent || [],
        topAllContent: json.topAllContent || [],
        topLikedContent: json.topLikedContent || [],
        topBookmarkedContent: json.topBookmarkedContent || [],
        periodComparison: json.periodComparison,
        revenueBreakdown: json.revenueBreakdown,
      })
      setSelectedTrendIdx(null)
      setLastUpdatedAt(new Date().toLocaleTimeString('zh-CN', { hour12: false }))
      if (searchRes && searchRes.ok) {
        const sJson = (await searchRes.json().catch(() => ({}))) as SearchStatsData & { ok?: boolean }
        if (reqId === requestIdRef.current && sJson.ok) {
          setSearchStats({
            days: sJson.days,
            blacklist: Array.isArray(sJson.blacklist) ? sJson.blacklist : [],
            summary: sJson.summary,
            topKeywords: sJson.topKeywords || [],
            zeroResultKeywords: sJson.zeroResultKeywords || [],
          })
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      if (reqId === requestIdRef.current) {
        onMessage('err', '网络异常，加载运营数据看板失败')
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false)
      }
    }
  }, [onMessage, trendDays])

  const handlePromoteHotKeyword = async (keyword: string) => {
    setPromotingKw(keyword)
    try {
      const res = await fetch('/site-api/admin/search-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'promoteToHot', keyword }),
      })
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; alreadyExists?: boolean; error?: string }
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '设为热词失败')
        return
      }
      onMessage('ok', json.alreadyExists ? `「${keyword}」已在前台推荐热词中` : `已将「${keyword}」设为前台推荐热词`)
      setSearchStats((prev) =>
        prev
          ? {
              ...prev,
              topKeywords: prev.topKeywords.map((item) =>
                item.keyword.toLowerCase() === keyword.toLowerCase() ? { ...item, isHot: true } : item,
              ),
            }
          : prev,
      )
    } catch {
      onMessage('err', '网络异常，设为热词失败')
    } finally {
      setPromotingKw(null)
    }
  }

  const handleDeleteOrBlacklistKeyword = async (
    keyword: string,
    mode: 'deleteKeyword' | 'blacklistKeyword',
  ) => {
    setBusySearchKw(`${mode}:${keyword}`)
    try {
      const res = await fetch('/site-api/admin/search-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: mode, keyword }),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        deletedCount?: number
        blacklist?: string[]
        error?: string
      }
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '操作失败')
        return
      }
      onMessage(
        'ok',
        mode === 'blacklistKeyword'
          ? `已拉黑「${keyword}」并清理 ${json.deletedCount ?? 0} 条记录`
          : `已删除搜索词「${keyword}」的 ${json.deletedCount ?? 0} 条记录`,
      )
      setSearchStats((prev) =>
        prev
          ? {
              ...prev,
              blacklist: Array.isArray(json.blacklist) ? json.blacklist : prev.blacklist,
              topKeywords: prev.topKeywords.filter((i) => i.keyword.toLowerCase() !== keyword.toLowerCase()),
              zeroResultKeywords: prev.zeroResultKeywords.filter((i) => i.keyword.toLowerCase() !== keyword.toLowerCase()),
            }
          : prev,
      )
    } catch {
      onMessage('err', '网络异常，操作失败')
    } finally {
      setBusySearchKw(null)
    }
  }

  const handleUnblacklistKeyword = async (keyword: string) => {
    setBusySearchKw(`unblacklist:${keyword}`)
    try {
      const res = await fetch('/site-api/admin/search-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unblacklistKeyword', keyword }),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        blacklist?: string[]
        error?: string
      }
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '移除黑名单失败')
        return
      }
      onMessage('ok', `已将「${keyword}」移出搜索词黑名单`)
      setSearchStats((prev) =>
        prev
          ? { ...prev, blacklist: Array.isArray(json.blacklist) ? json.blacklist : prev.blacklist }
          : prev,
      )
    } catch {
      onMessage('err', '网络异常，移除失败')
    } finally {
      setBusySearchKw(null)
    }
  }

  const handleClearOldSearchLogs = async () => {
    setClearingSearch(true)
    try {
      const res = await fetch('/site-api/admin/search-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clearOld', olderThanDays: 90 }),
      })
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; deletedCount?: number; error?: string }
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '清理搜索日志失败')
        return
      }
      onMessage('ok', `已清理 90 天前的搜索日志（共 ${json.deletedCount || 0} 条）`)
      void loadData(true)
    } catch {
      onMessage('err', '网络异常，清理失败')
    } finally {
      setClearingSearch(false)
    }
  }

  useEffect(() => {
    if (!storageReady) return
    void loadData(false)
    return () => {
      abortRef.current?.abort()
    }
  }, [storageReady, loadData])

  useEffect(() => {
    if (!autoRefresh) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadData(true)
      }
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [autoRefresh, loadData])

  const handleSendVipReminders = async (userIds?: number[]) => {
    setReminding(true)
    try {
      const res = await fetch('/site-api/admin/vip-remind', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userIds ? { userIds } : {}),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
      }
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '发送续费提醒失败')
        return
      }
      onMessage('ok', json.message || '续费提醒已发送')
    } catch {
      onMessage('err', '网络异常，发送失败')
    } finally {
      setReminding(false)
    }
  }

  const toggleSchedKey = (key: string) => {
    setSelectedSched((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    )
  }

  const runScheduleAction = async (
    action: 'publish_now' | 'shift_days' | 'set_date',
    items: Array<{ type: 'videos' | 'galleries' | 'articles'; id: number }>,
    extra?: { days?: number; targetIso?: string },
  ) => {
    if (items.length === 0) {
      onMessage('err', '请先勾选至少一条排期内容')
      return
    }
    setSchedBusy(true)
    try {
      const res = await fetch('/site-api/admin/schedule-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, items, ...extra }),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
      }
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '排期调整失败')
        return
      }
      onMessage('ok', json.message || '排期已更新')
      setSelectedSched([])
      await loadData(true)
    } catch {
      onMessage('err', '网络异常，排期调整失败')
    } finally {
      setSchedBusy(false)
    }
  }

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-12 text-xs" style={{ color: 'var(--text-muted)' }}>
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        正在汇总转化与排期数据...
      </div>
    )
  }

  if (!data) return null

  const { conversion, scheduledQueue, expiringVips, topVipContent } = data
  const dailyTrend = data.dailyTrend || []
  const vipRenewal = conversion.vipRenewal || {
    totalPayingUsers: 0,
    repeatPayingUsers: 0,
    renewalRate: 0,
  }
  const trendValues = dailyTrend.map((pt) => {
    if (trendMetric === 'newUsers') return pt.newUsers
    if (trendMetric === 'paidOrders') return pt.paidOrders
    if (trendMetric === 'published') return pt.publishedTotal ?? 0
    if (trendMetric === 'activeViews') return pt.activeViews ?? 0
    return Math.round((pt.cnyCents + pt.usdCents * 7) / 100)
  })
  const maxTrendVal = Math.max(1, ...trendValues)
  const trendSum = trendValues.reduce((acc, v) => acc + v, 0)
  const trendAvg = dailyTrend.length > 0 ? (trendSum / dailyTrend.length).toFixed(1) : '0'
  let peakTrendIdx = -1
  let peakTrendVal = 0
  trendValues.forEach((v, idx) => {
    if (v > peakTrendVal) {
      peakTrendVal = v
      peakTrendIdx = idx
    }
  })
  const peakTrendPt = peakTrendIdx >= 0 ? dailyTrend[peakTrendIdx] : null
  const filteredScheduledQueue =
    schedFilter === 'all' ? scheduledQueue : scheduledQueue.filter((it) => it.type === schedFilter)
  const trendUnit =
    trendMetric === 'newUsers'
      ? '人'
      : trendMetric === 'paidOrders'
        ? '单'
        : trendMetric === 'published'
          ? '条'
          : trendMetric === 'activeViews'
            ? '次'
            : '元'
  const trendTotals = dailyTrend.reduce(
    (acc, pt) => ({
      newUsers: acc.newUsers + pt.newUsers,
      paidOrders: acc.paidOrders + pt.paidOrders,
      cnyCents: acc.cnyCents + pt.cnyCents,
      usdCents: acc.usdCents + pt.usdCents,
      publishedVideos: acc.publishedVideos + (pt.publishedVideos ?? 0),
      publishedGalleries: acc.publishedGalleries + (pt.publishedGalleries ?? 0),
      publishedArticles: acc.publishedArticles + (pt.publishedArticles ?? 0),
      publishedTotal: acc.publishedTotal + (pt.publishedTotal ?? 0),
      activeViews: acc.activeViews + (pt.activeViews ?? 0),
    }),
    {
      newUsers: 0,
      paidOrders: 0,
      cnyCents: 0,
      usdCents: 0,
      publishedVideos: 0,
      publishedGalleries: 0,
      publishedArticles: 0,
      publishedTotal: 0,
      activeViews: 0,
    },
  )
  const activeTrendIdx =
    selectedTrendIdx !== null && selectedTrendIdx >= 0 && selectedTrendIdx < dailyTrend.length
      ? selectedTrendIdx
      : dailyTrend.length > 0
        ? dailyTrend.length - 1
        : null
  const activeTrendPt = activeTrendIdx !== null ? dailyTrend[activeTrendIdx] : null
  const engagementTotals = data.engagementTotals
  const topSourceList = (() => {
    if (topSort === 'bookmarks' && (data.topBookmarkedContent?.length ?? 0) > 0) {
      return data.topBookmarkedContent || []
    }
    if (topSort === 'likes' && (data.topLikedContent?.length ?? 0) > 0) {
      return data.topLikedContent || []
    }
    if (topSort === 'engagement') {
      const merged = new Map<string, NonNullable<AnalyticsData['topAllContent']>[number]>()
      for (const item of [
        ...(data.topAllContent || []),
        ...(data.topLikedContent || []),
        ...(data.topBookmarkedContent || []),
      ]) {
        const key = `${item.type}:${item.id}`
        if (!merged.has(key)) merged.set(key, item)
      }
      return Array.from(merged.values())
    }
    return data.topAllContent || []
  })()
  const topSearchKw = topKeyword.trim().toLowerCase()
  const filteredTopAll = topSourceList
    .filter((it) => (topFilter === 'all' || it.type === topFilter) && (!topSearchKw || it.title.toLowerCase().includes(topSearchKw)))
    .slice()
    .sort((a, b) => {
      if (topSort === 'bookmarks') return (b.bookmarkCount ?? 0) - (a.bookmarkCount ?? 0)
      if (topSort === 'likes') return b.likeCount - a.likeCount
      if (topSort === 'engagement') {
        const rateA = a.viewCount > 0 ? (a.likeCount + (a.bookmarkCount ?? 0)) / a.viewCount : 0
        const rateB = b.viewCount > 0 ? (b.likeCount + (b.bookmarkCount ?? 0)) / b.viewCount : 0
        if (rateB !== rateA) return rateB - rateA
        return b.viewCount - a.viewCount
      }
      return b.viewCount - a.viewCount
    })
    .slice(0, 10)

  const handleCopyBrief = async () => {
    const lines: string[] = []
    const today = data.todaySummary
    const fallbackCnDate = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
    lines.push(`【运营简报 · ${today?.date || fallbackCnDate}】`)
    if (today) {
      lines.push(
        `今日：新增用户 ${today.newUsers} 人（${formatDelta(today.newUsersDelta)}）｜成交 ${today.paidOrders} 单｜实收 ${formatRevenue(today.cnyCents, today.usdCents)}｜发布 ${today.publishedTotal} 条`,
      )
    }
    if (data.periodComparison) {
      const pc = data.periodComparison
      lines.push(
        `近 ${pc.days} 天：新增 ${pc.current.newUsers} 人｜成交 ${pc.current.paidOrders} 单｜实收 ${formatRevenue(pc.current.cnyCents, pc.current.usdCents)}｜发布 ${pc.current.publishedTotal} 条`,
      )
    }
    lines.push(
      `访问与转化：近 7 天访问 ${(conversion.views7d ?? 0).toLocaleString('zh-CN')} 次 / 近 30 天 ${(conversion.views30d ?? 0).toLocaleString('zh-CN')} 次｜近 7 天 ${conversion.orders7d.count} 单（${formatRevenue(conversion.orders7d.cnyCents, conversion.orders7d.usdCents)}）｜近 30 天 ${conversion.orders30d.count} 单（${formatRevenue(conversion.orders30d.cnyCents, conversion.orders30d.usdCents)}）｜复购率 ${vipRenewal.renewalRate}%`,
    )
    lines.push(`待办提醒：定时排期 ${scheduledQueue.length} 条｜7 天内到期 VIP ${expiringVips.length} 人`)
    if (searchStats && searchStats.zeroResultKeywords.length > 0) {
      const topMissing = searchStats.zeroResultKeywords.slice(0, 5).map((k) => `${k.keyword}(${k.zeroCount})`).join('、')
      lines.push(`高频 0 结果热词：${topMissing}`)
    }
    const briefText = lines.join('\n')
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(briefText)
      } else {
        const ta = document.createElement('textarea')
        ta.value = briefText
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(ta)
        if (!ok) throw new Error('copy failed')
      }
      setCopiedBrief(true)
      onMessage('ok', '已复制运营简报到剪贴板')
      if (briefTimerRef.current !== null) window.clearTimeout(briefTimerRef.current)
      briefTimerRef.current = window.setTimeout(() => {
        setCopiedBrief(false)
        briefTimerRef.current = null
      }, 2000)
    } catch {
      onMessage('err', '复制失败，请检查浏览器剪贴板权限')
    }
  }
  const showRevenue = viewSection === 'all' || viewSection === 'revenue'
  const showContent = viewSection === 'all' || viewSection === 'content'
  const showSearchOrders = viewSection === 'all' || viewSection === 'search_orders'

  const recentPaidOrders = data.recentPaidOrders || []
  const orderKeyword = orderFilter.trim().toLowerCase()
  const filteredPaidOrders = orderKeyword
    ? recentPaidOrders.filter((o) => {
        const providerNorm = (o.provider || '').trim().toLowerCase()
        const providerDisplay = providerNorm && providerNorm !== 'other' ? providerNorm : '其他'
        const matchesOther =
          (orderKeyword === '其他' || orderKeyword === 'other') &&
          (!providerNorm || providerNorm === 'other')
        return (
          matchesOther ||
          o.orderNo.toLowerCase().includes(orderKeyword) ||
          o.userLabel.toLowerCase().includes(orderKeyword) ||
          o.userEmail.toLowerCase().includes(orderKeyword) ||
          o.planName.toLowerCase().includes(orderKeyword) ||
          providerDisplay.includes(orderKeyword)
        )
      })
    : recentPaidOrders
  const filteredOrderTotals = filteredPaidOrders.reduce(
    (acc, o) => {
      if ((o.currency || '').toUpperCase() === 'USD') acc.usdCents += Number(o.amountCents || 0)
      else acc.cnyCents += Number(o.amountCents || 0)
      return acc
    },
    { cnyCents: 0, usdCents: 0 },
  )
  const orderProviderCounts = recentPaidOrders.reduce<Record<string, number>>((acc, o) => {
    const raw = (o.provider || '').trim()
    const key = !raw || raw.toLowerCase() === 'other' ? '其他' : raw.toUpperCase()
    acc[key] = (acc[key] || 0) + 1
    return acc
  }, {})
  const jumpToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="space-y-6">
      {/* 转化与营收指标卡片 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold" style={{ color: 'var(--text)' }}>
            <TrendingUp className="h-4 w-4" />
            <span>近 {trendDays} 天运营数据与转化看板</span>
          </h2>
          {lastUpdatedAt && (
            <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
              更新于 {lastUpdatedAt}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="全局统计时间区间"
            className="inline-flex items-center gap-0.5 rounded-[6px] border p-0.5"
            style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
          >
            {([7, 14, 30, 90] as const).map((d) => {
              const active = trendDays === d
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTrendDays(d)}
                  className="tabular-nums min-h-8 rounded-[5px] px-2.5 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                  style={active ? SEG_ACTIVE_STYLE : SEG_IDLE_STYLE}
                >
                  {d}天
                </button>
              )
            })}
          </div>
          <details ref={exportMenuRef} className="relative">
            <summary
              className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] [&::-webkit-details-marker]:hidden"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出 CSV 报表</span>
            </summary>
            <div
              onClick={closeExportMenu}
              className="absolute left-0 z-20 mt-1.5 w-48 overflow-hidden rounded-[8px] border py-1 shadow-md sm:left-auto sm:right-0"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <a
                href={`/site-api/admin/export-csv?type=orders&status=paid&days=${trendDays}`}
                className="flex min-h-9 items-center gap-2 px-3 text-xs transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text)' }}
              >
                <Download className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>近 {trendDays} 天成交订单</span>
              </a>
              <a
                href={`/site-api/admin/export-csv?type=orders&status=all&days=${trendDays}`}
                className="flex min-h-9 items-center gap-2 px-3 text-xs transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text)' }}
              >
                <Download className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>近 {trendDays} 天全部订单</span>
              </a>
              <a
                href={`/site-api/admin/export-csv?type=daily_trend&days=${trendDays}`}
                className="flex min-h-9 items-center gap-2 px-3 text-xs transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text)' }}
              >
                <Download className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>近 {trendDays} 天每日趋势</span>
              </a>
              <a
                href={`/site-api/admin/export-csv?type=search_stats&days=${trendDays}`}
                className="flex min-h-9 items-center gap-2 px-3 text-xs transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text)' }}
              >
                <Download className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>近 {trendDays} 天站内热搜词</span>
              </a>
              <a
                href="/site-api/admin/export-csv?type=top_content"
                className="flex min-h-9 items-center gap-2 px-3 text-xs transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text)' }}
              >
                <Download className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>全站热门内容榜单</span>
              </a>
              <a
                href="/site-api/admin/export-csv?type=expiring_vips"
                className="flex min-h-9 items-center gap-2 px-3 text-xs transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text)' }}
              >
                <Download className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>7 天内即将到期 VIP</span>
              </a>
              <a
                href="/site-api/admin/export-csv?type=audit_logs"
                className="flex min-h-9 items-center gap-2 px-3 text-xs transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text)' }}
              >
                <Download className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>后台操作审计日志</span>
              </a>
            </div>
          </details>
          <button
            type="button"
            onClick={() => void handleCopyBrief()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium hover:bg-[var(--surface-hover)]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            {copiedBrief ? <Check className="h-3.5 w-3.5" style={{ color: 'var(--success)' }} /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedBrief ? '已复制简报' : '复制运营简报'}</span>
          </button>
          <button
            type="button"
            aria-pressed={autoRefresh}
            onClick={() => setAutoRefresh((prev) => !prev)}
            title="开启后每 60 秒在页面可见时自动刷新统计数据"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors"
            style={
              autoRefresh
                ? {
                    backgroundColor: 'var(--success-soft)',
                    borderColor: 'var(--success)',
                    color: 'var(--success)',
                  }
                : {
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }
            }
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: autoRefresh ? 'var(--success)' : 'var(--text-muted)' }}
            />
            <span>{autoRefresh ? '自动刷新中 60s' : '自动刷新'}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData(true)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
        </div>
      </div>

      {/* 看板分区视图切换 + 快捷锚点导航（普通文档流自然随页面滚动，杜绝吸顶遮挡） */}
      <div
        data-testid="analytics-tab-nav"
        className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border px-2.5 py-2"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div
          role="tablist"
          aria-label="统计看板视图切换"
          className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-[8px] border p-1"
          style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
        >
          {(
            [
              { key: 'all', label: '全部总览', badge: 0 },
              { key: 'revenue', label: '营收与趋势', badge: 0 },
              { key: 'content', label: '内容、排期与榜单', badge: scheduledQueue.length },
              { key: 'search_orders', label: '热搜与订单', badge: recentPaidOrders.length },
            ] as const
          ).map((tab) => {
            const active = viewSection === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setViewSection(tab.key)}
                className="touch-manipulation inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] sm:min-h-8"
                style={active ? SEG_ACTIVE_STYLE : SEG_IDLE_STYLE}
              >
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span
                    className="tabular-nums rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none"
                    style={
                      active
                        ? { backgroundColor: 'var(--surface-subtle)', color: 'var(--text)' }
                        : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }
                    }
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        {viewSection === 'all' && (
          <nav
            aria-label="统计区块快速跳转"
            className="flex max-w-full flex-wrap items-center gap-1.5"
          >
            {[
              { id: 'analytics-today', label: '今日速览' },
              { id: 'analytics-trend', label: '增长趋势' },
              { id: 'analytics-ops', label: '排期与到期VIP' },
              { id: 'analytics-top', label: '热门榜单' },
              { id: 'analytics-search', label: '站内热搜' },
              { id: 'analytics-orders', label: '最新订单' },
            ].map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => jumpToSection(nav.id)}
                className="touch-manipulation inline-flex min-h-8 shrink-0 items-center rounded-[6px] border px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--surface-hover)]"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                {nav.label}
              </button>
            ))}
          </nav>
        )}
      </div>

      {/* 今日实时运营速览（PC >= 1024px 5 列等宽单行，统一柔和浅灰细边框） */}
      {data.todaySummary && (
        <div
          id="analytics-today"
          data-testid="analytics-today-grid"
          className="scroll-mt-20 grid grid-cols-2 gap-2.5 rounded-[10px] border p-2.5 sm:grid-cols-3 lg:grid-cols-5"
          style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
        >
          <button
            type="button"
            title="点击查看新增用户趋势"
            onClick={() => {
              setTrendMetric('newUsers')
              if (viewSection !== 'all' && viewSection !== 'revenue') setViewSection('revenue')
              if (jumpTimerRef.current !== null) window.clearTimeout(jumpTimerRef.current)
              jumpTimerRef.current = window.setTimeout(() => { jumpToSection('analytics-trend'); jumpTimerRef.current = null }, 60)
            }}
            className="rounded-[8px] border p-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              今日新增用户（{data.todaySummary.date.slice(5)}）
            </p>
            <p className="tabular-nums mt-1 text-lg font-semibold" style={{ color: 'var(--text)' }}>
              {data.todaySummary.newUsers} 人
            </p>
            <p
              className="tabular-nums text-[11px]"
              style={{
                color:
                  data.todaySummary.newUsersDelta > 0
                    ? 'var(--success)'
                    : data.todaySummary.newUsersDelta < 0
                      ? 'var(--danger)'
                      : 'var(--text-muted)',
              }}
            >
              {formatDelta(data.todaySummary.newUsersDelta)}
            </p>
          </button>
          <button
            type="button"
            title="点击查看最新成交订单明细"
            onClick={() => {
              if (viewSection !== 'all' && viewSection !== 'search_orders') setViewSection('search_orders')
              if (jumpTimerRef.current !== null) window.clearTimeout(jumpTimerRef.current)
              jumpTimerRef.current = window.setTimeout(() => { jumpToSection('analytics-orders'); jumpTimerRef.current = null }, 60)
            }}
            className="rounded-[8px] border p-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              今日成交订单
            </p>
            <p className="tabular-nums mt-1 text-lg font-semibold" style={{ color: 'var(--text)' }}>
              {data.todaySummary.paidOrders} 单
            </p>
            <p
              className="tabular-nums text-[11px]"
              style={{
                color:
                  data.todaySummary.paidOrdersDelta > 0
                    ? 'var(--success)'
                    : data.todaySummary.paidOrdersDelta < 0
                      ? 'var(--danger)'
                      : 'var(--text-muted)',
              }}
            >
              {formatDelta(data.todaySummary.paidOrdersDelta)}
            </p>
          </button>
          <button
            type="button"
            title="点击查看每日营收趋势"
            onClick={() => {
              setTrendMetric('revenue')
              if (viewSection !== 'all' && viewSection !== 'revenue') setViewSection('revenue')
              if (jumpTimerRef.current !== null) window.clearTimeout(jumpTimerRef.current)
              jumpTimerRef.current = window.setTimeout(() => { jumpToSection('analytics-trend'); jumpTimerRef.current = null }, 60)
            }}
            className="rounded-[8px] border p-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              今日实收营收
            </p>
            <p className="tabular-nums mt-1 text-lg font-semibold" style={{ color: 'var(--text)' }}>
              {formatRevenue(data.todaySummary.cnyCents, data.todaySummary.usdCents)}
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              实时已支付统计
            </p>
          </button>
          <button
            type="button"
            title="点击查看每日内容发布趋势"
            onClick={() => {
              setTrendMetric('published')
              if (viewSection !== 'all' && viewSection !== 'revenue') setViewSection('revenue')
              if (jumpTimerRef.current !== null) window.clearTimeout(jumpTimerRef.current)
              jumpTimerRef.current = window.setTimeout(() => { jumpToSection('analytics-trend'); jumpTimerRef.current = null }, 60)
            }}
            className="rounded-[8px] border p-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              今日新发布内容
            </p>
            <p className="tabular-nums mt-1 text-lg font-semibold" style={{ color: 'var(--text)' }}>
              {data.todaySummary.publishedTotal} 条
            </p>
            <p className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
              视频 {data.todaySummary.publishedVideos} · 图集 {data.todaySummary.publishedGalleries} · 文章 {data.todaySummary.publishedArticles}
            </p>
          </button>
          <button
            type="button"
            title="点击查看每日全站访问趋势（含匿名访客与已登录用户的真实浏览统计）"
            onClick={() => {
              setTrendMetric('activeViews')
              if (viewSection !== 'all' && viewSection !== 'revenue') setViewSection('revenue')
              if (jumpTimerRef.current !== null) window.clearTimeout(jumpTimerRef.current)
              jumpTimerRef.current = window.setTimeout(() => { jumpToSection('analytics-trend'); jumpTimerRef.current = null }, 60)
            }}
            className="col-span-2 rounded-[8px] border p-3 text-left transition-colors hover:bg-[var(--surface-hover)] sm:col-span-1"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              今日全站访问
            </p>
            <p className="tabular-nums mt-1 text-lg font-semibold" style={{ color: 'var(--text)' }}>
              {data.todaySummary.activeViews ?? 0} 次
            </p>
            <p className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {typeof data.todaySummary.activeViewsDelta === 'number'
                ? formatDelta(data.todaySummary.activeViewsDelta)
                : '真实访问足迹'}
            </p>
          </button>
        </div>
      )}

      {showRevenue && (
      <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div
          className="rounded-[8px] border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            新增注册（7 天 / 30 天）
          </p>
          <p className="tabular-nums mt-1.5 text-xl font-semibold" style={{ color: 'var(--text)' }}>
            {conversion.users7d} / {conversion.users30d}
          </p>
        </div>

        <div
          className="rounded-[8px] border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            近 7 天成交订单与收入
          </p>
          <p className="tabular-nums mt-1.5 text-xl font-semibold" style={{ color: 'var(--text)' }}>
            {conversion.orders7d.count} 单
          </p>
          <p className="tabular-nums mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {formatRevenue(conversion.orders7d.cnyCents, conversion.orders7d.usdCents)}
          </p>
        </div>

        <div
          className="rounded-[8px] border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            近 30 天成交订单与收入
          </p>
          <p className="tabular-nums mt-1.5 text-xl font-semibold" style={{ color: 'var(--text)' }}>
            {conversion.orders30d.count} 单
          </p>
          <p className="tabular-nums mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {formatRevenue(conversion.orders30d.cnyCents, conversion.orders30d.usdCents)}
          </p>
        </div>

        <div
          className="rounded-[8px] border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            VIP 卡密核销率
          </p>
          <p className="tabular-nums mt-1.5 text-xl font-semibold" style={{ color: 'var(--text)' }}>
            {conversion.redeemRate}%
          </p>
          <p className="tabular-nums mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            已核销 {conversion.codesUsed} · 可用 {conversion.codesUnused} · 作废{' '}
            {conversion.codesDisabled ??
              Math.max(0, conversion.codesTotal - conversion.codesUsed - conversion.codesUnused)}{' '}
            / 总计 {conversion.codesTotal}
          </p>
        </div>

        <div
          className="rounded-[8px] border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            VIP 付费复购率
          </p>
          <p className="tabular-nums mt-1.5 text-xl font-semibold" style={{ color: 'var(--text)' }}>
            {vipRenewal.renewalRate}%
          </p>
          <p className="tabular-nums mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            复购 {vipRenewal.repeatPayingUsers} / 付费用户 {vipRenewal.totalPayingUsers}
          </p>
        </div>
      </div>

      {/* 全站内容互动概览 */}
      {engagementTotals &&
        (engagementTotals.totalViews > 0 ||
          engagementTotals.totalLikes > 0 ||
          (engagementTotals.totalBookmarks ?? 0) > 0 ||
          (engagementTotals.totalComments ?? 0) > 0) && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border px-4 py-3 text-xs"
          style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text)' }}>
              <Eye className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
              累计浏览：<strong className="tabular-nums">{engagementTotals.totalViews.toLocaleString('zh-CN')}</strong>
              {typeof conversion.views7d === 'number' && typeof conversion.views30d === 'number' && (
                <span className="tabular-nums font-normal" style={{ color: 'var(--text-muted)' }}>
                  （近 7 天 {conversion.views7d.toLocaleString('zh-CN')} · 近 30 天 {conversion.views30d.toLocaleString('zh-CN')}）
                </span>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text)' }}>
              <Heart className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
              累计点赞：<strong className="tabular-nums">{engagementTotals.totalLikes.toLocaleString('zh-CN')}</strong>
            </span>
            {typeof engagementTotals.totalBookmarks === 'number' && (
              <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text)' }}>
                <Bookmark className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
                累计收藏：<strong className="tabular-nums">{engagementTotals.totalBookmarks.toLocaleString('zh-CN')}</strong>
              </span>
            )}
            {typeof engagementTotals.totalComments === 'number' && (
              <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text)' }}>
                <MessageSquare className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
                已审评论：<strong className="tabular-nums">{engagementTotals.totalComments.toLocaleString('zh-CN')}</strong>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 tabular-nums text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <span>视频 {engagementTotals.byType.videos.toLocaleString('zh-CN')}</span>
            <span>·</span>
            <span>图集 {engagementTotals.byType.galleries.toLocaleString('zh-CN')}</span>
            <span>·</span>
            <span>文章 {engagementTotals.byType.articles.toLocaleString('zh-CN')}</span>
          </div>
        </div>
      )}


      {/* 内容库存与权限分布概览（公开 / 登录可见 / VIP 专属 + 草稿 / 定时） */}
      {data.contentDistribution && (
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          aria-label="内容库存与权限分布"
        >
          {(
            [
              { key: 'videos', label: '视频频道', stat: data.contentDistribution.videos },
              { key: 'galleries', label: '写真频道', stat: data.contentDistribution.galleries },
              { key: 'articles', label: '专栏文章', stat: data.contentDistribution.articles },
            ] as const
          ).map(({ key, label, stat }) => {
            const pubTotal = Math.max(0, stat.published)
            const vipPct = pubTotal > 0 ? Math.round((stat.vipCount / pubTotal) * 100) : 0
            const loginPct = pubTotal > 0 ? Math.round((stat.loginCount / pubTotal) * 100) : 0
            const publicPct = Math.max(0, 100 - vipPct - loginPct)
            return (
              <div
                key={key}
                className="space-y-2 rounded-[8px] border p-3.5 text-xs"
                style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: 'var(--text)' }}>
                    {label}
                  </span>
                  <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    已发 {pubTotal} · 草稿 {stat.draft}
                    {stat.scheduled > 0 ? ` · 定时 ${stat.scheduled}` : ''}
                  </span>
                </div>
                <div
                  className="flex h-2 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--surface-subtle)' }}
                  title={`公开 ${stat.publicCount} / 登录可见 ${stat.loginCount} / VIP ${stat.vipCount}`}
                >
                  {pubTotal > 0 && (
                    <>
                      {publicPct > 0 && (
                        <div style={{ width: `${publicPct}%`, backgroundColor: 'var(--text-muted)', opacity: 0.45 }} />
                      )}
                      {loginPct > 0 && (
                        <div style={{ width: `${loginPct}%`, backgroundColor: 'var(--accent)', opacity: 0.7 }} />
                      )}
                      {vipPct > 0 && (
                        <div style={{ width: `${vipPct}%`, backgroundColor: 'var(--vip-text)' }} />
                      )}
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 tabular-nums text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  <span>公开 {stat.publicCount}</span>
                  <span>登录 {stat.loginCount}</span>
                  <span style={{ color: 'var(--vip-text)' }}>VIP {stat.vipCount}（{vipPct}%）</span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* 每日增长与营收趋势柱状图（支持 7 / 14 / 30 / 90 天切换） */}
      {dailyTrend.length > 0 && (
        <section
          id="analytics-trend"
          className="scroll-mt-32 space-y-4 rounded-[8px] border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                近 {dailyTrend.length} 天每日增长与营收趋势
              </h3>
              <p className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                北京时间（UTC+8） · {dailyTrend.length} 天合计 {trendSum} {trendUnit}（日均 {trendAvg} {trendUnit}）
                {peakTrendPt && peakTrendVal > 0 && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      onClick={() => {
                        setTrendView('chart')
                        setSelectedTrendIdx(peakTrendIdx)
                      }}
                      className="border-0 bg-transparent p-0 font-medium underline decoration-dotted underline-offset-2 hover:opacity-80"
                      style={{ color: 'var(--text)' }}
                    >
                      峰值 {peakTrendPt.date.slice(5)}（{peakTrendVal} {trendUnit}）
                    </button>
                  </>
                )}
                {trendMetric === 'revenue' && trendTotals.usdCents > 0 ? ' · USD 按 1:7 折算绘柱' : ''}
                {trendView === 'chart' ? ' · 点击任意日期柱条查看当日明细' : ' · 按日期倒序展示完整收支与发布明细'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-[6px] border p-0.5"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
              >
                {(
                  [
                    { key: 'chart', label: '柱状图' },
                    { key: 'table', label: '明细表' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.key}
                    type="button"
                    onClick={() => setTrendView(mode.key)}
                    className="min-h-8 rounded-[5px] px-2.5 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                    style={trendView === mode.key ? SEG_ACTIVE_STYLE : SEG_IDLE_STYLE}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
              <div
                className="inline-flex flex-wrap rounded-[6px] border p-0.5"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
              >
              {(
                [
                  { key: 'newUsers', label: '新增用户' },
                  { key: 'paidOrders', label: '成交订单' },
                  { key: 'revenue', label: '营收（元）' },
                  { key: 'published', label: '内容发布' },
                  { key: 'activeViews', label: '活跃浏览' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setTrendMetric(tab.key)}
                  className="min-h-8 rounded-[5px] px-2.5 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                  style={trendMetric === tab.key ? SEG_ACTIVE_STYLE : SEG_IDLE_STYLE}
                >
                  {tab.label}
                </button>
              ))}
              </div>
            </div>
          </div>

          {trendView === 'table' ? (
            <div className="max-h-80 overflow-auto rounded-[6px] border" style={{ borderColor: 'var(--border)' }}>
              <table className="w-full min-w-[580px] border-collapse text-left text-xs tabular-nums">
                <thead className="sticky top-0 z-10" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                  <tr className="border-b" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                    <th className="px-3 py-2 font-medium">日期</th>
                    <th className="px-3 py-2 font-medium">新增用户</th>
                    <th className="px-3 py-2 font-medium">成交订单</th>
                    <th className="px-3 py-2 font-medium">实收营收</th>
                    <th className="px-3 py-2 font-medium">内容发布（总 / 视 · 图 · 文）</th>
                    <th className="px-3 py-2 font-medium">活跃浏览足迹</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {dailyTrend
                    .slice()
                    .reverse()
                    .map((pt) => (
                      <tr key={pt.date} className="hover:bg-[var(--surface-subtle)]">
                        <td className="px-3 py-2 font-medium" style={{ color: 'var(--text)' }}>
                          {pt.date}
                        </td>
                        <td className="px-3 py-2" style={{ color: pt.newUsers > 0 ? 'var(--text)' : 'var(--text-muted)' }}>
                          {pt.newUsers} 人
                        </td>
                        <td className="px-3 py-2" style={{ color: pt.paidOrders > 0 ? 'var(--text)' : 'var(--text-muted)' }}>
                          {pt.paidOrders} 单
                        </td>
                        <td className="px-3 py-2 font-medium" style={{ color: pt.cnyCents > 0 || pt.usdCents > 0 ? 'var(--text)' : 'var(--text-muted)' }}>
                          {formatRevenue(pt.cnyCents, pt.usdCents)}
                        </td>
                        <td className="px-3 py-2" style={{ color: (pt.publishedTotal ?? 0) > 0 ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                          <strong style={{ color: 'var(--text)' }}>{pt.publishedTotal ?? 0}</strong> 条
                          <span className="ml-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            (视 {pt.publishedVideos ?? 0} / 图 {pt.publishedGalleries ?? 0} / 文 {pt.publishedArticles ?? 0})
                          </span>
                        </td>
                        <td className="px-3 py-2" style={{ color: (pt.activeViews ?? 0) > 0 ? 'var(--text)' : 'var(--text-muted)' }}>
                          {pt.activeViews ?? 0} 次
                        </td>
                      </tr>
                    ))}
                </tbody>
                <tfoot>
                  <tr
                    className="border-t font-semibold"
                    style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text)' }}
                  >
                    <td className="px-3 py-2">合计（{dailyTrend.length} 天）</td>
                    <td className="px-3 py-2">{trendTotals.newUsers} 人</td>
                    <td className="px-3 py-2">{trendTotals.paidOrders} 单</td>
                    <td className="px-3 py-2">{formatRevenue(trendTotals.cnyCents, trendTotals.usdCents)}</td>
                    <td className="px-3 py-2">
                      {trendTotals.publishedTotal} 条
                      <span className="ml-1.5 text-[11px] font-normal" style={{ color: 'var(--text-secondary)' }}>
                        (视 {trendTotals.publishedVideos} / 图 {trendTotals.publishedGalleries} / 文 {trendTotals.publishedArticles})
                      </span>
                    </td>
                    <td className="px-3 py-2">{trendTotals.activeViews} 次</td>
                  </tr>
                  {dailyTrend.length > 0 && (
                    <tr
                      className="border-t"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                    >
                      <td className="px-3 py-1.5 font-medium">日均（{dailyTrend.length} 天）</td>
                      <td className="px-3 py-1.5">{(trendTotals.newUsers / dailyTrend.length).toFixed(1)} 人</td>
                      <td className="px-3 py-1.5">{(trendTotals.paidOrders / dailyTrend.length).toFixed(1)} 单</td>
                      <td className="px-3 py-1.5">
                        {formatRevenue(
                          Math.round(trendTotals.cnyCents / dailyTrend.length),
                          Math.round(trendTotals.usdCents / dailyTrend.length),
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        {(trendTotals.publishedTotal / dailyTrend.length).toFixed(1)} 条
                      </td>
                      <td className="px-3 py-1.5">{(trendTotals.activeViews / dailyTrend.length).toFixed(1)} 次</td>
                    </tr>
                  )}
                </tfoot>
              </table>
            </div>
          ) : (
          <>
          <div className="overflow-x-auto pb-1">
            <div
              className="grid items-end gap-1 pt-2"
              style={{
                minWidth: dailyTrend.length >= 90 ? '960px' : dailyTrend.length >= 30 ? '680px' : '520px',
                gridTemplateColumns: `repeat(${dailyTrend.length}, minmax(0, 1fr))`,
              }}
            >
              {dailyTrend.map((pt, idx) => {
                const val = trendValues[idx] || 0
                const pct = val > 0 ? Math.max(8, Math.round((val / maxTrendVal) * 100)) : 4
                const isSelected = activeTrendIdx === idx
                const isPeak = idx === peakTrendIdx && peakTrendVal > 0
                const tickStep =
                  dailyTrend.length <= 7
                    ? 1
                    : dailyTrend.length <= 14
                      ? 2
                      : dailyTrend.length <= 30
                        ? 5
                        : 10
                const showDateLabel =
                  idx === 0 || idx === dailyTrend.length - 1 || idx % tickStep === 0 || isSelected || isPeak
                const showValLabel =
                  (val > 0 && (dailyTrend.length <= 30 || isSelected || isPeak)) || isSelected
                const tooltip = `${pt.date}：新增 ${pt.newUsers} 人 · 成交 ${pt.paidOrders} 单 · ${formatRevenue(pt.cnyCents, pt.usdCents)} · 发布 ${pt.publishedTotal ?? 0} 条`
                return (
                  <button
                    key={pt.date}
                    type="button"
                    title={tooltip}
                    aria-pressed={isSelected}
                    data-trend-date={pt.date}
                    data-trend-peak={isPeak ? 'true' : undefined}
                    onClick={() => setSelectedTrendIdx(idx)}
                    className="touch-manipulation group flex flex-col items-center gap-1 rounded-[5px] border-0 bg-transparent p-0.5 transition-colors"
                    style={isSelected ? { backgroundColor: 'var(--surface-subtle)' } : undefined}
                  >
                    <span
                      className="tabular-nums h-4 text-[10.5px] font-medium leading-4"
                      style={{ color: val > 0 ? 'var(--text)' : 'var(--text-muted)' }}
                    >
                      {showValLabel ? val : '\u00A0'}
                    </span>
                    <div
                      className="flex h-28 w-full items-end rounded-[4px] p-0.5"
                      style={{ backgroundColor: 'var(--surface-subtle)' }}
                    >
                      <div
                        className="w-full rounded-[3px] transition-opacity duration-200 group-hover:opacity-80"
                        style={{
                          height: `${pct}%`,
                          backgroundColor: val > 0 ? 'var(--accent)' : 'var(--border)',
                          opacity: val > 0 ? 1 : isSelected ? 0.8 : 0.45,
                        }}
                      />
                    </div>
                    <span
                      className="tabular-nums h-4 whitespace-nowrap text-[10.5px] leading-4"
                      style={{
                        color: isSelected || isPeak ? 'var(--text)' : 'var(--text-muted)',
                        fontWeight: isSelected || isPeak ? 600 : 400,
                      }}
                    >
                      {showDateLabel ? pt.label : '\u00A0'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {activeTrendPt && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border px-3 py-2 text-xs tabular-nums"
              style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            >
              <span className="font-semibold" style={{ color: 'var(--text)' }}>
                {activeTrendPt.date} 当日明细
              </span>
              <div className="flex flex-wrap items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                <span>新增用户 <strong style={{ color: 'var(--text)' }}>{activeTrendPt.newUsers}</strong> 人</span>
                <span>·</span>
                <span>成交订单 <strong style={{ color: 'var(--text)' }}>{activeTrendPt.paidOrders}</strong> 单</span>
                <span>·</span>
                <span>营收 <strong style={{ color: 'var(--text)' }}>{formatRevenue(activeTrendPt.cnyCents, activeTrendPt.usdCents)}</strong></span>
                <span>·</span>
                <span>
                  发布 <strong style={{ color: 'var(--text)' }}>{activeTrendPt.publishedTotal ?? 0}</strong> 条
                  （视 {activeTrendPt.publishedVideos ?? 0} / 图 {activeTrendPt.publishedGalleries ?? 0} / 文 {activeTrendPt.publishedArticles ?? 0}）
                </span>
              </div>
            </div>
          )}
          </>
          )}
        </section>
      )}

      {/* 所选周期环比对比与支付渠道/套餐营收分布 */}
      {data.periodComparison && (
        <section
          className="space-y-4 rounded-[8px] border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              近 {data.periodComparison.days} 天周期环比与营收结构
            </h3>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              对比前 {data.periodComparison.days} 天同期表现
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {(() => {
              const { current, previous } = data.periodComparison!
              const currRevApprox = current.cnyCents + current.usdCents * 7
              const prevRevApprox = previous.cnyCents + previous.usdCents * 7
              const cards = [
                {
                  label: '新增用户',
                  val: `${current.newUsers} 人`,
                  growth: formatPeriodGrowth(current.newUsers, previous.newUsers),
                },
                {
                  label: '成交订单',
                  val: `${current.paidOrders} 单`,
                  growth: formatPeriodGrowth(current.paidOrders, previous.paidOrders),
                },
                {
                  label: '周期实收',
                  val: formatRevenue(current.cnyCents, current.usdCents),
                  growth: formatPeriodGrowth(currRevApprox, prevRevApprox),
                },
                {
                  label: '新发布内容',
                  val: `${current.publishedTotal} 条`,
                  growth: formatPeriodGrowth(current.publishedTotal, previous.publishedTotal),
                },
              ]
              return cards.map((c) => (
                <div
                  key={c.label}
                  className="rounded-[6px] border p-3"
                  style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                >
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{c.label}</p>
                  <p className="tabular-nums mt-1 text-base font-semibold" style={{ color: 'var(--text)' }}>{c.val}</p>
                  <p
                    className="tabular-nums mt-0.5 text-[11px] font-medium"
                    style={{
                      color:
                        c.growth.tone === 'up'
                          ? 'var(--success)'
                          : c.growth.tone === 'down'
                            ? 'var(--danger)'
                            : 'var(--text-muted)',
                    }}
                  >
                    {c.growth.label}
                  </p>
                </div>
              ))
            })()}
          </div>

          {data.revenueBreakdown &&
            (data.revenueBreakdown.byProvider.length > 0 || data.revenueBreakdown.byPlan.length > 0) && (
              <div className="grid grid-cols-1 gap-4 border-t pt-4 lg:grid-cols-2" style={{ borderColor: 'var(--border)' }}>
                <div className="space-y-2">
                  <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    支付渠道分布（近 {data.periodComparison.days} 天）
                  </p>
                  <div className="space-y-1.5">
                    {(() => {
                      const totalCnt = Math.max(1, data.revenueBreakdown!.byProvider.reduce((s, i) => s + i.count, 0))
                      return data.revenueBreakdown!.byProvider.map((item) => {
                        const pct = Math.round((item.count / totalCnt) * 100)
                        const providerLabel =
                          !item.provider || item.provider.toLowerCase() === 'other' ? '其他' : item.provider.toUpperCase()
                        return (
                          <button
                            key={item.provider}
                            type="button"
                            onClick={() => {
                              setOrderFilter(providerLabel)
                              if (viewSection !== 'all') {
                                setViewSection('search_orders')
                              }
                              if (jumpTimerRef.current !== null) window.clearTimeout(jumpTimerRef.current); jumpTimerRef.current = window.setTimeout(() => { jumpToSection('analytics-orders'); jumpTimerRef.current = null }, 60)
                            }}
                            title="点击筛选该支付渠道的成交订单"
                            className="block w-full space-y-1 rounded-[5px] border-0 bg-transparent p-1.5 text-left text-xs transition-colors hover:bg-[var(--surface-subtle)]"
                          >
                            <div className="flex items-center justify-between gap-2 tabular-nums">
                              <span className="font-medium" style={{ color: 'var(--text)' }}>{providerLabel}</span>
                              <span style={{ color: 'var(--text-secondary)' }}>
                                {item.count} 单 ({pct}%) · {formatRevenue(item.cnyCents, item.usdCents)}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                              <div className="h-full rounded-full" style={{ width: `${Math.max(4, pct)}%`, backgroundColor: 'var(--accent)' }} />
                            </div>
                          </button>
                        )
                      })
                    })()}
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    VIP 套餐销量分布（近 {data.periodComparison.days} 天）
                  </p>
                  <div className="space-y-1.5">
                    {(() => {
                      const totalCnt = Math.max(1, data.revenueBreakdown!.byPlan.reduce((s, i) => s + i.count, 0))
                      return data.revenueBreakdown!.byPlan.map((item) => {
                        const pct = Math.round((item.count / totalCnt) * 100)
                        return (
                          <button
                            key={item.planName}
                            type="button"
                            onClick={() => {
                              setOrderFilter(item.planName)
                              if (viewSection !== 'all') {
                                setViewSection('search_orders')
                              }
                              if (jumpTimerRef.current !== null) window.clearTimeout(jumpTimerRef.current); jumpTimerRef.current = window.setTimeout(() => { jumpToSection('analytics-orders'); jumpTimerRef.current = null }, 60)
                            }}
                            title="点击筛选该 VIP 套餐的成交订单"
                            className="block w-full space-y-1 rounded-[5px] border-0 bg-transparent p-1.5 text-left text-xs transition-colors hover:bg-[var(--surface-subtle)]"
                          >
                            <div className="flex items-center justify-between gap-2 tabular-nums">
                              <span className="truncate font-medium" style={{ color: 'var(--text)' }}>{item.planName}</span>
                              <span className="shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                {item.count} 单 ({pct}%) · {formatRevenue(item.cnyCents, item.usdCents)}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                              <div className="h-full rounded-full" style={{ width: `${Math.max(4, pct)}%`, backgroundColor: 'var(--vip-text)' }} />
                            </div>
                          </button>
                        )
                      })
                    })()}
                  </div>
                </div>
              </div>
            )}
        </section>
      )}
      </>
      )}

      {showContent && (
      <>
      {/* 定时发布队列 + 即将到期 VIP */}
      <div id="analytics-ops" className="scroll-mt-32 grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* 定时发布排期队列 */}
        <section
          className="space-y-3 rounded-[8px] border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
              <CalendarClock className="h-4 w-4" />
              <span>
                定时发布排期队列 ({schedFilter === 'all' ? scheduledQueue.length : `${filteredScheduledQueue.length}/${scheduledQueue.length}`})
              </span>
            </h3>
            {scheduledQueue.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex rounded-[6px] border p-0.5"
                  style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                >
                  {(
                    [
                      { key: 'all', label: '全部' },
                      { key: 'videos', label: '视频' },
                      { key: 'galleries', label: '图集' },
                      { key: 'articles', label: '文章' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setSchedFilter(tab.key)}
                      className="min-h-7 rounded-[5px] border-0 px-2 text-[11px] font-medium transition-colors"
                      style={
                        schedFilter === tab.key
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                          : { backgroundColor: 'transparent', color: 'var(--text-secondary)' }
                      }
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                {filteredScheduledQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const visibleKeys = filteredScheduledQueue.map((it) => `${it.type}:${it.id}`)
                      const allVisibleSelected = visibleKeys.every((k) => selectedSched.includes(k))
                      setSelectedSched((prev) =>
                        allVisibleSelected
                          ? prev.filter((k) => !visibleKeys.includes(k))
                          : Array.from(new Set([...prev, ...visibleKeys])),
                      )
                    }}
                    className="border-0 bg-transparent p-0 text-[11px] font-medium hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {filteredScheduledQueue.every((it) => selectedSched.includes(`${it.type}:${it.id}`))
                      ? '取消全选'
                      : '全选当前'}
                  </button>
                )}
              </div>
            )}
          </div>

          {selectedSched.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-2 rounded-[6px] border p-2.5 text-xs"
              style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            >
              <span className="font-medium" style={{ color: 'var(--text)' }}>
                已选 {selectedSched.length} 项：
              </span>
              <button
                type="button"
                disabled={schedBusy}
                onClick={() => {
                  const targets = scheduledQueue.filter((it) => selectedSched.includes(`${it.type}:${it.id}`))
                  void runScheduleAction('publish_now', targets.map((t) => ({ type: t.type, id: t.id })))
                }}
                className="inline-flex min-h-8 items-center gap-1 rounded-[5px] px-2.5 text-[11px] font-medium disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Send className="h-3 w-3" />
                <span>一键立即发布</span>
              </button>
              <button
                type="button"
                disabled={schedBusy}
                onClick={() => {
                  const targets = scheduledQueue.filter((it) => selectedSched.includes(`${it.type}:${it.id}`))
                  void runScheduleAction('shift_days', targets.map((t) => ({ type: t.type, id: t.id })), { days: 1 })
                }}
                className="min-h-8 rounded-[5px] border px-2.5 text-[11px] font-medium disabled:opacity-50"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text)' }}
              >
                顺延 1 天
              </button>
              <div className="flex flex-wrap items-center gap-1.5">
                <ChineseDateTimePicker
                  compact
                  value={customSchedDate}
                  onChange={setCustomSchedDate}
                  placeholder="选择目标发布时间"
                  ariaLabel="选择目标发布时间"
                  className="w-52 max-w-full"
                />
                <button
                  type="button"
                  disabled={schedBusy || !customSchedDate}
                  onClick={() => {
                    const parsed = new Date(customSchedDate)
                    if (!Number.isFinite(parsed.getTime())) {
                      onMessage('err', '请输入有效的目标发布时间')
                      return
                    }
                    const targets = scheduledQueue.filter((it) => selectedSched.includes(`${it.type}:${it.id}`))
                    void runScheduleAction('set_date', targets.map((t) => ({ type: t.type, id: t.id })), {
                      targetIso: parsed.toISOString(),
                    })
                  }}
                  className="min-h-8 rounded-[5px] border px-2.5 text-[11px] font-medium disabled:opacity-40"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                >
                  应用改期
                </button>
              </div>
            </div>
          )}

          {scheduledQueue.length === 0 ? (
            <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              当前暂无未来排期内容
            </p>
          ) : filteredScheduledQueue.length === 0 ? (
            <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              当前频道筛选下暂无排期内容
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {filteredScheduledQueue.map((item) => {
                const key = `${item.type}:${item.id}`
                const checked = selectedSched.includes(key)
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-2.5 py-2.5 text-xs"
                  >
                      <button
                      type="button"
                      aria-label={`选择 ${item.title}`}
                      onClick={() => toggleSchedKey(key)}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[4px] border-0 bg-transparent"
                      style={{ color: checked ? 'var(--text)' : 'var(--text-muted)' }}
                    >
                      {checked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium" style={{ color: 'var(--text)' }}>
                        [{TYPE_LABEL[item.type]}] {item.title}
                      </p>
                      <p className="tabular-nums mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        预定发布：{new Date(item.publishedAt).toLocaleString('zh-CN')} · {item.accessLevel.toUpperCase()}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={schedBusy}
                        onClick={() => void runScheduleAction('publish_now', [{ type: item.type, id: item.id }])}
                        className="min-h-8 rounded-[5px] border px-2 text-[11px] font-medium disabled:opacity-50"
                        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                      >
                        立即发
                      </button>
                      <button
                        type="button"
                        disabled={schedBusy}
                        onClick={() =>
                          void runScheduleAction('shift_days', [{ type: item.type, id: item.id }], { days: 1 })
                        }
                        className="min-h-8 rounded-[5px] border px-2 text-[11px] disabled:opacity-50"
                        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                      >
                        +1天
                      </button>
                      <a
                        href={item.adminUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-8 items-center gap-0.5 px-1 text-[11px] hover:underline"
                        style={{ color: 'var(--text-secondary)' }}
                        title="在原生后台编辑"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* 7 天内即将到期 VIP */}
        <section
          className="space-y-3 rounded-[8px] border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
              <Crown className="h-4 w-4" style={{ color: 'var(--vip-text)' }} />
              <span>7 天内即将到期 VIP ({expiringVips.length})</span>
            </h3>
            {expiringVips.length > 0 && (
              <button
                type="button"
                disabled={reminding}
                onClick={() => void handleSendVipReminders()}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium disabled:opacity-50"
                style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
              >
                <Bell className="h-3.5 w-3.5" />
                <span>{reminding ? '发送中...' : '一键发送续费提醒'}</span>
              </button>
            )}
          </div>
          {expiringVips.length === 0 ? (
            <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              近 7 天内暂无即将到期的 VIP 会员
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {expiringVips.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium" style={{ color: 'var(--text)' }}>
                      {u.name}
                      <span className="ml-1.5 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                        {u.email}
                      </span>
                    </p>
                    <p className="tabular-nums mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      剩余 {u.daysLeft} 天 · 到期：{new Date(u.vipExpiresAt).toLocaleDateString('zh-CN')}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={reminding}
                      onClick={() => void handleSendVipReminders([u.id])}
                      className="min-h-8 rounded-[5px] border px-2.5 text-[11px] font-medium disabled:opacity-50"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    >
                      提醒续费
                    </button>
                    <a
                      href={`/admin/collections/users/${u.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="在原生后台查看或延期该会员"
                      aria-label={`在原生后台查看 ${u.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-[5px] border transition-colors hover:bg-[var(--surface-hover)]"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 全站热门内容排行（支持按频道筛选与浏览/点赞切换） */}
      <section
        id="analytics-top"
        className="scroll-mt-32 space-y-3 rounded-[8px] border p-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
            <Flame className="h-4 w-4" />
            <span>全站热门内容 Top 10</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-[6px] border p-0.5"
              style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            >
              {(
                [
                  { key: 'all', label: '全部' },
                  { key: 'videos', label: '视频' },
                  { key: 'galleries', label: '图集' },
                  { key: 'articles', label: '文章' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setTopFilter(tab.key)}
                  className="min-h-9 rounded-[4px] border-0 px-2.5 text-[11px] font-medium transition-colors sm:min-h-7 sm:px-2"
                  style={
                    topFilter === tab.key
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                      : { backgroundColor: 'transparent', color: 'var(--text-secondary)' }
                  }
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div
              className="inline-flex rounded-[6px] border p-0.5"
              style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            >
              <button
                type="button"
                onClick={() => setTopSort('views')}
                className="min-h-9 rounded-[4px] border-0 px-2.5 text-[11px] font-medium transition-colors sm:min-h-7 sm:px-2"
                style={
                  topSort === 'views'
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                    : { backgroundColor: 'transparent', color: 'var(--text-secondary)' }
                }
              >
                按浏览
              </button>
              <button
                type="button"
                onClick={() => setTopSort('likes')}
                className="min-h-9 rounded-[4px] border-0 px-2.5 text-[11px] font-medium transition-colors sm:min-h-7 sm:px-2"
                style={
                  topSort === 'likes'
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                    : { backgroundColor: 'transparent', color: 'var(--text-secondary)' }
                }
              >
                按点赞
              </button>
              <button
                type="button"
                onClick={() => setTopSort('bookmarks')}
                className="min-h-9 rounded-[4px] border-0 px-2.5 text-[11px] font-medium transition-colors sm:min-h-7 sm:px-2"
                style={
                  topSort === 'bookmarks'
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                    : { backgroundColor: 'transparent', color: 'var(--text-secondary)' }
                }
              >
                按收藏
              </button>
              <button
                type="button"
                onClick={() => setTopSort('engagement')}
                className="min-h-9 rounded-[4px] border-0 px-2.5 text-[11px] font-medium transition-colors sm:min-h-7 sm:px-2"
                style={
                  topSort === 'engagement'
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                    : { backgroundColor: 'transparent', color: 'var(--text-secondary)' }
                }
              >
                按互动率
              </button>
            </div>
            <input
              type="search"
              value={topKeyword}
              onChange={(e) => setTopKeyword(e.target.value)}
              placeholder="筛标题..."
              aria-label="筛选热门榜单标题"
              className="h-9 w-full rounded-[6px] border px-2.5 text-base sm:h-8 sm:w-36 sm:text-xs"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
            />
          </div>
        </div>
        {filteredTopAll.length === 0 ? (
          <p className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            当前筛选下暂无已发布内容
          </p>
        ) : (
          <div className="space-y-2">
            {filteredTopAll.map((item, idx) => (
              <div
                key={`all-${item.type}-${item.id}`}
                className="flex flex-col justify-between gap-2 rounded-[6px] border px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--border)',
                }}
              >
                <Link
                  prefetch={false}
                  href={item.href}
                  title={item.title}
                  className="min-w-0 flex-1 break-words font-medium leading-snug hover:underline"
                  style={{ color: 'var(--text)' }}
                >
                  <span className="tabular-nums mr-1.5 opacity-60">{idx + 1}.</span>
                  <span className="mr-1 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                    [{TYPE_LABEL[item.type]}]
                  </span>
                  {item.title}
                </Link>
                <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                  <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {item.viewCount} 浏览 · {item.likeCount} 赞{typeof item.bookmarkCount === 'number' ? ` · ${item.bookmarkCount} 藏` : ''}
                    {item.viewCount > 0 ? ` · 互动 ${(((item.likeCount + (item.bookmarkCount ?? 0)) / item.viewCount) * 100).toFixed(1)}%` : ''}
                  </span>
                  <a
                    href={item.adminUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="在原生后台编辑"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border hover:bg-[var(--surface-hover)] sm:h-7 sm:w-7"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 热门 VIP 内容排行 */}
      <section
        className="space-y-3 rounded-[8px] border p-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
          热门 VIP 专属内容（按浏览量）
        </h3>
        {topVipContent.length === 0 ? (
          <p className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            暂无已发布的 VIP 专属内容
          </p>
        ) : (
          <div className="space-y-2">
            {topVipContent.map((item, idx) => (
              <div
                key={`${item.type}-${item.id}`}
                className="flex flex-col justify-between gap-2 rounded-[6px] border px-3.5 py-2.5 text-xs transition-colors hover:border-[var(--border-strong)] sm:flex-row sm:items-center"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--border)',
                }}
              >
                <Link
                  prefetch={false}
                  href={item.href}
                  title={item.title}
                  className="min-w-0 flex-1 break-words font-medium leading-snug hover:underline"
                  style={{ color: 'var(--text)' }}
                >
                  <span className="tabular-nums mr-1.5 opacity-60">{idx + 1}.</span>
                  <span className="mr-1 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                    [{TYPE_LABEL[item.type]}]
                  </span>
                  {item.title}
                </Link>
                <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                  <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {item.viewCount} 浏览 · {item.likeCount} 赞{typeof item.bookmarkCount === 'number' ? ` · ${item.bookmarkCount} 藏` : ''}
                    {item.viewCount > 0 ? ` · 互动 ${(((item.likeCount + (item.bookmarkCount ?? 0)) / item.viewCount) * 100).toFixed(1)}%` : ''}
                  </span>
                  {item.adminUrl ? (
                    <a
                      href={item.adminUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="在原生后台编辑"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border hover:bg-[var(--surface-hover)] sm:h-7 sm:w-7"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      </>
      )}

      {showSearchOrders && (
      <>
      {/* 站内搜索热词与无结果词（内容缺口） */}
      <section
        id="analytics-search"
        className="scroll-mt-32 space-y-4 rounded-[8px] border p-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
              <Search className="h-4 w-4" />
              近 {searchStats?.days ?? trendDays} 天站内搜索热词与无结果词
            </h3>
            <p className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {searchStats
                ? `累计搜索 ${searchStats.summary.totalSearches} 次 · 独立词 ${searchStats.summary.uniqueKeywords} 个 · 无结果 ${searchStats.summary.zeroResultSearches} 次（${searchStats.summary.zeroResultRate}%）`
                : '自动统计用户前台搜索词与 0 结果内容缺口'}
            </p>
          </div>
          <button
            type="button"
            disabled={clearingSearch}
            onClick={handleClearOldSearchLogs}
            className="inline-flex min-h-8 items-center gap-1 rounded-[6px] border px-2.5 text-xs transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {clearingSearch ? '清理中...' : '清理 90 天前日志'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* 热门搜索词 */}
          <div className="space-y-2">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              热门搜索词 Top 20（可一键设为前台推荐热词）
            </div>
            {!searchStats || searchStats.topKeywords.length === 0 ? (
              <p className="rounded-[6px] border py-6 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                暂无搜索记录（用户在前台使用搜索后将自动汇聚）
              </p>
            ) : (
              <div className="max-h-[348px] space-y-1.5 overflow-y-auto pb-1 pr-0.5">
                {searchStats.topKeywords.map((item, idx) => {
                  const displayKw = safeTruncateChars(item.keyword, 24)
                  return (
                    <div
                      key={item.keyword}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border px-3 py-2 text-xs"
                      style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2">
                        <span className="tabular-nums mt-0.5 w-4 shrink-0 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <Link
                            prefetch={false}
                            href={`/search?q=${encodeURIComponent(item.keyword)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={item.keyword}
                            className="block break-words font-medium leading-snug hover:underline"
                            style={{ color: 'var(--text)' }}
                          >
                            {displayKw}
                          </Link>
                          <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {item.count} 次 · 均命中 {item.avgResults}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {item.isHot ? (
                          <span className="shrink-0 rounded-[4px] px-2 py-0.5 text-[11px]" style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}>
                            已推荐
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={promotingKw === item.keyword}
                            onClick={() => void handlePromoteHotKeyword(item.keyword)}
                            title="设为前台推荐热词"
                            className="touch-manipulation inline-flex h-8 shrink-0 items-center gap-1 rounded-[5px] border px-2 text-[11px] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
                            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
                          >
                            <Plus className="h-3 w-3" />
                            <span>{promotingKw === item.keyword ? '设置中' : '热词'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          title="屏蔽该搜索词：加入黑名单并清除历史记录"
                          aria-label={`屏蔽搜索词 ${item.keyword}`}
                          disabled={busySearchKw !== null}
                          onClick={() => void handleDeleteOrBlacklistKeyword(item.keyword, 'blacklistKeyword')}
                          className="touch-manipulation inline-flex h-8 items-center gap-1 rounded-[5px] border px-2 text-[11px] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-45"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
                        >
                          <Ban className="h-3 w-3 shrink-0" />
                          <span>屏蔽</span>
                        </button>
                        <button
                          type="button"
                          title="删除该搜索词的历史统计记录"
                          aria-label={`删除搜索词 ${item.keyword}`}
                          disabled={busySearchKw !== null}
                          onClick={() => void handleDeleteOrBlacklistKeyword(item.keyword, 'deleteKeyword')}
                          className="touch-manipulation inline-flex h-8 items-center gap-1 rounded-[5px] border px-2 text-[11px] transition-colors hover:bg-[var(--danger-soft)] disabled:opacity-45"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--danger)' }}
                        >
                          <Trash2 className="h-3 w-3 shrink-0" />
                          <span>删除</span>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* 无结果搜索词 */}
          <div className="space-y-2">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              无结果搜索词 Top 20（用户想看但站内暂无的内容）
            </div>
            {!searchStats || searchStats.zeroResultKeywords.length === 0 ? (
              <p className="rounded-[6px] border py-6 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                太棒了，当前时间段暂无 0 结果搜索词
              </p>
            ) : (
              <div className="max-h-[348px] space-y-1.5 overflow-y-auto pb-1 pr-0.5">
                {searchStats.zeroResultKeywords.map((item, idx) => {
                  const displayKw = safeTruncateChars(item.keyword, 24)
                  return (
                    <div
                      key={item.keyword}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border px-3 py-2 text-xs"
                      style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2">
                        <span className="tabular-nums mt-0.5 w-4 shrink-0 text-[11px] font-semibold" style={{ color: 'var(--danger)' }}>
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <span title={item.keyword} className="block break-words font-medium leading-snug" style={{ color: 'var(--text)' }}>
                            {displayKw}
                          </span>
                          <span
                            className="tabular-nums mt-0.5 inline-block rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium"
                            style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                          >
                            0 结果 × {item.zeroCount}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Link
                          prefetch={false}
                          href={`/search?q=${encodeURIComponent(item.keyword)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="在前台核验该搜索词"
                          className="touch-manipulation inline-flex h-8 items-center gap-1 rounded-[5px] border px-2 text-[11px] transition-colors hover:bg-[var(--surface-hover)]"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>核验</span>
                        </Link>
                        <button
                          type="button"
                          title="屏蔽该搜索词：加入黑名单并清除历史记录"
                          aria-label={`屏蔽无结果词 ${item.keyword}`}
                          disabled={busySearchKw !== null}
                          onClick={() => void handleDeleteOrBlacklistKeyword(item.keyword, 'blacklistKeyword')}
                          className="touch-manipulation inline-flex h-8 items-center gap-1 rounded-[5px] border px-2 text-[11px] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-45"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
                        >
                          <Ban className="h-3 w-3 shrink-0" />
                          <span>屏蔽</span>
                        </button>
                        <button
                          type="button"
                          title="删除该搜索词的历史统计记录"
                          aria-label={`删除无结果词 ${item.keyword}`}
                          disabled={busySearchKw !== null}
                          onClick={() => void handleDeleteOrBlacklistKeyword(item.keyword, 'deleteKeyword')}
                          className="touch-manipulation inline-flex h-8 items-center gap-1 rounded-[5px] border px-2 text-[11px] transition-colors hover:bg-[var(--danger-soft)] disabled:opacity-45"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--danger)' }}
                        >
                          <Trash2 className="h-3 w-3 shrink-0" />
                          <span>删除</span>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* 热搜词黑名单管理条（内置自动过滤 {search_term_string} 等爬虫模板占位词） */}
        <div
          className="space-y-2.5 border-t pt-3.5"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex flex-col justify-between gap-2 @xl:flex-row @xl:items-center">
            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                搜索词过滤黑名单
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                系统已内置自动拦截 <code className="font-mono">{'{search_term_string}'}</code> 等爬虫占位符；拉黑词汇将不再进入统计。
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const kw = newBlacklistKw.trim()
                if (!kw) return
                setNewBlacklistKw('')
                void handleDeleteOrBlacklistKeyword(kw, 'blacklistKeyword')
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={newBlacklistKw}
                onChange={(e) => setNewBlacklistKw(e.target.value)}
                placeholder="手动添加屏蔽词..."
                className="h-9 min-w-[160px] rounded-[6px] border px-2.5 text-base sm:text-xs"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text)' }}
              />
              <button
                type="submit"
                disabled={busySearchKw !== null || !newBlacklistKw.trim()}
                className="touch-manipulation inline-flex min-h-9 shrink-0 items-center gap-1 rounded-[6px] border px-3 text-xs font-medium disabled:opacity-45"
                style={{ borderColor: 'var(--border)', color: 'var(--text)', backgroundColor: 'var(--surface)' }}
              >
                <Ban className="h-3.5 w-3.5" />
                <span>加入黑名单</span>
              </button>
            </form>
          </div>
          {searchStats?.blacklist && searchStats.blacklist.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {searchStats.blacklist.map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px]"
                  style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                >
                  <span>{kw}</span>
                  <button
                    type="button"
                    aria-label={`移出黑名单 ${kw}`}
                    disabled={busySearchKw !== null}
                    onClick={() => void handleUnblacklistKeyword(kw)}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full border-0 bg-transparent hover:bg-[var(--surface-hover)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 最新成交订单速览（近 50 笔） */}
      <section
        id="analytics-orders"
        className="scroll-mt-32 space-y-3 rounded-[8px] border p-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
              <Receipt className="h-4 w-4" />
              <span>最新成交订单速览（近 {recentPaidOrders.length} 笔）</span>
            </h3>
            {Object.entries(orderProviderCounts).map(([provider, cnt]) => {
              const isSelectedProv = orderFilter.trim().toUpperCase() === provider
              return (
                <button
                  key={provider}
                  type="button"
                  onClick={() => setOrderFilter(isSelectedProv ? '' : provider)}
                  title={isSelectedProv ? '点击取消筛选' : `仅看 ${provider} 渠道订单`}
                  className="tabular-nums min-h-8 rounded-[4px] border px-2 py-0.5 text-[11px] font-medium transition-colors sm:min-h-6"
                  style={
                    isSelectedProv
                      ? { backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-ink)' }
                      : { backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                  }
                >
                  {provider} · {cnt}单
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {recentPaidOrders.length > 0 && (
              <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:flex-nowrap">
                <input
                  type="search"
                  value={orderFilter}
                  onChange={(e) => setOrderFilter(e.target.value)}
                  placeholder="筛选订单号 / 用户 / 套餐..."
                  aria-label="筛选最新成交订单"
                  className="input-editorial h-10 min-w-[160px] flex-1 px-3 text-base sm:h-8 sm:w-52 sm:flex-none sm:px-2.5 sm:text-xs"
                />
                {orderFilter.trim() && filteredOrderTotals && (
                  <span
                    className="tabular-nums inline-block shrink-0 rounded-[4px] px-2 py-1 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
                  >
                    命中 {filteredPaidOrders.length} 笔 · {formatRevenue(filteredOrderTotals.cnyCents, filteredOrderTotals.usdCents)}
                  </span>
                )}
                {orderFilter.trim() && (
                  <button
                    type="button"
                    onClick={() => setOrderFilter('')}
                    className="min-h-10 shrink-0 rounded-[5px] border px-2.5 text-xs hover:bg-[var(--surface-hover)] sm:min-h-8 sm:text-[11px]"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                  >
                    清除
                  </button>
                )}
              </div>
            )}
            <a
              href="/admin/collections/orders"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs hover:underline"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>查看全部订单</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
        {recentPaidOrders.length === 0 ? (
          <p className="py-5 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            暂无已支付订单记录
          </p>
        ) : filteredPaidOrders.length === 0 ? (
          <p className="py-5 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            没有匹配「{orderFilter}」的订单记录
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                  <th className="py-2 pr-3 font-medium">订单号</th>
                  <th className="py-2 pr-3 font-medium">用户</th>
                  <th className="py-2 pr-3 font-medium">套餐</th>
                  <th className="py-2 pr-3 font-medium">金额</th>
                  <th className="py-2 pr-3 font-medium">通道</th>
                  <th className="py-2 pr-3 font-medium">支付时间</th>
                  <th className="py-2 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredPaidOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-[var(--surface-subtle)]">
                    <td className="tabular-nums py-2.5 pr-3 font-mono text-[11px]" style={{ color: 'var(--text)' }}>
                      <div className="flex items-center gap-1.5">
                        <span>{order.orderNo}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopyOrderNo(order.orderNo)}
                          aria-label={`复制订单号 ${order.orderNo}`}
                          title={copiedOrderNo === order.orderNo ? '已复制' : '复制订单号'}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] border-0 bg-transparent transition-colors hover:bg-[var(--surface-hover)]"
                          style={{ color: copiedOrderNo === order.orderNo ? 'var(--success)' : 'var(--text-muted)' }}
                        >
                          {copiedOrderNo === order.orderNo ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3 w-3" />}
                        </button>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium" style={{ color: 'var(--text)' }}>{order.userLabel}</div>
                      {order.userEmail && (
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{order.userEmail}</div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3" style={{ color: 'var(--text-secondary)' }}>{order.planName}</td>
                    <td className="tabular-nums py-2.5 pr-3 font-semibold" style={{ color: 'var(--text)' }}>
                      {order.currency === 'USD'
                        ? `$${(order.amountCents / 100).toFixed(2)}`
                        : `¥${(order.amountCents / 100).toFixed(2)}`}
                    </td>
                    <td className="py-2.5 pr-3 uppercase text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {!order.provider || order.provider.trim().toLowerCase() === 'other' ? '其他' : order.provider}
                    </td>
                    <td className="tabular-nums py-2.5 pr-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {order.paidAt ? new Date(order.paidAt).toLocaleString('zh-CN') : '-'}
                    </td>
                    <td className="py-2.5 text-right">
                      <a
                        href={order.adminUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center gap-1 rounded-[4px] border px-2.5 text-[11px] hover:bg-[var(--surface-hover)] sm:min-h-7 sm:px-2"
                        style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                      >
                        详情
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr
                  className="border-t font-semibold tabular-nums"
                  style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text)' }}
                >
                  <td className="py-2.5 pr-3" colSpan={3}>
                    {orderFilter.trim()
                      ? `筛选小计（${filteredPaidOrders.length} / ${recentPaidOrders.length} 笔）`
                      : `当前列表合计（${filteredPaidOrders.length} 笔）`}
                  </td>
                  <td className="py-2.5 pr-3" colSpan={4}>
                    {formatRevenue(filteredOrderTotals.cnyCents, filteredOrderTotals.usdCents)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
      </>
      )}
    </div>
  )
}
