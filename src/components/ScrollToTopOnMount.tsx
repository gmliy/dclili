'use client'

import { useEffect } from 'react'

/**
 * 详情页进入时强制将窗口重置到顶部，避免列表滚动位置残留或锚点偏移。
 */
export function ScrollToTopOnMount({ routeKey }: { routeKey?: string | number }) {
  useEffect(() => {
    if (typeof window === 'undefined' || window.location.hash) return
    window.scrollTo({ top: 0, behavior: 'instant' })
    const rafId = window.requestAnimationFrame(() => {
      if (window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: 'instant' })
      }
    })
    return () => window.cancelAnimationFrame(rafId)
  }, [routeKey])

  return null
}
