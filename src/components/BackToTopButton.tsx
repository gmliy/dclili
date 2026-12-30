'use client'

import { ArrowUp } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'

export function BackToTopButton() {
  const pathname = usePathname()
  const [visible, setVisible] = useState(false)
  const [footerLiftPx, setFooterLiftPx] = useState(0)

  useEffect(() => {
    let rafId = 0
    const updatePosition = () => {
      rafId = 0
      setVisible(window.scrollY > 520)

      const footer = document.querySelector('footer')
      if (footer) {
        const rect = footer.getBoundingClientRect()
        const overlap = window.innerHeight - rect.top
        setFooterLiftPx(overlap > 0 ? Math.min(Math.ceil(overlap) + 12, 320) : 0)
      } else {
        setFooterLiftPx(0)
      }
    }

    const onScrollOrResize = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(updatePosition)
    }

    updatePosition()
    window.addEventListener('scroll', onScrollOrResize, { passive: true })
    window.addEventListener('resize', onScrollOrResize, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScrollOrResize)
      window.removeEventListener('resize', onScrollOrResize)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [pathname])

  if (!visible) return null

  const isAdminTools = Boolean(pathname?.startsWith('/admin-tools'))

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
      onClick={scrollToTop}
      aria-label="返回页面顶部"
      title="返回顶部"
      className={`glass-panel touch-manipulation fixed right-4 z-30 inline-flex h-11 w-11 items-center justify-center rounded-full transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-95 md:right-6 ${
        isAdminTools
          ? 'bottom-[calc(5.75rem+env(safe-area-inset-bottom))] md:bottom-8'
          : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6'
      }`}
      style={{
        color: 'var(--text)',
        transform: footerLiftPx > 0 ? `translateY(-${footerLiftPx}px)` : undefined,
      }}
    >
      <ArrowUp className="h-4 w-4" strokeWidth={2} />
    </button>
  )
}
