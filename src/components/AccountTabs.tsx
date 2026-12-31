'use client'

import {
  ArrowLeft,
  Bell,
  Bookmark,
  ChevronRight,
  Crown,
  FileStack,
  Heart,
  History,
  LogOut,
  Settings,
  Shield,
  ShieldCheck,
  User as UserIcon,
  Users,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import React, { useEffect, useState } from 'react'

export type AccountTabKey =
  | 'profile'
  | 'bookmarks'
  | 'history'
  | 'likes'
  | 'following'
  | 'records'
  | 'security'

type AccountSidebarUser = {
  displayName: string
  email: string
  avatarUrl: string | null
  role: 'admin' | 'vip' | 'member'
  vipActive: boolean
  vipExpiresAtText: string | null
  vipExpiresDateText: string | null
  emailVerified: boolean
}

type AccountTabsProps = {
  defaultTab?: AccountTabKey
  unreadCount?: number
  user: AccountSidebarUser
  counts: {
    bookmarks: number
    history: number
    likes: number
    following: number
    submissions: number
    records: number
  }
  profileSlot: React.ReactNode
  bookmarksSlot: React.ReactNode
  historySlot: React.ReactNode
  likesSlot: React.ReactNode
  followingSlot: React.ReactNode
  recordsSlot: React.ReactNode
  securitySlot: React.ReactNode
}

const MOBILE_UNDERLINE_TABS: Array<{ key: AccountTabKey; label: string }> = [
  { key: 'bookmarks', label: '收藏' },
  { key: 'history', label: '足迹' },
  { key: 'likes', label: '点赞' },
  { key: 'following', label: '关注' },
  { key: 'records', label: '投稿与订单' },
]

export function AccountTabs({
  defaultTab = 'profile',
  unreadCount = 0,
  user,
  counts,
  profileSlot,
  bookmarksSlot,
  historySlot,
  likesSlot,
  followingSlot,
  recordsSlot,
  securitySlot,
}: AccountTabsProps) {
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<AccountTabKey>(defaultTab)
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(defaultTab === 'security')
  const [mobileSettingsSection, setMobileSettingsSection] = useState<'profile' | 'security'>(
    defaultTab === 'security' ? 'security' : 'profile',
  )
  const [loggingOut, setLoggingOut] = useState(false)

  useEffect(() => {
    setActiveTab(defaultTab)
    if (defaultTab === 'security') {
      setMobileSettingsOpen(true)
      setMobileSettingsSection('security')
    }
  }, [defaultTab])

  useEffect(() => {
    const hash = window.location.hash
    if (hash === '#vip') {
      setActiveTab('profile')
      setMobileSettingsOpen(true)
      setMobileSettingsSection('profile')
      const timer = window.setTimeout(() => {
        document.getElementById('vip')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 60)
      return () => window.clearTimeout(timer)
    }
    if (hash === '#bookmarks') {
      setActiveTab('bookmarks')
      setMobileSettingsOpen(false)
    } else if (hash === '#history') {
      setActiveTab('history')
      setMobileSettingsOpen(false)
    }
  }, [])

  const syncTabUrl = (key: AccountTabKey) => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (key === 'profile') url.searchParams.delete('tab')
    else url.searchParams.set('tab', key)
    url.hash = ''
    window.history.replaceState(null, '', `${url.pathname}${url.search}`)
  }

  const selectTab = (key: AccountTabKey) => {
    setActiveTab(key)
    if (key === 'profile' || key === 'security') {
      setMobileSettingsSection(key)
    } else {
      setMobileSettingsOpen(false)
    }
    syncTabUrl(key)
  }

  const selectMobileTab = (key: AccountTabKey) => {
    setMobileSettingsOpen(false)
    setActiveTab(key)
    syncTabUrl(key)
  }

  const openMobileSettings = (section: 'profile' | 'security' = 'profile') => {
    setMobileSettingsSection(section)
    setMobileSettingsOpen(true)
    setActiveTab(section)
    syncTabUrl(section)
  }

  const closeMobileSettings = () => {
    setMobileSettingsOpen(false)
    if (activeTab === 'profile' || activeTab === 'security') {
      setActiveTab('bookmarks')
      syncTabUrl('bookmarks')
    }
  }

  const handleLogout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      const res = await fetch('/site-api/auth/logout', { method: 'POST' })
      if (!res.ok) return
      router.push('/')
      router.refresh()
    } catch {
      // 网络异常时允许重试
    } finally {
      setLoggingOut(false)
    }
  }

  const pcNavItems: Array<{
    key: AccountTabKey
    label: string
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
    count?: number
  }> = [
    { key: 'profile', label: '个人资料', icon: UserIcon },
    { key: 'bookmarks', label: '我的收藏', icon: Bookmark, count: counts.bookmarks },
    { key: 'history', label: '浏览记录', icon: History, count: counts.history },
    { key: 'likes', label: '我的点赞', icon: Heart, count: counts.likes },
    { key: 'following', label: '关注作者', icon: Users, count: counts.following },
    { key: 'records', label: '投稿与订单', icon: FileStack, count: counts.records },
    { key: 'security', label: '安全与密码', icon: Shield },
  ]

  const statItems: Array<{ key: AccountTabKey; label: string; value: number; testId: string }> = [
    { key: 'bookmarks', label: '收藏', value: counts.bookmarks, testId: 'mobile-stat-bookmarks' },
    { key: 'likes', label: '点赞', value: counts.likes, testId: 'mobile-stat-likes' },
    { key: 'following', label: '关注', value: counts.following, testId: 'mobile-stat-following' },
    { key: 'records', label: '投稿', value: counts.submissions, testId: 'mobile-stat-submissions' },
  ]

  const roleBadgeLabel =
    user.role === 'admin' ? '管理员' : user.vipActive ? 'VIP' : '普通账号'

  // 移动端当前高亮的下划线 Tab（初始 /account 未指定 tab 时默认高亮「收藏」）
  const mobileActiveTab: AccountTabKey =
    activeTab === 'profile' || activeTab === 'security' ? 'bookmarks' : activeTab

  const mobileVipHref = user.role === 'admin' ? '/admin-tools' : '/vip'
  const mobileVipLeftText =
    user.role === 'admin'
      ? '管理员 · 全站权限已开启'
      : user.vipActive
        ? user.vipExpiresDateText
          ? `VIP 会员 · 有效至 ${user.vipExpiresDateText}`
          : 'VIP 会员 · 永久有效'
        : '开通会员 · 解锁全站高清内容'
  const mobileVipRightText =
    user.role === 'admin' ? '运营工具' : user.vipActive ? '续费' : '去开通'

  return (
    <div
      data-testid="account-layout"
      className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-stretch lg:gap-6"
    >
      {/* ==================== 手机 / 平板端 (< 1024px) 原生 App 质感顶部 ==================== */}
      <div className="min-w-0 lg:hidden">
        {mobileSettingsOpen ? (
          /* 设置视图顶部导航条：返回箭头 + 标题 + 个人资料/安全切换 */
          <div data-testid="mobile-settings-view" className="space-y-3">
            <div
              className="flex items-center justify-between border-b pb-2.5"
              style={{ borderColor: 'var(--border)' }}
            >
              <button
                type="button"
                data-testid="mobile-settings-back-btn"
                onClick={closeMobileSettings}
                className="inline-flex min-h-[44px] items-center gap-1.5 pr-2 text-[14px] font-medium transition-opacity active:opacity-70"
                style={{ color: 'var(--text)' }}
              >
                <ArrowLeft className="h-4 w-4 shrink-0" />
                <span>返回个人中心</span>
              </button>
              <span className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                账号设置
              </span>
            </div>

            <div
              role="tablist"
              aria-label="账号设置分类"
              className="-mx-4 flex items-center gap-6 border-b px-4 sm:-mx-6 sm:px-6"
              style={{ borderColor: 'var(--border)' }}
            >
              {(
                [
                  { key: 'profile', label: '个人资料' },
                  { key: 'security', label: '安全与密码' },
                ] as const
              ).map((item) => {
                const active = mobileSettingsSection === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => openMobileSettings(item.key)}
                    className="relative inline-flex min-h-[44px] items-center text-[14px] transition-colors"
                    style={{
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <span>{item.label}</span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[2px]"
                        style={{ backgroundColor: 'var(--text)' }}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
          /* 主视图顶部：无外框通栏个人信息 + 深炭黑香槟金会员细条 + 无框 4 等分数字行 + 吸顶下划线 Tab */
          <div className="space-y-4">
            {/* 1. 清爽通栏个人信息（去大白框，右上角轻巧设置图标） */}
            <div data-testid="mobile-profile-header" className="flex items-center justify-between gap-3 pt-1">
              <div className="flex min-w-0 items-center gap-3.5">
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.displayName}
                    width={52}
                    height={52}
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    className="h-[52px] w-[52px] shrink-0 rounded-full border object-cover object-top"
                    style={{ borderColor: 'var(--border)' }}
                  />
                ) : (
                  <span
                    className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full text-[16px] font-semibold"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    {user.displayName.slice(0, 1).toUpperCase()}
                  </span>
                )}

                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <h1
                      className="truncate text-[17px] font-semibold tracking-[-0.015em]"
                      style={{ color: 'var(--text)' }}
                    >
                      {user.displayName}
                    </h1>
                    {!user.emailVerified && (
                      <span
                        className="shrink-0 rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: 'var(--warning-soft)',
                          color: 'var(--warning)',
                        }}
                      >
                        未验证
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                    {user.email}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <Link
                  prefetch={false}
                  href="/notifications"
                  data-testid="mobile-account-notifications-btn"
                  aria-label={unreadCount > 0 ? `消息通知，${unreadCount} 条未读` : '消息通知'}
                  title="消息通知"
                  className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--surface-subtle)] active:opacity-70"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Bell className="h-[20px] w-[20px]" strokeWidth={1.7} />
                  {unreadCount > 0 ? (
                    <span
                      data-testid="mobile-account-notifications-badge"
                      className="absolute right-1.5 top-1.5 flex min-h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-ink)',
                      }}
                    >
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  ) : null}
                </Link>

                <button
                  type="button"
                  data-testid="mobile-account-settings-btn"
                  onClick={() => openMobileSettings('profile')}
                  aria-label="账号设置"
                  title="账号设置"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--surface-subtle)] active:opacity-70"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Settings className="h-[20px] w-[20px]" strokeWidth={1.7} />
                </button>
              </div>
            </div>

            {/* 2. 精致深炭黑会员细条（香槟金克制徽标） */}
            <Link
              prefetch={false}
              href={mobileVipHref}
              data-testid="mobile-vip-strip"
              className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[10px] px-3.5 py-2.5 transition-opacity active:opacity-85"
              style={{
                backgroundColor: '#161618',
                border: '1px solid rgba(197, 165, 114, 0.34)',
                color: '#F5F5F5',
              }}
            >
              <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium">
                {user.role === 'admin' ? (
                  <ShieldCheck className="h-4 w-4 shrink-0" style={{ color: '#D4B785' }} strokeWidth={1.8} />
                ) : (
                  <Crown className="h-4 w-4 shrink-0" style={{ color: '#D4B785' }} strokeWidth={1.8} />
                )}
                <span className="tabular-nums truncate" style={{ color: '#E6CFA3' }}>
                  {mobileVipLeftText}
                </span>
              </span>
              <span
                className="inline-flex shrink-0 items-center gap-0.5 text-[12px] font-medium"
                style={{ color: '#D4B785' }}
              >
                <span>{mobileVipRightText}</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </Link>

            {/* 3. 无框 4 等分数字行（点击直接切到对应 Tab） */}
            <div data-testid="mobile-stat-row" className="grid grid-cols-4">
              {statItems.map((stat) => {
                const isActive = mobileActiveTab === stat.key
                return (
                  <button
                    key={stat.key}
                    type="button"
                    data-testid={stat.testId}
                    onClick={() => selectMobileTab(stat.key)}
                    className="flex min-h-[48px] flex-col items-center justify-center rounded-[8px] py-1 text-center transition-opacity active:opacity-70"
                  >
                    <span
                      className="tabular-nums text-[17px] font-semibold leading-tight"
                      style={{ color: 'var(--text)' }}
                    >
                      {stat.value}
                    </span>
                    <span
                      className="mt-1 text-[11.5px]"
                      style={{
                        color: isActive ? 'var(--text)' : 'var(--text-muted)',
                        fontWeight: isActive ? 600 : 400,
                      }}
                    >
                      {stat.label}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* 4. 贴边通栏极简下划线 Tab（纯文字 + 底部 2px 指示条，支持吸顶） */}
            <div
              data-testid="mobile-underline-tabs"
              role="tablist"
              aria-label="个人中心分区"
              className="scroll-hint-x sticky top-[var(--site-header-height,52px)] z-20 -mx-4 flex items-center gap-5 overflow-x-auto border-b px-4 sm:-mx-6 sm:gap-7 sm:px-6"
              style={{
                backgroundColor: 'var(--bg)',
                borderColor: 'var(--border)',
              }}
            >
              {MOBILE_UNDERLINE_TABS.map((item) => {
                const active = mobileActiveTab === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-tab-key={item.key}
                    onClick={() => selectMobileTab(item.key)}
                    className="relative inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap text-[14px] transition-colors"
                    style={{
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <span>{item.label}</span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[2px]"
                        style={{ backgroundColor: 'var(--text)' }}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* ==================== PC 端 (>= 1024px) 左侧 260px 名片导航栏 ==================== */}
      <aside className="hidden min-w-0 lg:flex lg:flex-col">
        <div
          data-testid="account-profile-card"
          className="flex h-full flex-col rounded-[12px] border p-5"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          {/* 头像 + 昵称 + 会员徽章 */}
          <div className="flex items-center gap-3">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.displayName}
                width={48}
                height={48}
                loading="eager"
                fetchPriority="high"
                decoding="async"
                className="h-12 w-12 shrink-0 rounded-full border object-cover object-top"
                style={{ borderColor: 'var(--border)' }}
              />
            ) : (
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {user.displayName.slice(0, 1).toUpperCase()}
              </span>
            )}

            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1
                  className="truncate text-[16px] font-semibold tracking-[-0.015em]"
                  style={{ color: 'var(--text)' }}
                >
                  {user.displayName}
                </h1>
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium"
                  style={
                    user.vipActive
                      ? {
                          backgroundColor: '#18181A',
                          color: '#DFC596',
                          border: '1px solid rgba(197, 165, 114, 0.35)',
                        }
                      : {
                          backgroundColor: 'var(--surface-muted)',
                          color: 'var(--text-secondary)',
                        }
                  }
                >
                  {user.vipActive && <Crown className="h-2.5 w-2.5" />}
                  <span>{roleBadgeLabel}</span>
                </span>
              </div>
              <p className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {user.email}
              </p>
            </div>
          </div>

          {/* 会员到期状态 / 邮箱未验证提示 */}
          {(user.vipActive && user.vipExpiresAtText) || !user.emailVerified ? (
            <div className="mt-3 space-y-1 text-[11.5px]">
              {user.vipActive && user.vipExpiresAtText && (
                <p className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  会员有效至 {user.vipExpiresDateText || user.vipExpiresAtText}
                </p>
              )}
              {!user.emailVerified && (
                <p style={{ color: 'var(--warning)' }}>邮箱尚未验证</p>
              )}
            </div>
          ) : null}

          {/* 精简 4 格统计（点击直达对应 Tab） */}
          <div
            className="mt-4 grid grid-cols-4 gap-1 rounded-[8px] px-1.5 py-2"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          >
            {statItems.map((stat) => (
              <button
                key={stat.key}
                type="button"
                onClick={() => selectTab(stat.key)}
                className="flex flex-col items-center rounded-[6px] py-1 text-center transition-opacity hover:opacity-75"
              >
                <span
                  className="tabular-nums text-[14px] font-semibold leading-tight"
                  style={{ color: 'var(--text)' }}
                >
                  {stat.value}
                </span>
                <span className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {stat.label}
                </span>
              </button>
            ))}
          </div>

          {/* 桌面端会员/管理快捷入口 */}
          <div className="mt-3.5">
            {user.role !== 'admin' && !user.vipActive && (
              <Link
                prefetch={false}
                href="/vip"
                className="btn-primary min-h-[38px] w-full text-[12.5px]"
              >
                <Crown className="h-3.5 w-3.5" />
                <span>开通会员</span>
              </Link>
            )}
            {user.role !== 'admin' && user.vipActive && user.vipExpiresAtText && (
              <Link
                prefetch={false}
                href="/vip"
                className="btn-outline min-h-[38px] w-full text-[12.5px]"
              >
                <Crown className="h-3.5 w-3.5" />
                <span>续费会员</span>
              </Link>
            )}
            {user.role === 'admin' && (
              <div className="grid grid-cols-2 gap-1.5">
                <Link
                  prefetch={false}
                  href="/admin-tools"
                  className="btn-outline min-h-[36px] text-[12px]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>工具</span>
                </Link>
                <Link
                  prefetch={false}
                  href="/admin"
                  className="btn-outline min-h-[36px] text-[12px]"
                >
                  <span>后台</span>
                </Link>
              </div>
            )}
          </div>

          {/* 桌面端独立左侧导航菜单 */}
          <nav
            aria-label="个人中心菜单"
            role="tablist"
            className="mt-4 flex flex-col gap-0.5 border-t pt-3.5"
            style={{ borderColor: 'var(--border)' }}
          >
            {pcNavItems.map((item) => {
              const Icon = item.icon
              const active = activeTab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectTab(item.key)}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[8px] px-3 text-left text-[13.5px] transition-colors ${
                    active
                      ? 'font-semibold'
                      : 'font-normal hover:bg-[var(--surface-subtle)]'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--surface-subtle)' : 'transparent',
                    color: active ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className="h-4 w-4 shrink-0"
                      strokeWidth={active ? 1.9 : 1.6}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.count === 'number' && item.count > 0 && (
                    <span
                      className="tabular-nums shrink-0 text-[11.5px] font-normal"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          {/* 桌面端底部独立弱化退出登录（mt-auto 与右侧等高底齐） */}
          <div
            className="mt-auto border-t pt-3.5"
            style={{ borderColor: 'var(--border)' }}
          >
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] px-3 text-[13px] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:opacity-50"
              style={{ color: 'var(--text-muted)' }}
            >
              <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.6} />
              <span>{loggingOut ? '退出中...' : '退出登录'}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* ==================== 右侧 1fr 主内容区（PC min-h-full 与左侧等高对齐） ==================== */}
      <div data-testid="account-main-panel" className="flex min-w-0 flex-col">
        {activeTab === 'profile' && !mobileSettingsOpen && (
          <>
            <div className="hidden min-h-full flex-1 flex-col lg:flex">{profileSlot}</div>
            <div className="flex flex-col lg:hidden">{bookmarksSlot}</div>
          </>
        )}

        {activeTab === 'profile' && mobileSettingsOpen && (
          <div className="flex min-h-full flex-1 flex-col space-y-5">
            {profileSlot}
            <div
              className="flex items-center justify-between rounded-[12px] border px-4 py-3.5 lg:hidden"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <div>
                <p className="text-[13.5px] font-medium" style={{ color: 'var(--text)' }}>
                  退出当前账号
                </p>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  退出后需重新登录以访问个人收藏与会员内容
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="btn-outline min-h-[44px] shrink-0 px-3.5 text-[13px]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{loggingOut ? '退出中...' : '退出登录'}</span>
              </button>
            </div>
          </div>
        )}

        {activeTab === 'bookmarks' && (
          <div className="flex min-h-full flex-1 flex-col">{bookmarksSlot}</div>
        )}

        {activeTab === 'history' && (
          <div className="flex min-h-full flex-1 flex-col">{historySlot}</div>
        )}

        {activeTab === 'likes' && (
          <div className="flex min-h-full flex-1 flex-col">{likesSlot}</div>
        )}

        {activeTab === 'following' && (
          <div className="flex min-h-full flex-1 flex-col">{followingSlot}</div>
        )}

        {activeTab === 'records' && (
          <div className="flex min-h-full flex-1 flex-col">{recordsSlot}</div>
        )}

        {activeTab === 'security' && (
          <div className="flex min-h-full flex-1 flex-col space-y-5">
            <div className="flex min-h-full flex-1 flex-col">{securitySlot}</div>
            <div
              className="flex items-center justify-between rounded-[12px] border px-4 py-3.5 lg:hidden"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <div>
                <p className="text-[13.5px] font-medium" style={{ color: 'var(--text)' }}>
                  退出当前账号
                </p>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  退出后需重新登录以访问个人收藏与会员内容
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="btn-outline min-h-[44px] shrink-0 px-3.5 text-[13px]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{loggingOut ? '退出中...' : '退出登录'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
