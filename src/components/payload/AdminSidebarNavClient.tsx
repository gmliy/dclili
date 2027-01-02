'use client'

import { Logout, useNav } from '@payloadcms/ui'
import {
  Activity,
  BarChart3,
  Bell,
  Bookmark,
  ChevronDown,
  ClipboardList,
  CreditCard,
  ExternalLink,
  FileText,
  Film,
  Flag,
  FolderOpen,
  Globe,
  Heart,
  Image as ImageIcon,
  Images,
  KeyRound,
  Layers,
  LayoutDashboard,
  ListChecks,
  MessageSquare,
  Package,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Tag,
  Ticket,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import React, { useCallback, useEffect, useState } from 'react'

export type NavItemDef = {
  key: string
  label: string
  href: string
  iconKey: string
  exact?: boolean
  countBadge?: number
}

export type NavGroupDef = {
  id: string
  label: string
  defaultCollapsed?: boolean
  items: NavItemDef[]
}

const ICON_MAP: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  dashboard: LayoutDashboard,
  moderation: ShieldCheck,
  batch: ListChecks,
  analytics: BarChart3,
  maintenance: Wrench,
  videos: Film,
  galleries: Images,
  articles: FileText,
  series: Layers,
  media: ImageIcon,
  categories: FolderOpen,
  tags: Tag,
  users: Users,
  plans: Package,
  orders: CreditCard,
  'redeem-codes': Ticket,
  comments: MessageSquare,
  reports: Flag,
  'site-settings': Settings,
  seo: Globe,
  'system-integrations': KeyRound,
  likes: Heart,
  bookmarks: Bookmark,
  follows: UserCheck,
  'view-history': Activity,
  notifications: Bell,
  'admin-audit-logs': ClipboardList,
  'search-logs': Search,
  default: Sliders,
}

function matchPath(pathname: string, item: NavItemDef): boolean {
  if (item.exact) return pathname === item.href
  return pathname === item.href || pathname.startsWith(`${item.href}/`)
}

function buildCollapsedState(groups: NavGroupDef[], pathname: string): Record<string, boolean> {
  const state: Record<string, boolean> = {}
  for (const g of groups) {
    const hasActive = g.items.some((item) => matchPath(pathname, item))
    state[g.id] = Boolean(g.defaultCollapsed) && !hasActive
  }
  return state
}

export function AdminSidebarNavClient({
  siteName,
  adminEmail,
  pinnedItems,
  groups,
}: {
  siteName: string
  adminEmail: string
  pinnedItems: NavItemDef[]
  groups: NavGroupDef[]
}) {
  const pathname = usePathname() || '/admin'
  const { hydrated, navOpen, navRef, setNavOpen, shouldAnimate } = useNav()

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() =>
    buildCollapsedState(groups, pathname),
  )

  // 路由切换时：若命中某个折叠分组的子项，自动展开该分组
  useEffect(() => {
    setCollapsed((prev) => {
      let changed = false
      const next = { ...prev }
      for (const g of groups) {
        const hasActive = g.items.some((item) => matchPath(pathname, item))
        if (hasActive && next[g.id]) {
          next[g.id] = false
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [groups, pathname])

  const toggleGroup = (id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const closeIfMobile = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setNavOpen(false)
    }
  }, [setNavOpen])

  useEffect(() => {
    if (!navOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && window.innerWidth < 1024) {
        setNavOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navOpen, setNavOpen])

  const asideClass = [
    'nav',
    'dc-sidebar',
    navOpen && 'nav--nav-open',
    shouldAnimate && 'nav--nav-animate',
    hydrated && 'nav--nav-hydrated',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      <div
        className={`dc-sidebar__backdrop ${navOpen ? 'is-open' : ''}`}
        aria-hidden="true"
        onClick={() => setNavOpen(false)}
      />
      <aside className={asideClass} inert={!navOpen ? true : undefined}>
        <div className="nav__scroll dc-sidebar__inner" ref={navRef}>
          {/* 顶部品牌栏 */}
          <div className="dc-sidebar__head">
            <Link href="/admin" prefetch={false} className="dc-sidebar__brand" onClick={closeIfMobile}>
              <span className="dc-sidebar__brand-mark" aria-hidden="true">
                DC
              </span>
              <span className="dc-sidebar__brand-name">{siteName}</span>
              <span className="dc-sidebar__brand-tag">后台</span>
            </Link>

            <button
              type="button"
              className="nav__mobile-close dc-sidebar__mobile-close"
              onClick={() => setNavOpen(false)}
              tabIndex={!navOpen ? -1 : undefined}
              aria-label="关闭侧边导航"
            >
              <X className="dc-sidebar__close-icon" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>

          {/* 主导航：顶部 2 个高频直达 + 下方 4 个默认折叠二级分组 */}
          <nav className="dc-sidebar__nav" aria-label="后台主导航">
            <div className="dc-sidebar__pinned">
              {pinnedItems.map((item) => {
                const active = matchPath(pathname, item)
                const Icon = ICON_MAP[item.iconKey] || ICON_MAP.default
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    prefetch={false}
                    aria-current={active ? 'page' : undefined}
                    className={`dc-sidebar__item ${active ? 'is-active' : ''}`}
                    onClick={closeIfMobile}
                  >
                    <Icon className="dc-sidebar__item-icon" strokeWidth={1.75} />
                    <span className="dc-sidebar__item-label">{item.label}</span>
                    {typeof item.countBadge === 'number' && item.countBadge > 0 ? (
                      <span className="dc-sidebar__count" aria-label={`待处理 ${item.countBadge} 项`}>
                        {item.countBadge > 99 ? '99+' : item.countBadge}
                      </span>
                    ) : null}
                  </Link>
                )
              })}
            </div>

            {groups.map((group) => {
              const isCollapsed = Boolean(collapsed[group.id])
              return (
                <div key={group.id} className="dc-sidebar__group" data-group-id={group.id}>
                  <button
                    type="button"
                    className="dc-sidebar__group-toggle"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={!isCollapsed}
                  >
                    <span>{group.label}</span>
                    <ChevronDown
                      className={`dc-sidebar__chevron ${isCollapsed ? 'is-collapsed' : ''}`}
                      strokeWidth={1.8}
                    />
                  </button>

                  {!isCollapsed && (
                    <div className="dc-sidebar__list">
                      {group.items.map((item) => {
                        const active = matchPath(pathname, item)
                        const Icon = ICON_MAP[item.iconKey] || ICON_MAP.default
                        return (
                          <Link
                            key={item.key}
                            href={item.href}
                            prefetch={false}
                            aria-current={active ? 'page' : undefined}
                            className={`dc-sidebar__item ${active ? 'is-active' : ''}`}
                            onClick={closeIfMobile}
                          >
                            <Icon className="dc-sidebar__item-icon" strokeWidth={1.75} />
                            <span className="dc-sidebar__item-label">{item.label}</span>
                          </Link>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </nav>

          {/* 底部常驻操作区 */}
          <div className="dc-sidebar__footer">
            <Link href="/" prefetch={false} className="dc-sidebar__front-link" onClick={closeIfMobile}>
              <ExternalLink className="dc-sidebar__item-icon" strokeWidth={1.75} />
              <span>访问前台</span>
            </Link>

            <div className="dc-sidebar__account-row">
              <span className="dc-sidebar__email" title={adminEmail}>
                {adminEmail}
              </span>
              <div className="dc-sidebar__logout">
                <Logout />
              </div>
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}
