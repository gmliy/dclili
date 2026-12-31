'use client'

import {
  Bell,
  Bookmark,
  ExternalLink,
  FolderOpen,
  Hash,
  Layers,
  Link2,
  LogOut,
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

import {
  isExternalNavHref,
  isNavHrefActive,
  normalizeComparableHref,
  sanitizeNavItems,
  type NavItem,
} from '@/lib/navigation'
import { lockBodyScroll } from '@/lib/scrollLock'

type SiteHeaderMobileDrawerProps = {
  siteName?: string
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

const EXPLORE_LINKS = [
  { href: '/categories', label: '栏目', icon: FolderOpen },
  { href: '/tags', label: '标签', icon: Hash },
  { href: '/creators', label: '模特', icon: Users },
  { href: '/series', label: '合集', icon: Layers },
] as const

const ADMIN_LINKS = [
  { href: '/admin-tools', label: '工具', icon: Settings },
  { href: '/admin', label: '后台', icon: Shield },
] as const

const KNOWN_HREFS = new Set<string>([
  '/',
  '/videos',
  '/photosets',
  '/galleries',
  '/articles',
  '/explore',
  '/vip',
  '/account',
  '/login',
  '/register',
  '/following',
  '/notifications',
  ...EXPLORE_LINKS.map((i) => normalizeComparableHref(i.href)),
  ...ADMIN_LINKS.map((i) => normalizeComparableHref(i.href)),
])

export function SiteHeaderMobileDrawer({
  siteName = 'DCLILI',
  navItems,
  pathname,
  user,
  unreadCount,
  badgeText,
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

  const isActive = (href: string) => isNavHrefActive(pathname, href)

  // 后台自定义导航兜底：过滤空值/# 无效链接，去重内置项，合并至上组末尾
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
    `flex h-10 items-center justify-between rounded-[8px] px-2.5 text-sm transition-colors duration-200 ${
      active
        ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--text)]'
        : 'text-[var(--text-body)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
    }`

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-start lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="导航菜单"
    >
      {/* 右侧暗色半透明遮罩，点空白即关闭 */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="animate-backdrop-in fixed inset-0 bg-black/40 backdrop-blur-[2px]"
      />

      {/* 左侧滑出极简抽屉：200ms ease-out、收窄宽度、防滚动穿透 */}
      <aside
        data-testid="mobile-nav-drawer"
        className="animate-drawer-left overscroll-contain relative left-0 z-10 flex h-full w-[248px] max-w-[72vw] flex-col border-r shadow-2xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
          overscrollBehavior: 'contain',
        }}
      >
        {/* 紧凑 52px 顶部栏：左小号 DCLILI 字标，右「×」关闭按钮，细线分隔 */}
        <div
          className="flex min-h-[52px] shrink-0 items-center justify-between border-b px-3.5"
          style={{
            borderColor: 'var(--border-subtle)',
            paddingTop: 'env(safe-area-inset-top)',
          }}
        >
          <Link
            prefetch={false}
            href="/"
            onClick={onClose}
            className="truncate text-[14px] font-semibold tracking-[0.18em] uppercase"
            style={{ color: 'var(--text)' }}
          >
            {siteName}
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭菜单"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors duration-200 hover:bg-[var(--surface-subtle)] active:scale-95"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* 内容区：极简 2 字菜单项，分组间仅以极细横线区隔 */}
        <nav
          className="overscroll-contain flex-1 overflow-y-auto px-3 py-2.5"
          style={{ overscrollBehavior: 'contain' }}
          aria-label="侧边导航"
        >
          {/* 上组：栏目、标签、模特、合集 + 后台自定义导航 */}
          <div className="space-y-0.5">
            {EXPLORE_LINKS.map((item) => {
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
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className="h-4 w-4 shrink-0"
                      strokeWidth={1.6}
                      style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                </Link>
              )
            })}

            {extraCustomNav.map((item, idx) => {
              const isExternal = isExternalNavHref(item.href)
              const openNew = isExternal || item.openInNewTab === true
              const active = !isExternal && isActive(item.href)
              const DefaultIcon = openNew ? ExternalLink : Link2
              const content = (
                <span className="flex min-w-0 items-center gap-2.5">
                  <DefaultIcon
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.6}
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

          {/* 下组（仅登录态显示）：关注、收藏、消息 */}
          {user && (
            <>
              <div
                className="my-2.5 border-t border-neutral-100"
                style={{ borderColor: 'var(--border-subtle)' }}
                role="separator"
              />
              <div className="space-y-0.5">
                <Link
                  prefetch={false}
                  href="/following"
                  aria-current={isActive('/following') ? 'page' : undefined}
                  onClick={onClose}
                  className={rowClass(isActive('/following'))}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Rss
                      className="h-4 w-4 shrink-0"
                      strokeWidth={1.6}
                      style={{ color: isActive('/following') ? 'var(--text)' : 'var(--text-muted)' }}
                    />
                    <span className="truncate">关注</span>
                  </span>
                  {hasFollowingUpdate && (
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: 'var(--text-muted)' }}
                      aria-label="有新更新"
                    />
                  )}
                </Link>

                <Link
                  prefetch={false}
                  href="/account?tab=bookmarks"
                  aria-current={isActive('/account?tab=bookmarks') ? 'page' : undefined}
                  onClick={onClose}
                  className={rowClass(isActive('/account?tab=bookmarks'))}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Bookmark
                      className="h-4 w-4 shrink-0"
                      strokeWidth={1.6}
                      style={{
                        color: isActive('/account?tab=bookmarks') ? 'var(--text)' : 'var(--text-muted)',
                      }}
                    />
                    <span className="truncate">收藏</span>
                  </span>
                </Link>

                <Link
                  prefetch={false}
                  href="/notifications"
                  aria-current={isActive('/notifications') ? 'page' : undefined}
                  onClick={onClose}
                  className={rowClass(isActive('/notifications'))}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Bell
                      className="h-4 w-4 shrink-0"
                      strokeWidth={1.6}
                      style={{ color: isActive('/notifications') ? 'var(--text)' : 'var(--text-muted)' }}
                    />
                    <span className="truncate">消息</span>
                  </span>
                  {unreadCount > 0 && (
                    <span
                      className="tabular-nums shrink-0 text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {badgeText}
                    </span>
                  )}
                </Link>
              </div>
            </>
          )}

          {/* 管理员快捷入口 */}
          {user?.role === 'admin' && (
            <>
              <div
                className="my-2.5 border-t border-neutral-100"
                style={{ borderColor: 'var(--border-subtle)' }}
                role="separator"
              />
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
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                    </Link>
                  )
                })}
              </div>
            </>
          )}
        </nav>

        {/* 底部固定栏：左「设置」、右「退出」，适配 env(safe-area-inset-bottom) */}
        <div
          className="shrink-0 border-t px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {user ? (
            <div className="flex items-center justify-between gap-2">
              <Link
                prefetch={false}
                href="/account"
                onClick={onClose}
                className="inline-flex h-9 min-w-0 items-center gap-2 whitespace-nowrap rounded-[8px] px-2 text-sm font-medium transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text)' }}
              >
                <UserIcon className="h-4 w-4 shrink-0" strokeWidth={1.6} />
                <span>设置</span>
              </Link>
              <button
                type="button"
                onClick={onLogout}
                disabled={loggingOut}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-sm transition-colors duration-200 hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:opacity-50"
                style={{ color: 'var(--text-muted)' }}
              >
                <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.6} />
                <span>{loggingOut ? '退出中' : '退出'}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                prefetch={false}
                href="/login"
                onClick={onClose}
                className="btn-primary h-9 flex-1 rounded-full text-sm"
              >
                登录
              </Link>
              {allowRegistration && (
                <Link
                  prefetch={false}
                  href="/register"
                  onClick={onClose}
                  className="btn-outline h-9 flex-1 rounded-full text-sm"
                >
                  注册
                </Link>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  )
}
