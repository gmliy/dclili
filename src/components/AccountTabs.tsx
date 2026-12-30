'use client'

import {
  Bookmark,
  Crown,
  FileStack,
  Heart,
  History,
  LogOut,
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
  emailVerified: boolean
}

type AccountTabsProps = {
  defaultTab?: AccountTabKey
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

export function AccountTabs({
  defaultTab = 'profile',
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
  const [loggingOut, setLoggingOut] = useState(false)

  useEffect(() => {
    setActiveTab(defaultTab)
  }, [defaultTab])

  useEffect(() => {
    const hash = window.location.hash
    if (hash === '#vip') {
      setActiveTab('profile')
      const timer = window.setTimeout(() => {
        document.getElementById('vip')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 60)
      return () => window.clearTimeout(timer)
    }
    if (hash === '#bookmarks') {
      setActiveTab('bookmarks')
    } else if (hash === '#history') {
      setActiveTab('history')
    }
  }, [])

  const selectTab = (key: AccountTabKey) => {
    setActiveTab(key)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (key === 'profile') url.searchParams.delete('tab')
      else url.searchParams.set('tab', key)
      url.hash = ''
      window.history.replaceState(null, '', `${url.pathname}${url.search}`)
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

  const navItems: Array<{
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

  const overviewStats = [
    { label: '收藏', value: counts.bookmarks },
    { label: '点赞', value: counts.likes },
    { label: '关注', value: counts.following },
    { label: '投稿', value: counts.submissions },
  ]

  const roleBadgeLabel =
    user.role === 'admin' ? '管理员' : user.vipActive ? '会员' : '普通账号'

  return (
    <div
      data-testid="account-layout"
      className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start lg:gap-6"
    >
      {/* 左侧固定 240px 个人名片与导航菜单（移动端/iPad 自动折叠为顶部紧凑名片 + 横向分段 Tab） */}
      <aside className="min-w-0 space-y-3 lg:sticky lg:top-20">
        <div
          data-testid="account-profile-card"
          className="rounded-[12px] border p-4"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          {/* 头像 + 昵称 + 会员状态 */}
          <div className="flex items-center justify-between gap-3 lg:flex-col lg:items-start lg:gap-3">
            <div className="flex min-w-0 items-center gap-3">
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

            {/* 移动端快捷操作按钮 */}
            <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
              {user.role !== 'admin' && !user.vipActive && (
                <Link
                  prefetch={false}
                  href="/vip"
                  className="btn-primary min-h-[36px] px-3 text-[12px]"
                >
                  <Crown className="h-3.5 w-3.5" />
                  <span>开通会员</span>
                </Link>
              )}
              {user.role !== 'admin' && user.vipActive && user.vipExpiresAtText && (
                <Link
                  prefetch={false}
                  href="/vip"
                  className="btn-outline min-h-[36px] px-2.5 text-[12px]"
                >
                  <span>续费</span>
                </Link>
              )}
              {user.role === 'admin' && (
                <Link
                  prefetch={false}
                  href="/admin-tools"
                  className="btn-outline min-h-[36px] px-2.5 text-[12px]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>工具</span>
                </Link>
              )}
            </div>
          </div>

          {/* 会员到期状态 / 邮箱未验证提示 */}
          {(user.vipActive && user.vipExpiresAtText) || !user.emailVerified ? (
            <div className="mt-2.5 space-y-1 text-[11.5px]">
              {user.vipActive && user.vipExpiresAtText && (
                <p className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  会员有效至 {user.vipExpiresAtText}
                </p>
              )}
              {!user.emailVerified && (
                <p style={{ color: 'var(--warning)' }}>邮箱尚未验证</p>
              )}
            </div>
          ) : null}

          {/* 精简 4 格统计 */}
          <dl
            className="mt-3.5 grid grid-cols-4 gap-1 rounded-[8px] px-1.5 py-2"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          >
            {overviewStats.map((stat) => (
              <div key={stat.label} className="flex flex-col items-center text-center">
                <dd
                  className="tabular-nums text-[14px] font-semibold leading-tight"
                  style={{ color: 'var(--text)' }}
                >
                  {stat.value}
                </dd>
                <dt className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {stat.label}
                </dt>
              </div>
            ))}
          </dl>

          {/* 桌面端会员/管理快捷入口 */}
          <div className="mt-3 hidden lg:block">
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
            className="mt-4 hidden flex-col gap-0.5 border-t pt-3 lg:flex"
            style={{ borderColor: 'var(--border)' }}
          >
            {navItems.map((item) => {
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

          {/* 桌面端底部独立弱化退出登录 */}
          <div
            className="mt-3 hidden border-t pt-3 lg:block"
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

        {/* 移动端 / iPad 横向分段 Tab 栏 */}
        <div
          role="tablist"
          aria-label="个人中心分区"
          className="scroll-hint-x flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:hidden"
        >
          {navItems.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.key
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(item.key)}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] border px-3 text-[13px] transition-colors"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent-ink)',
                        fontWeight: 600,
                      }
                    : {
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                <span>{item.label}</span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="tabular-nums text-[11.5px] opacity-75">{item.count}</span>
                )}
              </button>
            )
          })}
        </div>
      </aside>

      {/* 右侧 1fr 卡片内容区 */}
      <div className="min-w-0 space-y-5">
        {activeTab === 'profile' && profileSlot}
        {activeTab === 'bookmarks' && bookmarksSlot}
        {activeTab === 'history' && historySlot}
        {activeTab === 'likes' && likesSlot}
        {activeTab === 'following' && followingSlot}
        {activeTab === 'records' && recordsSlot}
        {activeTab === 'security' && (
          <div className="space-y-5">
            {securitySlot}
            {/* 移动端在安全页底部提供独立弱化退出入口 */}
            <div
              className="flex items-center justify-between rounded-[12px] border px-5 py-4 lg:hidden"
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
                className="btn-outline min-h-[44px] px-3.5 text-[13px]"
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
