'use client'

import { useEffect, useRef } from 'react'

import { recordLocalHistory } from '@/lib/localHistory'
import type { TargetCollection } from '@/payload-types'

export function ViewTracker({
  targetType,
  targetId,
  title,
  href,
  categoryName,
  badge,
  coverUrl,
  isLoggedIn = false,
}: {
  targetType: TargetCollection
  targetId: number
  title?: string
  href?: string
  categoryName?: string
  badge?: string
  coverUrl?: string | null
  isLoggedIn?: boolean
}) {
  const lastViewSentKeyRef = useRef<string | null>(null)
  const lastHistorySentKeyRef = useRef<string | null>(null)

  useEffect(() => {
    const key = `${targetType}:${targetId}`

    // 1. 已登录用户打开详情页立刻写入 localStorage 轻量足迹（0ms）并尽快异步上报服务端足迹，避免快退丢记录
    if (isLoggedIn && lastHistorySentKeyRef.current !== key) {
      lastHistorySentKeyRef.current = key
      if (title && href) {
        recordLocalHistory({
          key,
          targetType,
          title,
          href,
          categoryName,
          badge: badge || categoryName || (targetType === 'videos' ? '视频' : targetType === 'galleries' ? '写真' : '文章'),
          coverUrl: coverUrl || null,
        })
      }
      fetch('/site-api/engage/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetId, historyOnly: true }),
      })
        .then((res) => res.text())
        .catch(() => {
          // 忽略足迹上报网络异常
        })
    }

    if (lastViewSentKeyRef.current === key) return

    // 2. 延迟 1.5 秒上报浏览量计数：仅用于 view_count 防刷，不影响浏览足迹即时更新
    const timer = window.setTimeout(() => {
      if (lastViewSentKeyRef.current === key) return
      lastViewSentKeyRef.current = key

      fetch('/site-api/engage/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetId }),
      })
        .then((res) => res.text())
        .catch(() => {
          // 忽略统计上报网络异常
        })
    }, 1500)

    return () => {
      window.clearTimeout(timer)
    }
  }, [targetType, targetId, title, href, categoryName, badge, coverUrl, isLoggedIn])

  return null
}
