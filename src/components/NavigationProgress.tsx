'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useRef, useState } from 'react'

function NavigationProgressInner() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [visible, setVisible] = useState(false)
  const [progress, setProgress] = useState(0)
  const timerRef = useRef<number | null>(null)
  const trickleRef = useRef<number | null>(null)
  const hideRef = useRef<number | null>(null)
  const activeRef = useRef(false)

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (trickleRef.current !== null) {
      window.clearInterval(trickleRef.current)
      trickleRef.current = null
    }
    if (hideRef.current !== null) {
      window.clearTimeout(hideRef.current)
      hideRef.current = null
    }
  }

  // 路由变化完成后立刻冲到 100% 并平滑隐藏
  useEffect(() => {
    if (!activeRef.current) return
    activeRef.current = false
    clearTimers()
    setProgress(100)
    hideRef.current = window.setTimeout(() => {
      setVisible(false)
      setProgress(0)
    }, 220)
  }, [pathname, searchParams])

  useEffect(() => {
    const startProgress = () => {
      clearTimers()
      activeRef.current = true
      setVisible(true)
      setProgress(22)

      trickleRef.current = window.setInterval(() => {
        setProgress((prev) => {
          if (prev >= 88) return prev
          const step = prev < 55 ? 8 : prev < 75 ? 4 : 1.5
          return Math.min(88, prev + step)
        })
      }, 180)

      // 极端情况超时自动收起，防止卡死
      timerRef.current = window.setTimeout(() => {
        activeRef.current = false
        clearTimers()
        setVisible(false)
        setProgress(0)
      }, 12_000)
    }

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return
      }
      const target = e.target as HTMLElement | null
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null
      if (!anchor) return
      if (anchor.target && anchor.target !== '_self') return
      if (anchor.hasAttribute('download')) return

      const rawHref = anchor.getAttribute('href')
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('javascript:')) {
        return
      }

      try {
        const nextUrl = new URL(anchor.href, window.location.href)
        if (nextUrl.origin !== window.location.origin) return
        if (nextUrl.pathname.startsWith('/site-api/') || nextUrl.pathname.startsWith('/api/') || nextUrl.pathname === '/feed.xml') {
          return
        }
        const currentFull = `${window.location.pathname}${window.location.search}`
        const nextFull = `${nextUrl.pathname}${nextUrl.search}`
        if (currentFull === nextFull) return
        startProgress()
      } catch {
        // ignore invalid href
      }
    }

    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      clearTimers()
    }
  }, [])

  if (!visible) return null

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-[2.5px] overflow-hidden"
    >
      <div
        className="h-full transition-[width,opacity] duration-200 ease-out"
        style={{
          width: `${progress}%`,
          backgroundColor: 'var(--text)',
          opacity: progress >= 100 ? 0 : 1,
        }}
      />
    </div>
  )
}

export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <NavigationProgressInner />
    </Suspense>
  )
}
