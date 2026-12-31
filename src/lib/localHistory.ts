import type { RecentHistoryItem } from '@/lib/payload'

const STORAGE_KEY = 'dclili:recent-history:v1'
const MAX_LOCAL_HISTORY = 8

export function readLocalHistory(): RecentHistoryItem[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is RecentHistoryItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.key === 'string' &&
        typeof item.title === 'string' &&
        typeof item.href === 'string' &&
        typeof item.badge === 'string' &&
        typeof item.lastViewedAt === 'string',
    )
  } catch {
    return []
  }
}

export function recordLocalHistory(item: Omit<RecentHistoryItem, 'lastViewedAt'>): void {
  if (typeof window === 'undefined') return
  try {
    const nowIso = new Date().toISOString()
    const nextItem: RecentHistoryItem = {
      ...item,
      lastViewedAt: nowIso,
    }
    const existing = readLocalHistory().filter((entry) => entry.key !== item.key)
    const merged = [nextItem, ...existing].slice(0, MAX_LOCAL_HISTORY)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged))
  } catch {
    // 隐私模式或存储配额满时静默忽略
  }
}
