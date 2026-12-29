'use client'

import { Bell, ChevronDown, Clock, Compass, Crown, FolderOpen, Hash, Layers, Users, PenSquare, Rss } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'

import { ThemeSegmentedControl } from '@/components/ThemeToggle'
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
  const [expandedMobileNav, setExpandedMobileNav] = useState<Record<number, boolean>>({})

  useEffect(() => lockBodyScroll(), [])

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/'
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  return (
    <div
      className="animate-fade-in max-h-[min(80dvh,calc(100dvh-6rem))] overflow-y-auto overscroll-contain border-t px-4 pt-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:hidden"
      style={{
        backgroundColor: 'var(--bg)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="mb-3 flex items-center justify-between gap-3 rounded-[8px] border px-3 py-2" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}>
        <span className="text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}>外观主题</span>
        <ThemeSegmentedControl compact />
      </div>
      <nav className="grid grid-cols-2 gap-2" aria-label="移动端快捷入口">
        {navItems.map((item, idx) => {
          const isExternal = /^https?:\/\//i.test(item.href)
          const children = item.children && item.children.length > 0 ? item.children : null
          const childActive = Boolean(
            children?.some((c) => !/^https?:\/\//i.test(c.href) && isActive(c.href)),
          )
          const active = (!isExternal && isActive(item.href)) || childActive
          const isExpanded = Boolean(expandedMobileNav[idx])

          if (!children) {
            const cls =
              'flex min-h-11 items-center gap-2 rounded-[6px] border px-3.5 text-sm font-medium'
            const sty = {
              backgroundColor: active ? 'var(--surface-subtle)' : 'transparent',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }
            if (isExternal || item.openInNewTab) {
              return (
                <a
                  key={`mob-${item.href}-${idx}`}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onClose}
                  className={cls}
                  style={sty}
                >
                  <span className="truncate">{item.label}</span>
                </a>
              )
            }
            return (
              <Link
                prefetch={false}
                key={`mob-${item.href}-${idx}`}
                href={item.href}
                onClick={onClose}
                className={cls}
                style={sty}
              >
                <span className="truncate">{item.label}</span>
              </Link>
            )
          }

          return (
            <div
              key={`mob-${item.href}-${idx}`}
              className="col-span-2 overflow-hidden rounded-[6px] border"
              style={{
                borderColor: 'var(--border)',
                backgroundColor: active ? 'var(--surface-subtle)' : 'transparent',
              }}
            >
              <div className="flex items-center">
                {isExternal || item.openInNewTab ? (
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onClose}
                    className="flex min-h-11 flex-1 items-center px-3.5 text-sm font-medium"
                    style={{ color: 'var(--text)' }}
                  >
                    <span className="truncate">{item.label}</span>
                  </a>
                ) : (
                  <Link
                    prefetch={false}
                    href={item.href}
                    onClick={onClose}
                    className="flex min-h-11 flex-1 items-center px-3.5 text-sm font-medium"
                    style={{ color: 'var(--text)' }}
                  >
                    <span className="truncate">{item.label}</span>
                  </Link>
                )}
                <button
                  type="button"
                  aria-label={isExpanded ? `收起${item.label}子菜单` : `展开${item.label}子菜单`}
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpandedMobileNav((prev) => ({ ...prev, [idx]: !prev[idx] }))
                  }
                  className="flex h-11 w-11 shrink-0 items-center justify-center border-l"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                >
                  <ChevronDown
                    className={`h-4 w-4 transition-transform duration-150 ${isExpanded ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>
              {isExpanded && (
                <div
                  className="grid grid-cols-2 gap-1.5 border-t p-2"
                  style={{
                    borderColor: 'var(--border)',
                    backgroundColor: 'var(--surface-soft)',
                  }}
                >
                  {children.map((child, cIdx) => {
                    const cExt = /^https?:\/\//i.test(child.href)
                    const cActive = !cExt && isActive(child.href)
                    const cCls =
                      'flex min-h-11 items-center rounded-[5px] px-2.5 text-xs font-medium'
                    const cSty = {
                      color: cActive ? 'var(--text)' : 'var(--text-secondary)',
                      backgroundColor: cActive ? 'var(--surface-subtle)' : 'transparent',
                    }
                    if (cExt || child.openInNewTab) {
                      return (
                        <a
                          key={`mob-c-${child.href}-${cIdx}`}
                          href={child.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={onClose}
                          className={cCls}
                          style={cSty}
                        >
                          <span className="truncate">{child.label}</span>
                        </a>
                      )
                    }
                    return (
                      <Link
                        prefetch={false}
                        key={`mob-c-${child.href}-${cIdx}`}
                        href={child.href}
                        onClick={onClose}
                        className={cCls}
                        style={cSty}
                      >
                        <span className="truncate">{child.label}</span>
                      </Link>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}

        <Link
          prefetch={false}
          href="/explore"
          onClick={onClose}
          className="flex min-h-11 items-center gap-2 rounded-[6px] border px-3.5 text-sm font-medium"
          style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
        >
          <Compass className="h-4 w-4 shrink-0 opacity-70" />
          <span>探索发现</span>
        </Link>
        <Link
          prefetch={false}
          href="/categories"
          onClick={onClose}
          className="flex min-h-11 items-center gap-2 rounded-[6px] border px-3.5 text-sm font-medium"
          style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
        >
          <FolderOpen className="h-4 w-4 shrink-0 opacity-70" />
          <span>全部分类</span>
        </Link>
        <Link
          prefetch={false}
          href="/series"
          onClick={onClose}
          className="flex min-h-11 items-center gap-2 rounded-[6px] border px-3.5 text-sm font-medium"
          style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
        >
          <Layers className="h-4 w-4 shrink-0 opacity-70" />
          <span>专题合集</span>
        </Link>
        <Link
          prefetch={false}
          href="/creators"
          onClick={onClose}
          className="flex min-h-11 items-center gap-2 rounded-[6px] border px-3.5 text-sm font-medium"
          style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
        >
          <Users className="h-4 w-4 shrink-0 opacity-70" />
          <span>创作者广场</span>
        </Link>
        <Link
          prefetch={false}
          href="/following"
          onClick={onClose}
          className="flex min-h-11 items-center justify-between gap-2 rounded-[6px] border px-3.5 text-sm font-medium"
          style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
        >
          <span className="inline-flex items-center gap-2">
            <Rss className="h-4 w-4 shrink-0 opacity-70" />
            <span>关注动态</span>
          </span>
          {hasFollowingUpdate && (
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--danger)' }} aria-label="有新更新" />
          )}
        </Link>
        <Link
          prefetch={false}
          href="/tags"
          onClick={onClose}
          className="flex min-h-11 items-center gap-2 rounded-[6px] border px-3.5 text-sm font-medium"
          style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
        >
          <Hash className="h-4 w-4 shrink-0 opacity-70" />
          <span>热门标签</span>
        </Link>
        <Link
          prefetch={false}
          href="/vip"
          onClick={onClose}
          className="flex min-h-11 items-center gap-2 rounded-[6px] border px-3.5 text-sm font-medium"
          style={{
            backgroundColor: 'var(--vip-soft)',
            borderColor: 'var(--vip-border)',
            color: 'var(--text)',
          }}
        >
          <Crown className="h-4 w-4 shrink-0" style={{ color: 'var(--vip-text)' }} />
          <span>VIP 会员</span>
        </Link>
        {user && (
          <Link
            prefetch={false}
            href="/account?tab=activity&folder=%E7%A8%8D%E5%90%8E%E5%86%8D%E7%9C%8B"
            onClick={onClose}
            className="flex min-h-11 items-center gap-2 rounded-[6px] border px-3.5 text-sm font-medium"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <Clock className="h-4 w-4 shrink-0 opacity-70" />
            <span>稍后再看</span>
          </Link>
        )}
        {user && (
          <Link
            prefetch={false}
            href="/submit"
            onClick={onClose}
            className="flex min-h-11 items-center gap-2 rounded-[6px] border px-3.5 text-sm font-medium"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <PenSquare className="h-4 w-4 shrink-0" />
            <span>投稿发布</span>
          </Link>
        )}
        {user && (
          <Link
            prefetch={false}
            href="/notifications"
            onClick={onClose}
            className="flex min-h-11 items-center justify-between gap-2 rounded-[6px] border px-3.5 text-sm font-medium"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <span className="inline-flex items-center gap-2">
              <Bell className="h-4 w-4 shrink-0" />
              <span>消息通知</span>
            </span>
            {unreadCount > 0 && (
              <span
                className="rounded-full px-1.5 py-0.5 text-xs font-bold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {badgeText}
              </span>
            )}
          </Link>
        )}
      </nav>

      <div
        className="mt-3 grid grid-cols-2 gap-2 border-t pt-3"
        style={{ borderColor: 'var(--border)' }}
      >
        {user ? (
          <>
            <Link
              prefetch={false}
              href="/account"
              onClick={onClose}
              className="btn-primary min-h-11 text-sm"
            >
              个人中心
            </Link>
            {user.role === 'admin' ? (
              <>
                <Link
                  href="/admin-tools"
                  prefetch={false}
                  onClick={onClose}
                  className="btn-outline min-h-11 text-sm"
                >
                  运营工具箱
                </Link>
                <Link
                  href="/admin"
                  prefetch={false}
                  onClick={onClose}
                  className="btn-outline min-h-11 text-sm"
                >
                  内容管理后台
                </Link>
                <button
                  type="button"
                  onClick={onLogout}
                  disabled={loggingOut}
                  className="btn-outline min-h-11 text-sm"
                >
                  {loggingOut ? '退出中...' : '退出登录'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onLogout}
                disabled={loggingOut}
                className="btn-outline min-h-11 text-sm"
              >
                {loggingOut ? '退出中...' : '退出登录'}
              </button>
            )}
          </>
        ) : (
          <>
            <Link
              prefetch={false}
              href="/login"
              onClick={onClose}
              className="btn-primary min-h-11 text-sm"
            >
              登录
            </Link>
            {allowRegistration ? (
              <Link
                prefetch={false}
                href="/register"
                onClick={onClose}
                className="btn-secondary min-h-11 text-sm"
              >
                注册
              </Link>
            ) : (
              <Link
                prefetch={false}
                href="/vip"
                onClick={onClose}
                className="btn-outline min-h-11 text-sm"
              >
                VIP 会员
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  )
}
