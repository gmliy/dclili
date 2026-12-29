'use client'

import { useEffect } from 'react'

export const FOLLOWING_SEEN_STORAGE_KEY = 'dclili-following-last-seen'
export const FOLLOWING_SEEN_EVENT = 'dclili:following-seen'

export function FollowingFeedVisitedMarker({ latestIso }: { latestIso: string | null }) {
  useEffect(() => {
    try {
      const mark = latestIso || new Date().toISOString()
      localStorage.setItem(FOLLOWING_SEEN_STORAGE_KEY, mark)
      window.dispatchEvent(new Event(FOLLOWING_SEEN_EVENT))
    } catch {
      // 忽略存储限制
    }
  }, [latestIso])

  return null
}
