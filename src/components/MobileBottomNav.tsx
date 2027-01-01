'use client'

import {
  Camera,
  Compass,
  Crown,
  FileText,
  Film,
  Flame,
  FolderOpen,
  Hash,
  Heart,
  Home,
  Image as ImageIcon,
  Layers,
  Link2,
  Rss,
  Search,
  Star,
  User as UserIcon,
  Users,
  type LucideIcon,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { useIsLoggedInFromAuthEvents } from '@/lib/authClient'
import {
  DEFAULT_MOBILE_BOTTOM_NAV_ITEMS,
  isExternalNavHref,
  isNavHrefActive,
  type BottomNavTab,
} from '@/lib/navigation'
import type { MobileBottomNavIcon } from '@/payload-types'

type MobileBottomNavProps = {
  isLoggedIn: boolean
  items?: BottomNavTab[]
}

const BOTTOM_NAV_ICON_MAP: Record<MobileBottomNavIcon, LucideIcon> = {
  home: Home,
  film: Film,
  camera: Camera,
  image: ImageIcon,
  'file-text': FileText,
  user: UserIcon,
  compass: Compass,
  folder: FolderOpen,
  layers: Layers,
  hash: Hash,
  users: Users,
  crown: Crown,
  search: Search,
  rss: Rss,
  flame: Flame,
  star: Star,
  heart: Heart,
  link: Link2,
}

export function MobileBottomNav({ isLoggedIn, items }: MobileBottomNavProps) {
  const pathname = usePathname()
  // 登录/退出时通过 dclili:auth-change 事件即时切换「登录 ↔ 我的」，无需等待手动刷新
  const loggedIn = useIsLoggedInFromAuthEvents(isLoggedIn)

  const sourceTabs = Array.isArray(items) && items.length > 0 ? items : DEFAULT_MOBILE_BOTTOM_NAV_ITEMS

  const tabs = sourceTabs.map((item) => {
    const href = item.isAccountPreset ? (loggedIn ? '/account' : '/login') : item.href
    const label = item.isDefaultAccount ? (loggedIn ? '我的' : '登录') : item.label
    const Icon = BOTTOM_NAV_ICON_MAP[item.icon] ?? Link2
    return {
      ...item,
      href,
      label,
      Icon,
    }
  })

  return (
    <nav
      aria-label="移动端底部导航"
      className="glass-bar fixed inset-x-0 bottom-0 z-40 border-t md:hidden"
      style={{
        borderColor: 'var(--border)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div
        className="mx-auto grid h-14 max-w-lg"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
      >
        {tabs.map((tab, idx) => {
          const { Icon } = tab
          const isExternal = isExternalNavHref(tab.href)
          const openNew = isExternal || tab.openInNewTab === true
          const active = !isExternal && isNavHrefActive(pathname, tab.href)

          const commonClass =
            'relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[11px] transition-colors'
          const commonStyle = {
            color: active ? 'var(--text)' : 'var(--text-muted)',
            fontWeight: active ? 600 : 400,
          }

          const content = (
            <>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-5 top-0 h-[2px] rounded-b-full"
                  style={{ backgroundColor: 'var(--text)' }}
                />
              )}
              <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.1 : 1.6} />
              <span className="max-w-full truncate">{tab.label}</span>
            </>
          )

          if (openNew) {
            return (
              <a
                key={`${tab.href}-${idx}`}
                href={tab.href}
                target="_blank"
                rel="noopener noreferrer"
                className={commonClass}
                style={commonStyle}
              >
                {content}
              </a>
            )
          }

          return (
            <Link
              prefetch={false}
              key={`${tab.href}-${idx}`}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={commonClass}
              style={commonStyle}
            >
              {content}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
