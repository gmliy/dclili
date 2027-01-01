'use client'

import {
  Bell,
  ChevronDown,
  ExternalLink,
  FolderOpen,
  Hash,
  Layers,
  Link2,
  Menu,
  Search,
  Users,
  X,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import React, { useCallback, useEffect, useRef, useState } from 'react'

import { FOLLOWING_SEEN_EVENT, FOLLOWING_SEEN_STORAGE_KEY } from '@/components/FollowingFeedVisitedMarker'
import { HeaderInlineSearch } from '@/components/HeaderInlineSearch'
import type { DrawerCategoryItem } from '@/components/SiteHeaderMobileDrawer'
import { ThemeToggle } from '@/components/ThemeToggle'
import { notifyAuthChange, useAuthUserFromAuthEvents } from '@/lib/authClient'
import {
  isExternalNavHref,
  isNavHrefActive,
  mergeHeaderNavItems,
  sanitizeNavItems,
  type NavItem,
} from '@/lib/navigation'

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
import { SiteHeaderBanners } from '@/components/SiteHeaderBanners'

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
  announcementDismissible?: boolean
  hideVipBanner?: boolean
  unreadCount?: number
  allowRegistration?: boolean
  hotKeywords?: string[]
  navItems?: NavItem[]
  categories?: DrawerCategoryItem[]
}

const DISCOVER_DROPDOWN_ITEMS = [
  { href: '/series', label: '合集', icon: Layers },
  { href: '/categories', label: '分类', icon: FolderOpen },
  { href: '/tags', label: '标签', icon: Hash },
  { href: '/creators', label: '创作者', icon: Users },
] as const

export function SiteHeader({
  user: serverUser,
  siteName = 'DCLILI',
  announcement = '',
  announcementLink = '',
  announcementTone = 'default',
  announcementDismissible = true,
  hideVipBanner = false,
  unreadCount = 0,
  allowRegistration = true,
  hotKeywords,
  navItems: propNavItems,
  categories = [],
}: SiteHeaderProps) {
  // 登录/退出时通过 dclili:auth-change 事件即时同步用户态（router.refresh 后以服务端真实数据覆盖）
  const user = useAuthUserFromAuthEvents(serverUser)
  const sanitizedPropNav = sanitizeNavItems(propNavItems)
  const navItems = mergeHeaderNavItems(sanitizedPropNav)
  const pathname = usePathname()
  const router = useRouter()
  const [mobileOpen, setMobileOpen] = useState(false)
  const handleCloseMobile = useCallback(() => setMobileOpen(false), [])
  const [searchOpen, setSearchOpen] = useState(false)
  const handleCloseSearch = useCallback(() => setSearchOpen(false), [])
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const handleCloseUserMenu = useCallback(() => setUserMenuOpen(false), [])
  const inlineSearchInputRef = useRef<HTMLInputElement>(null)
  const openSearchOverlay = useCallback(() => {
    setMobileOpen(false)
    setUserMenuOpen(false)
    if (typeof window !== 'undefined' && window.innerWidth >= 1024 && inlineSearchInputRef.current) {
      inlineSearchInputRef.current.focus()
      inlineSearchInputRef.current.select()
      return
    }
    setSearchOpen(true)
  }, [])
  const [loggingOut, setLoggingOut] = useState(false)
  const [hasFollowingUpdate, setHasFollowingUpdate] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const userMenuRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const el = headerRef.current
    if (!el) return
    const syncHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0) {
        document.documentElement.style.setProperty('--site-header-height', `${h}px`)
      }
    }
    syncHeight()
    const rafId = window.requestAnimationFrame(syncHeight)
    const cleanups: Array<() => void> = [() => window.cancelAnimationFrame(rafId)]
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(syncHeight)
      ro.observe(el)
      cleanups.push(() => ro.disconnect())
    }
    if (typeof MutationObserver === 'function') {
      const mo = new MutationObserver(syncHeight)
      mo.observe(el, { childList: true, subtree: true })
      cleanups.push(() => mo.disconnect())
    }
    window.addEventListener('resize', syncHeight, { passive: true })
    cleanups.push(() => window.removeEventListener('resize', syncHeight))
    return () => {
      for (const fn of cleanups) fn()
    }
  }, [announcement, hideVipBanner, user?.vipDaysLeft])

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
      item.children?.some((c) => c.href === '/explore'),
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
      // 立即清空客户端登录态（底栏切回「登录」），注意保留 dclili_last_login_email 供登录页回填
      notifyAuthChange({ isLoggedIn: false, user: null })
      router.push('/')
      router.refresh()
    } catch {
      // 网络异常时允许重试
    } finally {
      setLoggingOut(false)
    }
  }

  const isActive = (href: string) => isNavHrefActive(pathname, href)

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount)
  const userLabel = user ? user.nickname || user.email.split('@')[0] : ''
  const userInitial = userLabel ? userLabel.slice(0, 1).toUpperCase() : 'U'
  const exploreActive =
    isActive('/explore') ||
    isActive('/series') ||
    isActive('/categories') ||
    isActive('/tags') ||
    isActive('/creators')
  const showVipExpiryBanner =
    !hideVipBanner &&
    typeof user?.vipDaysLeft === 'number' &&
    user.vipDaysLeft > 0 &&
    user.vipDaysLeft <= 7
  const hasActiveBanner = showVipExpiryBanner || Boolean(announcement)

  const isAdminTools = pathname?.startsWith('/admin-tools') ?? false

  return (
    <>
      <header
        ref={headerRef}
        className={`${isAdminTools ? '' : 'glass-bar '}sticky top-0 z-40 border-b transition-shadow duration-200 ${
          scrolled ? 'shadow-[var(--shadow-xs)]' : ''
        }`}
        style={{
          ...(isAdminTools ? { backgroundColor: 'var(--surface)' } : {}),
          borderColor: scrolled ? 'var(--border)' : 'var(--border-subtle)',
        }}
      >
        {hasActiveBanner ? (
          <SiteHeaderBanners
            vipDaysLeft={showVipExpiryBanner ? user?.vipDaysLeft : null}
            announcement={announcement}
            announcementLink={announcementLink}
            announcementTone={announcementTone}
            announcementDismissible={announcementDismissible}
          />
        ) : null}

        <div
          data-testid="site-header-inner"
          className="relative mx-auto flex h-[52px] max-w-[1440px] items-center justify-between gap-2 px-2.5 sm:px-5 md:h-14 lg:gap-4 lg:px-6 xl:px-8"
        >
          {/* 左侧组：< 1024px 汉堡菜单按钮（≡）紧邻品牌字标；>= 1024px 桌面端品牌字标紧跟主导航 */}
          <div className="flex min-w-0 items-center gap-2.5 lg:gap-7 xl:gap-8">
            <button
              type="button"
              data-testid="mobile-menu-trigger"
              onClick={() => {
                setSearchOpen(false)
                setUserMenuOpen(false)
                setMobileOpen((prev) => !prev)
              }}
              aria-label={mobileOpen ? '关闭菜单' : '打开菜单'}
              aria-expanded={mobileOpen}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] transition-colors duration-200 hover:bg-[var(--surface-subtle)] lg:hidden"
              style={{ color: 'var(--text)' }}
            >
              {mobileOpen ? (
                <X className="h-5 w-5" strokeWidth={1.75} />
              ) : (
                <Menu className="h-5 w-5" strokeWidth={1.75} />
              )}
            </button>

            <Link
              prefetch={false}
              href="/"
              data-testid="site-header-logo"
              className="flex h-9 min-w-0 shrink-0 items-center transition-opacity hover:opacity-75"
              style={{ color: 'var(--text)' }}
            >
              <span className="truncate text-[16px] font-semibold tracking-[0.18em] uppercase">
                {siteName}
              </span>
            </Link>

            {/* 极简文字主导航（>= 1024px 桌面端内联展示，< 1024px 收纳至抽屉，彻底避免 iPad 768px 拥挤折行） */}
            <nav
              className="hidden min-w-0 items-center gap-0.5 lg:flex xl:gap-1"
              aria-label="主导航"
            >
            {navItems.map((item, idx) => {
              const isExternal = isExternalNavHref(item.href)
              const children = item.children && item.children.length > 0 ? item.children : null
              const childActive = Boolean(
                children?.some((c) => !isExternalNavHref(c.href) && isActive(c.href)),
              )
              const active = (!isExternal && isActive(item.href)) || childActive
              const commonClass = `relative flex h-8 items-center gap-1 whitespace-nowrap rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 xl:px-3 ${
                active
                  ? 'font-semibold text-[var(--text)]'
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
                      <ChevronDown className="h-3.5 w-3.5 opacity-60 transition-transform duration-200 group-hover:rotate-180 group-focus-within:rotate-180" />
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
                      <ChevronDown className="h-3.5 w-3.5 opacity-60 transition-transform duration-200 group-hover:rotate-180 group-focus-within:rotate-180" />
                    ) : null}
                  </Link>
                )

              if (!children) {
                return <React.Fragment key={`${item.href}-${idx}`}>{triggerNode}</React.Fragment>
              }

              return (
                <div key={`${item.href}-${idx}`} className="group relative">
                  {triggerNode}
                  <div className="pointer-events-none invisible absolute left-0 top-full z-50 pt-2.5 opacity-0 transition-opacity duration-200 group-focus-within:pointer-events-auto group-focus-within:visible group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:visible group-hover:opacity-100">
                    <div className="glass-panel min-w-[156px] rounded-[10px] p-1">
                      {children.map((child, cIdx) => {
                        const cExt = isExternalNavHref(child.href)
                        const cOpenNew = cExt || child.openInNewTab === true
                        const cActive = !cExt && isActive(child.href)
                        const ChildIcon = cOpenNew ? ExternalLink : Link2
                        const cCls = `flex h-9 items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 ${
                          cActive
                            ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                            : 'text-[var(--text-body)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                        }`
                        const cContent = (
                          <>
                            <ChildIcon
                              className="h-4 w-4 shrink-0"
                              strokeWidth={1.5}
                              style={{ color: cActive ? 'var(--text)' : 'var(--text-muted)' }}
                            />
                            <span className="truncate">{child.label}</span>
                          </>
                        )
                        if (cOpenNew) {
                          return (
                            <a
                              key={`${child.href}-${cIdx}`}
                              href={child.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={cCls}
                            >
                              {cContent}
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
                            {cContent}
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
                  className={`relative flex h-8 items-center gap-1 whitespace-nowrap rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 xl:px-3 ${
                    exploreActive
                      ? 'font-semibold text-[var(--text)]'
                      : 'font-normal text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>发现</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-60 transition-transform duration-200 group-hover:rotate-180 group-focus-within:rotate-180" />
                </Link>
                <div className="pointer-events-none invisible absolute left-0 top-full z-50 pt-2.5 opacity-0 transition-opacity duration-200 group-focus-within:pointer-events-auto group-focus-within:visible group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:visible group-hover:opacity-100">
                  <div className="glass-panel min-w-[152px] rounded-[10px] p-1">
                    {DISCOVER_DROPDOWN_ITEMS.map((item) => {
                      const Icon = item.icon
                      const active = isActive(item.href)
                      return (
                        <Link
                          prefetch={false}
                          key={item.href}
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          className={`flex h-9 items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 hover:bg-[var(--surface-subtle)] ${
                            active
                              ? 'bg-[var(--surface-subtle)] font-medium text-[var(--text)]'
                              : 'text-[var(--text-body)] hover:text-[var(--text)]'
                          }`}
                        >
                          <Icon
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.5}
                            style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
                          />
                          <span>{item.label}</span>
                        </Link>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
            </nav>
          </div>

          {/* 右侧功能区：< 1024px「搜索 + 主题切换」；>= 1024px「内联搜索框、通知、浅/深色、个人头像」 */}
          <div className="flex shrink-0 items-center gap-1 lg:gap-1.5">
            {/* PC 桌面端内联真实搜索输入框 + 正下方联想下拉 */}
            <HeaderInlineSearch inputRef={inlineSearchInputRef} hotKeywords={hotKeywords} />

            {/* 平板/手机搜索触发按钮（搜索在前，与 PC 端阅读顺序一致） */}
            <button
              type="button"
              data-testid="mobile-search-trigger"
              onClick={() => {
                setMobileOpen(false)
                setUserMenuOpen(false)
                setSearchOpen(true)
              }}
              aria-label="打开全局搜索"
              title="搜索 (⌘K)"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] transition-colors duration-200 hover:bg-[var(--surface-subtle)] lg:hidden"
              style={{ color: 'var(--text)' }}
            >
              <Search className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
            </button>

            {/* 移动端主题切换按钮（在最右侧） */}
            <ThemeToggle
              className="h-10 w-10 rounded-[8px] lg:hidden"
              iconClassName="h-[18px] w-[18px]"
              strokeWidth={1.75}
            />

            {/* 通知（仅 PC 桌面端 >= 1024px 顶栏显示，移动端已迁移至 /account 右上角） */}
            <Link
              prefetch={false}
              href="/notifications"
              aria-label={user && unreadCount > 0 ? `消息通知，${unreadCount} 条未读` : '消息通知'}
              title="消息通知"
              className="relative hidden h-9 w-9 shrink-0 items-center justify-center rounded-[8px] transition-colors duration-200 hover:bg-[var(--surface-subtle)] lg:flex"
              style={{ color: 'var(--text)' }}
            >
              <Bell className="h-[18px] w-[18px]" strokeWidth={1.65} />
              {user && unreadCount > 0 ? (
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

            {/* 浅/深色切换（>= 1024px 桌面端顶栏显示） */}
            <div className="hidden lg:flex">
              <ThemeToggle />
            </div>

            {/* PC 桌面端个人头像 / 登录 */}
            {user ? (
              <div ref={userMenuRef} className="relative hidden lg:block">
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((prev) => !prev)}
                  aria-expanded={userMenuOpen}
                  aria-haspopup="menu"
                  aria-label="打开用户菜单"
                  className="flex h-9 items-center gap-2 rounded-[7px] pl-1.5 pr-0.5 transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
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
                    className={`h-3.5 w-3.5 transition-transform duration-200 ${userMenuOpen ? 'rotate-180' : ''}`}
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
            ) : (
              <Link
                prefetch={false}
                href="/login"
                className="btn-primary hidden h-8 px-3.5 text-[13px] lg:inline-flex"
              >
                登录
              </Link>
            )}
          </div>
        </div>

        {mobileOpen && (
          <SiteHeaderMobileDrawer
            siteName={siteName}
            navItems={navItems}
            categories={categories}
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
