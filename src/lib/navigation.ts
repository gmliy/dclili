import { sanitizeHref } from '@/lib/url'

export type NavChildItem = {
  href: string
  label: string
  openInNewTab?: boolean
}

export type NavItem = {
  href: string
  label: string
  openInNewTab?: boolean
  children?: NavChildItem[]
}

export const DEFAULT_HEADER_NAV_ITEMS: NavItem[] = [
  { href: '/', label: '首页' },
  { href: '/videos', label: '视频' },
  { href: '/photosets', label: '写真' },
  { href: '/articles', label: '文章' },
]

export const WATCH_LATER_HREF = '/account?tab=activity&folder=%E7%A8%8D%E5%90%8E%E5%86%8D%E7%9C%8B'

/**
 * 校验并规范化导航链接：
 * 自动过滤空值、纯空格、#、/#、纯锚点 (#xxx) 及危险协议。
 */
export function normalizeNavHref(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === '#' || trimmed === '/#' || trimmed.startsWith('#')) {
    return null
  }
  const safe = sanitizeHref(trimmed, '')
  if (!safe || safe === '#' || safe === '/#' || safe.startsWith('#')) {
    return null
  }
  return safe
}

export function isExternalNavHref(href: string): boolean {
  return /^https?:\/\//i.test(href)
}

export function normalizeComparableHref(href: string): string {
  const trimmed = href.trim()
  if (trimmed === '/') return '/'
  if (!isExternalNavHref(trimmed) && trimmed.endsWith('/')) {
    return trimmed.replace(/\/+$/, '') || '/'
  }
  return trimmed
}

type RawNavChildInput = {
  href?: string | null
  label?: string | null
  openInNewTab?: boolean | null
}

type RawNavItemInput = RawNavChildInput & {
  children?: RawNavChildInput[] | null
}

/**
 * 过滤后台自定义导航数据，剔除无有效链接（空值或 #）或无名称的条目及子菜单。
 */
export function sanitizeNavItems(
  rawItems: ReadonlyArray<RawNavItemInput> | null | undefined,
  maxItems = 12,
  maxChildren = 16,
): NavItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return []

  const cleaned: NavItem[] = []

  for (const item of rawItems) {
    const label = typeof item?.label === 'string' ? item.label.trim().slice(0, 24) : ''
    const safeHref = normalizeNavHref(item?.href)
    if (!label || !safeHref) continue

    const rawChildren = Array.isArray(item?.children) ? item.children : []
    const children: NavChildItem[] = []
    for (const child of rawChildren) {
      const cLabel = typeof child?.label === 'string' ? child.label.trim().slice(0, 24) : ''
      const safeChildHref = normalizeNavHref(child?.href)
      if (!cLabel || !safeChildHref) continue
      children.push({
        label: cLabel,
        href: safeChildHref,
        openInNewTab: child?.openInNewTab === true,
      })
    }

    cleaned.push({
      label,
      href: safeHref,
      openInNewTab: item?.openInNewTab === true,
      ...(children.length > 0 ? { children: children.slice(0, maxChildren) } : {}),
    })
  }

  return cleaned.slice(0, maxItems)
}
