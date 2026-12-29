'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'

const VALID_SORTS = new Set(['latest', 'views', 'likes'])

/**
 * 记住用户在各频道/搜索页的排序偏好（最新 / 热门 / 推荐）。
 * - 当 URL 显式携带 ?sort= 时写入 localStorage（包括切回 ?sort=latest）。
 * - 当用户首次进入该频道且 URL 未带 ?sort=（且无分页冲突）时，自动恢复非默认排序。
 */
export function SortPreferenceSync({
  channelKey,
  activeSort,
}: {
  channelKey: string
  activeSort: 'latest' | 'views' | 'likes'
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const restoredForChannelRef = useRef<string | null>(null)

  useEffect(() => {
    const storageKey = `dclili:sort-pref:${channelKey}`
    const urlSort = searchParams.get('sort')
    const urlPage = searchParams.get('page')

    try {
      if (urlSort && VALID_SORTS.has(urlSort)) {
        localStorage.setItem(storageKey, urlSort)
        restoredForChannelRef.current = channelKey
        return
      }
      if (restoredForChannelRef.current === channelKey) return
      restoredForChannelRef.current = channelKey

      // 仅在首次进入首页（未指定 page 或 page=1）且未显式传 sort 时恢复偏好
      if (!urlSort && (!urlPage || urlPage === '1')) {
        const saved = localStorage.getItem(storageKey)
        if (saved && saved !== 'latest' && VALID_SORTS.has(saved) && saved !== activeSort) {
          const nextParams = new URLSearchParams(searchParams.toString())
          nextParams.set('sort', saved)
          router.replace(`${channelKey}?${nextParams.toString()}`, { scroll: false })
        }
      }
    } catch {
      // 忽略无痕模式存储异常
    }
  }, [channelKey, activeSort, searchParams, router])

  return null
}
