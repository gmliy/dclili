'use client'

import { useEffect, useRef } from 'react'

import type { TargetCollection } from '@/payload-types'

export function ViewTracker({
  targetType,
  targetId,
}: {
  targetType: TargetCollection
  targetId: number
}) {
  const lastSentKeyRef = useRef<string | null>(null)

  useEffect(() => {
    const key = `${targetType}:${targetId}`
    if (lastSentKeyRef.current === key) return

    // 延迟 1.5 秒上报浏览量：避免首屏抢占视频流与大图带宽，同时过滤误点秒退
    const timer = window.setTimeout(() => {
      if (lastSentKeyRef.current === key) return
      lastSentKeyRef.current = key

      fetch('/site-api/engage/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetId }),
        keepalive: true,
      }).catch(() => {
        // 忽略统计上报网络异常
      })
    }, 1500)

    return () => {
      window.clearTimeout(timer)
    }
  }, [targetType, targetId])

  return null
}
