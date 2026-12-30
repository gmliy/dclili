'use client'

import { Logout, useNav } from '@payloadcms/ui'
import {
  Activity,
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
  Heart,
  Image as ImageIcon,
  Images,
  KeyRound,
  Layers,
  LayoutDashboard,
  MessageSquare,
  Package,
  Search,
  Settings,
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
import React, { useCallback, useEffect, useMemo, useState } from 'react'

export type NavItemDef = {
  key: string
  label: string
  href: string
  iconKey: string
  exact?: boolean
  badge?: string
}

export type NavGroupDef = {
  id: string
  label: string
  hint?: string
  defaultCollapsed?: boolean
  items: NavItemDef[]
}

const ICON_MAP: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  dashboard: LayoutDashboard,
  tools: Wrench,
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

export function AdminSidebarNavClient({
  siteName,
  adminEmail,
  groups,
}: {
  siteName: string
  adminEmail: string
  groups: NavGroupDef[]
}) {
  const pathname = usePathname() || '/admin'
  const { hydrated, navOpen, navRef, setNavOpen, shouldAnimate } = useNav()

  const initialCollapsed = useMemo(() => {
    const state: Record<string, boolean> = {}
    for (const g of groups) {
      const hasActive = g.items.some((item) =>
        item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`),
      )
      state[g.id] = Boolean(g.defaultCollapsed) && !hasActive
    }
    return state
  }, [groups, pathname])

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(initialCollapsed)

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

  const isItemActive = (item: NavItemDef) => {
    if (item.exact) return pathname === item.href
    return pathname === item.href || pathname.startsWith(`${item.href}/`)
  }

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
        {/* 顶部品牌栏（与主顶栏 56px 齐平，左侧预留 Payload 折叠按钮位） */}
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

        {/* 主导航分组列表 */}
        <nav className="dc-sidebar__nav" aria-label="后台主导航">
          {groups.map((group) => {
            const isCollapsed = Boolean(collapsed[group.id])
            const collapsible = group.id !== 'workspace'

            return (
              <div key={group.id} className="dc-sidebar__group">
                {collapsible ? (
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
                ) : (
                  <div className="dc-sidebar__group-label">{group.label}</div>
                )}

                {!isCollapsed && (
                  <div className="dc-sidebar__list">
                    {group.hint ? (
                      <Link
                        href="/admin-tools"
                        prefetch={false}
                        className="dc-sidebar__group-hint"
                        onClick={closeIfMobile}
                      >
                        {group.hint} →
                      </Link>
                    ) : null}
                    {group.items.map((item) => {
                      const active = isItemActive(item)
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
                          {item.badge ? (
                            <span className="dc-sidebar__item-badge">{item.badge}</span>
                          ) : null}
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
            <span>访问站点前台</span>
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
