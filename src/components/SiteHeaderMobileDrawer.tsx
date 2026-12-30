'use client'

import {
  Clock,
  Compass,
  Crown,
  ExternalLink,
  FolderOpen,
  Hash,
  Layers,
  Link2,
  LogOut,
  PenSquare,
  Rss,
  Settings,
  Shield,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'

import { ThemeToggle } from '@/components/ThemeToggle'
import {
  WATCH_LATER_HREF,
  isExternalNavHref,
  normalizeComparableHref,
  sanitizeNavItems,
  type NavItem,
} from '@/lib/navigation'
import { lockBodyScroll } from '@/lib/scrollLock'

type SiteHeaderMobileDrawerProps = {
  navItems: NavItem[]
  pathname: string
  user: {
    role: 'admin' | 'vip' | 'member'
  } | null
  unreadCount: number
  badgeText: string
  hasFollowingUpdate?: boolean
  allowRegistration: boolean
  loggingOut: boolean
  onClose: () => void
  onLogout: () => void
}

type FlatCustomNavItem = {
  href: string
  label: string
  openInNewTab?: boolean
}

const BROWSE_LINKS = [
  { href: '/explore', label: '发现', icon: Compass },
  { href: '/series', label: '合集', icon: Layers },
  { href: '/categories', label: '分类', icon: FolderOpen },
  { href: '/tags', label: '标签', icon: Hash },
  { href: '/creators', label: '创作者', icon: Users },
] as const

const PERSONAL_LINKS = [
  { href: '/following', label: '关注', icon: Rss, hasDot: true },
  { href: WATCH_LATER_HREF, label: '稍后看', icon: Clock },
  { href: '/submit', label: '发布', icon: PenSquare },
  { href: '/vip', label: '会员', icon: Crown },
] as const

const ADMIN_LINKS = [
  { href: '/admin-tools', label: '运营工具箱', icon: Settings },
  { href: '/admin', label: '管理后台', icon: Shield },
] as const

const KNOWN_HREFS = new Set<string>([
  '/',
  '/videos',
  '/photosets',
  '/galleries',
  '/articles',
  '/account',
  '/login',
  '/register',
  '/notifications',
  ...BROWSE_LINKS.map((i) => normalizeComparableHref(i.href)),
  ...PERSONAL_LINKS.map((i) => normalizeComparableHref(i.href)),
  ...ADMIN_LINKS.map((i) => normalizeComparableHref(i.href)),
])

export function SiteHeaderMobileDrawer({
  navItems,
  pathname,
  user,
  hasFollowingUpdate = false,
  allowRegistration,
  loggingOut,
  onClose,
  onLogout,
}: SiteHeaderMobileDrawerProps) {
  useEffect(() => {
    const unlock = lockBodyScroll()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      unlock()
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  if (typeof document === 'undefined') return null

  const isActive = (href: string) => {
    if (href.includes('?')) return false
    if (href === '/') return pathname === '/'
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  // 后台自定义导航兜底：过滤空值/# 无效链接，去重底部 Tab 与内置菜单，单独分组渲染
  const safeCustomSource = sanitizeNavItems(navItems)
  const seenCustomHrefs = new Set<string>()
  const extraCustomNav: FlatCustomNavItem[] = []

  const pushIfCustom = (entry: FlatCustomNavItem) => {
    const comparable = normalizeComparableHref(entry.href)
    if (KNOWN_HREFS.has(comparable) || seenCustomHrefs.has(comparable)) return
    seenCustomHrefs.add(comparable)
    extraCustomNav.push(entry)
  }

  for (const item of safeCustomSource) {
    pushIfCustom({
      href: item.href,
      label: item.label,
      openInNewTab: item.openInNewTab,
    })
    if (item.children && item.children.length > 0) {
      for (const child of item.children) {
        pushIfCustom({
          href: child.href,
          label: child.label,
          openInNewTab: child.openInNewTab,
        })
      }
    }
  }

  const rowClass = (active: boolean) =>
    `flex h-10 items-center justify-between rounded-[10px] px-3 text-[14px] transition-colors duration-200 ${
      active
        ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--text)]'
        : 'text-[var(--text-body)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
    }`

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end md:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="导航菜单"
    >
      {/* 柔和半透遮罩，点空白即关闭 */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="animate-backdrop-in fixed inset-0 bg-black/35 backdrop-blur-[4px]"
      />

      {/* 黑白灰极简右侧抽屉：防滚动穿透、240ms 滑入动效 */}
      <aside
        className="animate-drawer-right overscroll-contain relative z-10 flex h-full w-[272px] max-w-[82vw] flex-col border-l shadow-2xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
          overscrollBehavior: 'contain',
        }}
      >
        {/* 顶栏 */}
        <div
          className="flex h-[52px] shrink-0 items-center justify-between border-b px-5"
          style={{
            borderColor: 'var(--border-subtle)',
            paddingTop: 'env(safe-area-inset-top)',
          }}
        >
          <span
            className="text-[12px] font-medium tracking-[0.14em] uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            导航
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭菜单"
            className="flex h-8 w-8 items-center justify-center rounded-full transition-colors duration-200 hover:bg-[var(--surface-subtle)] active:scale-95"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* 主列表：按「浏览 / 个人 / 更多（自定义）/ 管理」清晰分组 */}
        <nav
          className="overscroll-contain flex-1 overflow-y-auto px-3 py-3"
          style={{ overscrollBehavior: 'contain' }}
          aria-label="侧边导航"
        >
          {/* 浏览分组 */}
          <div>
            <p
              className="mb-1 px-3 text-[11px] font-medium tracking-[0.06em]"
              style={{ color: 'var(--text-muted)' }}
            >
              浏览
            </p>
            <div className="space-y-0.5">
              {BROWSE_LINKS.map((item) => {
                const Icon = item.icon
                const active = isActive(item.href)
                return (
                  <Link
                    prefetch={false}
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    onClick={onClose}
                    className={rowClass(active)}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Icon
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.5}
                        style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                  </Link>
                )
              })}
            </div>
          </div>

          <div className="my-3 border-t" style={{ borderColor: 'var(--border)' }} />

          {/* 个人分组 */}
          <div>
            <p
              className="mb-1 px-3 text-[11px] font-medium tracking-[0.06em]"
              style={{ color: 'var(--text-muted)' }}
            >
              个人
            </p>
            <div className="space-y-0.5">
              {PERSONAL_LINKS.map((item) => {
                const Icon = item.icon
                const active = isActive(item.href)
                const showDot = 'hasDot' in item && item.hasDot && hasFollowingUpdate
                return (
                  <Link
                    prefetch={false}
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    onClick={onClose}
                    className={rowClass(active)}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Icon
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.5}
                        style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {showDot && (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: 'var(--danger)' }}
                        aria-label="有新更新"
                      />
                    )}
                  </Link>
                )
              })}
            </div>
          </div>

          {/* 后台有效自定义导航单独分组（自动补齐 16px、1.5px 描边默认线性图标） */}
          {extraCustomNav.length > 0 && (
            <>
              <div className="my-3 border-t" style={{ borderColor: 'var(--border)' }} />
              <div>
                <p
                  className="mb-1 px-3 text-[11px] font-medium tracking-[0.06em]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  更多
                </p>
                <div className="space-y-0.5">
                  {extraCustomNav.map((item, idx) => {
                    const isExternal = isExternalNavHref(item.href)
                    const openNew = isExternal || item.openInNewTab === true
                    const active = !isExternal && isActive(item.href)
                    const DefaultIcon = openNew ? ExternalLink : Link2
                    const content = (
                      <span className="flex min-w-0 items-center gap-3">
                        <DefaultIcon
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.5}
                          style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                    )

                    if (openNew) {
                      return (
                        <a
                          key={`custom-${item.href}-${idx}`}
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={onClose}
                          className={rowClass(false)}
                        >
                          {content}
                        </a>
                      )
                    }
                    return (
                      <Link
                        prefetch={false}
                        key={`custom-${item.href}-${idx}`}
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        onClick={onClose}
                        className={rowClass(active)}
                      >
                        {content}
                      </Link>
                    )
                  })}
                </div>
              </div>
            </>
          )}

          {/* 管理员快捷入口 */}
          {user?.role === 'admin' && (
            <>
              <div className="my-3 border-t" style={{ borderColor: 'var(--border)' }} />
              <div>
                <p
                  className="mb-1 px-3 text-[11px] font-medium tracking-[0.06em]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  管理
                </p>
                <div className="space-y-0.5">
                  {ADMIN_LINKS.map((item) => {
                    const Icon = item.icon
                    const active = isActive(item.href)
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        prefetch={false}
                        aria-current={active ? 'page' : undefined}
                        onClick={onClose}
                        className={rowClass(active)}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <Icon
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.5}
                            style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                      </Link>
                    )
                  })}
                </div>
              </div>
            </>
          )}
        </nav>

        {/* 底部固定栏：账号设置 + 浅/深色切换图标 + 退出（未登录显示登录/注册 + 浅/深色切换） */}
        <div
          className="shrink-0 border-t px-3 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]"
          style={{ borderColor: 'var(--border)' }}
        >
          {user ? (
            <div className="flex items-center justify-between gap-1">
              <Link
                prefetch={false}
                href="/account"
                onClick={onClose}
                className="inline-flex h-9 min-w-0 items-center gap-2 whitespace-nowrap rounded-[8px] px-2.5 text-[13px] font-medium transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text)' }}
              >
                <UserIcon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>账号设置</span>
              </Link>
              <div className="flex shrink-0 items-center gap-0.5">
                <ThemeToggle
                  className="h-9 w-9 rounded-[8px]"
                  iconClassName="h-4 w-4"
                  strokeWidth={1.5}
                />
                <button
                  type="button"
                  onClick={onLogout}
                  disabled={loggingOut}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2.5 text-[13px] transition-colors duration-200 hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:opacity-50"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                  <span>{loggingOut ? '退出中' : '退出'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                prefetch={false}
                href="/login"
                onClick={onClose}
                className="btn-primary h-9 flex-1 rounded-full text-[13px]"
              >
                登录
              </Link>
              {allowRegistration && (
                <Link
                  prefetch={false}
                  href="/register"
                  onClick={onClose}
                  className="btn-outline h-9 flex-1 rounded-full text-[13px]"
                >
                  注册
                </Link>
              )}
              <ThemeToggle
                className="h-9 w-9 shrink-0 rounded-full border border-[var(--border)]"
                iconClassName="h-4 w-4"
                strokeWidth={1.5}
              />
            </div>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  )
}
