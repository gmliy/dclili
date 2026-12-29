'use client'

import {
  Bell,
  ChevronDown,
  Compass,
  Crown,
  FolderOpen,
  Hash,
  Layers,
  Menu,
  Rss,
  Search,
  Users,
  X,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import React, { useCallback, useEffect, useRef, useState } from 'react'

import { FOLLOWING_SEEN_EVENT, FOLLOWING_SEEN_STORAGE_KEY } from '@/components/FollowingFeedVisitedMarker'
import { ThemeToggle } from '@/components/ThemeToggle'

const FOLLOWING_PING_TS_KEY = 'dclili-following-ping-ts'
const FOLLOWING_PING_LATEST_KEY = 'dclili-following-ping-latest'
const FOLLOWING_PING_COOLDOWN_MS = 3 * 60 * 1000

const SearchOverlay = dynamic(
  () => import('@/components/SearchOverlay').then((m) => m.SearchOverlay),
  { ssr: false },
)
const SiteHeaderMobileDrawer = dynamic(
  () => import('@/components/SiteHeaderMobileDrawer').then((m) => m.SiteHeaderMobileDrawer),
  { ssr: false },
)
const SiteHeaderUserMenu = dynamic(
  () => import('@/components/SiteHeaderUserMenu').then((m) => m.SiteHeaderUserMenu),
  { ssr: false },
)
const SiteHeaderBanners = dynamic(() =>
  import('@/components/SiteHeaderBanners').then((m) => m.SiteHeaderBanners),
)

type HeaderUser = {
  id: number
  email: string
  nickname: string | null
  avatarUrl?: string | null
  role: 'admin' | 'vip' | 'member'
  isVipActive: boolean
  vipDaysLeft?: number | null
}

type SiteHeaderProps = {
  user: HeaderUser | null
  siteName?: string
  logoText?: string
  announcement?: string
  announcementLink?: string
  announcementTone?: 'default' | 'vip' | 'warning'
  hideVipBanner?: boolean
  unreadCount?: number
  allowRegistration?: boolean
  hotKeywords?: string[]
  navItems?: Array<{
    href: string
    label: string
    openInNewTab?: boolean
    children?: Array<{ href: string; label: string; openInNewTab?: boolean }>
  }>
}

type HeaderNavLinkItem = {
  href: string
  label: string
  openInNewTab?: boolean
  children?: Array<{ href: string; label: string; openInNewTab?: boolean }>
}

const DEFAULT_NAV_ITEMS: HeaderNavLinkItem[] = [
  { href: '/', label: '首页' },
  { href: '/videos', label: '视频' },
  { href: '/photosets', label: '写真' },
  { href: '/galleries', label: '图集' },
  { href: '/articles', label: '文章' },
]

export function SiteHeader({
  user,
  siteName = 'DCLILI',
  logoText = 'DC',
  announcement = '',
  announcementLink = '',
  announcementTone = 'default',
  hideVipBanner = false,
  unreadCount = 0,
  allowRegistration = true,
  hotKeywords,
  navItems: propNavItems,
}: SiteHeaderProps) {
  const navItems = propNavItems && propNavItems.length > 0 ? propNavItems : DEFAULT_NAV_ITEMS
  const pathname = usePathname()
  const router = useRouter()
  const [mobileOpen, setMobileOpen] = useState(false)
  const handleCloseMobile = useCallback(() => setMobileOpen(false), [])
  const [searchOpen, setSearchOpen] = useState(false)
  const handleCloseSearch = useCallback(() => setSearchOpen(false), [])
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const handleCloseUserMenu = useCallback(() => setUserMenuOpen(false), [])
  const openSearchOverlay = useCallback(() => {
    setMobileOpen(false)
    setUserMenuOpen(false)
    setSearchOpen(true)
  }, [])
  const [loggingOut, setLoggingOut] = useState(false)
  const [hasFollowingUpdate, setHasFollowingUpdate] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const userMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!user) {
      setHasFollowingUpdate(false)
      return
    }
    let cancelled = false

    const evaluateLatest = (latestIso: string | null) => {
      if (!latestIso) {
        setHasFollowingUpdate(false)
        return
      }
      const latestMs = new Date(latestIso).getTime()
      const seenRaw = localStorage.getItem(FOLLOWING_SEEN_STORAGE_KEY)
      const seenMs = seenRaw ? new Date(seenRaw).getTime() : 0
      setHasFollowingUpdate(
        Number.isFinite(latestMs) && (!Number.isFinite(seenMs) || latestMs > seenMs),
      )
    }

    const onFollowingSeen = () => {
      setHasFollowingUpdate(false)
    }
    window.addEventListener(FOLLOWING_SEEN_EVENT, onFollowingSeen)

    let idleId: number | null = null
    let timerId: number | null = null

    const runCheck = () => {
      if (cancelled) return
      try {
        const lastPingAt = Number(sessionStorage.getItem(FOLLOWING_PING_TS_KEY) || '0')
        const cachedLatest = sessionStorage.getItem(FOLLOWING_PING_LATEST_KEY)
        if (Date.now() - lastPingAt < FOLLOWING_PING_COOLDOWN_MS) {
          evaluateLatest(cachedLatest || null)
          return
        }
      } catch {
        // ignore
      }

      void fetch('/site-api/account/following-feed', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { latestPublishedAt?: string | null } | null) => {
          if (cancelled || !data) return
          const latest = data.latestPublishedAt || null
          try {
            sessionStorage.setItem(FOLLOWING_PING_TS_KEY, String(Date.now()))
            sessionStorage.setItem(FOLLOWING_PING_LATEST_KEY, latest || '')
          } catch {
            // ignore
          }
          evaluateLatest(latest)
        })
        .catch(() => {})
    }

    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(runCheck, { timeout: 2000 })
    } else {
      timerId = window.setTimeout(runCheck, 1200)
    }

    return () => {
      cancelled = true
      window.removeEventListener(FOLLOWING_SEEN_EVENT, onFollowingSeen)
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId)
      }
      if (timerId !== null) {
        window.clearTimeout(timerId)
      }
    }
  }, [user?.id])

  const hasExploreInNav = navItems.some(
    (item) =>
      item.href === '/explore' ||
      item.href === '/categories' ||
      item.href === '/tags' ||
      item.children?.some(
        (c) => c.href === '/explore' || c.href === '/categories' || c.href === '/tags',
      ),
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        openSearchOverlay()
      } else if (!isInput && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === '/') {
        e.preventDefault()
        openSearchOverlay()
      } else if (e.key === 'Escape') {
        setUserMenuOpen(false)
        setMobileOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openSearchOverlay])

  useEffect(() => {
    if (!userMenuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [userMenuOpen])

  useEffect(() => {
    setUserMenuOpen(false)
    setMobileOpen(false)
    setSearchOpen(false)
  }, [pathname])

  const handleQuickLogout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      const res = await fetch('/site-api/auth/logout', { method: 'POST' })
      if (!res.ok) return
      setUserMenuOpen(false)
      setMobileOpen(false)
      router.push('/')
      router.refresh()
    } catch {
      // 网络异常时允许重试
    } finally {
      setLoggingOut(false)
    }
  }

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/'
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount)
  const userLabel = user ? user.nickname || user.email.split('@')[0] : ''
  const userInitial = userLabel ? userLabel.slice(0, 1).toUpperCase() : 'U'
  const exploreActive =
    isActive('/explore') ||
    isActive('/categories') ||
    isActive('/tags') ||
    isActive('/series') ||
    isActive('/creators') ||
    isActive('/following')
  const monogram = (logoText || siteName).trim().slice(0, 2).toUpperCase()
  const showVipExpiryBanner =
    !hideVipBanner &&
    typeof user?.vipDaysLeft === 'number' &&
    user.vipDaysLeft > 0 &&
    user.vipDaysLeft <= 7
  const hasActiveBanner = showVipExpiryBanner || Boolean(announcement)

  return (
    <>
      <header
        className={`glass-bar sticky top-0 z-40 border-b transition-shadow duration-200 ${
          scrolled ? 'shadow-[var(--shadow-xs)]' : ''
        }`}
        style={{
          borderColor: scrolled ? 'var(--border)' : 'var(--border-subtle)',
        }}
      >
        {hasActiveBanner ? (
          <SiteHeaderBanners
            vipDaysLeft={showVipExpiryBanner ? user?.vipDaysLeft : null}
            announcement={announcement}
            announcementLink={announcementLink}
            announcementTone={announcementTone}
          />
        ) : null}

        <div className="mx-auto flex h-14 max-w-[1400px] items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6 md:h-[60px] lg:px-8">
          {/* 左侧品牌标识 */}
          <div className="flex min-w-0 items-center gap-6 lg:gap-8">
            <Link
              prefetch={false}
              href="/"
              className="group flex h-9 min-w-0 shrink-0 items-center gap-2.5 transition-opacity hover:opacity-80"
              style={{ color: 'var(--text)' }}
            >
              <span
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[11px] font-bold tracking-wider"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {monogram}
              </span>
              <span className="truncate text-[15px] font-semibold tracking-[0.14em] uppercase sm:text-[16px]">
                {siteName}
              </span>
            </Link>

            {/* 主导航 */}
            <nav className="hidden items-center gap-0.5 md:flex lg:gap-1" aria-label="主导航">
              {navItems.map((item, idx) => {
                const isExternal = /^https?:\/\//i.test(item.href)
                const children = item.children && item.children.length > 0 ? item.children : null
                const childActive = Boolean(
                  children?.some((c) => !/^https?:\/\//i.test(c.href) && isActive(c.href)),
                )
                const active = (!isExternal && isActive(item.href)) || childActive
                const commonClass = `relative flex h-9 items-center gap-1 whitespace-nowrap rounded-[6px] px-2.5 text-[14px] transition-colors lg:px-3 ${
                  active
                    ? 'font-medium text-[var(--text)] bg-[var(--surface-subtle)]'
                    : 'font-normal text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                }`

                const triggerNode =
                  isExternal || item.openInNewTab ? (
                    <a
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={commonClass}
                    >
                      <span>{item.label}</span>
                      {children ? (
                        <ChevronDown className="h-3.5 w-3.5 opacity-60 transition-transform duration-150 group-hover:rotate-180 group-focus-within:rotate-180" />
                      ) : null}
                    </a>
                  ) : (
                    <Link
                      prefetch={false}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={commonClass}
                    >
                      <span>{item.label}</span>
                      {children ? (
                        <ChevronDown className="h-3.5 w-3.5 opacity-60 transition-transform duration-150 group-hover:rotate-180 group-focus-within:rotate-180" />
                      ) : null}
                    </Link>
                  )

                if (!children) {
                  return <React.Fragment key={`${item.href}-${idx}`}>{triggerNode}</React.Fragment>
                }

                return (
                  <div key={`${item.href}-${idx}`} className="group relative">
                    {triggerNode}
                    <div className="pointer-events-none invisible absolute left-0 top-full z-50 pt-2 opacity-0 transition-opacity duration-150 group-focus-within:pointer-events-auto group-focus-within:visible group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:visible group-hover:opacity-100">
                      <div className="glass-panel min-w-[168px] rounded-[10px] p-1">
                        {children.map((child, cIdx) => {
                          const cExt = /^https?:\/\//i.test(child.href)
                          const cActive = !cExt && isActive(child.href)
                          const cCls = `flex h-9 items-center rounded-[6px] px-2.5 text-[13px] transition-colors ${
                            cActive
                              ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                              : 'text-[var(--text-body)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                          }`
                          if (cExt || child.openInNewTab) {
                            return (
                              <a
                                key={`${child.href}-${cIdx}`}
                                href={child.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={cCls}
                              >
                                {child.label}
                              </a>
                            )
                          }
                          return (
                            <Link
                              prefetch={false}
                              key={`${child.href}-${cIdx}`}
                              href={child.href}
                              className={cCls}
                            >
                              {child.label}
                            </Link>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )
              })}

              {!hasExploreInNav && (
                <div className="group relative">
                  <Link
                    prefetch={false}
                    href="/explore"
                    aria-current={exploreActive ? 'page' : undefined}
                    className={`relative flex h-9 items-center gap-1 whitespace-nowrap rounded-[6px] px-2.5 text-[14px] transition-colors lg:px-3 ${
                      exploreActive
                        ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                        : 'font-normal text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span>发现</span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-60 transition-transform duration-150 group-hover:rotate-180 group-focus-within:rotate-180" />
                  </Link>
                  <div className="pointer-events-none invisible absolute left-0 top-full z-50 pt-2 opacity-0 transition-opacity duration-150 group-focus-within:pointer-events-auto group-focus-within:visible group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:visible group-hover:opacity-100">
                    <div className="glass-panel min-w-[172px] rounded-[10px] p-1">
                      <Link
                        prefetch={false}
                        href="/explore"
                        className={`flex h-9 items-center gap-2 rounded-[6px] px-2.5 text-[13px] transition-colors hover:bg-[var(--surface-subtle)] ${
                          isActive('/explore')
                            ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                            : 'text-[var(--text-body)]'
                        }`}
                      >
                        <Compass className="h-4 w-4 opacity-70" strokeWidth={1.75} />
                        <span>探索广场</span>
                      </Link>
                      <Link
                        prefetch={false}
                        href="/categories"
                        className={`flex h-9 items-center gap-2 rounded-[6px] px-2.5 text-[13px] transition-colors hover:bg-[var(--surface-subtle)] ${
                          isActive('/categories')
                            ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                            : 'text-[var(--text-body)]'
                        }`}
                      >
                        <FolderOpen className="h-4 w-4 opacity-70" strokeWidth={1.75} />
                        <span>全部分类</span>
                      </Link>
                      <Link
                        prefetch={false}
                        href="/series"
                        className={`flex h-9 items-center gap-2 rounded-[6px] px-2.5 text-[13px] transition-colors hover:bg-[var(--surface-subtle)] ${
                          isActive('/series')
                            ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                            : 'text-[var(--text-body)]'
                        }`}
                      >
                        <Layers className="h-4 w-4 opacity-70" strokeWidth={1.75} />
                        <span>专题合集</span>
                      </Link>
                      <Link
                        prefetch={false}
                        href="/creators"
                        className={`flex h-9 items-center gap-2 rounded-[6px] px-2.5 text-[13px] transition-colors hover:bg-[var(--surface-subtle)] ${
                          isActive('/creators')
                            ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                            : 'text-[var(--text-body)]'
                        }`}
                      >
                        <Users className="h-4 w-4 opacity-70" strokeWidth={1.75} />
                        <span>创作者广场</span>
                      </Link>
                      <Link
                        prefetch={false}
                        href="/following"
                        className={`flex h-9 items-center justify-between gap-2 rounded-[6px] px-2.5 text-[13px] transition-colors hover:bg-[var(--surface-subtle)] ${
                          isActive('/following')
                            ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                            : 'text-[var(--text-body)]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Rss className="h-4 w-4 opacity-70" strokeWidth={1.75} />
                          <span>关注动态</span>
                        </span>
                        {hasFollowingUpdate && (
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: 'var(--danger)' }}
                            aria-label="有新更新"
                          />
                        )}
                      </Link>
                      <Link
                        prefetch={false}
                        href="/tags"
                        className={`flex h-9 items-center gap-2 rounded-[6px] px-2.5 text-[13px] transition-colors hover:bg-[var(--surface-subtle)] ${
                          isActive('/tags')
                            ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                            : 'text-[var(--text-body)]'
                        }`}
                      >
                        <Hash className="h-4 w-4 opacity-70" strokeWidth={1.75} />
                        <span>热门标签</span>
                      </Link>
                    </div>
                  </div>
                </div>
              )}
            </nav>
          </div>

          {/* 右侧功能区：稳定比例，不挤压变形 */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={openSearchOverlay}
              aria-label="打开全局搜索"
              title="搜索 (⌘K)"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] border border-transparent text-[13px] transition-colors hover:bg-[var(--surface-subtle)] lg:w-[210px] lg:justify-between lg:border-[var(--border)] lg:bg-[var(--surface-subtle)] lg:px-3 lg:hover:border-[var(--border-strong)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <span className="inline-flex min-w-0 items-center gap-2">
                <Search className="h-[17px] w-[17px] shrink-0" style={{ color: 'var(--text-secondary)' }} strokeWidth={1.8} />
                <span className="hidden truncate lg:inline">搜索内容...</span>
              </span>
              <kbd
                className="hidden shrink-0 rounded-[4px] border bg-[var(--surface)] px-1.5 py-0.5 font-sans text-[11px] font-medium xl:inline"
                style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
              >
                ⌘K
              </kbd>
            </button>

            <ThemeToggle />

            <Link
              prefetch={false}
              href="/vip"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[6px] border px-2.5 text-[12px] font-semibold tracking-wide transition-colors hover:opacity-85"
              style={{
                backgroundColor: 'var(--vip)',
                borderColor: 'var(--vip)',
                color: 'var(--vip-ink)',
              }}
            >
              <Crown className="h-3.5 w-3.5" strokeWidth={2} />
              <span>VIP</span>
            </Link>

            {user ? (
              <div className="flex items-center gap-1">
                <Link
                  prefetch={false}
                  href="/notifications"
                  aria-label={unreadCount > 0 ? `消息通知，${unreadCount} 条未读` : '消息通知'}
                  className="relative flex h-9 w-9 items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{ color: 'var(--text)' }}
                >
                  <Bell className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  {unreadCount > 0 ? (
                    <span
                      className="absolute right-1 top-1 flex min-h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-ink)',
                      }}
                    >
                      {badgeText}
                    </span>
                  ) : null}
                </Link>

                {/* 用户头像与下拉菜单 */}
                <div ref={userMenuRef} className="relative hidden sm:block">
                  <button
                    type="button"
                    onClick={() => setUserMenuOpen((prev) => !prev)}
                    aria-expanded={userMenuOpen}
                    aria-haspopup="menu"
                    aria-label="打开用户菜单"
                    className="flex h-9 items-center gap-2 rounded-[6px] px-1.5 transition-colors hover:bg-[var(--surface-subtle)]"
                  >
                    {user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={userLabel}
                        width={26}
                        height={26}
                        loading="eager"
                        decoding="async"
                        className="h-[26px] w-[26px] rounded-full border object-cover"
                        style={{ borderColor: 'var(--border)' }}
                      />
                    ) : (
                      <span
                        className="flex h-[26px] w-[26px] items-center justify-center rounded-full text-[11px] font-semibold"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-ink)',
                        }}
                      >
                        {userInitial}
                      </span>
                    )}
                    <span
                      className="hidden max-w-24 truncate text-[13px] font-medium xl:inline"
                      style={{ color: 'var(--text)' }}
                    >
                      {userLabel}
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-150 ${userMenuOpen ? 'rotate-180' : ''}`}
                      style={{ color: 'var(--text-muted)' }}
                    />
                  </button>

                  {userMenuOpen && (
                    <SiteHeaderUserMenu
                      userLabel={userLabel}
                      user={user}
                      hasFollowingUpdate={hasFollowingUpdate}
                      loggingOut={loggingOut}
                      onClose={handleCloseUserMenu}
                      onLogout={handleQuickLogout}
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="hidden items-center gap-1.5 sm:flex">
                <Link prefetch={false} href="/login" className="btn-primary h-8 px-3.5 text-[13px]">
                  登录
                </Link>
                {allowRegistration && (
                  <Link
                    prefetch={false}
                    href="/register"
                    className="btn-secondary hidden h-8 px-3 text-[13px] lg:inline-flex"
                  >
                    注册
                  </Link>
                )}
              </div>
            )}

            {/* 移动端抽屉触发按钮 */}
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false)
                setUserMenuOpen(false)
                setMobileOpen((prev) => !prev)
              }}
              aria-label={mobileOpen ? '关闭菜单' : '打开菜单'}
              aria-expanded={mobileOpen}
              className="flex h-9 w-9 items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--surface-subtle)] md:hidden"
              style={{ color: 'var(--text)' }}
            >
              {mobileOpen ? <X className="h-[19px] w-[19px]" /> : <Menu className="h-[19px] w-[19px]" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <SiteHeaderMobileDrawer
            navItems={navItems}
            pathname={pathname}
            user={user ? { role: user.role } : null}
            unreadCount={unreadCount}
            badgeText={badgeText}
            hasFollowingUpdate={hasFollowingUpdate}
            allowRegistration={allowRegistration}
            loggingOut={loggingOut}
            onClose={handleCloseMobile}
            onLogout={handleQuickLogout}
          />
        )}
      </header>

      {searchOpen && (
        <SearchOverlay
          open={searchOpen}
          onClose={handleCloseSearch}
          siteName={siteName}
          hotKeywords={hotKeywords}
        />
      )}
    </>
  )
}
