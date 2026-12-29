'use client'

import {
  Clock,
  Compass,
  Crown,
  FolderOpen,
  Hash,
  Images,
  Layers,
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

import { lockBodyScroll } from '@/lib/scrollLock'

type MobileDrawerNavItem = {
  href: string
  label: string
  openInNewTab?: boolean
  children?: Array<{ href: string; label: string; openInNewTab?: boolean }>
}

type SiteHeaderMobileDrawerProps = {
  navItems: MobileDrawerNavItem[]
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

const BOTTOM_BAR_HREFS = new Set(['/', '/videos', '/photosets', '/articles', '/account', '/login'])

const DISCOVER_LINKS = [
  { href: '/galleries', label: '精选图集', icon: Images },
  { href: '/explore', label: '探索广场', icon: Compass },
  { href: '/series', label: '专题合集', icon: Layers },
  { href: '/categories', label: '全部分类', icon: FolderOpen },
  { href: '/tags', label: '热门标签', icon: Hash },
  { href: '/creators', label: '创作者', icon: Users },
  { href: '/following', label: '关注动态', icon: Rss, hasDot: true },
] as const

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
    if (href === '/') return pathname === '/'
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  // 仅保留后台自定义且未出现在底部导航栏或固定列表中的额外链接
  const knownHrefs = new Set<string>([
    ...BOTTOM_BAR_HREFS,
    ...DISCOVER_LINKS.map((i) => i.href),
  ])
  const extraCustomNav = navItems.filter((item) => !knownHrefs.has(item.href))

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

      {/* 纯白极简右侧抽屉：零方框、零灰底网格、纯文字轻图标呼吸排版 */}
      <aside
        className="animate-drawer-right relative z-10 flex h-full w-[272px] max-w-[82vw] flex-col border-l shadow-2xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        {/* 顶栏 */}
        <div
          className="flex h-[52px] shrink-0 items-center justify-between px-5"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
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
            className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[var(--surface-subtle)] active:scale-90"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* 主列表：单列纯文字轻图标 */}
        <nav className="flex-1 overflow-y-auto px-3 py-2" aria-label="侧边导航">
          <div className="space-y-0.5">
            {DISCOVER_LINKS.map((item) => {
              const Icon = item.icon
              const active = isActive(item.href)
              const showDot = 'hasDot' in item && item.hasDot && hasFollowingUpdate
              return (
                <Link
                  prefetch={false}
                  key={item.href}
                  href={item.href}
                  onClick={onClose}
                  className={`flex h-11 items-center justify-between rounded-[12px] px-3 text-[14.5px] transition-colors ${
                    active
                      ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--text)]'
                      : 'text-[var(--text-body)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon
                      className="h-[17px] w-[17px] shrink-0"
                      strokeWidth={active ? 2 : 1.65}
                      style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
                    />
                    <span>{item.label}</span>
                  </span>
                  {showDot && (
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: 'var(--danger)' }}
                      aria-label="有新更新"
                    />
                  )}
                </Link>
              )
            })}

            {extraCustomNav.map((item, idx) => {
              const isExternal = /^https?:\/\//i.test(item.href)
              const active = !isExternal && isActive(item.href)
              const cls = `flex h-11 items-center rounded-[12px] px-3 text-[14.5px] transition-colors ${
                active
                  ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--text)]'
                  : 'text-[var(--text-body)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
              }`
              if (isExternal || item.openInNewTab) {
                return (
                  <a
                    key={`ext-${item.href}-${idx}`}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onClose}
                    className={cls}
                  >
                    <span className="truncate">{item.label}</span>
                  </a>
                )
              }
              return (
                <Link
                  prefetch={false}
                  key={`ext-${item.href}-${idx}`}
                  href={item.href}
                  onClick={onClose}
                  className={cls}
                >
                  <span className="truncate">{item.label}</span>
                </Link>
              )
            })}
          </div>

          <div className="my-3.5 border-t" style={{ borderColor: 'var(--border)' }} />

          <div className="space-y-0.5">
            <Link
              prefetch={false}
              href="/vip"
              onClick={onClose}
              className={`flex h-11 items-center gap-3 rounded-[12px] px-3 text-[14.5px] transition-colors ${
                isActive('/vip')
                  ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--text)]'
                  : 'text-[var(--text)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <Crown className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
              <span className="font-medium">VIP 会员</span>
            </Link>

            {user && (
              <>
                <Link
                  prefetch={false}
                  href="/submit"
                  onClick={onClose}
                  className="flex h-11 items-center gap-3 rounded-[12px] px-3 text-[14.5px] text-[var(--text-body)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                >
                  <PenSquare className="h-[17px] w-[17px] shrink-0" strokeWidth={1.65} style={{ color: 'var(--text-muted)' }} />
                  <span>投稿发布</span>
                </Link>
                <Link
                  prefetch={false}
                  href="/account?tab=activity&folder=%E7%A8%8D%E5%90%8E%E5%86%8D%E7%9C%8B"
                  onClick={onClose}
                  className="flex h-11 items-center gap-3 rounded-[12px] px-3 text-[14.5px] text-[var(--text-body)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                >
                  <Clock className="h-[17px] w-[17px] shrink-0" strokeWidth={1.65} style={{ color: 'var(--text-muted)' }} />
                  <span>稍后再看</span>
                </Link>
                {user.role === 'admin' && (
                  <>
                    <Link
                      href="/admin-tools"
                      prefetch={false}
                      onClick={onClose}
                      className="flex h-11 items-center gap-3 rounded-[12px] px-3 text-[14.5px] text-[var(--text-body)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                    >
                      <Settings className="h-[17px] w-[17px] shrink-0" strokeWidth={1.65} style={{ color: 'var(--text-muted)' }} />
                      <span>运营工具箱</span>
                    </Link>
                    <Link
                      href="/admin"
                      prefetch={false}
                      onClick={onClose}
                      className="flex h-11 items-center gap-3 rounded-[12px] px-3 text-[14.5px] text-[var(--text-body)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                    >
                      <Shield className="h-[17px] w-[17px] shrink-0" strokeWidth={1.65} style={{ color: 'var(--text-muted)' }} />
                      <span>管理后台</span>
                    </Link>
                  </>
                )}
              </>
            )}
          </div>
        </nav>

        {/* 底部安静账号区 */}
        <div
          className="shrink-0 border-t px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
          style={{ borderColor: 'var(--border)' }}
        >
          {user ? (
            <div className="flex items-center justify-between gap-2">
              <Link
                prefetch={false}
                href="/account"
                onClick={onClose}
                className="inline-flex h-9 items-center gap-2 rounded-full px-3 text-[13.5px] font-medium transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--text)' }}
              >
                <UserIcon className="h-4 w-4" strokeWidth={1.75} />
                <span>个人中心</span>
              </Link>
              <button
                type="button"
                onClick={onLogout}
                disabled={loggingOut}
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:opacity-50"
                style={{ color: 'var(--text-muted)' }}
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{loggingOut ? '退出中...' : '退出'}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                prefetch={false}
                href="/login"
                onClick={onClose}
                className="btn-primary h-10 flex-1 rounded-full text-[13px]"
              >
                登录
              </Link>
              {allowRegistration && (
                <Link
                  prefetch={false}
                  href="/register"
                  onClick={onClose}
                  className="btn-outline h-10 flex-1 rounded-full text-[13px]"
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
