'use client'

import {
  Bookmark,
  Clock,
  Crown,
  LogOut,
  PenSquare,
  Rss,
  Settings,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react'
import Link from 'next/link'

import { WATCH_LATER_HREF } from '@/lib/navigation'

type SiteHeaderUserMenuProps = {
  userLabel: string
  user: {
    email: string
    role: 'admin' | 'vip' | 'member'
    isVipActive: boolean
  }
  hasFollowingUpdate: boolean
  loggingOut: boolean
  onClose: () => void
  onLogout: () => void
}

export function SiteHeaderUserMenu({
  userLabel,
  user,
  hasFollowingUpdate,
  loggingOut,
  onClose,
  onLogout,
}: SiteHeaderUserMenuProps) {
  return (
    <div
      role="menu"
      className="glass-panel animate-dropdown-in absolute right-0 top-full z-50 mt-2 w-56 rounded-[10px] p-1.5"
    >
      <div
        className="mb-1 border-b px-2.5 py-2"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
            {userLabel}
          </p>
          <span
            className="shrink-0 rounded-[4px] px-1.5 py-0.5 text-[11px] font-semibold"
            style={
              user.isVipActive
                ? { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }
            }
          >
            {user.role === 'admin' ? '管理员' : user.isVipActive ? 'VIP' : '会员'}
          </span>
        </div>
        <p className="mt-0.5 truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {user.email}
        </p>
      </div>

      <Link
        prefetch={false}
        href="/account"
        role="menuitem"
        onClick={onClose}
        className="flex h-9 items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
        style={{ color: 'var(--text-body)' }}
      >
        <UserIcon className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.5} />
        <span>账号设置</span>
      </Link>
      <Link
        prefetch={false}
        href="/following"
        role="menuitem"
        onClick={onClose}
        className="flex h-9 items-center justify-between gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
        style={{ color: 'var(--text-body)' }}
      >
        <span className="inline-flex items-center gap-2.5">
          <Rss className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.5} />
          <span>关注</span>
        </span>
        {hasFollowingUpdate && (
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--danger)' }} aria-label="有新更新" />
        )}
      </Link>
      <Link
        prefetch={false}
        href={WATCH_LATER_HREF}
        role="menuitem"
        onClick={onClose}
        className="flex h-9 items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
        style={{ color: 'var(--text-body)' }}
      >
        <Clock className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.5} />
        <span>稍后看</span>
      </Link>
      <Link
        prefetch={false}
        href="/account?tab=activity"
        role="menuitem"
        onClick={onClose}
        className="flex h-9 items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
        style={{ color: 'var(--text-body)' }}
      >
        <Bookmark className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.5} />
        <span>收藏与足迹</span>
      </Link>
      <Link
        prefetch={false}
        href="/submit"
        role="menuitem"
        onClick={onClose}
        className="flex h-9 items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
        style={{ color: 'var(--text-body)' }}
      >
        <PenSquare className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.5} />
        <span>发布</span>
      </Link>
      <Link
        prefetch={false}
        href="/vip"
        role="menuitem"
        onClick={onClose}
        className="flex h-9 items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
        style={{ color: 'var(--text-body)' }}
      >
        <Crown className="h-4 w-4 shrink-0 opacity-75" strokeWidth={1.5} />
        <span>会员</span>
      </Link>

      {user.role === 'admin' && (
        <div className="mt-1 border-t pt-1" style={{ borderColor: 'var(--border)' }}>
          <Link
            href="/admin-tools"
            prefetch={false}
            role="menuitem"
            onClick={onClose}
            className="flex h-9 items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--text-body)' }}
          >
            <Settings className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.5} />
            <span>运营工具箱</span>
          </Link>
          <Link
            href="/admin"
            prefetch={false}
            role="menuitem"
            onClick={onClose}
            className="flex h-9 items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] font-medium transition-colors duration-200 hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--text)' }}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span>管理后台</span>
          </Link>
        </div>
      )}

      <div className="mt-1 border-t pt-1" style={{ borderColor: 'var(--border)' }}>
        <button
          type="button"
          role="menuitem"
          onClick={onLogout}
          disabled={loggingOut}
          className="flex h-9 w-full items-center gap-2.5 rounded-[6px] px-2.5 text-left text-[13px] transition-colors duration-200 hover:bg-[var(--surface-subtle)] disabled:opacity-50"
          style={{ color: 'var(--text-secondary)' }}
        >
          <LogOut className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.5} />
          <span>{loggingOut ? '退出中...' : '退出'}</span>
        </button>
      </div>
    </div>
  )
}
