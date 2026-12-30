import { getCachedTags, getPayloadClient, parseHotSearchKeywords } from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { getTagChannelStats } from '@/lib/taxonomyStats'
import type { SiteSetting } from '@/payload-types'

const LEGACY_PLACEHOLDER_KEYWORDS = new Set([
  '高清写真',
  '人像摄影',
  '4K 影像',
  '黑白胶片',
  '独家特写',
  '深度专访',
  'VIP 独家',
])

function isOnlyLegacyPlaceholders(terms: string[]): boolean {
  return terms.length > 0 && terms.every((t) => LEGACY_PLACEHOLDER_KEYWORDS.has(t))
}

/**
 * 解析前台展示的热门搜索词：
 * 1. 优先使用后台显式配置的非占位热词；
 * 2. 否则按内容量取真实热门标签（getTagChannelStats -> getCachedTags）；
 * 3. 若站内暂无标签，则回退至有结果的真实站内搜索日志热词；
 * 4. 绝不返回硬编码假词。
 */
export async function getResolvedHotKeywords(settings: SiteSetting, limit = 8): Promise<string[]> {
  const configured = parseHotSearchKeywords(settings.hotSearchKeywords)
  if (configured.length > 0 && !isOnlyLegacyPlaceholders(configured)) {
    return configured.slice(0, limit)
  }

  return getCachedOrCompute(
    `content:hot-keywords:v1:${limit}`,
    180_000,
    async () => {
      try {
        const tagStats = await getTagChannelStats()
        const activeTags = tagStats
          .filter((t) => t.total > 0 && t.name.trim().length > 0)
          .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'zh-CN'))
          .slice(0, limit)
          .map((t) => t.name.trim())
        if (activeTags.length > 0) {
          return activeTags
        }
      } catch {
        // 降级到标签基础表
      }

      try {
        const cachedTags = await getCachedTags()
        const names = cachedTags
          .map((t) => t.name?.trim() || '')
          .filter(Boolean)
          .slice(0, limit)
        if (names.length > 0) {
          return names
        }
      } catch {
        // 降级到真实搜索日志
      }

      try {
        const payload = await getPayloadClient()
        const logsRes = await payload.find({
          collection: 'search-logs',
          where: { hasResults: { equals: true } },
          sort: '-createdAt',
          limit: 60,
          pagination: false,
          depth: 0,
          select: { displayKeyword: true, keyword: true } as never,
          overrideAccess: true,
        })
        const freq = new Map<string, { display: string; count: number }>()
        for (const doc of logsRes.docs as Array<{ displayKeyword?: string | null; keyword?: string | null }>) {
          const display = (doc.displayKeyword || doc.keyword || '').trim()
          const key = display.toLowerCase()
          if (!key) continue
          const prev = freq.get(key)
          if (prev) {
            prev.count += 1
          } else {
            freq.set(key, { display, count: 1 })
          }
        }
        return Array.from(freq.values())
          .sort((a, b) => b.count - a.count)
          .slice(0, limit)
          .map((item) => item.display)
      } catch {
        return []
      }
    },
    { staleWhileRevalidateMs: 300_000 },
  )
}
