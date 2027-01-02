'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

/**
 * 全站前台路由切换瞬时回顶守卫：
 * - 解决从长页面（如图集/视频详情页底部）点击「打包下载」「开通 VIP」等链接跳转时，
 *   因移动端 Safari/Chrome 惯性滚动或 Next.js 软导航回顶被中断，导致新页面顶部被吸顶导航遮挡的问题。
 * - 不干扰浏览器前进/后退（popstate）滚动恢复，也不干扰带 #hash 锚点的跳转。
 */
export function RouteScrollReset() {
  const pathname = usePathname()
  const prevPathnameRef = useRef<string | null>(null)
  const isPopStateRef = useRef(false)

  useEffect(() => {
    const handlePopState = () => {
      isPopStateRef.current = true
    }
    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [])

  useEffect(() => {
    if (prevPathnameRef.current === null) {
      prevPathnameRef.current = pathname
      return
    }
    if (prevPathnameRef.current === pathname) {
      return
    }
    prevPathnameRef.current = pathname

    if (isPopStateRef.current) {
      isPopStateRef.current = false
      return
    }

    if (window.location.hash) {
      return
    }

    const resetScroll = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      document.documentElement.scrollTop = 0
      document.body.scrollTop = 0
    }

    resetScroll()
    const rafId = window.requestAnimationFrame(resetScroll)
    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [pathname])

  return null
}
