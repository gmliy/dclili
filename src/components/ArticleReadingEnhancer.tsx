'use client'

import { List, X } from 'lucide-react'
import { usePathname } from 'next/navigation'

import { lockBodyScroll } from '@/lib/scrollLock'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

type TocHeading = {
  id: string
  text: string
  level: 2 | 3
}

type ArticleReadingEnhancerProps = {
  containerId?: string
  showToc?: boolean
  /** 嵌入右侧边栏卡片模式（由外层边栏负责 sticky） */
  embedded?: boolean
  /** 显示目录所需的最少 h2 标题数，默认 2 */
  minH2Count?: number
}

export function ArticleReadingProgressBar() {
  const pathname = usePathname()
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    let rafId = 0

    const updateProgress = () => {
      const scrollTop = window.scrollY
      const docHeight = document.documentElement.scrollHeight - window.innerHeight
      if (docHeight <= 0) {
        setProgress(0)
        return
      }
      const ratio = Math.min(1, Math.max(0, scrollTop / docHeight))
      setProgress(ratio * 100)
    }

    const onScroll = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(() => {
        updateProgress()
        rafId = 0
      })
    }

    updateProgress()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [pathname])

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-0 right-0 top-0 z-50 h-[2px]"
      style={{ backgroundColor: 'transparent' }}
    >
      <div
        className="h-full w-full origin-left will-change-transform transition-transform duration-75 ease-out"
        style={{
          transform: `scaleX(${Math.max(0, Math.min(1, progress / 100))})`,
          backgroundColor: 'var(--text)',
        }}
      />
    </div>
  )
}

export function ArticleReadingEnhancer({
  containerId = 'article-prose',
  showToc = true,
  embedded = false,
  minH2Count = 2,
}: ArticleReadingEnhancerProps) {
  const pathname = usePathname()
  const [headings, setHeadings] = useState<TocHeading[]>([])
  const [activeId, setActiveId] = useState<string>('')
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => {
    setDrawerOpen(false)
    if (!showToc) {
      setHeadings([])
      setActiveId('')
      return
    }
    const container = document.getElementById(containerId)
    if (!container) {
      setHeadings([])
      setActiveId('')
      return
    }

    const nodes = Array.from(container.querySelectorAll<HTMLHeadingElement>('h2, h3'))
    const parsed: TocHeading[] = []

    nodes.forEach((el, index) => {
      const text = (el.textContent || '').trim()
      if (!text) return
      const id = el.id || `article-section-${index + 1}`
      if (!el.id) {
        el.id = id
      }
      el.style.scrollMarginTop = '96px'
      parsed.push({
        id,
        text,
        level: el.tagName === 'H3' ? 3 : 2,
      })
    })

    setHeadings(parsed)
    setActiveId(parsed.length > 0 ? parsed[0].id : '')
  }, [containerId, showToc, pathname])

  useEffect(() => {
    if (!drawerOpen) return
    return lockBodyScroll()
  }, [drawerOpen])

  useEffect(() => {
    if (headings.length === 0) return

    const elements = headings
      .map((h) => document.getElementById(h.id))
      .filter((el): el is HTMLElement => Boolean(el))

    if (elements.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible.length > 0 && visible[0].target.id) {
          setActiveId(visible[0].target.id)
        }
      },
      {
        rootMargin: '-88px 0px -65% 0px',
        threshold: 0,
      },
    )

    elements.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [headings])

  useEffect(() => {
    if (!drawerOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen])

  const jumpToHeading = (id: string) => {
    const wasDrawerOpen = drawerOpen
    setDrawerOpen(false)
    setActiveId(id)
    const scrollToTarget = () => {
      const el = document.getElementById(id)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    }
    if (wasDrawerOpen) {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(scrollToTarget)
      })
    } else {
      scrollToTarget()
    }
  }

  const h2Count = headings.filter((h) => h.level === 2).length
  if (!showToc || h2Count < minH2Count) {
    return null
  }

  return (
    <>
      {/* 桌面端右侧边栏目录（>= 1280px 且二级标题数 >= 2 展示） */}
      <div
        data-testid="article-toc"
        aria-label="文章目录"
        className="hidden xl:block"
      >
        <div
          className={
            embedded
              ? 'space-y-3 rounded-[14px] border p-4'
              : 'sticky top-24 max-w-[200px] space-y-3'
          }
          style={
            embedded
              ? { backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }
              : undefined
          }
        >
          <div className="flex items-baseline justify-between gap-2 border-b pb-2.5" style={{ borderColor: 'var(--border)' }}>
            <span className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
              文章目录
            </span>
            <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {headings.length} 节
            </span>
          </div>

          <nav className="max-h-[calc(100dvh-22rem)] overflow-y-auto pr-1">
            <ul className="space-y-1 border-l" style={{ borderColor: 'var(--border)' }}>
              {headings.map((item) => {
                const isActive = activeId === item.id
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => jumpToHeading(item.id)}
                      className={`-ml-px block w-full border-l-2 py-1.5 text-left text-[13px] leading-snug transition-colors ${
                        item.level === 3 ? 'pl-5' : 'pl-3'
                      }`}
                      style={{
                        borderColor: isActive ? 'var(--text)' : 'transparent',
                        color: isActive ? 'var(--text)' : 'var(--text-muted)',
                        fontWeight: isActive ? 600 : 400,
                      }}
                    >
                      <span className="line-clamp-2">{item.text}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </nav>
        </div>
      </div>

      {/* 移动端与平板目录浮动按钮 */}
      <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-30 md:bottom-6 xl:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="打开文章目录"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-xs font-semibold shadow-sm transition-opacity hover:opacity-90"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text)',
          }}
        >
          <List className="h-4 w-4" />
          <span>目录</span>
        </button>
      </div>

      {/* 移动端与平板目录底部抽屉 */}
      {drawerOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/45 xl:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="文章目录"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="flex w-full max-h-[70dvh] flex-col overflow-hidden rounded-t-[12px] border-t"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex shrink-0 items-center justify-between border-b px-5 py-3.5"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                  文章目录
                </span>
                <span className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                  {headings.length} 节
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="关闭目录"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="min-h-0 flex-1 overflow-y-auto px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <ul className="space-y-1">
                {headings.map((item) => {
                  const isActive = activeId === item.id
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => jumpToHeading(item.id)}
                        className={`flex min-h-11 w-full items-center rounded-[6px] px-3 text-left text-sm transition-colors ${
                          item.level === 3 ? 'pl-6' : ''
                        }`}
                        style={{
                          backgroundColor: isActive ? 'var(--surface-subtle)' : 'transparent',
                          color: isActive ? 'var(--text)' : 'var(--text-secondary)',
                          fontWeight: isActive ? 600 : 400,
                        }}
                      >
                        <span className="line-clamp-2">{item.text}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </nav>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
