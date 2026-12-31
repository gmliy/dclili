export const RESERVED_CATEGORY_SLUGS = new Set<string>([
  // 系统与后台路径
  'admin',
  'admin-tools',
  'api',
  'site-api',
  'media',
  '_next',
  // 内容频道与核心前台路由
  'photos',
  'photosets',
  'galleries',
  'videos',
  'articles',
  'categories',
  'tags',
  'collections',
  'series',
  'explore',
  'creators',
  'models',
  'search',
  'r',
  's',
  'og',
  // 用户与认证路由
  'account',
  'vip',
  'following',
  'submit',
  'notifications',
  'login',
  'register',
  'forgot-password',
  'reset-password',
  'verify-email',
  // 静态与 SEO 文件路由
  'about',
  'contact',
  'privacy',
  'terms',
  'dmca',
  'sitemap.xml',
  'robots.txt',
  'feed.xml',
  'indexnow-key.txt',
  'manifest.webmanifest',
  'manifest.json',
  'favicon.ico',
  'icon.svg',
  'apple-touch-icon.png',
])

export function isReservedCategorySlug(slug: string | null | undefined): boolean {
  if (typeof slug !== 'string') return false
  const normalized = slug.trim().toLowerCase()
  if (!normalized) return false
  return RESERVED_CATEGORY_SLUGS.has(normalized)
}

export function validateCategorySlug(value: unknown): string | true {
  if (typeof value !== 'string') return true
  const normalized = value.trim().toLowerCase()
  if (!normalized) return true
  if (RESERVED_CATEGORY_SLUGS.has(normalized)) {
    return `「${normalized}」为系统保留路径，不可用作分类 Slug，请更换其他标识`
  }
  return true
}

/**
 * 将 Next.js 页面 searchParams 完整转换为查询字符串（保留全部参数，不含前导 ?）
 */
export function buildPassthroughQuery(
  searchParams: Record<string, string | string[] | undefined>,
): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === 'string') {
      if (value.length > 0) params.append(key, value)
    } else if (Array.isArray(value)) {
      for (const v of value) {
        if (typeof v === 'string' && v.length > 0) params.append(key, v)
      }
    }
  }
  return params.toString()
}

/**
 * 将内容集合名映射为前台公开路由前缀
 */
export function getContentPathPrefix(collection: 'videos' | 'galleries' | 'articles' | string): string {
  if (collection === 'galleries') return 'photos'
  return collection
}
