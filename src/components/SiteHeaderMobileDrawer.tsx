'use client'

import {
  Bell,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Crown,
  FolderOpen,
  Hash,
  Layers,
  LogOut,
  PenSquare,
  Rss,
  Settings,
  Shield,
  User as UserIcon,
  Users,
} from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'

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

const DISCOVER_ITEMS = [
  { href: '/explore', label: '探索广场', icon: Compass },
  { href: '/categories', label: '全部分类', icon: FolderOpen },
  { href: '/tags', label: '热门标签', icon: Hash },
  { href: '/series', label: '专题合集', icon: Layers },
  { href: '/creators', label: '创作者', icon: Users },
  { href: '/following', label: '关注动态', icon: Rss, hasDot: true },
] as const

export function SiteHeaderMobileDrawer({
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
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null)

  useEffect(() => lockBodyScroll(), [])

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/'
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  const expandedChildren =
    expandedIdx !== null && navItems[expandedIdx]?.children?.length
      ? navItems[expandedIdx].children
      : null

  return (
    <div className="md:hidden">
      {/* 点击空白遮罩即可关闭抽屉 */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="animate-backdrop-in fixed inset-x-0 bottom-0 top-[52px] z-30 bg-black/30 backdrop-blur-[4px]"
      />

      <div
        className="animate-fade-in relative z-40 max-h-[min(78svh,calc(100svh-5rem))] overflow-y-auto overscroll-contain border-t px-4 pb-5 pt-4 shadow-lg"
        style={{
          backgroundColor: 'var(--bg)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="space-y-5">
          {/* 1. 轻盈单行主频道胶囊（告别大块方格堆砌） */}
          <div className="space-y-2">
            <p className="px-0.5 text-[11px] font-medium tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
              频道
            </p>
            <nav className="flex flex-wrap items-center gap-1.5" aria-label="主频道导航">
              {navItems.map((item, idx) => {
                const isExternal = /^https?:\/\//i.test(item.href)
                const hasChildren = Boolean(item.children && item.children.length > 0)
                const childActive = Boolean(
                  item.children?.some((c) => !/^https?:\/\//i.test(c.href) && isActive(c.href)),
                )
                const active = (!isExternal && isActive(item.href)) || childActive
                const isExpanded = expandedIdx === idx

                const pillClass = `inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-[13px] transition-colors ${
                  active
                    ? 'font-medium'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
                }`
                const pillStyle = active
                  ? { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                  : undefined

                if (hasChildren) {
                  return (
                    <button
                      key={`mob-ch-${item.href}-${idx}`}
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedIdx(isExpanded ? null : idx)}
                      className={pillClass}
                      style={pillStyle}
                    >
                      <span>{item.label}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 opacity-70 transition-transform duration-150 ${isExpanded ? 'rotate-180' : ''}`}
                      />
                    </button>
                  )
                }

                if (isExternal || item.openInNewTab) {
                  return (
                    <a
                      key={`mob-ch-${item.href}-${idx}`}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={onClose}
                      className={pillClass}
                      style={pillStyle}
                    >
                      <span>{item.label}</span>
                    </a>
                  )
                }

                return (
                  <Link
                    prefetch={false}
                    key={`mob-ch-${item.href}-${idx}`}
                    href={item.href}
                    onClick={onClose}
                    className={pillClass}
                    style={pillStyle}
                  >
                    <span>{item.label}</span>
                  </Link>
                )
              })}
            </nav>

            {expandedChildren && (
              <div
                className="flex flex-wrap gap-1.5 rounded-[12px] p-2"
                style={{ backgroundColor: 'var(--surface-subtle)' }}
              >
                {expandedChildren.map((child, cIdx) => {
                  const cExt = /^https?:\/\//i.test(child.href)
                  const cActive = !cExt && isActive(child.href)
                  const cls = `inline-flex h-7 items-center rounded-full px-3 text-[12px] font-medium transition-colors ${
                    cActive
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                  }`
                  if (cExt || child.openInNewTab) {
                    return (
                      <a
                        key={`mob-sub-${child.href}-${cIdx}`}
                        href={child.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={onClose}
                        className={cls}
                      >
                        {child.label}
                      </a>
                    )
                  }
                  return (
                    <Link
                      prefetch={false}
                      key={`mob-sub-${child.href}-${cIdx}`}
                      href={child.href}
                      onClick={onClose}
                      className={cls}
                    >
                      {child.label}
                    </Link>
                  )
                })}
              </div>
            )}
          </div>

          {/* 2. 发现入口：无边框柔底 3 列图标格，呼吸感充足 */}
          <div className="space-y-2">
            <p className="px-0.5 text-[11px] font-medium tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
              发现
            </p>
            <div className="grid grid-cols-3 gap-2">
              {DISCOVER_ITEMS.map((item) => {
                const Icon = item.icon
                const active = isActive(item.href)
                const showDot = 'hasDot' in item && item.hasDot && hasFollowingUpdate
                return (
                  <Link
                    prefetch={false}
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    className="relative flex flex-col items-center justify-center gap-1.5 rounded-[14px] px-2 py-3 text-center transition-colors hover:bg-[var(--surface-hover)]"
                    style={{
                      backgroundColor: active ? 'var(--surface-muted)' : 'var(--surface-subtle)',
                      color: active ? 'var(--text)' : 'var(--text-body)',
                    }}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
                    <span className="text-[12px] font-medium">{item.label}</span>
                    {showDot && (
                      <span
                        className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full"
                        style={{ backgroundColor: 'var(--danger)' }}
                        aria-label="有新更新"
                      />
                    )}
                  </Link>
                )
              })}
            </div>
          </div>

          {/* 3. 服务与个人功能：纯净圆角分组列表（无杂乱边框网格） */}
          <div
            className="divide-y overflow-hidden rounded-[16px] border"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <Link
              prefetch={false}
              href="/vip"
              onClick={onClose}
              className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-subtle)]"
            >
              <span className="flex items-center gap-2.5">
                <Crown className="h-4 w-4 shrink-0" style={{ color: 'var(--text)' }} />
                <span className="text-[13.5px] font-medium" style={{ color: 'var(--text)' }}>
                  VIP 会员中心
                </span>
              </span>
              <span className="flex items-center gap-1.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                <span>全站原图权益</span>
                <ChevronRight className="h-4 w-4" />
              </span>
            </Link>

            {user && (
              <>
                <Link
                  prefetch={false}
                  href="/account?tab=activity&folder=%E7%A8%8D%E5%90%8E%E5%86%8D%E7%9C%8B"
                  onClick={onClose}
                  className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-subtle)]"
                >
                  <span className="flex items-center gap-2.5">
                    <Clock className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                    <span className="text-[13.5px]" style={{ color: 'var(--text)' }}>
                      稍后再看
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                </Link>

                <Link
                  prefetch={false}
                  href="/submit"
                  onClick={onClose}
                  className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-subtle)]"
                >
                  <span className="flex items-center gap-2.5">
                    <PenSquare className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                    <span className="text-[13.5px]" style={{ color: 'var(--text)' }}>
                      投稿发布
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                </Link>

                <Link
                  prefetch={false}
                  href="/notifications"
                  onClick={onClose}
                  className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-subtle)]"
                >
                  <span className="flex items-center gap-2.5">
                    <Bell className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                    <span className="text-[13.5px]" style={{ color: 'var(--text)' }}>
                      消息通知
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    {unreadCount > 0 && (
                      <span
                        className="tabular-nums rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        {badgeText}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                  </span>
                </Link>

                {user.role === 'admin' && (
                  <>
                    <Link
                      href="/admin-tools"
                      prefetch={false}
                      onClick={onClose}
                      className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-subtle)]"
                    >
                      <span className="flex items-center gap-2.5">
                        <Settings className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                        <span className="text-[13.5px]" style={{ color: 'var(--text)' }}>
                          运营工具箱
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                    </Link>
                    <Link
                      href="/admin"
                      prefetch={false}
                      onClick={onClose}
                      className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-subtle)]"
                    >
                      <span className="flex items-center gap-2.5">
                        <Shield className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                        <span className="text-[13.5px]" style={{ color: 'var(--text)' }}>
                          内容管理后台
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                    </Link>
                  </>
                )}
              </>
            )}
          </div>

          {/* 4. 底部账号操作胶囊 */}
          <div className="grid grid-cols-2 gap-2.5 pt-0.5">
            {user ? (
              <>
                <Link
                  prefetch={false}
                  href="/account"
                  onClick={onClose}
                  className="btn-primary h-10 rounded-full text-[13px]"
                >
                  <UserIcon className="h-3.5 w-3.5" />
                  <span>个人中心</span>
                </Link>
                <button
                  type="button"
                  onClick={onLogout}
                  disabled={loggingOut}
                  className="btn-outline h-10 rounded-full text-[13px]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{loggingOut ? '退出中...' : '退出登录'}</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  prefetch={false}
                  href="/login"
                  onClick={onClose}
                  className="btn-primary h-10 rounded-full text-[13px]"
                >
                  登录账号
                </Link>
                {allowRegistration ? (
                  <Link
                    prefetch={false}
                    href="/register"
                    onClick={onClose}
                    className="btn-outline h-10 rounded-full text-[13px]"
                  >
                    免费注册
                  </Link>
                ) : (
                  <Link
                    prefetch={false}
                    href="/vip"
                    onClick={onClose}
                    className="btn-outline h-10 rounded-full text-[13px]"
                  >
                    VIP 会员
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
