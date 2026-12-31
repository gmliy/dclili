'use client'

import { ArrowUpToLine } from 'lucide-react'
import { useEffect, useState } from 'react'

export function BackToTopButton() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    let rafId = 0
    const updateVisibility = () => {
      rafId = 0
      const shouldShow = window.scrollY > 400
      setVisible((prev) => (prev === shouldShow ? prev : shouldShow))
    }

    const onScroll = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(updateVisibility)
    }

    updateVisibility()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [])

  const scrollToTop = () => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' })
  }

  return (
    <button
      type="button"
      data-testid="back-to-top-button"
      onClick={scrollToTop}
      aria-label="返回页面顶部"
      title="返回顶部"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      className={`fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 inline-flex h-10 w-10 touch-manipulation items-center justify-center rounded-full bg-neutral-900/90 text-white shadow-md backdrop-blur-sm transition-[opacity,transform] duration-200 ease-out active:scale-95 dark:bg-neutral-100/90 dark:text-neutral-900 md:right-6 md:bottom-6 ${
        visible
          ? 'opacity-100 translate-y-0'
          : 'pointer-events-none translate-y-2 opacity-0'
      }`}
    >
      <ArrowUpToLine size={18} strokeWidth={2} aria-hidden="true" />
    </button>
  )
}
