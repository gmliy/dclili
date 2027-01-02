import { sanitizeHref } from '@/lib/url'
import type {
  Category,
  HeaderNavLinkType,
  MobileBottomNavIcon,
  MobileBottomNavLinkType,
  MobileBottomNavPresetPage,
} from '@/payload-types'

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

export type BottomNavTab = {
  href: string
  label: string
  icon: MobileBottomNavIcon
  openInNewTab?: boolean
  isAccountPreset?: boolean
  isDefaultAccount?: boolean
}

export const DEFAULT_HEADER_NAV_ITEMS: NavItem[] = [
  { href: '/', label: '首页' },
  { href: '/photos', label: '写真' },
  { href: '/videos', label: '视频' },
  { href: '/articles', label: '文章' },
]

export type ChannelLabelOverrides = {
  photos?: string
  videos?: string
  articles?: string
}

export function applyChannelLabelToHref(href: string, defaultLabel: string, labels?: ChannelLabelOverrides): string {
  if (!labels) return defaultLabel
  const key = normalizeComparableHref(href)
  if ((key === '/photos' || key === '/photosets' || key === '/galleries') && labels.photos?.trim()) {
    return labels.photos.trim()
  }
  if (key === '/videos' && labels.videos?.trim()) {
    return labels.videos.trim()
  }
  if (key === '/articles' && labels.articles?.trim()) {
    return labels.articles.trim()
  }
  return defaultLabel
}

/**
 * 合并默认核心频道与后台自定义导航项：
 * 始终保留核心频道（首页 / 写真 / 视频 / 文章），后台自定义项追加在其后并按链接去重。
 * 若后台自定义项与核心频道链接一致且带有子菜单，则保留其子菜单挂载到该核心频道上。
 */
export function mergeHeaderNavItems(
  customItems: ReadonlyArray<NavItem>,
  maxItems = 12,
  channelLabels?: ChannelLabelOverrides,
): NavItem[] {
  const merged: NavItem[] = DEFAULT_HEADER_NAV_ITEMS.map((item) => ({
    ...item,
    label: applyChannelLabelToHref(item.href, item.label, channelLabels),
  }))
  const indexByHref = new Map<string, number>()
  merged.forEach((item, idx) => {
    indexByHref.set(normalizeComparableHref(item.href), idx)
  })

  for (const item of customItems) {
    const rawKey = normalizeComparableHref(item.href)
    const key = rawKey === '/photosets' || rawKey === '/galleries' ? '/photos' : rawKey
    const existingIdx = indexByHref.get(key)
    if (existingIdx !== undefined) {
      if (item.children && item.children.length > 0 && !merged[existingIdx].children) {
        merged[existingIdx] = { ...merged[existingIdx], children: item.children }
      }
      continue
    }
    if (merged.length >= maxItems) break
    indexByHref.set(key, merged.length)
    merged.push(item)
  }

  return merged
}

export const DEFAULT_MOBILE_BOTTOM_NAV_ITEMS: BottomNavTab[] = [
  { href: '/', label: '首页', icon: 'home' },
  { href: '/videos', label: '视频', icon: 'film' },
  { href: '/photos', label: '写真', icon: 'camera' },
  { href: '/articles', label: '文章', icon: 'file-text' },
  { href: '/account', label: '我的', icon: 'user', isAccountPreset: true, isDefaultAccount: true },
]

export const PRESET_BOTTOM_NAV_ROUTES: Record<MobileBottomNavPresetPage, string> = {
  home: '/',
  videos: '/videos',
  photosets: '/photos',
  galleries: '/photos',
  articles: '/articles',
  explore: '/explore',
  series: '/series',
  categories: '/categories',
  tags: '/tags',
  creators: '/creators',
  following: '/following',
  submit: '/submit',
  vip: '/vip',
  search: '/search',
  account: '/account',
}

const VALID_BOTTOM_NAV_ICONS = new Set<MobileBottomNavIcon>([
  'home',
  'film',
  'camera',
  'image',
  'file-text',
  'user',
  'compass',
  'folder',
  'layers',
  'hash',
  'users',
  'crown',
  'search',
  'rss',
  'flame',
  'star',
  'heart',
  'link',
])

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

function safeDecodePath(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * 统一判断导航链接是否命中当前路由，兼容中文 slug 编码与写真/图集别名路径。
 */
export function isNavHrefActive(pathname: string, href: string): boolean {
  if (!href || isExternalNavHref(href) || href.includes('?')) return false
  const current = safeDecodePath(normalizeComparableHref(pathname))
  const target = safeDecodePath(normalizeComparableHref(href))
  if (target === '/') return current === '/'
  if (target === '/photos' || target === '/photosets' || target === '/galleries') {
    return (
      current === '/photos' ||
      current.startsWith('/photos/') ||
      current === '/photosets' ||
      current.startsWith('/photosets/') ||
      current === '/galleries' ||
      current.startsWith('/galleries/')
    )
  }
  return current === target || current.startsWith(`${target}/`)
}

type CategoryRef = number | Pick<Category, 'slug'> & { name?: string | null } | null | undefined

/**
 * 将 Payload categories 关系字段解析为真实前台分类页路径：/<encoded-slug>
 */
export function resolveCategoryHref(
  category: CategoryRef,
  categorySlugById?: ReadonlyMap<number, string>,
): string | null {
  if (!category) return null
  let rawSlug: string | null = null
  if (typeof category === 'number') {
    rawSlug = categorySlugById?.get(category) ?? null
  } else if (typeof category === 'object' && typeof category.slug === 'string') {
    rawSlug = category.slug
  }
  const slug = rawSlug?.trim()
  if (!slug) return null
  return `/${encodeURIComponent(slug)}`
}

type RawNavChildInput = {
  href?: string | null
  label?: string | null
  linkType?: HeaderNavLinkType | null
  category?: CategoryRef
  openInNewTab?: boolean | null
}

type RawNavItemInput = RawNavChildInput & {
  children?: RawNavChildInput[] | null
}

function resolveNavEntryHref(
  entry: RawNavChildInput | null | undefined,
  categorySlugById?: ReadonlyMap<number, string>,
): string | null {
  if (!entry) return null
  if (entry.linkType === 'category') {
    return resolveCategoryHref(entry.category, categorySlugById)
  }
  return normalizeNavHref(entry.href)
}

function resolveNavEntryLabel(entry: RawNavChildInput | null | undefined): string {
  if (typeof entry?.label === 'string' && entry.label.trim()) {
    return entry.label.trim().slice(0, 24)
  }
  if (
    entry?.linkType === 'category' &&
    entry.category &&
    typeof entry.category === 'object' &&
    typeof entry.category.name === 'string' &&
    entry.category.name.trim()
  ) {
    return entry.category.name.trim().slice(0, 24)
  }
  return ''
}

/**
 * 过滤后台自定义导航数据，支持「站内分类」与「自定义链接」，自动剔除无有效链接或无名称的条目及子菜单。
 */
export function sanitizeNavItems(
  rawItems: ReadonlyArray<RawNavItemInput> | null | undefined,
  maxItems = 12,
  maxChildren = 16,
  categorySlugById?: ReadonlyMap<number, string>,
): NavItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return []

  const cleaned: NavItem[] = []

  for (const item of rawItems) {
    const label = resolveNavEntryLabel(item)
    const safeHref = resolveNavEntryHref(item, categorySlugById)
    if (!label || !safeHref) continue

    const rawChildren = Array.isArray(item?.children) ? item.children : []
    const children: NavChildItem[] = []
    for (const child of rawChildren) {
      const cLabel = resolveNavEntryLabel(child)
      const safeChildHref = resolveNavEntryHref(child, categorySlugById)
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

type RawBottomNavItemInput = {
  label?: string | null
  linkType?: MobileBottomNavLinkType | null
  icon?: MobileBottomNavIcon | string | null
  presetPage?: MobileBottomNavPresetPage | string | null
  category?: CategoryRef
  href?: string | null
  openInNewTab?: boolean | null
}

function normalizeBottomNavIcon(raw: string | null | undefined): MobileBottomNavIcon {
  if (raw && VALID_BOTTOM_NAV_ICONS.has(raw as MobileBottomNavIcon)) {
    return raw as MobileBottomNavIcon
  }
  return 'link'
}

/**
 * 过滤并解析移动端底部导航栏配置（支持固定页面 / 站内分类 / 自定义 URL）。
 * 无有效项时返回空数组，由调用方自动回退默认 5 项。
 */
export function sanitizeMobileBottomNavItems(
  rawItems: ReadonlyArray<RawBottomNavItemInput> | null | undefined,
  maxItems = 6,
  categorySlugById?: ReadonlyMap<number, string>,
): BottomNavTab[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return []

  const cleaned: BottomNavTab[] = []

  for (const item of rawItems) {
    const linkType: MobileBottomNavLinkType =
      item?.linkType === 'category' || item?.linkType === 'custom' || item?.linkType === 'preset'
        ? item.linkType
        : item?.href
          ? 'custom'
          : 'preset'

    let safeHref: string | null = null
    let isAccountPreset = false

    if (linkType === 'preset') {
      const presetKey = item?.presetPage as MobileBottomNavPresetPage | undefined
      if (presetKey && Object.prototype.hasOwnProperty.call(PRESET_BOTTOM_NAV_ROUTES, presetKey)) {
        safeHref = PRESET_BOTTOM_NAV_ROUTES[presetKey]
        isAccountPreset = presetKey === 'account'
      }
    } else if (linkType === 'category') {
      safeHref = resolveCategoryHref(item?.category, categorySlugById)
    } else {
      safeHref = normalizeNavHref(item?.href)
    }

    const label =
      typeof item?.label === 'string' && item.label.trim()
        ? item.label.trim().slice(0, 12)
        : linkType === 'category' &&
            item?.category &&
            typeof item.category === 'object' &&
            typeof item.category.name === 'string' &&
            item.category.name.trim()
          ? item.category.name.trim().slice(0, 12)
          : ''

    if (!label || !safeHref) continue

    cleaned.push({
      label,
      href: safeHref,
      icon: normalizeBottomNavIcon(item?.icon),
      openInNewTab: linkType === 'custom' && item?.openInNewTab === true,
      ...(isAccountPreset ? { isAccountPreset: true } : {}),
    })
  }

  return cleaned.slice(0, maxItems)
}
