import { getPayloadClient } from '@/lib/payload'
import { isBlockedSearchKeyword } from '@/lib/searchBlacklist'

const DEDUP_WINDOW_MS = 5_000
const MAX_DEDUP_ENTRIES = 500
const recentSearchMap = new Map<string, number>()

function pruneRecentMap(now: number) {
  if (recentSearchMap.size <= MAX_DEDUP_ENTRIES) return
  for (const [k, ts] of recentSearchMap) {
    if (now - ts > DEDUP_WINDOW_MS) {
      recentSearchMap.delete(k)
    }
  }
  while (recentSearchMap.size > MAX_DEDUP_ENTRIES) {
    const firstKey = recentSearchMap.keys().next().value
    if (firstKey === undefined) break
    recentSearchMap.delete(firstKey)
  }
}

/**
 * 异步非阻塞记录站内搜索词与命中数（仅记录第 1 页搜索，含 5 秒防刷去重）。
 */
export async function recordSearchQuery(input: {
  keyword: string
  resultCount: number
  channel?: string
}): Promise<void> {
  try {
    const raw = input.keyword.replace(/\s+/g, ' ').trim()
    if (raw.length < 2 || raw.length > 60) return
    // 忽略纯标点、爬虫模板占位词（如 {search_term_string}）及黑名单热词
    if (!/[\p{L}\p{N}]/u.test(raw)) return
    if (isBlockedSearchKeyword(raw)) return

    const normalized = raw.toLowerCase()
    const channel = input.channel || 'all'
    const dedupKey = `${channel}:${normalized}`
    const now = Date.now()
    const prev = recentSearchMap.get(dedupKey)
    if (prev && now - prev < DEDUP_WINDOW_MS) return
    recentSearchMap.set(dedupKey, now)
    pruneRecentMap(now)

    const safeCount = Math.max(0, Math.floor(Number(input.resultCount) || 0))
    const payload = await getPayloadClient()
    await payload.create({
      collection: 'search-logs',
      data: {
        keyword: normalized,
        displayKeyword: raw,
        resultCount: safeCount,
        hasResults: safeCount > 0,
        channel,
      },
      overrideAccess: true,
    })
  } catch {
    // 静默忽略日志写入异常，绝不阻塞前台搜索
  }
}
