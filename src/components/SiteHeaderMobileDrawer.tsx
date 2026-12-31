'use client'

import {
  Bell,
  Bookmark,
  ChevronDown,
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
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

import {
  isExternalNavHref,
  isNavHrefActive,
  normalizeComparableHref,
  sanitizeNavItems,
  type NavItem,
} from '@/lib/navigation'
import { lockBodyScroll } from '@/lib/scrollLock'

export type DrawerCategoryItem = {
  id: number | string
  name: string
  slug: string
  parentId?: number | string | null
}

type CategoryTreeNode = DrawerCategoryItem & {
  children: CategoryTreeNode[]
}

type SiteHeaderMobileDrawerProps = {
  siteName?: string
  navItems: NavItem[]
  categories?: DrawerCategoryItem[]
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

type CustomDrawerNavGroup = {
  key: string
  href: string
  label: string
  openInNewTab?: boolean
  hideParentHref?: boolean
  children: FlatCustomNavItem[]
}

const EXPLORE_LINKS = [
  { href: '/tags', label: '标签', icon: Hash },
  { href: '/photos/models', label: '模特', icon: Users },
  { href: '/series', label: '合集', icon: Layers },
] as const

const ADMIN_LINKS = [
  { href: '/admin/moderation', label: '审核', icon: Settings },
  { href: '/admin', label: '后台', icon: Shield },
] as const

const KNOWN_HREFS = new Set<string>([
  '/',
  '/videos',
  '/photos',
  '/photos/models',
  '/photosets',
  '/galleries',
  '/articles',
  '/explore',
  '/categories',
  '/galleries/models',
  '/videos/models',
  '/vip',
  '/account',
  '/login',
  '/register',
  '/following',
  '/notifications',
  ...EXPLORE_LINKS.map((i) => normalizeComparableHref(i.href)),
  ...ADMIN_LINKS.map((i) => normalizeComparableHref(i.href)),
])

function buildCategoryTree(items: ReadonlyArray<DrawerCategoryItem>): CategoryTreeNode[] {
  if (!Array.isArray(items) || items.length === 0) return []
  const nodeMap = new Map<string, CategoryTreeNode>()
  const orderedNodes: CategoryTreeNode[] = []

  for (const item of items) {
    const key = String(item.id)
    if (nodeMap.has(key)) continue
    const node: CategoryTreeNode = {
      id: item.id,
      name: item.name,
      slug: item.slug,
      parentId: item.parentId ?? null,
      children: [],
    }
    nodeMap.set(key, node)
    orderedNodes.push(node)
  }

  const roots: CategoryTreeNode[] = []
  for (const node of orderedNodes) {
    const pKey = node.parentId != null ? String(node.parentId) : null
    if (!pKey || pKey === String(node.id) || !nodeMap.has(pKey)) {
      roots.push(node)
      continue
    }
    // 防止循环引用
    let cursor: string | null = pKey
    let hasCycle = false
    const seen = new Set<string>([String(node.id)])
    while (cursor) {
      if (seen.has(cursor)) {
        hasCycle = true
        break
      }
      seen.add(cursor)
      const parentNode = nodeMap.get(cursor)
      cursor = parentNode?.parentId != null ? String(parentNode.parentId) : null
    }
    if (hasCycle) {
      roots.push(node)
    } else {
      nodeMap.get(pKey)!.children.push(node)
    }
  }

  return roots
}

export function SiteHeaderMobileDrawer({
  siteName = 'DCLILI',
  navItems,
  categories = [],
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
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [expandedCatIds, setExpandedCatIds] = useState<Record<string, boolean>>({})
  const [expandedCustomKeys, setExpandedCustomKeys] = useState<Record<string, boolean>>({})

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

  const categoryTree = useMemo(() => buildCategoryTree(categories), [categories])

  const customNavGroups = useMemo<CustomDrawerNavGroup[]>(() => {
    const safeCustomSource = sanitizeNavItems(navItems)
    const seenCustomHrefs = new Set<string>()
    const groups: CustomDrawerNavGroup[] = []

    for (let idx = 0; idx < safeCustomSource.length; idx++) {
      const item = safeCustomSource[idx]
      const comparableParent = normalizeComparableHref(item.href)
      const parentIsKnown = KNOWN_HREFS.has(comparableParent)
      const parentAlreadySeen = seenCustomHrefs.has(comparableParent)

      const filteredChildren: FlatCustomNavItem[] = []
      if (item.children && item.children.length > 0) {
        for (const child of item.children) {
          const comparableChild = normalizeComparableHref(child.href)
          if (KNOWN_HREFS.has(comparableChild) || seenCustomHrefs.has(comparableChild)) continue
          seenCustomHrefs.add(comparableChild)
          filteredChildren.push({
            href: child.href,
            label: child.label,
            openInNewTab: child.openInNewTab,
          })
        }
      }

      if (parentIsKnown || parentAlreadySeen) {
        if (filteredChildren.length > 0) {
          groups.push({
            key: `custom-group-${comparableParent}-${idx}`,
            href: item.href,
            label: item.label,
            openInNewTab: item.openInNewTab,
            hideParentHref: true,
            children: filteredChildren,
          })
        }
        continue
      }

      seenCustomHrefs.add(comparableParent)
      groups.push({
        key: `custom-${comparableParent}-${idx}`,
        href: item.href,
        label: item.label,
        openInNewTab: item.openInNewTab,
        children: filteredChildren,
      })
    }

    return groups
  }, [navItems])

  if (typeof document === 'undefined') return null

  const isActive = (href: string) => isNavHrefActive(pathname, href)
  const isModelActive =
    isActive('/photos/models') || isActive('/galleries/models') || isActive('/videos/models')
  const isCategoriesActive =
    isActive('/categories') || categories.some((c) => isActive(`/${encodeURIComponent(c.slug)}`))

  const toggleCatNode = (idKey: string) => {
    setExpandedCatIds((prev) => ({ ...prev, [idKey]: !prev[idKey] }))
  }

  const toggleCustomGroup = (groupKey: string) => {
    setExpandedCustomKeys((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }))
  }

  const rowClass = (active: boolean) =>
    `flex h-10 w-full items-center justify-between rounded-[8px] px-2.5 text-sm transition-colors duration-200 ${
      active
        ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--text)]'
        : 'text-[var(--text-body)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
    }`

  const renderCategoryNodes = (nodes: CategoryTreeNode[], depth: number) =>
    nodes.map((node) => {
      const idKey = String(node.id)
      const href = `/${encodeURIComponent(node.slug)}`
      const active = isActive(href)
      const hasChildren = node.children.length > 0
      const isExpanded = Boolean(expandedCatIds[idKey])
      const indentPx = 28 + Math.min(depth, 3) * 12

      if (!hasChildren) {
        return (
          <Link
            key={idKey}
            prefetch={false}
            href={href}
            aria-current={active ? 'page' : undefined}
            onClick={onClose}
            data-testid="drawer-category-item"
            data-depth={depth}
            className={`flex h-9 items-center rounded-[7px] pr-2.5 text-[13px] transition-colors duration-200 ${
              active
                ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--text)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
            }`}
            style={{ paddingLeft: `${indentPx}px` }}
          >
            <span className="truncate">{node.name}</span>
          </Link>
        )
      }

      return (
        <div key={idKey} className="space-y-0.5">
          <div
            className={`flex h-9 items-center justify-between rounded-[7px] pr-1.5 text-[13px] transition-colors duration-200 ${
              active
                ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--text)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
            }`}
            style={{ paddingLeft: `${indentPx}px` }}
          >
            <Link
              prefetch={false}
              href={href}
              aria-current={active ? 'page' : undefined}
              onClick={onClose}
              data-testid="drawer-category-item"
              data-depth={depth}
              className="flex h-full min-w-0 flex-1 items-center truncate"
            >
              <span className="truncate">{node.name}</span>
            </Link>
            <button
              type="button"
              onClick={() => toggleCatNode(idKey)}
              aria-expanded={isExpanded}
              aria-label={isExpanded ? `收起${node.name}子分类` : `展开${node.name}子分类`}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--surface-muted)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <ChevronDown
                className={`h-[14px] w-[14px] transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                strokeWidth={1.75}
              />
            </button>
          </div>
          {isExpanded && (
            <div className="space-y-0.5">{renderCategoryNodes(node.children, depth + 1)}</div>
          )}
        </div>
      )
    })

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

        {/* 内容区：平滑滚动，底部栏固定不动 */}
        <nav
          className="overscroll-contain flex-1 overflow-y-auto scroll-smooth px-3 py-2.5"
          style={{ overscrollBehavior: 'contain' }}
          aria-label="侧边导航"
        >
          {/* 上组：分类（默认折叠多级树）、标签、模特、合集 + 后台自定义导航 */}
          <div className="space-y-0.5">
            <div>
              <button
                type="button"
                data-testid="drawer-categories-toggle"
                aria-expanded={categoriesOpen}
                onClick={() => setCategoriesOpen((prev) => !prev)}
                className={rowClass(isCategoriesActive)}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <FolderOpen
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.6}
                    style={{ color: isCategoriesActive ? 'var(--text)' : 'var(--text-muted)' }}
                  />
                  <span className="truncate">分类</span>
                </span>
                <ChevronDown
                  className={`h-[14px] w-[14px] shrink-0 transition-transform duration-200 ${
                    categoriesOpen ? 'rotate-180' : ''
                  }`}
                  strokeWidth={1.75}
                  style={{ color: 'var(--text-muted)' }}
                />
              </button>

              {categoriesOpen && (
                <div
                  data-testid="drawer-categories-panel"
                  className="mt-0.5 space-y-0.5 pb-1"
                >
                  {categoryTree.length > 0 ? (
                    renderCategoryNodes(categoryTree, 0)
                  ) : (
                    <div
                      className="flex h-8 items-center pl-7 pr-2.5 text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      暂无分类
                    </div>
                  )}
                  <Link
                    prefetch={false}
                    href="/categories"
                    onClick={onClose}
                    data-testid="drawer-all-categories-link"
                    className="flex h-8 items-center rounded-[7px] pl-7 pr-2.5 text-[12.5px] transition-colors duration-200 hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    查看全部分类 →
                  </Link>
                </div>
              )}
            </div>

            {EXPLORE_LINKS.map((item) => {
              const Icon = item.icon
              const active =
                item.href === '/photos/models' ? isModelActive : isActive(item.href)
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

            {customNavGroups.map((group) => {
              const isExternal = isExternalNavHref(group.href)
              const openNew = isExternal || group.openInNewTab === true
              const hasChildren = group.children.length > 0
              const childActive = group.children.some(
                (c) => !isExternalNavHref(c.href) && isActive(c.href),
              )
              const active = (!group.hideParentHref && !isExternal && isActive(group.href)) || childActive
              const DefaultIcon = openNew ? ExternalLink : Link2

              if (hasChildren) {
                const isExpanded = Boolean(expandedCustomKeys[group.key])
                return (
                  <div key={group.key}>
                    <button
                      type="button"
                      data-testid="drawer-custom-group-toggle"
                      aria-expanded={isExpanded}
                      onClick={() => toggleCustomGroup(group.key)}
                      className={rowClass(active)}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <DefaultIcon
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
                        />
                        <span className="truncate">{group.label}</span>
                      </span>
                      <ChevronDown
                        className={`h-[14px] w-[14px] shrink-0 transition-transform duration-200 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                        strokeWidth={1.75}
                        style={{ color: 'var(--text-muted)' }}
                      />
                    </button>

                    {isExpanded && (
                      <div className="mt-0.5 space-y-0.5 pb-1">
                        {group.children.map((child, cIdx) => {
                          const cExt = isExternalNavHref(child.href)
                          const cOpenNew = cExt || child.openInNewTab === true
                          const cActive = !cExt && isActive(child.href)
                          const childCls = `flex h-9 items-center rounded-[7px] pl-7 pr-2.5 text-[13px] transition-colors duration-200 ${
                            cActive
                              ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--text)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                          }`
                          if (cOpenNew) {
                            return (
                              <a
                                key={`${group.key}-c-${cIdx}`}
                                href={child.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={onClose}
                                className={childCls}
                              >
                                <span className="truncate">{child.label}</span>
                              </a>
                            )
                          }
                          return (
                            <Link
                              key={`${group.key}-c-${cIdx}`}
                              prefetch={false}
                              href={child.href}
                              aria-current={cActive ? 'page' : undefined}
                              onClick={onClose}
                              className={childCls}
                            >
                              <span className="truncate">{child.label}</span>
                            </Link>
                          )
                        })}
                        {!group.hideParentHref && (
                          openNew ? (
                            <a
                              href={group.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={onClose}
                              className="flex h-8 items-center rounded-[7px] pl-7 pr-2.5 text-[12.5px] transition-colors duration-200 hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              查看全部{group.label} →
                            </a>
                          ) : (
                            <Link
                              prefetch={false}
                              href={group.href}
                              onClick={onClose}
                              className="flex h-8 items-center rounded-[7px] pl-7 pr-2.5 text-[12.5px] transition-colors duration-200 hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              查看全部{group.label} →
                            </Link>
                          )
                        )}
                      </div>
                    )}
                  </div>
                )
              }

              const content = (
                <span className="flex min-w-0 items-center gap-2.5">
                  <DefaultIcon
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.6}
                    style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
                  />
                  <span className="truncate">{group.label}</span>
                </span>
              )

              if (openNew) {
                return (
                  <a
                    key={group.key}
                    href={group.href}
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
                  key={group.key}
                  href={group.href}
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
