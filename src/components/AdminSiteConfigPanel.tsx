'use client'

import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Megaphone,
  Save,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import Link from 'next/link'
import React, { useCallback, useEffect, useRef, useState } from 'react'

import { ChineseDateTimePicker, ToggleSwitch } from '@/components/ui/AdminControls'
import { CopyButton } from '@/components/ui/CopyButton'

type AnnouncementTone = 'default' | 'vip' | 'warning'

type SeoConfigState = {
  seoDefaultKeywords: string
  indexNowKey: string
  googleSiteVerification: string
  bingSiteVerification: string
  baiduSiteVerification: string
  yandexSiteVerification: string
  twitterHandle: string
  telegramChannel: string
  instagramUrl: string
  socialOtherUrls: string
  googleAnalyticsId: string
  umamiScriptUrl: string
  umamiWebsiteId: string
  clarityProjectId: string
  baiduTongjiId: string
  cloudflareBeaconToken: string
}

const EMPTY_SEO_CONFIG: SeoConfigState = {
  seoDefaultKeywords: '',
  indexNowKey: '',
  googleSiteVerification: '',
  bingSiteVerification: '',
  baiduSiteVerification: '',
  yandexSiteVerification: '',
  twitterHandle: '',
  telegramChannel: '',
  instagramUrl: '',
  socialOtherUrls: '',
  googleAnalyticsId: '',
  umamiScriptUrl: '',
  umamiWebsiteId: '',
  clarityProjectId: '',
  baiduTongjiId: '',
  cloudflareBeaconToken: '',
}

function generateIndexNowKey(): string {
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

type SeoHealthState = {
  serverUrl: string
  isPublicDomain: boolean
  hasDefaultOgImage: boolean
  hasDefaultKeywords: boolean
  hasIndexNowKey: boolean
  verifications: {
    google: boolean
    bing: boolean
    baidu: boolean
    yandex: boolean
  }
  socials: {
    twitter: boolean
    telegram: boolean
    instagram: boolean
    other?: boolean
  }
  analytics: {
    ga4: boolean
    umami: boolean
    clarity: boolean
    baidu: boolean
    cloudflare: boolean
  }
}

function isoToLocalInput(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

type BasicConfigState = {
  siteName: string
  logoText: string
  siteTagline: string
  footerText: string
  allowRegistration: boolean
  requireEmailVerification: boolean
  commentRequireApproval: boolean
  emailConfigured: boolean
  emailProvider: string
}

const EMPTY_BASIC_CONFIG: BasicConfigState = {
  siteName: 'DCLILI',
  logoText: 'DC',
  siteTagline: '',
  footerText: '',
  allowRegistration: true,
  requireEmailVerification: false,
  commentRequireApproval: false,
  emailConfigured: false,
  emailProvider: 'none',
}

type SiteConfigSubTab = 'basic' | 'announcement' | 'seo' | 'notify'

export function AdminSiteConfigPanel({
  onMessage,
  onOpenIntegrations,
  notificationSection,
}: {
  onMessage: (type: 'ok' | 'err', text: string) => void
  onOpenIntegrations?: () => void
  notificationSection?: React.ReactNode
}) {
  const [subTab, setSubTab] = useState<SiteConfigSubTab>('basic')
  const [loading, setLoading] = useState(true)
  const [savingBasic, setSavingBasic] = useState(false)
  const [basicConfig, setBasicConfig] = useState<BasicConfigState>(EMPTY_BASIC_CONFIG)
  const [saving, setSaving] = useState(false)
  const [testingIndexNow, setTestingIndexNow] = useState(false)
  const [pushingRecentIndexNow, setPushingRecentIndexNow] = useState(false)
  const [copiedEndpoint, setCopiedEndpoint] = useState<string | null>(null)
  const [announcementEnabled, setAnnouncementEnabled] = useState(true)
  const [announcement, setAnnouncement] = useState('')
  const [announcementLink, setAnnouncementLink] = useState('')
  const [announcementTone, setAnnouncementTone] = useState<AnnouncementTone>('default')
  const [announcementExpiresAt, setAnnouncementExpiresAt] = useState('')
  const [hotSearchKeywords, setHotSearchKeywords] = useState('')
  const [seoConfig, setSeoConfig] = useState<SeoConfigState>(EMPTY_SEO_CONFIG)
  const [seoEditorOpen, setSeoEditorOpen] = useState(false)
  const [savingSeo, setSavingSeo] = useState(false)
  const [seoHealth, setSeoHealth] = useState<SeoHealthState | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const reqIdRef = useRef(0)

  const loadConfig = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const reqId = ++reqIdRef.current
    setLoading(true)
    try {
      const res = await fetch('/site-api/admin/site-config', {
        cache: 'no-store',
        signal: controller.signal,
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        basicConfig?: Partial<BasicConfigState>
        announcementEnabled?: boolean
        announcement?: string
        announcementLink?: string
        announcementTone?: AnnouncementTone
        announcementExpiresAt?: string
        hotSearchKeywords?: string
        seoConfig?: Partial<SeoConfigState>
        seoHealth?: SeoHealthState
      }
      if (reqId !== reqIdRef.current) return
      if (!res.ok || !data.ok) {
        onMessage('err', data.error || '读取全站公告配置失败')
        return
      }
      if (data.basicConfig) {
        const emailConfigured = data.basicConfig.emailConfigured === true
        setBasicConfig({
          siteName: data.basicConfig.siteName || 'DCLILI',
          logoText: data.basicConfig.logoText || 'DC',
          siteTagline: data.basicConfig.siteTagline || '',
          footerText: data.basicConfig.footerText || '',
          allowRegistration: data.basicConfig.allowRegistration !== false,
          requireEmailVerification: emailConfigured ? data.basicConfig.requireEmailVerification === true : false,
          commentRequireApproval: data.basicConfig.commentRequireApproval === true,
          emailConfigured,
          emailProvider: data.basicConfig.emailProvider || 'none',
        })
      }
      setAnnouncementEnabled(data.announcementEnabled !== false)
      setAnnouncement(data.announcement || '')
      setAnnouncementLink(data.announcementLink || '')
      setAnnouncementTone(data.announcementTone || 'default')
      setAnnouncementExpiresAt(isoToLocalInput(data.announcementExpiresAt || ''))
      setHotSearchKeywords(data.hotSearchKeywords || '')
      if (data.seoConfig) {
        setSeoConfig({
          seoDefaultKeywords: data.seoConfig.seoDefaultKeywords || '',
          indexNowKey: data.seoConfig.indexNowKey || '',
          googleSiteVerification: data.seoConfig.googleSiteVerification || '',
          bingSiteVerification: data.seoConfig.bingSiteVerification || '',
          baiduSiteVerification: data.seoConfig.baiduSiteVerification || '',
          yandexSiteVerification: data.seoConfig.yandexSiteVerification || '',
          twitterHandle: data.seoConfig.twitterHandle || '',
          telegramChannel: data.seoConfig.telegramChannel || '',
          instagramUrl: data.seoConfig.instagramUrl || '',
          socialOtherUrls: data.seoConfig.socialOtherUrls || '',
          googleAnalyticsId: data.seoConfig.googleAnalyticsId || '',
          umamiScriptUrl: data.seoConfig.umamiScriptUrl || '',
          umamiWebsiteId: data.seoConfig.umamiWebsiteId || '',
          clarityProjectId: data.seoConfig.clarityProjectId || '',
          baiduTongjiId: data.seoConfig.baiduTongjiId || '',
          cloudflareBeaconToken: data.seoConfig.cloudflareBeaconToken || '',
        })
      }
      setSeoHealth(data.seoHealth || null)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      if (reqId !== reqIdRef.current) return
      onMessage('err', '网络异常，读取全站公告配置失败')
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false)
      }
    }
  }, [onMessage])

  useEffect(() => {
    void loadConfig()
    return () => {
      abortRef.current?.abort()
    }
  }, [loadConfig])

  const handleSaveBasic = async (e: React.FormEvent) => {
    e.preventDefault()
    if (savingBasic) return
    setSavingBasic(true)
    try {
      const res = await fetch('/site-api/admin/site-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_basic',
          siteName: basicConfig.siteName,
          logoText: basicConfig.logoText,
          siteTagline: basicConfig.siteTagline,
          footerText: basicConfig.footerText,
          allowRegistration: basicConfig.allowRegistration,
          requireEmailVerification: basicConfig.emailConfigured ? basicConfig.requireEmailVerification : false,
          commentRequireApproval: basicConfig.commentRequireApproval,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
        basicConfig?: Partial<BasicConfigState>
      }
      if (!res.ok || !data.ok) {
        onMessage('err', data.error || '保存基础站点配置失败')
        return
      }
      if (data.basicConfig) {
        setBasicConfig((prev) => {
          const emailConfigured = data.basicConfig?.emailConfigured ?? prev.emailConfigured
          return {
            ...prev,
            ...data.basicConfig,
            emailConfigured,
            requireEmailVerification: emailConfigured
              ? (data.basicConfig?.requireEmailVerification ?? prev.requireEmailVerification)
              : false,
          }
        })
      }
      onMessage('ok', data.message || '站点基础与安全配置已保存')
    } catch {
      onMessage('err', '网络异常，保存基础站点配置失败')
    } finally {
      setSavingBasic(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      let expiresIso = ''
      if (announcementExpiresAt) {
        const parsedExp = new Date(announcementExpiresAt)
        if (!Number.isFinite(parsedExp.getTime())) {
          onMessage('err', '公告自动下线时间格式无效，请重新选择')
          return
        }
        expiresIso = parsedExp.toISOString()
      }
      const res = await fetch('/site-api/admin/site-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          announcementEnabled,
          announcement,
          announcementLink,
          announcementTone,
          announcementExpiresAt: expiresIso || null,
          hotSearchKeywords,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
      }
      if (!res.ok || !data.ok) {
        onMessage('err', data.error || '保存站点配置失败')
        return
      }
      onMessage('ok', data.message || '配置已保存并立即生效')
    } catch {
      onMessage('err', '网络异常，保存配置失败')
    } finally {
      setSaving(false)
    }
  }

  const handleTestIndexNow = async () => {
    setTestingIndexNow(true)
    try {
      const res = await fetch('/site-api/admin/site-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_indexnow' }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
      }
      if (!res.ok || !data.ok) {
        onMessage('err', data.error || 'IndexNow 推送测试失败')
        return
      }
      onMessage('ok', data.message || 'IndexNow 推送测试成功')
    } catch {
      onMessage('err', '网络异常，IndexNow 推送测试失败')
    } finally {
      setTestingIndexNow(false)
    }
  }

  const handlePushRecentIndexNow = async () => {
    setPushingRecentIndexNow(true)
    try {
      const res = await fetch('/site-api/admin/site-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'push_recent_indexnow' }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
      }
      if (!res.ok || !data.ok) {
        onMessage('err', data.error || 'IndexNow 批量推送失败')
        return
      }
      onMessage('ok', data.message || '已批量推送最新内容至 IndexNow')
    } catch {
      onMessage('err', '网络异常，IndexNow 批量推送失败')
    } finally {
      setPushingRecentIndexNow(false)
    }
  }

  const handleCopyFullEndpoint = async (path: string, label: string) => {
    const base = (seoHealth?.serverUrl || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '')
    const fullUrl = `${base}${path}`
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(fullUrl)
      } else {
        const ta = document.createElement('textarea')
        ta.value = fullUrl
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(ta)
        if (!ok) throw new Error('copy_failed')
      }
      setCopiedEndpoint(path)
      onMessage('ok', `已复制 ${label} 地址：${fullUrl}`)
      window.setTimeout(() => {
        setCopiedEndpoint((prev) => (prev === path ? null : prev))
      }, 2000)
    } catch {
      onMessage('err', `复制失败，请手动复制：${fullUrl}`)
    }
  }

  const handleSaveSeo = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingSeo(true)
    try {
      const res = await fetch('/site-api/admin/site-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_seo',
          ...seoConfig,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        message?: string
        seoHealth?: SeoHealthState
      }
      if (!res.ok || !data.ok) {
        onMessage('err', data.error || '保存 SEO 配置失败')
        return
      }
      if (data.seoHealth) {
        setSeoHealth(data.seoHealth)
      }
      onMessage('ok', data.message || 'SEO 与社媒配置已保存并立即生效')
    } catch {
      onMessage('err', '网络异常，保存 SEO 配置失败')
    } finally {
      setSavingSeo(false)
    }
  }

  if (loading) {
    return (
      <div
        className="flex items-center justify-center rounded-[8px] border py-8 text-xs"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
      >
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        正在读取全站公告栏、热门搜索词与 SEO 配置...
      </div>
    )
  }

  const seoChecks = seoHealth
    ? [
        {
          label: '站点正式域名',
          ok: seoHealth.isPublicDomain,
          detail: seoHealth.isPublicDomain ? seoHealth.serverUrl : `${seoHealth.serverUrl}（建议上线时绑定正式域名）`,
        },
        {
          label: '默认社交分享 OG 图',
          ok: seoHealth.hasDefaultOgImage,
          detail: seoHealth.hasDefaultOgImage ? '已上传自定义封面图' : '未上传（自动回退动态 /og 品牌图）',
        },
        {
          label: '全站默认 SEO 关键词',
          ok: seoHealth.hasDefaultKeywords,
          detail: seoHealth.hasDefaultKeywords ? '已配置' : '待填写',
        },
        {
          label: '站长验证 (Google/Bing/百度/Yandex)',
          ok:
            seoHealth.verifications.google ||
            seoHealth.verifications.bing ||
            seoHealth.verifications.baidu ||
            seoHealth.verifications.yandex,
          detail:
            [
              seoHealth.verifications.google ? 'Google' : '',
              seoHealth.verifications.bing ? 'Bing' : '',
              seoHealth.verifications.baidu ? '百度' : '',
              seoHealth.verifications.yandex ? 'Yandex' : '',
            ]
              .filter(Boolean)
              .join(' / ') || '尚未填写',
        },
        {
          label: 'IndexNow 秒级推送',
          ok: seoHealth.hasIndexNowKey && seoHealth.isPublicDomain,
          detail: seoHealth.hasIndexNowKey
            ? seoHealth.isPublicDomain
              ? '已启用（发布/更新自动推送）'
              : '已填密钥，绑定域名后生效'
            : '未配置密钥',
        },
        {
          label: '官方社媒与统计接入',
          ok:
            seoHealth.socials.twitter ||
            seoHealth.socials.telegram ||
            seoHealth.socials.instagram ||
            seoHealth.socials.other ||
            seoHealth.analytics.ga4 ||
            seoHealth.analytics.umami ||
            seoHealth.analytics.clarity ||
            seoHealth.analytics.baidu ||
            seoHealth.analytics.cloudflare,
          detail:
            [
              seoHealth.socials.twitter ? 'X' : '',
              seoHealth.socials.telegram ? 'TG' : '',
              seoHealth.socials.instagram ? 'IG' : '',
              seoHealth.socials.other ? '其他社媒' : '',
              seoHealth.analytics.ga4 ? 'GA4' : '',
              seoHealth.analytics.umami ? 'Umami' : '',
              seoHealth.analytics.clarity ? 'Clarity' : '',
              seoHealth.analytics.baidu ? '百度统计' : '',
              seoHealth.analytics.cloudflare ? 'CF' : '',
            ]
              .filter(Boolean)
              .join(' / ') || '尚未接入',
        },
      ]
    : []

  const passedSeoCount = seoChecks.filter((c) => c.ok).length

  const subTabs: Array<{
    key: SiteConfigSubTab
    label: string
    icon: React.ReactNode
    badge?: string
  }> = [
    {
      key: 'basic',
      label: '基础与注册',
      icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
    },
    {
      key: 'announcement',
      label: '公告与热词',
      icon: <Megaphone className="h-3.5 w-3.5" />,
    },
    {
      key: 'seo',
      label: 'SEO 与统计',
      icon: <Globe className="h-3.5 w-3.5" />,
      badge: seoHealth ? `${passedSeoCount}/${seoChecks.length}` : undefined,
    },
    ...(notificationSection
      ? [
          {
            key: 'notify' as const,
            label: '通知与推送',
            icon: <Bell className="h-3.5 w-3.5" />,
          },
        ]
      : []),
  ]

  return (
    <div className="max-w-[980px] space-y-5">
      {/* 二级分类 Tab 独立占一行，杜绝拥挤与盲滑 */}
      <div
        role="tablist"
        aria-label="站点设置分类"
        className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b"
        style={{ borderColor: 'var(--border)' }}
      >
        {subTabs.map((item) => {
          const active = subTab === item.key
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(item.key)}
              className="touch-manipulation relative inline-flex min-h-[44px] shrink-0 items-center gap-1.5 py-2 text-[13px] transition-colors"
              style={{
                color: active ? 'var(--text)' : 'var(--text-muted)',
                fontWeight: active ? 600 : 500,
              }}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.badge && (
                <span
                  className="tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {item.badge}
                </span>
              )}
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

      {/* 顶部辅助提示与完整后台直达 */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
        <span>
          当前保存范围：
          <strong style={{ color: 'var(--text)' }}>
            {subTab === 'basic'
              ? '基础信息与注册安全'
              : subTab === 'announcement'
                ? '全站顶部公告栏与搜索热词'
                : subTab === 'seo'
                  ? 'SEO、社媒与第三方统计'
                  : '站内通知与告警推送'}
          </strong>
        </span>
        <Link
          href="/admin/globals/site-settings"
          prefetch={false}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium transition-opacity hover:opacity-75"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>打开完整站点设置</span>
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>

      {subTab === 'basic' && (
      <form
        onSubmit={handleSaveBasic}
        className="space-y-5 rounded-[12px] border p-5 sm:p-6"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
              <SlidersHorizontal className="h-4 w-4" />
              <span>基础站点信息与注册 / 邮箱验证开关</span>
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              管理站点名称、标语、注册开关、注册邮箱验证及评论审核策略，保存后全站立即生效。
            </p>
          </div>
          <span
            className="inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1 text-[11px] font-medium"
            style={
              basicConfig.emailConfigured
                ? {
                    backgroundColor: 'var(--success-soft)',
                    borderColor: 'var(--success-border)',
                    color: 'var(--success)',
                  }
                : {
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-muted)',
                  }
            }
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>
              {basicConfig.emailConfigured
                ? `发信通道就绪 (${basicConfig.emailProvider.toUpperCase()})`
                : '尚未配置发信服务'}
            </span>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="space-y-1 sm:col-span-4">
            <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              站点名称
            </label>
            <input
              type="text"
              required
              maxLength={60}
              value={basicConfig.siteName}
              onChange={(e) => setBasicConfig((prev) => ({ ...prev, siteName: e.target.value }))}
              placeholder="例如：DCLILI"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Logo 徽标
            </label>
            <input
              type="text"
              maxLength={4}
              value={basicConfig.logoText}
              onChange={(e) => setBasicConfig((prev) => ({ ...prev, logoText: e.target.value }))}
              placeholder="DC"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
          <div className="space-y-1 sm:col-span-6">
            <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              站点副标题 / SEO 描述
            </label>
            <input
              type="text"
              maxLength={180}
              value={basicConfig.siteTagline}
              onChange={(e) => setBasicConfig((prev) => ({ ...prev, siteTagline: e.target.value }))}
              placeholder="视频、高清图集与深度文章综合内容平台"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
          <div className="space-y-1 sm:col-span-12">
            <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              页脚简介文案
            </label>
            <input
              type="text"
              maxLength={200}
              value={basicConfig.footerText}
              onChange={(e) => setBasicConfig((prev) => ({ ...prev, footerText: e.target.value }))}
              placeholder="视频 / 图集 / 文章综合内容平台"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-3">
          <div
            className="rounded-[8px] border p-3.5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
          >
            <ToggleSwitch
              checked={basicConfig.allowRegistration}
              onChange={(next) => setBasicConfig((prev) => ({ ...prev, allowRegistration: next }))}
              label="开放前台新用户注册"
              description="关闭后暂停 /register 新注册，不影响老用户登录"
            />
          </div>

          <div
            className="rounded-[8px] border p-3.5"
            style={{
              borderColor: !basicConfig.emailConfigured
                ? 'var(--warning-border)'
                : 'var(--border)',
              backgroundColor: 'var(--surface-subtle)',
            }}
          >
            <ToggleSwitch
              checked={basicConfig.emailConfigured ? basicConfig.requireEmailVerification : false}
              disabled={!basicConfig.emailConfigured}
              disabledText="已关闭 · 已锁定"
              onChange={(next) => {
                if (!basicConfig.emailConfigured) {
                  onMessage('err', '尚未配置发信服务，请先前往「服务集成」配置 SMTP / Resend 后再开启邮箱验证')
                  return
                }
                setBasicConfig((prev) => ({ ...prev, requireEmailVerification: next }))
              }}
              label="新用户注册需验证邮箱"
              description={
                basicConfig.emailConfigured
                  ? '新注册发送 24h 验证链接，验证后方可登录'
                  : '未配置发信服务，已锁定为关闭状态（防止用户无法注册登录）'
              }
            />
          </div>

          <div
            className="rounded-[8px] border p-3.5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
          >
            <ToggleSwitch
              checked={basicConfig.commentRequireApproval}
              onChange={(next) => setBasicConfig((prev) => ({ ...prev, commentRequireApproval: next }))}
              label="新评论需管理员审核"
              description="开启后普通用户评论经审核通过才会公开展示"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
          <div>
            {!basicConfig.emailConfigured && onOpenIntegrations ? (
              <button
                type="button"
                onClick={onOpenIntegrations}
                className="touch-manipulation text-xs font-medium underline underline-offset-4 transition-opacity hover:opacity-75"
                style={{ color: 'var(--text)' }}
              >
                前往「服务集成」配置 SMTP / Resend 发信服务
              </button>
            ) : (
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                仅保存当前「基础信息与注册安全」分栏配置
              </span>
            )}
          </div>
          <button
            type="submit"
            disabled={savingBasic}
            className="touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-4 text-xs font-medium disabled:opacity-50 sm:min-h-10"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {savingBasic ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>{savingBasic ? '保存中...' : '保存基础与安全设置'}</span>
          </button>
        </div>
      </form>
      )}

      {subTab === 'announcement' && (
      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-[8px] border p-5"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
              <Megaphone className="h-4 w-4" />
              <span>全站顶部公告栏与热门搜索词快捷配置</span>
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              随时发布节日活动横幅或维护通知（支持设置到点自动下线），也可调整搜索框推荐热词，保存后全站立即生效。
            </p>
          </div>
          <ToggleSwitch
            checked={announcementEnabled}
            onChange={setAnnouncementEnabled}
            label="启用顶部公告栏"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="space-y-1 md:col-span-6">
            <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              公告文案（留空自动隐藏）
            </label>
            <input
              type="text"
              value={announcement}
              onChange={(e) => setAnnouncement(e.target.value)}
              maxLength={240}
              placeholder="例如：VIP 年卡限时优惠中，开通立享全站高清原图打包下载"
              className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>

          <div className="space-y-1 md:col-span-3">
            <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              跳转链接（选填）
            </label>
            <input
              type="text"
              value={announcementLink}
              onChange={(e) => setAnnouncementLink(e.target.value)}
              maxLength={300}
              placeholder="/vip 或 /series"
              className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>

          <div className="space-y-1 md:col-span-3">
            <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              横幅视觉样式
            </label>
            <select
              value={announcementTone}
              onChange={(e) => setAnnouncementTone(e.target.value as AnnouncementTone)}
              className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              <option value="default">素雅默认（浅灰白）</option>
              <option value="vip">VIP 活动金（暖香槟）</option>
              <option value="warning">维护提醒橙（柔和提示）</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="space-y-1 md:col-span-5">
            <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              自动下线时间（选填，留空长期展示）
            </label>
            <ChineseDateTimePicker
              value={announcementExpiresAt}
              onChange={setAnnouncementExpiresAt}
              placeholder="选择自动下线时间（留空长期展示）"
              ariaLabel="公告自动下线时间"
            />
          </div>

          <div className="space-y-1 md:col-span-7">
            <label className="flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              <Search className="h-3.5 w-3.5" />
              <span>搜索推荐热词（中英文逗号分隔，最多展示 12 个）</span>
            </label>
            <input
              type="text"
              value={hotSearchKeywords}
              onChange={(e) => setHotSearchKeywords(e.target.value)}
              maxLength={300}
              placeholder="高清图集, 人像摄影, 4K 影像, 黑白胶片, 独家特写"
              className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[6px] px-4 text-xs font-medium disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>{saving ? '保存中...' : '保存公告与热词配置'}</span>
          </button>
        </div>
      </form>
      )}

      {subTab === 'seo' && seoHealth && (
        <section
          className="space-y-4 rounded-[8px] border p-5"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text)' }}>
                <Globe className="h-4 w-4" />
                <span>SEO、社交分享与统计接入状态自检</span>
                <span
                  className="tabular-nums rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: passedSeoCount === seoChecks.length ? 'var(--success-soft)' : 'var(--surface-subtle)',
                    color: passedSeoCount === seoChecks.length ? 'var(--success)' : 'var(--text-secondary)',
                  }}
                >
                  {passedSeoCount} / {seoChecks.length} 项就绪
                </span>
              </h3>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                技术 SEO（Sitemap / Robots / RSS / JSON-LD / 短链与海报分享）已内置就绪，以下展示后台参数配置状态。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSeoEditorOpen((prev) => !prev)}
                aria-expanded={seoEditorOpen}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                <span>{seoEditorOpen ? '收起快捷配置' : '快捷编辑 SEO / 社媒 / 统计'}</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${seoEditorOpen ? 'rotate-180' : ''}`} />
              </button>
              <button
                type="button"
                disabled={testingIndexNow || !seoHealth.hasIndexNowKey || !seoHealth.isPublicDomain}
                onClick={() => void handleTestIndexNow()}
                title={
                  !seoHealth.hasIndexNowKey
                    ? '请先在站点设置中填写 IndexNow 密钥'
                    : !seoHealth.isPublicDomain
                      ? '需绑定正式公网域名后方可推送'
                      : '立即向 IndexNow 推送站点首页测试连通性'
                }
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-45"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                {testingIndexNow ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                <span>{testingIndexNow ? '推送中...' : '测试 IndexNow 推送'}</span>
              </button>
              <button
                type="button"
                disabled={pushingRecentIndexNow || !seoHealth.hasIndexNowKey || !seoHealth.isPublicDomain}
                onClick={() => void handlePushRecentIndexNow()}
                title={
                  !seoHealth.hasIndexNowKey
                    ? '请先在快捷配置中填写或生成 IndexNow 密钥'
                    : !seoHealth.isPublicDomain
                      ? '需绑定正式公网域名后方可推送'
                      : '立即批量推送核心频道与最新发布的视频/图集/文章/专题至 IndexNow'
                }
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-45"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                {pushingRecentIndexNow ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                <span>{pushingRecentIndexNow ? '批量推送中...' : '批量推送最新内容'}</span>
              </button>
              <Link
                href="/admin/globals/site-settings"
                prefetch={false}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <span>前往站点设置完善</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span style={{ color: 'var(--text-muted)' }}>快捷核验端点：</span>
            {[
              { href: '/robots.txt', label: 'robots.txt' },
              { href: '/sitemap.xml', label: 'sitemap.xml' },
              { href: '/feed.xml', label: 'feed.xml (RSS)' },
              { href: '/og', label: '默认 OG 图' },
              { href: '/manifest.webmanifest', label: 'PWA Manifest' },
              ...(seoHealth.hasIndexNowKey ? [{ href: '/indexnow-key.txt', label: 'indexnow-key.txt' }] : []),
            ].map((ep) => (
              <a
                key={ep.href}
                href={ep.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 font-mono transition-colors hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                <span>{ep.label}</span>
                <ExternalLink className="h-3 w-3 opacity-65" />
              </a>
            ))}
            {[
              { path: '/robots.txt', label: 'robots.txt' },
              { path: '/sitemap.xml', label: 'Sitemap' },
              { path: '/feed.xml', label: 'RSS' },
            ].map((cp) => (
              <button
                key={cp.path}
                type="button"
                onClick={() => void handleCopyFullEndpoint(cp.path, cp.label)}
                className="inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 transition-colors hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                {copiedEndpoint === cp.path ? <Check className="h-3 w-3" style={{ color: 'var(--success)' }} /> : <Copy className="h-3 w-3 opacity-70" />}
                <span>{copiedEndpoint === cp.path ? `已复制 ${cp.label}` : `复制 ${cp.label}`}</span>
              </button>
            ))}
            <CopyButton
              size="xs"
              text={seoHealth.serverUrl}
              label="复制正式域名"
              copiedLabel="已复制域名"
              onCopied={(v) => onMessage('ok', `已复制正式域名：${v}`)}
              onError={(msg) => onMessage('err', msg)}
            />
            <button
              type="button"
              onClick={() => {
                setSeoConfig((prev) => ({ ...prev, indexNowKey: generateIndexNowKey() }))
                setSeoEditorOpen(true)
                onMessage('ok', '已生成随机 IndexNow 密钥，请在下方快捷配置中点击保存使其生效')
              }}
              className="inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 transition-colors hover:bg-[var(--surface-hover)]"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <KeyRound className="h-3 w-3 opacity-75" />
              <span>一键生成随机 IndexNow 密钥</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {seoChecks.map((item) => (
              <div
                key={item.label}
                className="flex items-start gap-2.5 rounded-[6px] border p-3"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
              >
                {item.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium" style={{ color: 'var(--text)' }}>
                    {item.label}
                  </p>
                  <p className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-muted)' }} title={item.detail}>
                    {item.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {seoEditorOpen && (
            <form
              onSubmit={handleSaveSeo}
              className="space-y-4 border-t pt-4"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    全站默认 SEO 关键词（逗号分隔）
                  </label>
                  <input
                    type="text"
                    value={seoConfig.seoDefaultKeywords}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, seoDefaultKeywords: e.target.value }))}
                    maxLength={300}
                    placeholder="例如：高清图集, 4K视频, 人像摄影, 精品合集"
                    className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    IndexNow 推送密钥（8~128 位字母/数字/连字符，保存后自动托管 /indexnow-key.txt）
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={seoConfig.indexNowKey}
                      onChange={(e) => setSeoConfig((prev) => ({ ...prev, indexNowKey: e.target.value }))}
                      maxLength={128}
                      placeholder="点击右侧按钮一键生成，或手动填写密钥"
                      className="h-10 min-w-0 flex-1 rounded-[6px] border px-3 font-mono text-base sm:text-xs"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setSeoConfig((prev) => ({ ...prev, indexNowKey: generateIndexNowKey() }))}
                      className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)]"
                      style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>一键生成随机密钥</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Google 站长验证码
                  </label>
                  <input
                    type="text"
                    value={seoConfig.googleSiteVerification}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, googleSiteVerification: e.target.value }))}
                    maxLength={128}
                    placeholder="google-site-verification content 值"
                    className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Bing 站长验证码 (msvalidate.01)
                  </label>
                  <input
                    type="text"
                    value={seoConfig.bingSiteVerification}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, bingSiteVerification: e.target.value }))}
                    maxLength={128}
                    placeholder="msvalidate.01 content 值"
                    className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    百度搜索资源平台验证码
                  </label>
                  <input
                    type="text"
                    value={seoConfig.baiduSiteVerification}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, baiduSiteVerification: e.target.value }))}
                    maxLength={128}
                    placeholder="baidu-site-verification content 值"
                    className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Yandex 站长验证码
                  </label>
                  <input
                    type="text"
                    value={seoConfig.yandexSiteVerification}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, yandexSiteVerification: e.target.value }))}
                    maxLength={128}
                    placeholder="yandex-verification content 值"
                    className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    官方 X (Twitter) 账号
                  </label>
                  <input
                    type="text"
                    value={seoConfig.twitterHandle}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, twitterHandle: e.target.value }))}
                    maxLength={120}
                    placeholder="@dclili_official"
                    className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    官方 Telegram 频道
                  </label>
                  <input
                    type="text"
                    value={seoConfig.telegramChannel}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, telegramChannel: e.target.value }))}
                    maxLength={120}
                    placeholder="@dclili_channel"
                    className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    官方 Instagram 主页或用户名（保存后自动展示在页脚并写入品牌 sameAs）
                  </label>
                  <input
                    type="text"
                    value={seoConfig.instagramUrl}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, instagramUrl: e.target.value }))}
                    maxLength={200}
                    placeholder="https://www.instagram.com/dclili/ 或 @dclili"
                    className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    其他官方社媒 / 品牌主页链接（每行一个或逗号分隔，自动写入品牌 sameAs）
                  </label>
                  <textarea
                    rows={2}
                    value={seoConfig.socialOtherUrls}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, socialOtherUrls: e.target.value }))}
                    maxLength={600}
                    placeholder="https://www.youtube.com/@dclili&#10;https://weibo.com/u/1234567890"
                    className="w-full rounded-[6px] border px-3 py-2 text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div
                  className="pt-2 text-xs font-semibold sm:col-span-2"
                  style={{ color: 'var(--text)', borderTop: '1px solid var(--border)' }}
                >
                  第三方流量统计接入（异步加载，不阻塞首屏）
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Google Analytics 4 (GA4 衡量 ID)
                  </label>
                  <input
                    type="text"
                    value={seoConfig.googleAnalyticsId}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, googleAnalyticsId: e.target.value }))}
                    maxLength={40}
                    placeholder="G-XXXXXXXXXX"
                    className="h-10 w-full rounded-[6px] border px-3 font-mono text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Cloudflare Web Analytics Token
                  </label>
                  <input
                    type="text"
                    value={seoConfig.cloudflareBeaconToken}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, cloudflareBeaconToken: e.target.value }))}
                    maxLength={64}
                    placeholder="Cloudflare Beacon Token"
                    className="h-10 w-full rounded-[6px] border px-3 font-mono text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Umami 脚本地址 (Script URL)
                  </label>
                  <input
                    type="url"
                    value={seoConfig.umamiScriptUrl}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, umamiScriptUrl: e.target.value }))}
                    maxLength={300}
                    placeholder="https://umami.example.com/script.js"
                    className="h-10 w-full rounded-[6px] border px-3 text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Umami Website ID
                  </label>
                  <input
                    type="text"
                    value={seoConfig.umamiWebsiteId}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, umamiWebsiteId: e.target.value }))}
                    maxLength={80}
                    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                    className="h-10 w-full rounded-[6px] border px-3 font-mono text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Microsoft Clarity Project ID
                  </label>
                  <input
                    type="text"
                    value={seoConfig.clarityProjectId}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, clarityProjectId: e.target.value }))}
                    maxLength={32}
                    placeholder="例如：abcd1234ef"
                    className="h-10 w-full rounded-[6px] border px-3 font-mono text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    百度统计 ID (hm.js?)
                  </label>
                  <input
                    type="text"
                    value={seoConfig.baiduTongjiId}
                    onChange={(e) => setSeoConfig((prev) => ({ ...prev, baiduTongjiId: e.target.value }))}
                    maxLength={64}
                    placeholder="32 位十六进制统计 ID"
                    className="h-10 w-full rounded-[6px] border px-3 font-mono text-base sm:text-xs"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  自定义默认 OG 分享图上传可点击上方「前往站点设置完善」；未上传时自动使用动态 /og 品牌图。
                </p>
                <button
                  type="submit"
                  disabled={savingSeo}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-[6px] px-4 text-xs font-medium disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {savingSeo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  <span>{savingSeo ? '保存中...' : '保存 SEO / 社媒 / 统计配置'}</span>
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {subTab === 'notify' && notificationSection && <div>{notificationSection}</div>}
    </div>
  )
}
